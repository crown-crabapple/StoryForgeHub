// POST /api/books/:b/detach-from-series (V3-P6 contract section 5; policy admin) on a copy of the tidewater fixture: series tidewater with books
// salt-orchard-2 and low-tide, a standalone pilgrims-road. Preview (dryRun), run, and the refusal statuses; a shared-mode editor is refused with 403.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { createAudit, openSettings, openSharedData } from '../../../packages/shared/src/index.mjs';
import { createServer } from '../src/server.mjs';
import { createSharedGate } from '../src/shared-gate.mjs';
import { call, closeAll as closeHelperServers, cookieOf, PW } from './shared-helpers.mjs';
import { close, copyFixture, listen, snapshot } from './helpers.mjs';

const SO = 'book_01W10000000000000000000006';
const PR = 'book_01W1000000000000000000000E';
const GOOD = { 'content-type': 'application/json', 'x-storyforge': '1' };
const url = (b) => `/api/books/${b}/detach-from-series`;

const servers = [];
const repos = [];
after(async () => {
  for (const s of servers.splice(0)) await close(s);
  for (const r of repos.splice(0)) await r.close();
  await closeHelperServers();
});

async function fresh() {
  const root = await copyFixture('valid/tidewater');
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repository);
  const server = createServer({ repository });
  servers.push(server);
  const port = await listen(server);
  return { root, port, repository };
}

function post(port, pathname, body) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: pathname, headers: { Host: `127.0.0.1:${port}`, ...GOOD, 'content-length': Buffer.byteLength(payload) } }, (res) => {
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
const snap = (root) => snapshot(root, { skipStoryforge: true });
const exists = (p) => fs.access(p).then(() => true, () => false);

test('preview (dryRun): 200 with used, unresolved, conflicts and folder; nothing on disk changes', async () => {
  const { root, port } = await fresh();
  const before = await snap(root);
  const r = await post(port, url(SO), { expectSeries: 'tidewater', dryRun: true });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.dryRun, true);
  assert.equal(r.json.folder, 'salt-orchard-2');
  assert.equal(r.json.series.slug, 'tidewater');
  assert.deepEqual(r.json.used.map((u) => u.slug), ['ilse-hollis', 'port-aldine']);
  assert.deepEqual(r.json.unresolved, []);
  assert.deepEqual(r.json.conflicts, []);
  assert.deepEqual(await snap(root), before);
});

test('preview with copyShared:false lists the linked entries as unresolved', async () => {
  const { port } = await fresh();
  const r = await post(port, url(SO), { expectSeries: 'tidewater', dryRun: true, copyShared: false });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.unresolved.map((u) => u.slug).sort(), ['ilse-hollis', 'port-aldine']);
});

test('run: 200 with the repository result; the book is at the library root without series_number and the copies exist', async () => {
  const { root, port } = await fresh();
  const r = await post(port, url(SO), { expectSeries: 'tidewater' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.bookId, SO);
  assert.equal(r.json.path, 'salt-orchard-2');
  assert.equal(r.json.from, 'tidewater/salt-orchard-2');
  assert.deepEqual(r.json.copied.map((c) => c.slug).sort(), ['ilse-hollis', 'port-aldine']);
  assert.equal(await exists(path.join(root, 'tidewater', 'salt-orchard-2')), false);
  assert.doesNotMatch(await fs.readFile(path.join(root, 'salt-orchard-2', 'book.md'), 'utf8'), /series_number/);
  const again = await post(port, url(SO), { expectSeries: 'tidewater' });
  assert.equal(again.status, 409, 'the book is no longer in a series');
  assert.equal(again.json.code, 'NOT_IN_SERIES');
});

test('409 SERIES_CHANGED, 409 NOT_IN_SERIES, 409 FOLDER_TAKEN; nothing changes', async () => {
  const { root, port } = await fresh();
  const before = await snap(root);
  const changed = await post(port, url(SO), { expectSeries: 'other-series' });
  assert.equal(changed.status, 409, changed.text);
  assert.equal(changed.json.code, 'SERIES_CHANGED');
  const alone = await post(port, url(PR), { expectSeries: 'tidewater' });
  assert.equal(alone.status, 409, alone.text);
  assert.equal(alone.json.code, 'NOT_IN_SERIES');
  await fs.mkdir(path.join(root, 'salt-orchard-2'));
  const taken = await post(port, url(SO), { expectSeries: 'tidewater' });
  assert.equal(taken.status, 409, taken.text);
  assert.equal(taken.json.code, 'FOLDER_TAKEN');
  assert.deepEqual(await snap(root), { ...before, 'salt-orchard-2/': 'dir' });
});

test('400 BAD_ARGS for a missing expectSeries or a non-boolean flag; 404 for an unknown book', async () => {
  const { port } = await fresh();
  const missing = await post(port, url(SO), {});
  assert.equal(missing.status, 400, missing.text);
  assert.equal(missing.json.code, 'BAD_ARGS');
  const flag = await post(port, url(SO), { expectSeries: 'tidewater', dryRun: 'yes' });
  assert.equal(flag.status, 400, flag.text);
  assert.equal(flag.json.code, 'BAD_ARGS');
  const unknown = await post(port, url('book_01W1000000000000000000ZZZZ'), { expectSeries: 'tidewater' });
  assert.equal(unknown.status, 404, unknown.text);
  assert.equal(unknown.json.code, 'NOT_FOUND');
});

test('shared mode: an editor member is refused with 403 and nothing changes; the owner may preview', async () => {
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
  const owner = cookieOf(setup, 'sf_session');
  const inv = await call(port, 'POST', '/api/shared/invites', { cookie: owner, body: { role: 'editor' } });
  assert.equal(inv.status, 201, inv.text);
  const acc = await call(port, 'POST', '/api/auth/invite/accept', { body: { token: inv.json.link.split('#token=')[1], username: 'maren', display_name: 'maren', password: PW } });
  assert.equal(acc.status, 200, acc.text);
  const editor = cookieOf(acc, 'sf_session');
  const grant = await call(port, 'PUT', `/api/shared/members/${acc.json.user.id}`, { cookie: owner, body: { books: { [SO]: 'editor' } } });
  assert.equal(grant.status, 200, grant.text);

  const before = await snap(root);
  const denied = await call(port, 'POST', url(SO), { cookie: editor, body: { expectSeries: 'tidewater' } });
  assert.equal(denied.status, 403, denied.text);
  assert.deepEqual(await snap(root), before);
  const preview = await call(port, 'POST', url(SO), { cookie: owner, body: { expectSeries: 'tidewater', dryRun: true } });
  assert.equal(preview.status, 200, preview.text);
});
