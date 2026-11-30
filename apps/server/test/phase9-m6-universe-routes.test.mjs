// v3 Phase 9 M6 (ADR 0014): the universe routes over HTTP, on a copy of the tidewater fixture (series tidewater: salt-orchard-2, low-tide; standalone pilgrims-road).
// GET /api/universes, GET /api/library (universes), POST /api/universes, /api/universes/:slug, /api/universes/:slug/series (all admin), universe entries through the
// ordinary entry routes, the series-usage answer, `_universes` is not a book; and, in shared mode, 403 for non-owners, narrowing for a limited member and the entry guard.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { createAudit, openSettings, openSharedData } from '../../../packages/shared/src/index.mjs';
import { createServer } from '../src/server.mjs';
import { createSharedGate } from '../src/shared-gate.mjs';
import { matchWriteRoute } from '../src/router.mjs';
import { WRITE_CLASSES, classifyRead } from '../src/policy.mjs';
import { narrowUniverses } from '../src/book-scope.mjs';
import { call, closeAll as closeHelperServers, cookieOf, PW } from './shared-helpers.mjs';
import { close, copyFixture, listen, snapshot } from './helpers.mjs';

const SO = 'book_01W10000000000000000000006';
const LT = 'book_01W1000000000000000000000A';
const PR = 'book_01W1000000000000000000000E';
const ILSE = 'entry_01W10000000000000000000003'; // a series entry
const MAREN = 'entry_01W10000000000000000000008'; // an entry of salt-orchard-2 only

const servers = [];
const repos = [];
after(async () => {
  for (const s of servers.splice(0)) await close(s);
  for (const r of repos.splice(0)) await r.close();
  await closeHelperServers();
});
const snap = (root) => snapshot(root, { skipStoryforge: true });
const text = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');

// ---------------------------------------------------------------------------------------------------------------- personal mode

async function personal(prep) {
  const root = await copyFixture('valid/tidewater');
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repository);
  if (prep) await prep(repository, root);
  const server = createServer({ repository });
  servers.push(server);
  const port = await listen(server);
  return { root, port, repository, get: (p) => call(port, 'GET', p), post: (p, body) => call(port, 'POST', p, { body }) };
}

test('GET /api/universes is an empty list and /api/library carries the same empty list', async () => {
  const t = await personal();
  const r = await t.get('/api/universes');
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, []);
  const lib = await t.get('/api/library');
  assert.deepEqual(lib.json.universes, []);
  assert.ok(Array.isArray(lib.json.series), 'the rest of the library answer is as before');
});

test('POST /api/universes creates one (201), the list and the library show it, and refusals are 400 / 409 and change nothing', async () => {
  const t = await personal();
  const r = await t.post('/api/universes', { title: 'The Tide World' });
  assert.equal(r.status, 201, r.text);
  assert.deepEqual(Object.keys(r.json).sort(), ['ok', 'path', 'slug', 'universeId']);
  assert.deepEqual({ ...r.json, universeId: typeof r.json.universeId }, { ok: true, universeId: 'string', slug: 'the-tide-world', path: '_universes/the-tide-world' });
  assert.match(r.json.universeId, /^universe_[0-9A-Z]{26}$/);
  assert.match(await text(t.root, '_universes/the-tide-world/universe.md'), /^title: "The Tide World"$/m);

  const list = await t.get('/api/universes');
  assert.equal(list.status, 200);
  assert.equal(list.json.length, 1);
  const [u] = list.json;
  assert.deepEqual(Object.keys(u).sort(), ['entries', 'id', 'labels', 'path', 'series', 'sha256', 'slug', 'title']);
  assert.deepEqual({ ...u, sha256: u.sha256.length }, { id: r.json.universeId, slug: 'the-tide-world', title: 'The Tide World', path: '_universes/the-tide-world', sha256: 64, series: [], labels: [], entries: 0 });
  assert.deepEqual((await t.get('/api/library')).json.universes, list.json);
  assert.equal((await t.get('/api/books')).json.length, 3, '_universes is not a book');

  const before = await snap(t.root);
  const taken = await t.post('/api/universes', { title: 'Again', slug: 'the-tide-world' });
  assert.equal(taken.status, 409);
  assert.deepEqual([taken.json.ok, taken.json.code, taken.json.field], [false, 'SLUG_TAKEN', 'slug']);
  assert.equal((await t.post('/api/universes', { title: 'Tidewater', slug: 'tidewater' })).status, 409, 'a series name');
  assert.equal((await t.post('/api/universes', { title: 'Low', slug: 'low-tide' })).status, 409, 'a book name');
  const bad = await t.post('/api/universes', { title: '   ' });
  assert.equal(bad.status, 400);
  assert.deepEqual([bad.json.code, bad.json.field], ['BAD_TITLE', 'title']);
  const badSlug = await t.post('/api/universes', { title: 'Fine', slug: 'Not A Slug' });
  assert.equal(badSlug.status, 400);
  assert.equal(badSlug.json.code, 'BAD_SLUG');
  assert.equal((await t.post('/api/universes', 'not an object')).status, 400);
  assert.deepEqual(await snap(t.root), before);
});

test('POST /api/universes/:slug renames and sets labels (200), 409 on a stale base_sha256, 404 unknown, 400 bad body', async () => {
  const t = await personal();
  await t.post('/api/universes', { title: 'Tide World' });
  const [row] = (await t.get('/api/universes')).json;
  const r = await t.post('/api/universes/tide-world', { title: 'The Great Tide World', labels: [{ name: 'Canon', color: '#3A5F7D' }], base_sha256: row.sha256 });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual({ ...r.json, sha256: typeof r.json.sha256 }, { ok: true, slug: 'tide-world', changed: ['title', 'labels'], sha256: 'string' });
  const [now] = (await t.get('/api/universes')).json;
  assert.equal(now.title, 'The Great Tide World');
  assert.deepEqual(now.labels, [{ name: 'Canon', color: '#3A5F7D' }]);
  assert.equal(now.sha256, r.json.sha256);

  const before = await snap(t.root);
  const stale = await t.post('/api/universes/tide-world', { title: 'Nope', base_sha256: row.sha256 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error, 'conflict');
  assert.equal(stale.json.code, 'CONFLICT');
  assert.equal((await t.post('/api/universes/no-such', { title: 'x' })).status, 404);
  const bad = await t.post('/api/universes/tide-world', { title: '' });
  assert.deepEqual([bad.status, bad.json.code, bad.json.field], [400, 'BAD_ARGS', 'title']);
  assert.equal((await t.post('/api/universes/tide-world', {})).status, 400);
  assert.equal((await t.post('/api/universes/tide-world', { title: 'x', base_sha256: 5 })).status, 400);
  assert.deepEqual(await snap(t.root), before);
  const same = await t.post('/api/universes/tide-world', { title: 'The Great Tide World' });
  assert.deepEqual([same.status, same.json.unchanged, same.json.changed], [200, true, []]);
});

test('POST /api/universes/:slug/series adds, removes and moves a series between universes; 400 for an unknown series, 404 for an unknown universe', async () => {
  const t = await personal();
  await t.post('/api/universes', { title: 'Alpha' });
  await t.post('/api/universes', { title: 'Beta' });
  const add = await t.post('/api/universes/alpha/series', { add: 'tidewater' });
  assert.equal(add.status, 200, add.text);
  assert.deepEqual(add.json, { ok: true, slug: 'alpha', series: ['tidewater'], moved_from: null, changed: true });
  const move = await t.post('/api/universes/beta/series', { add: 'tidewater' });
  assert.deepEqual(move.json, { ok: true, slug: 'beta', series: ['tidewater'], moved_from: 'alpha', changed: true });
  assert.deepEqual((await t.get('/api/universes')).json.map((u) => [u.slug, u.series]), [['alpha', []], ['beta', ['tidewater']]]);
  assert.deepEqual((await t.post('/api/universes/beta/series', { remove: 'tidewater' })).json.series, []);

  const before = await snap(t.root);
  const unknown = await t.post('/api/universes/beta/series', { add: 'no-such-series' });
  assert.deepEqual([unknown.status, unknown.json.code, unknown.json.field], [400, 'BAD_ARGS', 'add']);
  assert.equal((await t.post('/api/universes/nope/series', { add: 'tidewater' })).status, 404);
  assert.equal((await t.post('/api/universes/beta/series', {})).status, 400);
  assert.deepEqual(await snap(t.root), before);
});

test('a universe entry is made, read, edited and archived through the ordinary entry routes; reads say scope universe; series-usage lists every member book', async () => {
  const t = await personal(async (repo) => {
    await repo.createUniverse({ title: 'Tide World' });
    await repo.setUniverseSeries('tide-world', { add: 'tidewater' });
  });
  const made = await t.post(`/api/books/${SO}/entries`, { type: 'location', name: 'The Tide Chart', slug: 'the-tide-chart', where: 'universe' });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.json.path, 'codex/locations/the-tide-chart.md');
  assert.equal(made.json.universe.slug, 'tide-world');
  const rel = '_universes/tide-world/codex/locations/the-tide-chart.md';
  assert.match(await text(t.root, rel), /^name: The Tide Chart$/m);

  for (const book of [SO, LT]) {
    const list = (await t.get(`/api/books/${book}/codex/entries`)).json;
    const e = list.entries.find((x) => x.slug === 'the-tide-chart');
    assert.deepEqual([e.shared, e.scope, e.universe], [true, 'universe', { slug: 'tide-world', title: 'Tide World' }]);
    assert.equal(list.entries.find((x) => x.slug === 'ilse-hollis').scope, 'series');
    assert.equal(list.universe.slug, 'tide-world');
  }
  const one = (await t.get(`/api/books/${LT}/entries/the-tide-chart`)).json;
  assert.deepEqual([one.shared, one.scope, one.universe.slug], [true, 'universe', 'tide-world']);

  const edit = await t.post(`/api/books/${LT}/entries/${made.json.id}/fields`, { role: 'Navigation aid', base_sha256: one.sha256 });
  assert.equal(edit.status, 200, edit.text);
  assert.match(await text(t.root, rel), /^role: Navigation aid$/m);
  const fresh = (await t.get(`/api/books/${SO}/entries/${made.json.id}`)).json;
  const body = await call(t.port, 'PUT', `/api/books/${SO}/entries/${made.json.id}/body`, { body: { body: '## Overview\nTides.\n', base_sha256: fresh.sha256 } });
  assert.equal(body.status, 200, body.text);

  const usage = (await t.get(`/api/books/${LT}/entries/${made.json.id}/series-usage`)).json;
  assert.deepEqual([usage.shared, usage.scope, usage.universe.slug, usage.universe.title], [true, 'universe', 'tide-world', 'Tide World']);
  assert.deepEqual(usage.books.map((b) => [b.id, b.series]), [[SO, 'tidewater'], [LT, 'tidewater']]);
  const series = (await t.get(`/api/books/${LT}/entries/${ILSE}/series-usage`)).json;
  assert.equal(series.scope, undefined);

  const refused = await t.post(`/api/books/${PR}/entries`, { type: 'location', name: 'X', where: 'universe' });
  assert.equal(refused.status, 400, refused.text);
  assert.equal(refused.json.code, 'REFUSED_NO_SERIES');
  const arch = await t.post(`/api/books/${SO}/entries/${made.json.id}/archive`, {});
  assert.equal(arch.status, 200, arch.text);
  assert.equal(await fs.access(path.join(t.root, ...rel.split('/'))).then(() => true, () => false), false);
});

test('the routes are listed: three admin writes, one read; _universes problems show in the library diagnostics, not as a book', async () => {
  assert.deepEqual(matchWriteRoute('POST', '/api/universes'), { route: 'universe-create' });
  assert.deepEqual(matchWriteRoute('POST', '/api/universes/tide-world'), { route: 'universe-update', slug: 'tide-world' });
  assert.deepEqual(matchWriteRoute('POST', '/api/universes/tide-world/series'), { route: 'universe-series', slug: 'tide-world' });
  assert.equal(matchWriteRoute('POST', '/api/universes/tide-world/series/x'), null);
  assert.equal(matchWriteRoute('PUT', '/api/universes/tide-world'), null);
  assert.equal(matchWriteRoute('DELETE', '/api/universes/tide-world'), null);
  for (const route of ['universe-create', 'universe-update', 'universe-series']) assert.equal(WRITE_CLASSES[route], 'admin', route);
  assert.deepEqual(classifyRead('/api/universes'), { cls: 'read' });
  assert.equal(classifyRead('/api/universes/x'), null);
  const t = await personal(async (repo, root) => {
    await repo.createUniverse({ title: 'Tide World' });
    await fs.writeFile(path.join(root, '_universes', 'tide-world', 'book.md'), '---\nschema: storyforge.book/v1\nid: book_01W1000000000000000000ZZZZ\nslug: sneaky\ntitle: Sneaky\nprofile: fiction\nstatus: drafting\n---\n');
    await fs.mkdir(path.join(root, '_universes', 'bare'), { recursive: true });
  });
  assert.equal((await t.get('/api/books')).json.length, 3);
  const lib = (await t.get('/api/library')).json;
  assert.ok(lib.diagnostics.some((d) => d.code === 'E102' && d.file === '_universes/bare/universe.md'), JSON.stringify(lib.diagnostics).slice(0, 300));
});

test('narrowUniverses drops series the member cannot see, and a universe left with none', () => {
  const rows = [{ slug: 'a', series: ['x', 'y'] }, { slug: 'b', series: ['y'] }, { slug: 'c', series: [] }];
  assert.deepEqual(narrowUniverses(rows, new Set(['x'])), [{ slug: 'a', series: ['x'] }]);
  assert.deepEqual(narrowUniverses(rows, new Set()), []);
  assert.deepEqual(narrowUniverses(undefined, new Set(['x'])), []);
});

// ---------------------------------------------------------------------------------------------------------------- shared mode

const tokenOf = (link) => link.split('#token=')[1];

/** A shared-mode server over tidewater with a universe over tidewater and a second series (with pilgrims-road in it). */
async function boot() {
  const root = await copyFixture('valid/tidewater');
  const seed = createFsRepository(root, { watch: false, pollMs: 0 });
  assert.equal((await seed.createSeries({ title: 'Second Series' })).ok, true);
  assert.equal((await seed.moveBookToSeries(PR, { seriesSlug: 'second-series' })).ok, true);
  assert.equal((await seed.createUniverse({ title: 'Tide World' })).ok, true);
  for (const s of ['tidewater', 'second-series']) assert.equal((await seed.setUniverseSeries('tide-world', { add: s })).ok, true);
  assert.equal((await seed.createEntry(SO, { type: 'location', name: 'The Tide Chart', slug: 'the-tide-chart', where: 'universe' })).ok, true);
  await seed.close();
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
  const t = { root, port, c: {}, users: {}, call: (m, p, o) => call(port, m, p, o) };
  const init = await data.initOwner('ilse', 'Ilse');
  const setup = await t.call('POST', '/api/auth/setup', { body: { token: init.token, password: PW } });
  assert.equal(setup.status, 200, setup.text);
  t.c.owner = cookieOf(setup, 'sf_session');
  t.join = async (name, { role = 'editor', books } = {}) => {
    const inv = await t.call('POST', '/api/shared/invites', { cookie: t.c.owner, body: { role, ...(books === undefined ? {} : { books }) } });
    assert.equal(inv.status, 201, inv.text);
    const acc = await t.call('POST', '/api/auth/invite/accept', { body: { token: tokenOf(inv.json.link), username: name, display_name: name, password: PW } });
    assert.equal(acc.status, 200, acc.text);
    t.c[name] = cookieOf(acc, 'sf_session');
    t.users[name] = acc.json.user;
    if (books !== undefined) assert.equal((await t.call('PUT', `/api/shared/members/${acc.json.user.id}`, { cookie: t.c.owner, body: { books } })).status, 200);
  };
  t.as = (who) => ({ get: (p) => t.call('GET', p, { cookie: t.c[who] }), post: (p, body) => t.call('POST', p, { cookie: t.c[who], body }), put: (p, body) => t.call('PUT', p, { cookie: t.c[who], body }) });
  return t;
}

test('shared mode: the owner creates, renames and moves series; an editor, a viewer and an anonymous caller are refused and nothing changes', async () => {
  const t = await boot();
  await t.join('edith', { role: 'editor' });
  await t.join('vera', { role: 'viewer' });
  const owner = t.as('owner');
  assert.equal((await owner.post('/api/universes', { title: 'Second World' })).status, 201);
  assert.equal((await owner.post('/api/universes/second-world', { title: 'Renamed World' })).status, 200);
  assert.equal((await owner.post('/api/universes/second-world/series', { add: 'tidewater' })).status, 200);
  const before = await snap(t.root);
  for (const who of ['edith', 'vera']) {
    for (const [p, body] of [['/api/universes', { title: 'Nope' }], ['/api/universes/tide-world', { title: 'Nope' }], ['/api/universes/tide-world/series', { add: 'tidewater' }]]) {
      const r = await t.as(who).post(p, body);
      assert.equal(r.status, 403, `${who} ${p}: ${r.text}`);
    }
    assert.equal((await t.as(who).get('/api/universes')).status, 200, 'but they can read the list');
  }
  const anon = await t.call('POST', '/api/universes', { body: { title: 'Nope' } });
  assert.ok([401, 403].includes(anon.status), String(anon.status));
  assert.deepEqual(await snap(t.root), before);
});

test('shared mode: a limited member sees only the universes of series they have a book in, with only those series, in both lists', async () => {
  const t = await boot();
  await t.join('sophie', { role: 'editor', books: { [SO]: 'editor' } });
  await t.join('pilgrim', { role: 'editor', books: { [PR]: 'editor' } });
  await t.join('nobody', { role: 'viewer', books: {} });
  await t.join('allan', { role: 'editor' });
  const rows = (r) => r.json.map((u) => [u.slug, u.series]);
  assert.deepEqual(rows(await t.as('owner').get('/api/universes')), [['tide-world', ['tidewater', 'second-series']]]);
  assert.deepEqual(rows(await t.as('allan').get('/api/universes')), [['tide-world', ['tidewater', 'second-series']]]);
  assert.deepEqual(rows(await t.as('sophie').get('/api/universes')), [['tide-world', ['tidewater']]]);
  assert.deepEqual(rows(await t.as('pilgrim').get('/api/universes')), [['tide-world', ['second-series']]]);
  assert.deepEqual((await t.as('nobody').get('/api/universes')).json, []);
  const lib = (who) => t.as(who).get('/api/library');
  assert.deepEqual((await lib('sophie')).json.universes.map((u) => u.series), [['tidewater']]);
  assert.deepEqual((await lib('pilgrim')).json.universes.map((u) => u.series), [['second-series']]);
  assert.deepEqual((await lib('nobody')).json.universes, []);
  assert.equal((await lib('owner')).json.universes[0].series.length, 2);
  // the narrowed answer carries nothing of the hidden series
  assert.equal((await t.as('sophie').get('/api/universes')).text.includes('second-series'), false);
});

test('shared mode: a limited member cannot write universe entries (UNIVERSE_ACCESS), series entries stay SERIES_ACCESS, a member with every book can', async () => {
  const t = await boot();
  await t.join('sophie', { role: 'editor', books: { [SO]: 'editor' } });
  await t.join('allan', { role: 'editor' });
  const before = await snap(t.root);
  const so = t.as('sophie');
  const chart = (await t.as('owner').get(`/api/books/${SO}/entries/the-tide-chart`)).json;
  const checks = [
    () => so.post(`/api/books/${SO}/entries`, { type: 'location', name: 'New', where: 'universe' }),
    () => so.post(`/api/books/${SO}/entries/${chart.id}/fields`, { role: 'x' }),
    () => so.post(`/api/books/${SO}/entries/${chart.id}/slug`, { slug: 'other' }),
    () => so.post(`/api/books/${SO}/entries/${chart.id}/archive`, {}),
    () => so.put(`/api/books/${SO}/entries/${chart.id}/body`, { body: 'x', base_sha256: chart.sha256 }),
  ];
  for (const run of checks) {
    const r = await run();
    assert.equal(r.status, 403, r.text);
    assert.equal(r.json.code, 'UNIVERSE_ACCESS', r.text);
  }
  const series = await so.post(`/api/books/${SO}/entries/${ILSE}/fields`, { role: 'x' });
  assert.deepEqual([series.status, series.json.code], [403, 'SERIES_ACCESS']);
  const own = await so.post(`/api/books/${SO}/entries/${MAREN}/fields`, { role: 'Keeper' });
  assert.equal(own.status, 200, own.text, 'the book\'s own entry is theirs');
  // the usage answer for a universe entry is narrowed to the member's books
  const usage = (await so.get(`/api/books/${SO}/entries/${chart.id}/series-usage`)).json;
  assert.deepEqual(usage.books.map((b) => b.id), [SO]);
  assert.equal(usage.hidden, 2);
  assert.equal(usage.scope, 'universe');
  assert.equal((await readFileOf(t, 'tidewater/salt-orchard-2/codex/characters/maren-hollis.md')).includes('role: Keeper'), true);
  // a member with every book passes the guard
  const all = t.as('allan');
  const ok = await all.post(`/api/books/${SO}/entries/${chart.id}/fields`, { role: 'Navigation aid' });
  assert.equal(ok.status, 200, ok.text);
  const made = await all.post(`/api/books/${SO}/entries`, { type: 'location', name: 'Second Chart', where: 'universe' });
  assert.equal(made.status, 201, made.text);
  // the refusals above changed nothing but those two writes and the member's own entry
  const after = await snap(t.root);
  const changed = Object.keys(after).filter((k) => after[k] !== before[k]);
  assert.deepEqual(changed.filter((k) => !k.endsWith('/')).sort(), [
    '_universes/tide-world/codex/locations/second-chart.md',
    '_universes/tide-world/codex/locations/the-tide-chart.md',
    'tidewater/salt-orchard-2/codex/characters/maren-hollis.md',
  ]);
});

const readFileOf = (t, rel) => text(t.root, rel);
