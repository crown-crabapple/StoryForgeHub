// V3-P6 sections 2 to 4 over HTTP, on copies of the tidewater fixture (series tidewater: salt-orchard-2 is book 1, low-tide is book 2; pilgrims-road is standalone):
//   GET  /api/books/:b/series-timeline | /entries/:e/series-usage | /canon | /canon/:slug | /canon/:slug/diff/:entryId
//   POST /api/books/:b/canon | /canon/:slug/delete
// Personal mode for the shapes and the writes; a shared-mode server for the narrowing of a limited member and the owner-only writes.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { createAudit, openSettings, openSharedData } from '../../../packages/shared/src/index.mjs';
import { guardSeriesWrite } from '../src/book-scope.mjs';
import { classifyRead, WRITE_CLASSES } from '../src/policy.mjs';
import { matchWriteRoute } from '../src/router.mjs';
import { createServer } from '../src/server.mjs';
import { createSharedGate } from '../src/shared-gate.mjs';
import { call, closeAll as closeHelperServers, cookieOf, PW } from './shared-helpers.mjs';
import { close, copyFixture, listen, snapshot } from './helpers.mjs';

const SO = 'book_01W10000000000000000000006';
const LT = 'book_01W1000000000000000000000A';
const PR = 'book_01W1000000000000000000000E';
const ILSE = 'entry_01W10000000000000000000003';
const PORT_ENTRY = 'entry_01W10000000000000000000004';
const MAREN = 'entry_01W10000000000000000000008';
const GOOD = { 'content-type': 'application/json', 'x-storyforge': '1' };
const SERIES = { id: 'series_01W10000000000000000000002', slug: 'tidewater', title: 'The Tidewater Books' };

const servers = [];
const repos = [];
after(async () => {
  for (const s of servers.splice(0)) await close(s);
  for (const r of repos.splice(0)) await r.close();
  await closeHelperServers();
});

const snap = (root) => snapshot(root, { skipStoryforge: true });
const read = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const exists = (root, rel) => fs.access(path.join(root, ...rel.split('/'))).then(() => true, () => false);

function send(port, method, pathname, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = { Host: `127.0.0.1:${port}`, ...(method === 'GET' ? {} : GOOD), ...(payload === undefined ? {} : { 'content-length': Buffer.byteLength(payload) }) };
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { /* not json */ }
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on('error', reject);
    req.end(payload);
  });
}

async function personal() {
  const root = await copyFixture('valid/tidewater');
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repository);
  await repository.rebuildIndex();
  const server = createServer({ repository });
  servers.push(server);
  const port = await listen(server);
  return { root, port, get: (p) => send(port, 'GET', p), post: (p, body = {}) => send(port, 'POST', p, body) };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// series timeline

test('series-timeline: the books of the series in order with their own events; a standalone book is { series: null, books: [], hidden: 0 }; an unknown book is 404', async () => {
  const t = await personal();
  assert.equal((await t.post(`/api/books/${LT}/events`, { title: 'The ledger is lost', slug: 'ledger-lost', order: 1 })).status, 201);
  assert.equal((await t.post(`/api/books/${SO}/events`, { title: 'Arrival', slug: 'arrival', order: 1 })).status, 201);
  const before = await snap(t.root);
  const r = await t.get(`/api/books/${SO}/series-timeline`);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.series, SERIES);
  assert.equal(r.json.hidden, 0);
  assert.deepEqual(r.json.books.map((b) => [b.id, b.slug, b.title, b.series_number, b.events.map((e) => e.slug)]), [
    [SO, 'salt-orchard-2', 'Salt Orchard Two', 1, ['arrival']],
    [LT, 'low-tide', 'Low Tide', 2, ['ledger-lost']],
  ]);
  const own = (await t.get(`/api/books/${LT}/timeline`)).json;
  assert.deepEqual(r.json.books[1].events, own.events, 'each book\'s events are its GET /timeline events, unchanged');
  assert.deepEqual((await t.get(`/api/books/${LT}/series-timeline`)).json, r.json, 'the same from either book');
  assert.deepEqual(await snap(t.root), before, 'a read writes nothing');

  const alone = await t.get(`/api/books/${PR}/series-timeline`);
  assert.equal(alone.status, 200);
  assert.deepEqual(alone.json, { series: null, books: [], hidden: 0 });
  assert.equal((await t.get('/api/books/book_01W1000000000000000000000Z/series-timeline')).status, 404);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// shared entry usage

test('series-usage: one row per book of the series with links, mentions, scenes and shadowed; own entries and standalone books are shared: false', async () => {
  const t = await personal();
  const r = await t.get(`/api/books/${SO}/entries/${ILSE}/series-usage`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.shared, true);
  assert.deepEqual(r.json.series, SERIES);
  assert.equal(r.json.hidden, 0);
  assert.deepEqual(r.json.books.map((b) => [b.id, b.links, b.mentions, b.scenes.map((s) => s.title), b.shadowed, b.series_number, b.slug, b.title]), [
    [SO, 5, 0, ['Arrival'], false, 1, 'salt-orchard-2', 'Salt Orchard Two'],
    [LT, 3, 0, ['Ebb'], false, 2, 'low-tide', 'Low Tide'],
  ]);
  assert.deepEqual((await t.get(`/api/books/${LT}/entries/ilse-hollis/series-usage`)).json, r.json, 'by slug from the other book');
  const shadow = await t.get(`/api/books/${SO}/entries/${PORT_ENTRY}/series-usage`);
  assert.deepEqual(shadow.json.books.map((b) => [b.id, b.shadowed]), [[SO, false], [LT, true]]);

  const own = await t.get(`/api/books/${SO}/entries/${MAREN}/series-usage`);
  assert.equal(own.status, 200);
  assert.deepEqual(own.json, { shared: false, series: SERIES, books: [], hidden: 0 });
  const alone = await t.get(`/api/books/${PR}/entries/${ILSE}/series-usage`);
  assert.deepEqual(alone.json, { shared: false, series: null, books: [], hidden: 0 });
  assert.equal((await t.get(`/api/books/${SO}/entries/entry_01W1000000000000000000000Z/series-usage`)).status, 404);
  assert.equal((await t.get(`/api/books/book_01W1000000000000000000000Z/entries/${ILSE}/series-usage`)).status, 404);
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// canon snapshots

test('canon: take, list, read with drift, diff and delete a snapshot', async () => {
  const t = await personal();
  const empty = await t.get(`/api/books/${LT}/canon`);
  assert.equal(empty.status, 200);
  assert.deepEqual(empty.json, { series: SERIES, snapshots: [], problems: [] });

  const made = await t.post(`/api/books/${SO}/canon`, { title: 'Book One published', note: 'As shipped.', book: SO });
  assert.equal(made.status, 201, made.text);
  assert.deepEqual(Object.keys(made.json).sort(), ['opId', 'snapshot']);
  assert.equal(typeof made.json.opId, 'string');
  assert.equal(made.json.snapshot.slug, 'book-one-published');
  assert.equal(made.json.snapshot.entries, 2);
  assert.equal(await exists(t.root, 'tidewater/canon/book-one-published.md'), true);

  const list = await t.get(`/api/books/${LT}/canon`);
  assert.deepEqual(list.json.snapshots, [{ id: made.json.snapshot.id, slug: 'book-one-published', title: 'Book One published', taken: made.json.snapshot.taken, book: SO, entries: 2 }]);
  assert.deepEqual(list.json.problems, []);

  const same = await t.get(`/api/books/${LT}/canon/book-one-published`);
  assert.equal(same.status, 200, same.text);
  assert.deepEqual(same.json.drift.map((d) => [d.slug, d.state]), [['ilse-hollis', 'same'], ['port-aldine', 'same']]);
  assert.equal(same.json.title, 'Book One published');
  assert.equal(same.json.entries.length, 2);

  // change a shared entry, then compare
  const original = await read(t.root, 'tidewater/codex/characters/ilse-hollis.md');
  assert.equal((await t.post(`/api/books/${SO}/entries/${ILSE}/fields`, { role: 'Lamp keeper' })).status, 200);
  const drifted = await t.get(`/api/books/${SO}/canon/book-one-published`);
  assert.deepEqual(drifted.json.drift.map((d) => [d.slug, d.state]), [['ilse-hollis', 'changed'], ['port-aldine', 'same']]);
  const diff = await t.get(`/api/books/${SO}/canon/book-one-published/diff/${ILSE}`);
  assert.equal(diff.status, 200, diff.text);
  assert.equal(diff.json.before, original);
  assert.match(diff.json.after, /role: Lamp keeper/);

  // a taken slug is 409 SLUG_TAKEN and writes nothing
  const before = await snap(t.root);
  const again = await t.post(`/api/books/${SO}/canon`, { title: 'Book One published' });
  assert.equal(again.status, 409, again.text);
  assert.equal(again.json.code, 'SLUG_TAKEN');
  assert.deepEqual(await snap(t.root), before);

  const del = await t.post(`/api/books/${LT}/canon/book-one-published/delete`);
  assert.equal(del.status, 200, del.text);
  assert.deepEqual(Object.keys(del.json), ['opId']);
  assert.equal(await exists(t.root, 'tidewater/canon/book-one-published.md'), false);
  assert.deepEqual((await t.get(`/api/books/${SO}/canon`)).json.snapshots, []);
  assert.equal((await t.get(`/api/books/${SO}/canon/book-one-published`)).status, 404);
  assert.equal((await t.post(`/api/books/${SO}/canon/book-one-published/delete`)).status, 404);
});

test('canon: bad requests are 400 with a code and write nothing; unknown snapshots and entries are 404; a bad file is a listed problem', async () => {
  const t = await personal();
  const before = await snap(t.root);
  for (const [body, field] of [[{}, 'title'], [{ title: 5 }, 'title'], [{ title: 'x', slug: 'Not A Slug' }, 'slug'], [{ title: 'x', book: PR }, 'book'], [{ title: 'x', note: [] }, 'note']]) {
    const r = await t.post(`/api/books/${SO}/canon`, body);
    assert.equal(r.status, 400, `${JSON.stringify(body)}: ${r.text}`);
    assert.equal(r.json.code, 'BAD_ARGS');
    assert.equal(r.json.field, field);
  }
  assert.equal((await send(t.port, 'POST', `/api/books/${SO}/canon`, [])).status, 400, 'a body that is not an object');
  assert.equal((await t.post('/api/books/book_01W1000000000000000000000Z/canon', { title: 'x' })).status, 404);
  assert.deepEqual(await snap(t.root), before);
  assert.equal((await t.get(`/api/books/${SO}/canon/nope`)).status, 404);
  assert.equal((await t.get(`/api/books/${SO}/canon/nope/diff/${ILSE}`)).status, 404);
  assert.equal((await t.get(`/api/books/${SO}/canon/Not%20A%20Slug`)).status, 404);

  assert.equal((await t.post(`/api/books/${SO}/canon`, { title: 'Good' })).status, 201);
  assert.equal((await t.get(`/api/books/${SO}/canon/good/diff/entry_01W1000000000000000000000Z`)).status, 404);
  await fs.writeFile(path.join(t.root, 'tidewater', 'canon', 'broken.md'), '---\nnot: a snapshot\n---\n');
  const list = await t.get(`/api/books/${SO}/canon`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.json.snapshots.map((s) => s.slug), ['good']);
  assert.deepEqual(list.json.problems.map((p) => p.path), ['tidewater/canon/broken.md']);
});

test('a standalone book: the canon reads are empty, the writes are 409 NOT_IN_SERIES and change nothing', async () => {
  const t = await personal();
  const before = await snap(t.root);
  const list = await t.get(`/api/books/${PR}/canon`);
  assert.equal(list.status, 200);
  assert.deepEqual(list.json, { series: null, snapshots: [], problems: [] });
  assert.equal((await t.get(`/api/books/${PR}/canon/anything`)).status, 404);
  const c = await t.post(`/api/books/${PR}/canon`, { title: 'Nope' });
  assert.equal(c.status, 409, c.text);
  assert.equal(c.json.code, 'NOT_IN_SERIES');
  const d = await t.post(`/api/books/${PR}/canon/anything/delete`);
  assert.equal(d.status, 409, d.text);
  assert.equal(d.json.code, 'NOT_IN_SERIES');
  assert.deepEqual(await snap(t.root), before);
});

test('the routes are listed: admin writes, private reads', () => {
  assert.deepEqual(matchWriteRoute('POST', `/api/books/${SO}/canon`), { route: 'canon-create', bookId: SO });
  assert.deepEqual(matchWriteRoute('POST', `/api/books/${SO}/canon/first/delete`), { route: 'canon-delete', bookId: SO, slug: 'first' });
  assert.equal(matchWriteRoute('DELETE', `/api/books/${SO}/canon/first`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${SO}/canon/first/delete/extra`), null);
  assert.equal(WRITE_CLASSES['canon-create'], 'admin');
  assert.equal(WRITE_CLASSES['canon-delete'], 'admin');
  for (const p of ['series-timeline', `entries/${ILSE}/series-usage`, 'canon', 'canon/first', `canon/first/diff/${ILSE}`]) {
    assert.deepEqual(classifyRead(`/api/books/${SO}/${p}`), { cls: 'read', book: SO, shareable: false }, p);
  }
});

test('guardSeriesWrite refuses the canon writes for a limited member and lets everyone else through', async () => {
  const limited = { kind: 'user', id: 'u', role: 'editor', books: { [SO]: 'editor' } };
  for (const route of ['canon-create', 'canon-delete']) {
    const r = await guardSeriesWrite(limited, { route, bookId: SO }, {}, {});
    assert.equal(r?.status, 403, route);
    assert.equal(/** @type {any} */ (r).body.code, 'SERIES_ACCESS');
    assert.equal(await guardSeriesWrite({ kind: 'user', id: 'u', role: 'editor', books: null }, { route, bookId: SO }, {}, {}), null);
    assert.equal(await guardSeriesWrite({ kind: 'user', id: 'o', role: 'owner' }, { route, bookId: SO }, {}, {}), null);
  }
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// shared mode

const tokenOf = (link) => link.split('#token=')[1];

/** A shared-mode server over tidewater with an owner, a member limited to Salt Orchard Two (editor), an editor with every book and a viewer with every book. */
async function shared() {
  const root = await copyFixture('valid/tidewater');
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-shared-data-'));
  const data = await openSharedData(dir);
  const settings = await openSettings(dir);
  const audit = createAudit(dir);
  const gate = createSharedGate({ data, publicUrl: null, bindHost: '127.0.0.1', aiForMembers: () => settings.get().ai_for_members, audit: (e) => audit.append(e) });
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repository);
  await repository.rebuildIndex();
  const server = createServer({ repository, shared: { gate, data, settings, audit: (e) => audit.append(e), publicUrl: null, dir } });
  servers.push(server);
  const port = await listen(server);
  const init = await data.initOwner('ilse', 'Ilse');
  const setup = await call(port, 'POST', '/api/auth/setup', { body: { token: init.token, password: PW } });
  assert.equal(setup.status, 200, setup.text);
  const t = { root, port, c: { owner: cookieOf(setup, 'sf_session') }, users: {} };
  const join = async (name, role) => {
    const inv = await call(port, 'POST', '/api/shared/invites', { cookie: t.c.owner, body: { role } });
    assert.equal(inv.status, 201, inv.text);
    const acc = await call(port, 'POST', '/api/auth/invite/accept', { body: { token: tokenOf(inv.json.link), username: name, display_name: name, password: PW } });
    assert.equal(acc.status, 200, acc.text);
    t.c[name] = cookieOf(acc, 'sf_session');
    t.users[name] = acc.json.user;
  };
  await join('maren', 'editor');
  await join('everyone', 'editor');
  await join('reader', 'viewer');
  const set = await call(port, 'PUT', `/api/shared/members/${t.users.maren.id}`, { cookie: t.c.owner, body: { books: { [SO]: 'editor' } } });
  assert.equal(set.status, 200, set.text);
  t.get = (who, p) => call(port, 'GET', p, { cookie: t.c[who] });
  t.post = (who, p, body = {}) => call(port, 'POST', p, { cookie: t.c[who], body });
  return t;
}

test('shared mode: a limited member gets only their book in the series timeline and the usage, with a hidden count; the owner and an unlimited member get both', async () => {
  const t = await shared();
  assert.equal((await t.post('owner', `/api/books/${LT}/events`, { title: 'The ledger is lost', slug: 'ledger-lost', order: 1 })).status, 201);
  for (const who of ['owner', 'everyone', 'reader']) {
    const tl = await t.get(who, `/api/books/${SO}/series-timeline`);
    assert.equal(tl.status, 200, `${who}: ${tl.text}`);
    assert.deepEqual(tl.json.books.map((b) => b.id), [SO, LT], who);
    assert.equal(tl.json.hidden, 0);
    const us = await t.get(who, `/api/books/${SO}/entries/${ILSE}/series-usage`);
    assert.deepEqual(us.json.books.map((b) => b.id), [SO, LT], who);
    assert.equal(us.json.hidden, 0);
  }
  const tl = await t.get('maren', `/api/books/${SO}/series-timeline`);
  assert.equal(tl.status, 200, tl.text);
  assert.deepEqual(tl.json.books.map((b) => b.id), [SO]);
  assert.equal(tl.json.hidden, 1);
  assert.deepEqual(tl.json.series, SERIES);
  for (const leak of [LT, 'Low Tide', 'low-tide', 'ledger-lost', 'The ledger is lost']) assert.equal(tl.text.includes(leak), false, `no ${leak} in the timeline`);

  const us = await t.get('maren', `/api/books/${SO}/entries/${ILSE}/series-usage`);
  assert.equal(us.status, 200, us.text);
  assert.equal(us.json.shared, true);
  assert.deepEqual(us.json.books.map((b) => b.id), [SO]);
  assert.equal(us.json.hidden, 1);
  assert.equal(us.json.books[0].links, 5);
  for (const leak of [LT, 'Low Tide', 'low-tide', 'Ebb']) assert.equal(us.text.includes(leak), false, `no ${leak} in the usage`);
  // the shape for an entry of their own book
  const own = await t.get('maren', `/api/books/${SO}/entries/${MAREN}/series-usage`);
  assert.deepEqual(own.json, { shared: false, series: SERIES, books: [], hidden: 0 });
  // the book they cannot open is refused for both
  assert.equal((await t.get('maren', `/api/books/${LT}/series-timeline`)).status, 403);
  assert.equal((await t.get('maren', `/api/books/${LT}/entries/${ILSE}/series-usage`)).status, 403);
  assert.equal((await t.get('maren', `/api/books/${LT}/canon`)).status, 403);
});

test('shared mode: canon snapshots are series data every member of a book of the series reads; only the owner takes or trashes one', async () => {
  const t = await shared();
  const made = await t.post('owner', `/api/books/${SO}/canon`, { title: 'Book One published' });
  assert.equal(made.status, 201, made.text);
  for (const who of ['owner', 'everyone', 'reader', 'maren']) {
    const list = await t.get(who, `/api/books/${SO}/canon`);
    assert.equal(list.status, 200, `${who}: ${list.text}`);
    assert.deepEqual(list.json.snapshots.map((s) => s.slug), ['book-one-published'], who);
    const one = await t.get(who, `/api/books/${SO}/canon/book-one-published`);
    assert.equal(one.status, 200, who);
    assert.deepEqual(one.json.drift.map((d) => d.state), ['same', 'same']);
    assert.equal((await t.get(who, `/api/books/${SO}/canon/book-one-published/diff/${ILSE}`)).status, 200, who);
  }
  // refused for a limited editor, an editor with every book and a viewer; nothing changes
  const before = await snap(t.root);
  for (const who of ['maren', 'everyone', 'reader']) {
    for (const [p, body] of [[`/api/books/${SO}/canon`, { title: 'Sneaky' }], [`/api/books/${SO}/canon/book-one-published/delete`, {}]]) {
      const r = await t.post(who, p, body);
      assert.equal(r.status, 403, `${who} ${p}: ${r.text}`);
    }
  }
  assert.equal((await t.post('maren', `/api/books/${LT}/canon`, { title: 'Sneaky' })).status, 403, 'a book they cannot open');
  assert.deepEqual(await snap(t.root), before);
  assert.equal(await exists(t.root, 'tidewater/canon/book-one-published.md'), true);
  assert.equal(await exists(t.root, 'tidewater/canon/sneaky.md'), false);
  // the owner trashes it
  const del = await t.post('owner', `/api/books/${SO}/canon/book-one-published/delete`);
  assert.equal(del.status, 200, del.text);
  assert.equal(await exists(t.root, 'tidewater/canon/book-one-published.md'), false);
});
