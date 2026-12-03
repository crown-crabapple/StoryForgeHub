// ADR 0016: the client side of library sync (apps/server/src/sync-local-routes.mjs) against an in-memory host, with the local server in-process in personal mode.
process.env.STORYFORGE_SECRETS_BACKEND = 'file-key'; // keeps these tests off the OS key store; set before any server makes its key store
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { readUserConfig } from '@storyforge/store';
import { createServer } from '../src/server.mjs';
import { handleSyncLocalRead, handleSyncLocalWrite } from '../src/sync-local-routes.mjs';
import { close, copyFixture, listen } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const OTHER = 'book_01S5000000000000000000000B';
const KEY = 'sfs_testkey_0123456789';
const GOOD = { 'content-type': 'application/json', 'x-storyforge': '1' };
const sha = (data) => createHash('sha256').update(data).digest('hex');

const PUSH_FILE = 'research/tidal-ranges.md';
const PULL_FILE = 'planning/plan.md';
const CONFLICT_FILE = 'codex/lore/saltmarks.md';
const CONFLICT_FILE_2 = 'codex/objects/ferry-bell.md';

// ---------------------------------------------------------------- a small multi-book host

/** @param {{ books?: Record<string, { role: string, slug: string, title: string, files: Map<string, Buffer> }>, canCreate?: boolean }} options */
async function startHost({ books = {}, canCreate = true, takenFolders = [], invalid = false } = {}) {
  const state = { requests: [], applies: [], created: [] };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    state.requests.push(`${req.method} ${url.pathname}`);
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { code: 'TOKEN' });
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : null;
    if (url.pathname === '/api/sync/v1/me') return send(200, { user: { id: 'u1', username: 'ada', display_name: 'Ada' }, key: { id: 'k1', name: 'My laptop' }, server: { version: '0' } });
    if (req.method === 'GET' && url.pathname === '/api/sync/v1/books') return send(200, { books: Object.entries(books).map(([id, b]) => ({ id, slug: b.slug, title: b.title, role: b.role })) });
    if (req.method === 'POST' && url.pathname === '/api/sync/v1/books') {
      if (!canCreate) return send(403, { code: 'ROLE' });
      if (invalid) return send(400, { error: 'bad_request', code: 'TEMPLATE_INVALID', message: 'the book could not be created', diagnostics: [{ code: 'E101', severity: 'error', file: 'book.md', message: 'status is not allowed' }] });
      if (takenFolders.includes(body.folder)) return send(409, { error: 'conflict', code: 'FOLDER_EXISTS', message: 'that folder is taken' });
      state.created.push(body);
      return send(201, { ok: true, book: { id: 'x', slug: body.folder, title: body.folder } });
    }
    const m = url.pathname.match(/^\/api\/sync\/v1\/books\/([^/]+)\/(manifest|file|apply)$/);
    const book = m && books[decodeURIComponent(m[1])];
    if (!book) return send(404, { code: 'NOT_FOUND' });
    if (m[2] === 'manifest') {
      const files = [...book.files.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([p, b]) => ({ path: p, sha256: sha(b), size: b.length }));
      return send(200, { book: { id: decodeURIComponent(m[1]), slug: book.slug, title: book.title }, role: book.role, files });
    }
    if (m[2] === 'file') {
      const b = book.files.get(url.searchParams.get('path'));
      if (!b) return send(404, { code: 'NOT_FOUND' });
      return send(200, { path: url.searchParams.get('path'), sha256: sha(b), bytes_b64: b.toString('base64') });
    }
    if (book.role !== 'owner' && book.role !== 'editor') return send(403, { code: 'ROLE' });
    state.applies.push(body);
    for (const f of body.files) {
      const cur = book.files.has(f.path) ? sha(book.files.get(f.path)) : null;
      if (cur !== f.base_sha256) return send(409, { code: 'CONFLICT', path: f.path, current_sha256: cur });
    }
    for (const f of body.files) {
      if (f.bytes_b64 === null) book.files.delete(f.path);
      else book.files.set(f.path, Buffer.from(f.bytes_b64, 'base64'));
    }
    return send(200, { ok: true, op_id: 'op', files: body.files.map((f) => ({ path: f.path, sha256: f.bytes_b64 === null ? null : sha(Buffer.from(f.bytes_b64, 'base64')) })) });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, books, state, close: () => close(server) };
}

/** Every file of a local book as a Map, read straight from disk. */
async function readTree(dir) {
  const out = new Map();
  async function walk(rel) {
    for (const e of await fs.readdir(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.name.startsWith('.') || r === 'provenance') continue;
      if (e.isDirectory()) await walk(r);
      else out.set(r, await fs.readFile(path.join(dir, r)));
    }
  }
  await walk('');
  return out;
}

// ---------------------------------------------------------------- the app under test

const cleanups = [];
afterEach(async () => {
  while (cleanups.length > 0) await cleanups.pop()();
});

/** A personal-mode server over a fresh library (one book, in a folder) and a host with the same book. */
async function boot({ role = 'owner', hostBooks = true, canCreate = true, takenFolders = [], invalid = false } = {}) {
  const bookDir = await copyFixture('valid/salt-orchard');
  const library = path.dirname(bookDir);
  const repository = createFsRepository(library, { watch: false, pollMs: 0 });
  const server = createServer({ repository });
  const port = await listen(server);
  const hostFiles = await readTree(bookDir);
  const host = await startHost({ books: hostBooks ? { [BOOK]: { role, slug: 'salt-orchard', title: 'The Salt Orchard', files: hostFiles } } : {}, canCreate, takenFolders, invalid });
  const api = async (method, url, body) => {
    const res = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers: method === 'GET' ? {} : GOOD, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, json: await res.json() };
  };
  cleanups.push(async () => {
    await api('POST', '/api/sync/disconnect', {}).catch(() => {});
    await close(server);
    await host.close();
    await repository.close?.();
  });
  const connect = () => api('PUT', '/api/sync/config', { url: host.url, key: KEY });
  const plan = (books) => api('POST', '/api/sync/plan', books === undefined ? {} : { books });
  const bookEntry = (r, id = BOOK) => r.json.books.find((b) => b.id === id);
  /** connect and run an empty sync so the base holds every agreed file */
  const baseline = async () => {
    assert.equal((await connect()).status, 200);
    const p = bookEntry(await plan());
    assert.equal(p.items.length, 0);
    const r = await api('POST', '/api/sync/run', { books: [{ id: BOOK, plan_id: p.plan_id }] });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    return p;
  };
  const local = (rel) => path.join(bookDir, ...rel.split('/'));
  const run = async (extra = {}) => {
    const p = await plan();
    assert.equal(p.status, 200, JSON.stringify(p.json));
    return api('POST', '/api/sync/run', { books: [{ id: BOOK, plan_id: bookEntry(p).plan_id }], ...extra });
  };
  return { api, host, library, bookDir, local, connect, plan, bookEntry, baseline, run, repository };
}

const edit = (file, text) => fs.writeFile(file, text);

// ---------------------------------------------------------------- tests

test('GET /api/sync/config with nothing set sends no request and says not connected', async () => {
  const t = await boot();
  const calls = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = (...args) => {
    calls.push(String(args[0]));
    return realFetch(...args);
  };
  cleanups.push(async () => {
    globalThis.fetch = realFetch;
  });
  const r = await t.api('GET', '/api/sync/config');
  globalThis.fetch = realFetch;
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { connected: false, url: null, user: null, key_name: null, books: {} });
  assert.equal(calls.filter((u) => u.startsWith(t.host.url)).length, 0);
  assert.equal(t.host.state.requests.length, 0);
  const plan = await t.plan();
  assert.equal(plan.status, 409);
  assert.equal(plan.json.code, 'NOT_CONNECTED');
  assert.equal(t.host.state.requests.length, 0);
});

test('connect refuses a bad address, a bad key, a refused key and an unreachable host', async () => {
  const t = await boot();
  const put = (body) => t.api('PUT', '/api/sync/config', body);
  let r = await put({ url: 'not a url', key: KEY });
  assert.equal(r.status, 400);
  assert.equal(r.json.code, 'BAD_URL');
  r = await put({ url: 'http://example.com', key: KEY });
  assert.equal(r.status, 400);
  assert.equal(r.json.code, 'BAD_URL');
  r = await put({ url: t.host.url, key: 'nope' });
  assert.equal(r.status, 400);
  assert.equal(r.json.code, 'BAD_KEY');
  r = await put({ url: t.host.url, key: 'sfs_wrong_key' });
  assert.equal(r.status, 401);
  assert.equal(r.json.code, 'TOKEN');
  assert.equal(r.json.message, 'the server refused this key');
  const gone = await startHost();
  const goneUrl = gone.url;
  await gone.close();
  r = await put({ url: goneUrl, key: KEY });
  assert.equal(r.status, 502);
  assert.equal(r.json.code, 'UNREACHABLE');
  assert.equal((await t.api('GET', '/api/sync/config')).json.connected, false);
});

test('connect stores the key in the key store and never in sync.json; disconnect clears it', async () => {
  const t = await boot();
  const r = await t.connect();
  assert.equal(r.status, 200);
  assert.deepEqual(r.json, { ok: true, url: t.host.url, user: { username: 'ada', display_name: 'Ada' }, key_name: 'My laptop' });
  const cfg = await t.api('GET', '/api/sync/config');
  assert.deepEqual(cfg.json, { connected: true, url: t.host.url, user: { username: 'ada', display_name: 'Ada' }, key_name: 'My laptop', books: {} });
  const stored = await readUserConfig('sync.json');
  assert.equal(stored.version, 1);
  assert.equal(stored.user.id, 'u1');
  assert.equal(JSON.stringify(stored).includes(KEY), false);
  assert.equal(JSON.stringify(cfg.json).includes(KEY), false);
  // the plan works, so the key was kept somewhere the routes can read
  assert.equal((await t.plan()).status, 200);
  const d = await t.api('POST', '/api/sync/disconnect', {});
  assert.deepEqual(d.json, { ok: true });
  assert.equal((await t.api('GET', '/api/sync/config')).json.connected, false);
  const before = t.host.state.requests.length;
  assert.equal((await t.plan()).status, 409);
  assert.equal(t.host.state.requests.length, before, 'no request once disconnected');
});

test('plan shows push, pull and conflict', async () => {
  const t = await boot();
  await t.baseline();
  await edit(t.local(PUSH_FILE), 'edited here\n');
  t.host.books[BOOK].files.set(PULL_FILE, Buffer.from('edited there\n'));
  await edit(t.local(CONFLICT_FILE), 'mine\n');
  t.host.books[BOOK].files.set(CONFLICT_FILE, Buffer.from('theirs\n'));
  const r = await t.plan();
  assert.equal(r.status, 200);
  assert.equal(r.json.server.url, t.host.url);
  const b = t.bookEntry(r);
  assert.equal(b.where, 'both');
  assert.equal(b.role, 'owner');
  assert.equal(b.can_push, true);
  assert.match(b.plan_id, /^[0-9a-f]{64}$/);
  const byPath = Object.fromEntries(b.items.map((i) => [i.path, i]));
  assert.equal(byPath[PUSH_FILE].action, 'push');
  assert.equal(byPath[PULL_FILE].action, 'pull');
  assert.equal(byPath[CONFLICT_FILE].action, 'conflict');
  assert.equal(byPath[CONFLICT_FILE].conflict, 'both-changed');
  assert.equal(b.counts.push, 1);
  assert.equal(b.counts.pull, 1);
  assert.equal(b.counts.conflict, 1);
});

test('run with a stale plan_id answers 409 PLAN_CHANGED and writes nothing', async () => {
  const t = await boot();
  await t.baseline();
  await edit(t.local(PUSH_FILE), 'edited here\n');
  const p = t.bookEntry(await t.plan());
  await edit(t.local(PUSH_FILE), 'edited again\n');
  const r = await t.api('POST', '/api/sync/run', { books: [{ id: BOOK, plan_id: p.plan_id }] });
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'PLAN_CHANGED');
  assert.equal(r.json.message, 'something changed since the preview; check again');
  assert.equal(t.host.state.applies.length, 0);
  const bad = await t.api('POST', '/api/sync/run', { books: [{ id: BOOK, plan_id: 'a'.repeat(64) }] });
  assert.equal(bad.status, 409);
});

test('run applies a push and a pull, saves the base, and the next plan is empty', async () => {
  const t = await boot();
  await t.baseline();
  await edit(t.local(PUSH_FILE), 'edited here\n');
  t.host.books[BOOK].files.set(PULL_FILE, Buffer.from('edited there\n'));
  t.host.books[BOOK].files.set('research/new-from-server.md', Buffer.from('new\n'));
  const r = await t.run();
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.ok, true);
  assert.deepEqual(r.json.results.map(({ id, ok, pushed, pulled, conflicts_left }) => ({ id, ok, pushed, pulled, conflicts_left })), [{ id: BOOK, ok: true, pushed: 1, pulled: 2, conflicts_left: 0 }]);
  assert.equal(t.host.books[BOOK].files.get(PUSH_FILE).toString(), 'edited here\n');
  assert.equal(await fs.readFile(t.local(PULL_FILE), 'utf8'), 'edited there\n');
  assert.equal(await fs.readFile(t.local('research/new-from-server.md'), 'utf8'), 'new\n');
  const again = t.bookEntry(await t.plan());
  assert.equal(again.items.length, 0, JSON.stringify(again.items));
  const cfg = await t.api('GET', '/api/sync/config');
  assert.match(cfg.json.books[BOOK].last_sync, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal('base' in cfg.json.books[BOOK], false);
});

test('conflicts: mine pushes, server pulls, unresolved stays; the compare route shows both versions', async () => {
  const t = await boot();
  await t.baseline();
  await edit(t.local(CONFLICT_FILE), 'mine one\n');
  t.host.books[BOOK].files.set(CONFLICT_FILE, Buffer.from('theirs one\n'));
  await edit(t.local(CONFLICT_FILE_2), 'mine two\n');
  t.host.books[BOOK].files.set(CONFLICT_FILE_2, Buffer.from('theirs two\n'));
  await edit(t.local('research/sources/admiralty-tables.md'), 'mine three\n');
  t.host.books[BOOK].files.set('research/sources/admiralty-tables.md', Buffer.from('theirs three\n'));

  const cmp = await t.api('GET', `/api/sync/conflict?book=${BOOK}&path=${encodeURIComponent(CONFLICT_FILE)}`);
  assert.equal(cmp.status, 200);
  assert.deepEqual(cmp.json, { path: CONFLICT_FILE, text: true, mine: 'mine one\n', server: 'theirs one\n' });
  assert.equal((await t.api('GET', `/api/sync/conflict?book=${BOOK}&path=..%2Fx`)).status, 400);

  const r = await t.run({ resolutions: { [BOOK]: { [CONFLICT_FILE]: 'mine', [CONFLICT_FILE_2]: 'server' } } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.results[0].ok, true);
  assert.equal(r.json.results[0].pushed, 1);
  assert.equal(r.json.results[0].pulled, 1);
  assert.equal(r.json.results[0].conflicts_left, 1);
  assert.equal(t.host.books[BOOK].files.get(CONFLICT_FILE).toString(), 'mine one\n');
  assert.equal(await fs.readFile(t.local(CONFLICT_FILE_2), 'utf8'), 'theirs two\n');
  assert.equal(await fs.readFile(t.local('research/sources/admiralty-tables.md'), 'utf8'), 'mine three\n');
  const after = t.bookEntry(await t.plan());
  assert.deepEqual(after.items.map((i) => [i.path, i.action]), [['research/sources/admiralty-tables.md', 'conflict']]);
});

test('a reader (no push) has pushes blocked, and "mine" on a conflict is not applied', async () => {
  const t = await boot({ role: 'viewer' });
  await t.baseline();
  await edit(t.local(PUSH_FILE), 'edited here\n');
  await edit(t.local(CONFLICT_FILE), 'mine\n');
  t.host.books[BOOK].files.set(CONFLICT_FILE, Buffer.from('theirs\n'));
  t.host.books[BOOK].files.set(PULL_FILE, Buffer.from('edited there\n'));
  const p = t.bookEntry(await t.plan());
  assert.equal(p.can_push, false);
  const byPath = Object.fromEntries(p.items.map((i) => [i.path, i]));
  assert.equal(byPath[PUSH_FILE].action, 'blocked');
  assert.equal(byPath[PUSH_FILE].wanted, 'push');
  const r = await t.run({ resolutions: { [BOOK]: { [CONFLICT_FILE]: 'mine' } } });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.results[0].ok, true);
  assert.equal(r.json.results[0].pushed, 0);
  assert.equal(r.json.results[0].pulled, 1);
  assert.equal(r.json.results[0].conflicts_left, 1);
  assert.equal(t.host.state.applies.length, 0);
  assert.equal(await fs.readFile(t.local(CONFLICT_FILE), 'utf8'), 'mine\n');
  assert.equal(await fs.readFile(t.local(PULL_FILE), 'utf8'), 'edited there\n');
});

test('pull_new creates a local book from a host-only book, in a free folder, with its base saved', async () => {
  const t = await boot();
  const files = await readTree(t.bookDir);
  const book = Buffer.from(files.get('book.md').toString('utf8').replace(BOOK, OTHER).replace('slug: salt-orchard', 'slug: second-orchard').replace('title: The Salt Orchard', 'title: The Second Orchard'));
  files.set('book.md', book);
  t.host.books[OTHER] = { role: 'owner', slug: 'salt-orchard', title: 'The Second Orchard', files };
  assert.equal((await t.connect()).status, 200);
  const p = await t.plan();
  const entry = t.bookEntry(p, OTHER);
  assert.equal(entry.where, 'server-only');
  assert.equal(entry.can_pull_new, true);
  assert.equal(entry.plan_id, null);
  assert.deepEqual(p.json.books.map((b) => b.title), ['The Salt Orchard', 'The Second Orchard']);
  const r = await t.api('POST', '/api/sync/run', { books: [], pull_new: [OTHER] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.deepEqual(r.json.results[0], { id: OTHER, title: 'The Second Orchard', ok: true, path: 'salt-orchard-2', pushed: 0, pulled: files.size, conflicts_left: 0, created: 'local' });
  assert.equal(await fs.readFile(path.join(t.library, 'salt-orchard-2', 'book.md'), 'utf8'), book.toString());
  const after = await t.plan();
  assert.equal(t.bookEntry(after, OTHER).where, 'both');
  assert.equal(t.bookEntry(after, OTHER).items.length, 0);
  // asking again is refused: the book is here now
  const again = await t.api('POST', '/api/sync/run', { books: [], pull_new: [OTHER] });
  assert.equal(again.json.results[0].ok, false);
});

test('push_new uploads a local-only book; a host that refuses the role is reported per book', async () => {
  const t = await boot({ hostBooks: false });
  assert.equal((await t.connect()).status, 200);
  const entry = t.bookEntry(await t.plan());
  assert.equal(entry.where, 'local-only');
  assert.equal(entry.can_upload, true);
  assert.ok(entry.counts.push > 10);
  const r = await t.api('POST', '/api/sync/run', { books: [], push_new: [BOOK] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.results[0].ok, true);
  assert.equal(r.json.results[0].created, 'server');
  assert.equal(r.json.results[0].pushed, entry.counts.push);
  assert.equal(t.host.state.created.length, 1);
  assert.equal(t.host.state.created[0].folder, 'salt-orchard');
  assert.ok(t.host.state.created[0].files.some((f) => f.path === 'book.md'));

  const t2 = await boot({ hostBooks: false, canCreate: false });
  assert.equal((await t2.connect()).status, 200);
  const r2 = await t2.api('POST', '/api/sync/run', { books: [], push_new: [BOOK] });
  assert.equal(r2.json.ok, false);
  assert.equal(r2.json.results[0].code, 'ROLE');
});

test('push_new picks a free folder when the host has another book in the same folder', async () => {
  const t = await boot({ hostBooks: false, takenFolders: ['salt-orchard', 'salt-orchard-2'] });
  assert.equal((await t.connect()).status, 200);
  const r = await t.api('POST', '/api/sync/run', { books: [], push_new: [BOOK] });
  assert.equal(r.status, 200, JSON.stringify(r.json));
  assert.equal(r.json.results[0].ok, true);
  assert.equal(r.json.results[0].created, 'server');
  assert.equal(t.host.state.created.length, 1);
  assert.equal(t.host.state.created[0].folder, 'salt-orchard-3');

  const taken = Array.from({ length: 20 }, (_, i) => (i === 0 ? 'salt-orchard' : `salt-orchard-${i + 1}`));
  const t2 = await boot({ hostBooks: false, takenFolders: taken });
  assert.equal((await t2.connect()).status, 200);
  const r2 = await t2.api('POST', '/api/sync/run', { books: [], push_new: [BOOK] });
  assert.equal(r2.status, 200);
  assert.equal(r2.json.ok, false);
  assert.equal(r2.json.results[0].code, 'FOLDER_EXISTS');
  assert.equal(t2.host.state.created.length, 0);
});

test('push_new reports the host validation finding when it refuses the book', async () => {
  const t = await boot({ hostBooks: false, invalid: true });
  assert.equal((await t.connect()).status, 200);
  const r = await t.api('POST', '/api/sync/run', { books: [], push_new: [BOOK] });
  assert.equal(r.status, 200);
  assert.equal(r.json.results[0].ok, false);
  assert.equal(r.json.results[0].code, 'TEMPLATE_INVALID');
  assert.equal(r.json.results[0].message, 'E101 book.md: status is not allowed');
});

test('shared mode answers 404 on every client route and sends nothing', async () => {
  const t = await boot();
  const state = { sync: { shared: true, keystore: null } };
  const refused = { status: 404, body: { error: 'not_found', message: 'sync is a personal-mode feature' } };
  assert.deepEqual(await handleSyncLocalRead(t.repository, state, 'config', new URLSearchParams()), refused);
  assert.deepEqual(await handleSyncLocalRead(t.repository, state, 'conflict', new URLSearchParams()), refused);
  for (const route of ['sync-connect', 'sync-disconnect', 'sync-plan', 'sync-run']) {
    assert.deepEqual(await handleSyncLocalWrite(t.repository, { route }, { url: t.host.url, key: KEY }, state), refused);
  }
  assert.equal(t.host.state.requests.length, 0);
});
