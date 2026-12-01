// ADR 0016: library sync end to end. A personal-mode StoryForge (the client) and a shared-mode StoryForge (the host) run in this process and talk over real
// loopback HTTP: the client routes (/api/sync/*) drive @storyforge/sync, which calls the host routes (/api/sync/v1/*) with a device sync key.
process.env.STORYFORGE_SECRETS_BACKEND = 'file-key'; // keeps these tests off the OS key store; set before any server makes its key store
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import os from 'node:os';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { createAudit, openSettings, openSharedData } from '../../../packages/shared/src/index.mjs';
import { createServer } from '../src/server.mjs';
import { createSharedGate } from '../src/shared-gate.mjs';
import { close, copyFixture, listen } from './helpers.mjs';
import { BOOK, PW, boot as bootHost, call, closeAll as closeHosts, cookieOf } from './shared-helpers.mjs';

const PUSH_FILE = 'research/tidal-ranges.md';
const PULL_FILE = 'planning/plan.md';
const CONFLICT_FILE = 'codex/lore/saltmarks.md';
const SECOND_BOOK = 'book_01S5000000000000000000000B';
const THIRD_BOOK = 'book_01S5000000000000000000000C';
const GOOD = { 'content-type': 'application/json', 'x-storyforge': '1' };

const clients = [];
after(async () => {
  for (const c of clients.splice(0)) {
    await c.api('POST', '/api/sync/disconnect', {}).catch(() => {});
    await close(c.server);
    await c.repository.close?.();
  }
  await closeHosts();
});

/** A sync key made by `role` on the host, through the member route. */
async function makeKey(host, role) {
  const r = await host.call('POST', '/api/me/sync-keys', { cookie: host.c[role], body: { name: `${role} laptop` } });
  assert.equal(r.status, 201, r.text);
  return r.json.key;
}

/** Every syncable file of a book folder as { relative path -> text }. */
async function readTree(dir) {
  const out = {};
  async function walk(rel) {
    for (const e of await fs.readdir(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.name.startsWith('.') || r === 'provenance') continue;
      if (e.isDirectory()) await walk(r);
      else out[r] = await fs.readFile(path.join(dir, r), 'utf8');
    }
  }
  await walk('');
  return out;
}

/**
 * A shared-mode host over a LIBRARY folder (shared-helpers' boot() serves one book folder, which cannot list a book added next to it), with an owner only.
 * `root` is the folder of the fixture book inside the library.
 */
async function bootLibraryHost() {
  const bookDir = await copyFixture('valid/salt-orchard');
  const library = path.dirname(bookDir);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-shared-data-'));
  const data = await openSharedData(dir);
  const settings = await openSettings(dir);
  const audit = createAudit(dir);
  const gate = createSharedGate({ data, publicUrl: null, bindHost: '127.0.0.1', aiForMembers: () => settings.get().ai_for_members, audit: (e) => audit.append(e) });
  const repository = createFsRepository(library, { watch: false, pollMs: 0 });
  const server = createServer({ repository, shared: { gate, data, settings, audit: (e) => audit.append(e), publicUrl: null, dir } });
  clients.push({ api: async () => ({}), server, repository });
  const port = await listen(server);
  const t = { root: bookDir, library, dir, data, port, repository, c: {}, call: (m, p, o) => call(port, m, p, o) };
  const init = await data.initOwner('ilse', 'Ilse');
  const setup = await t.call('POST', '/api/auth/setup', { body: { token: init.token, password: PW } });
  assert.equal(setup.status, 200, setup.text);
  t.c.owner = cookieOf(setup, 'sf_session');
  return t;
}

/**
 * A host (shared mode, serving a copy of salt-orchard) and a personal-mode client (a library folder holding a copy of the same book), not yet connected.
 * `h(rel)` is a file of the host's book, `c(rel)` the same file in the client's.
 */
async function pair({ hostLibrary = false } = {}) {
  const host = hostLibrary ? await bootLibraryHost() : await bootHost();
  const bookDir = await copyFixture('valid/salt-orchard');
  const library = path.dirname(bookDir);
  const repository = createFsRepository(library, { watch: false, pollMs: 0 });
  const server = createServer({ repository });
  const port = await listen(server);
  const api = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: method === 'GET' ? {} : GOOD, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  clients.push({ api, server, repository });
  const t = {
    host,
    api,
    library,
    bookDir,
    h: (rel) => path.join(host.root, ...rel.split('/')),
    c: (rel) => path.join(bookDir, ...rel.split('/')),
    connect: async (role = 'editor') => {
      const key = await makeKey(host, role);
      const r = await api('PUT', '/api/sync/config', { url: `http://127.0.0.1:${host.port}`, key });
      assert.equal(r.status, 200, JSON.stringify(r.json));
      return key;
    },
    plan: async () => {
      const r = await api('POST', '/api/sync/plan', {});
      assert.equal(r.status, 200, JSON.stringify(r.json));
      return r.json;
    },
    entry: (plan, id = BOOK) => plan.books.find((b) => b.id === id),
    run: (planEntry, extra = {}) => api('POST', '/api/sync/run', { books: [{ id: planEntry.id, plan_id: planEntry.plan_id }], ...extra }),
  };
  /** connect and run the first sync (identical files, so it has nothing to do) so a base is saved */
  t.baseline = async (role = 'editor') => {
    const key = await t.connect(role);
    const p = t.entry(await t.plan());
    assert.deepEqual(p.items, []);
    const r = await t.run(p);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.ok, true);
    return key;
  };
  return t;
}

const actions = (entry) => Object.fromEntries(entry.items.map((i) => [i.path, i.action]));

describe('library sync between a personal-mode client and a shared-mode host', () => {
  test('first sync of identical books has nothing to do and saves a base: the next plan is still empty', async () => {
    const t = await pair();
    await t.connect();
    const first = t.entry(await t.plan());
    assert.equal(first.where, 'both');
    assert.equal(first.can_push, true);
    assert.deepEqual(first.items, []);
    const r = await t.run(first);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.ok, true);
    assert.deepEqual(r.json.results.map(({ pushed, pulled, conflicts_left }) => ({ pushed, pulled, conflicts_left })), [{ pushed: 0, pulled: 0, conflicts_left: 0 }]);
    const cfg = await t.api('GET', '/api/sync/config');
    assert.match(cfg.json.books[BOOK].last_sync, /^\d{4}-\d{2}-\d{2}T/);
    assert.deepEqual(t.entry(await t.plan()).items, []);
  });

  test('push: an edit on the client lands byte for byte on the host as a journaled, undoable sync batch', async () => {
    const t = await pair();
    await t.baseline();
    const hostBefore = await fs.readFile(t.h(PUSH_FILE));
    await fs.writeFile(t.c(PUSH_FILE), 'Tide tables, revised on the client.\n\nSecond paragraph.\n');
    const p = t.entry(await t.plan());
    assert.deepEqual(actions(p), { [PUSH_FILE]: 'push' });
    assert.equal(p.counts.push, 1);
    assert.equal(p.counts.pull, 0);
    const r = await t.run(p);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.ok, true);
    assert.equal(r.json.results[0].pushed, 1);
    assert.deepEqual(await fs.readFile(t.h(PUSH_FILE)), await fs.readFile(t.c(PUSH_FILE)));
    assert.deepEqual(t.entry(await t.plan()).items, []);

    const feed = await t.host.call('GET', `/api/books/${BOOK}/ai-activity`, { cookie: t.host.c.owner });
    assert.equal(feed.status, 200, feed.text);
    const item = feed.json.activity.find((i) => i.actor?.kind === 'sync' && i.files.includes(PUSH_FILE));
    assert.ok(item, feed.text);
    assert.equal(item.undoable, true);
    const undo = await t.host.call('POST', `/api/books/${BOOK}/ops/${item.opId}/restore`, { cookie: t.host.c.owner, body: {} });
    assert.equal(undo.status, 200, undo.text);
    assert.deepEqual(await fs.readFile(t.h(PUSH_FILE)), hostBefore, 'Undo on the host puts the file back');
  });

  test('pull: an edit on the host lands byte for byte on the client', async () => {
    const t = await pair();
    await t.baseline();
    await fs.writeFile(t.h(PULL_FILE), 'Plan, revised on the host.\n');
    const p = t.entry(await t.plan());
    assert.deepEqual(actions(p), { [PULL_FILE]: 'pull' });
    const r = await t.run(p);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.ok, true);
    assert.equal(r.json.results[0].pulled, 1);
    assert.deepEqual(await fs.readFile(t.c(PULL_FILE)), await fs.readFile(t.h(PULL_FILE)));
    assert.equal(await fs.readFile(t.c(PULL_FILE), 'utf8'), 'Plan, revised on the host.\n');
    assert.deepEqual(t.entry(await t.plan()).items, []);
  });

  test('conflict: unresolved changes nothing and reports it; the compare route shows both; "server" and "mine" resolve it', async () => {
    const t = await pair();
    await t.baseline();
    await fs.writeFile(t.c(CONFLICT_FILE), 'client version one\n');
    await fs.writeFile(t.h(CONFLICT_FILE), 'host version one\n');
    let p = t.entry(await t.plan());
    assert.deepEqual(actions(p), { [CONFLICT_FILE]: 'conflict' });
    assert.equal(p.counts.conflict, 1);

    const r = await t.run(p);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.results[0].conflicts_left, 1);
    assert.equal(r.json.results[0].pushed, 0);
    assert.equal(r.json.results[0].pulled, 0);
    assert.equal(await fs.readFile(t.c(CONFLICT_FILE), 'utf8'), 'client version one\n');
    assert.equal(await fs.readFile(t.h(CONFLICT_FILE), 'utf8'), 'host version one\n');

    const cmp = await t.api('GET', `/api/sync/conflict?book=${BOOK}&path=${encodeURIComponent(CONFLICT_FILE)}`);
    assert.equal(cmp.status, 200);
    assert.deepEqual(cmp.json, { path: CONFLICT_FILE, text: true, mine: 'client version one\n', server: 'host version one\n' });

    p = t.entry(await t.plan());
    const server = await t.run(p, { resolutions: { [BOOK]: { [CONFLICT_FILE]: 'server' } } });
    assert.equal(server.status, 200, JSON.stringify(server.json));
    assert.equal(server.json.results[0].conflicts_left, 0);
    assert.equal(await fs.readFile(t.c(CONFLICT_FILE), 'utf8'), 'host version one\n');
    assert.deepEqual(await fs.readFile(t.c(CONFLICT_FILE)), await fs.readFile(t.h(CONFLICT_FILE)));
    assert.deepEqual(t.entry(await t.plan()).items, []);

    // again, resolved the other way
    await fs.writeFile(t.c(CONFLICT_FILE), 'client version two\n');
    await fs.writeFile(t.h(CONFLICT_FILE), 'host version two\n');
    p = t.entry(await t.plan());
    assert.deepEqual(actions(p), { [CONFLICT_FILE]: 'conflict' });
    const mine = await t.run(p, { resolutions: { [BOOK]: { [CONFLICT_FILE]: 'mine' } } });
    assert.equal(mine.status, 200, JSON.stringify(mine.json));
    assert.equal(mine.json.results[0].conflicts_left, 0);
    assert.equal(mine.json.results[0].pushed, 1);
    assert.equal(await fs.readFile(t.h(CONFLICT_FILE), 'utf8'), 'client version two\n');
    assert.deepEqual(await fs.readFile(t.h(CONFLICT_FILE)), await fs.readFile(t.c(CONFLICT_FILE)));
    assert.deepEqual(t.entry(await t.plan()).items, []);
  });

  test('delete: removing a file on the client removes it on the host', async () => {
    const t = await pair();
    await t.baseline();
    await fs.rm(t.c(PUSH_FILE));
    const p = t.entry(await t.plan());
    assert.deepEqual(actions(p), { [PUSH_FILE]: 'delete-remote' });
    const r = await t.run(p);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.ok, true);
    await assert.rejects(fs.readFile(t.h(PUSH_FILE)), { code: 'ENOENT' });
    assert.deepEqual(t.entry(await t.plan()).items, []);
  });

  test('delete: removing a file on the host removes it on the client', async () => {
    const t = await pair();
    await t.baseline();
    await fs.rm(t.h(PULL_FILE));
    const p = t.entry(await t.plan());
    assert.deepEqual(actions(p), { [PULL_FILE]: 'delete-local' });
    const r = await t.run(p);
    assert.equal(r.json.ok, true, JSON.stringify(r.json));
    await assert.rejects(fs.readFile(t.c(PULL_FILE)), { code: 'ENOENT' });
  });

  test('new books both ways: pull_new brings a host-only book down, push_new sends a client-only book up (owner key)', async () => {
    const t = await pair({ hostLibrary: true });
    const ownerKey = await t.baseline('owner'); // the owner may upload a book the host does not have
    const bearer = (method, p, body) => call(t.host.port, method, p, { guard: false, origin: null, body, headers: { authorization: `Bearer ${ownerKey}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) } });
    const retitle = (files, id, slug, title) => ({ ...files, 'book.md': files['book.md'].replace(BOOK, id).replace(/^slug: .*$/m, `slug: ${slug}`).replace(/^title: .*$/m, `title: ${title}`) });
    const original = await readTree(t.bookDir);

    // host-only: the owner uploads a third book straight to the host
    const third = retitle(original, THIRD_BOOK, 'third-orchard', 'The Third Orchard');
    const made = await bearer('POST', '/api/sync/v1/books', { folder: 'third-orchard', files: Object.entries(third).map(([p, s]) => ({ path: p, bytes_b64: Buffer.from(s).toString('base64') })) });
    assert.equal(made.status, 201, made.text);
    let plan = await t.plan();
    assert.equal(t.entry(plan, THIRD_BOOK).where, 'server-only');
    const pulled = await t.api('POST', '/api/sync/run', { books: [], pull_new: [THIRD_BOOK] });
    assert.equal(pulled.status, 200, JSON.stringify(pulled.json));
    assert.equal(pulled.json.results[0].ok, true, JSON.stringify(pulled.json));
    assert.equal(pulled.json.results[0].created, 'local');
    assert.equal(await fs.readFile(path.join(t.library, 'third-orchard', 'book.md'), 'utf8'), third['book.md']);
    plan = await t.plan();
    assert.equal(t.entry(plan, THIRD_BOOK).where, 'both');
    assert.deepEqual(t.entry(plan, THIRD_BOOK).items, []);

    // client-only: a second book made in the client's library
    const second = retitle(original, SECOND_BOOK, 'second-orchard', 'The Second Orchard');
    for (const [rel, text] of Object.entries(second)) {
      const dest = path.join(t.library, 'second-orchard', ...rel.split('/'));
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, text);
    }
    plan = await t.plan();
    assert.equal(t.entry(plan, SECOND_BOOK).where, 'local-only');
    assert.equal(t.entry(plan, SECOND_BOOK).can_upload, true);
    const pushed = await t.api('POST', '/api/sync/run', { books: [], push_new: [SECOND_BOOK] });
    assert.equal(pushed.status, 200, JSON.stringify(pushed.json));
    assert.equal(pushed.json.results[0].ok, true, JSON.stringify(pushed.json));
    assert.equal(pushed.json.results[0].created, 'server');
    const hostBooks = await bearer('GET', '/api/sync/v1/books');
    assert.ok(hostBooks.json.books.some((b) => b.id === SECOND_BOOK && b.title === 'The Second Orchard'), hostBooks.text);
    const onHost = await bearer('GET', `/api/sync/v1/books/${SECOND_BOOK}/manifest`);
    assert.equal(onHost.status, 200, onHost.text);
    assert.equal(onHost.json.files.length, Object.keys(second).length);
    plan = await t.plan();
    assert.equal(t.entry(plan, SECOND_BOOK).where, 'both');
    assert.deepEqual(t.entry(plan, SECOND_BOOK).items, []);
  });

  test('a viewer key: a local edit is blocked, a host edit still pulls, and the host is unchanged', async () => {
    const t = await pair();
    await t.baseline('viewer');
    const hostPush = await fs.readFile(t.h(PUSH_FILE));
    await fs.writeFile(t.c(PUSH_FILE), 'a viewer cannot push this\n');
    await fs.writeFile(t.h(PULL_FILE), 'host edit a viewer can pull\n');
    const p = t.entry(await t.plan());
    assert.equal(p.role, 'viewer');
    assert.equal(p.can_push, false);
    assert.deepEqual(actions(p), { [PUSH_FILE]: 'blocked', [PULL_FILE]: 'pull' });
    assert.equal(p.counts.blocked, 1);
    const r = await t.run(p);
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(r.json.results[0].pushed, 0);
    assert.equal(r.json.results[0].pulled, 1);
    assert.deepEqual(await fs.readFile(t.h(PUSH_FILE)), hostPush, 'the host did not change');
    assert.equal(await fs.readFile(t.c(PUSH_FILE), 'utf8'), 'a viewer cannot push this\n', 'the local edit is kept');
    assert.equal(await fs.readFile(t.c(PULL_FILE), 'utf8'), 'host edit a viewer can pull\n');
  });

  test('a stale preview: the host changed after the plan, so run answers 409 PLAN_CHANGED and writes nothing', async () => {
    const t = await pair();
    await t.baseline();
    await fs.writeFile(t.c(PUSH_FILE), 'client edit\n');
    const p = t.entry(await t.plan());
    await fs.writeFile(t.h(PULL_FILE), 'host edit after the preview\n');
    const hostPushBefore = await fs.readFile(t.h(PUSH_FILE));
    const planBefore = await fs.readFile(t.c(PULL_FILE));
    const r = await t.run(p);
    assert.equal(r.status, 409, JSON.stringify(r.json));
    assert.equal(r.json.code, 'PLAN_CHANGED');
    assert.deepEqual(await fs.readFile(t.h(PUSH_FILE)), hostPushBefore, 'nothing was pushed');
    assert.deepEqual(await fs.readFile(t.c(PULL_FILE)), planBefore, 'nothing was pulled');
    assert.equal(await fs.readFile(t.c(PUSH_FILE), 'utf8'), 'client edit\n');
    // a fresh preview works
    const again = await t.run(t.entry(await t.plan()));
    assert.equal(again.json.ok, true, JSON.stringify(again.json));
    assert.equal(await fs.readFile(t.c(PULL_FILE), 'utf8'), 'host edit after the preview\n');
    assert.equal(await fs.readFile(t.h(PUSH_FILE), 'utf8'), 'client edit\n');
  });
});
