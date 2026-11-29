// v3 ADR 0007: GET/PUT /api/me/workspace, the caller's own workspace state. Personal mode keeps one document in the user config folder (owner "local");
// shared mode keeps one per account in the shared-data folder and the account always comes from the session. Real servers on 127.0.0.1, fixtures are copies.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { userConfigDir } from '../../../packages/store/src/index.mjs';
import { WORKSPACE_MAX_BYTES } from '../../../packages/shared/src/index.mjs';
import { createServer } from '../src/server.mjs';
import { BOOK, boot, call, closeAll } from './shared-helpers.mjs';
import { close, copyFixture, listen, snapshot } from './helpers.mjs';

// the personal-mode server reads the user config folder from the environment when it first needs it: give this file its own, whatever the runner set
// (each personal-mode test gets a fresh folder, see personal(); the tests of a file run one after the other)
const freshConfig = async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-me-workspace-config-'));
  Object.assign(process.env, { APPDATA: path.join(dir, 'AppData'), XDG_CONFIG_HOME: path.join(dir, 'xdg') });
};

const servers = [];
const repos = [];
after(async () => {
  for (const s of servers.splice(0)) await close(s);
  for (const r of repos.splice(0)) await r.close();
  await closeAll();
});

const WS = '/api/me/workspace';
const docA = { v: 1, mode: 'write', tabs: [{ book: 'A', scene: 'one' }], note: 'ALPHA-PRIVATE-STATE' };
const docB = { v: 3, mode: 'plan', tabs: [{ book: 'B' }], note: 'BRAVO-PRIVATE-STATE' };
const libSnap = (root) => snapshot(root, { skipStoryforge: true });

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// personal mode
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

async function personal() {
  await freshConfig();
  const root = await copyFixture('valid/salt-orchard');
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repository);
  const server = createServer({ repository });
  servers.push(server);
  const port = await listen(server);
  return { root, port, call: (m, p, o) => call(port, m, p, o) };
}
const configFile = () => path.join(userConfigDir(), 'workspaces.json');

describe('personal mode', () => {
  test('GET with nothing saved is { workspace: null }; PUT saves; GET returns the same document', async () => {
    const t = await personal();
    const empty = await t.call('GET', WS);
    assert.equal(empty.status, 200, empty.text);
    assert.deepEqual(empty.json, { workspace: null });
    const put = await t.call('PUT', WS, { body: docA });
    assert.equal(put.status, 200, put.text);
    assert.deepEqual(put.json, { ok: true });
    const got = await t.call('GET', WS);
    assert.equal(got.status, 200);
    assert.deepEqual(got.json, { workspace: docA });
    const stored = JSON.parse(await fs.readFile(configFile(), 'utf8'));
    assert.deepEqual(stored.workspaces.local, docA, 'kept in the user config folder under "local"');
    const replaced = await t.call('PUT', WS, { body: docB });
    assert.equal(replaced.status, 200);
    assert.deepEqual((await t.call('GET', WS)).json, { workspace: docB }, 'a second PUT replaces the first');
  });

  test('a PUT without the write headers is 403 and saves nothing', async () => {
    const t = await personal();
    for (const o of [{ guard: false }, { guard: false, headers: { 'content-type': 'application/json' } }, { headers: { 'content-type': 'text/plain' } }, { headers: { 'x-storyforge': '0' } }]) {
      const r = await t.call('PUT', WS, { body: docA, ...o });
      assert.equal(r.status, 403, JSON.stringify(o));
    }
    assert.deepEqual((await t.call('GET', WS)).json, { workspace: null });
  });

  test('invalid JSON is 400; a document without a positive whole v is 400 BAD_ARGS; nothing is saved', async () => {
    const t = await personal();
    const bad = await t.call('PUT', WS, { body: '{ not json' });
    assert.equal(bad.status, 400, bad.text);
    assert.equal((await t.call('PUT', WS, { body: '' })).status, 400, 'an empty body is not JSON');
    for (const doc of [{ v: 0 }, { v: '1' }, {}, [], 'text', null, 5]) {
      const r = await t.call('PUT', WS, { body: JSON.stringify(doc) });
      assert.equal(r.status, 400, `${JSON.stringify(doc)}: ${r.text}`);
      assert.equal(r.json.code, 'BAD_ARGS', JSON.stringify(doc));
    }
    assert.deepEqual((await t.call('GET', WS)).json, { workspace: null });
  });

  test('a document over 64 KiB is 400 (and exactly at the limit is fine); a body over the 5 MB limit is 413', async () => {
    const t = await personal();
    const over = await t.call('PUT', WS, { body: { v: 1, pad: 'x'.repeat(WORKSPACE_MAX_BYTES + 1) } });
    assert.equal(over.status, 400, over.text.slice(0, 200));
    assert.equal(over.json.code, 'BAD_ARGS');
    const overhead = Buffer.byteLength(JSON.stringify({ v: 1, p: '' }));
    const exact = { v: 1, p: 'x'.repeat(WORKSPACE_MAX_BYTES - overhead) };
    assert.equal((await t.call('PUT', WS, { body: exact })).status, 200);
    const huge = await t.call('PUT', WS, { body: `{"v":1,"p":"${'x'.repeat(5 * 1024 * 1024 + 10)}"}` });
    assert.equal(huge.status, 413, huge.text.slice(0, 200));
    assert.deepEqual((await t.call('GET', WS)).json, { workspace: exact }, 'the refused saves left the last good one');
  });

  test('a workspace PUT changes no library file and no other config file', async () => {
    const t = await personal();
    assert.equal((await t.call('GET', '/api/books')).status, 200); // let the server settle its own files first
    const prefs = await t.call('GET', '/api/preferences');
    const before = await libSnap(t.root);
    const configBefore = (await fs.readdir(userConfigDir()).catch(() => [])).sort();
    for (const doc of [docA, docB, { v: 1 }]) assert.equal((await t.call('PUT', WS, { body: doc })).status, 200);
    assert.equal((await t.call('PUT', WS, { body: { v: 0 } })).status, 400);
    assert.deepEqual(await libSnap(t.root), before, 'library files are byte for byte the same');
    assert.deepEqual((await t.call('GET', '/api/preferences')).json, prefs.json, 'the profile preferences are the same');
    const configAfter = (await fs.readdir(userConfigDir())).sort();
    assert.deepEqual(configAfter, [...new Set([...configBefore, 'workspaces.json'])].sort(), 'the only config file that appeared is workspaces.json');
  });

  test('the account is not a request parameter: a user id in the query or path reaches nothing else', async () => {
    const t = await personal();
    await t.call('PUT', WS, { body: docA });
    for (const p of [`${WS}?user=usr_00000000000000000000000001`, `${WS}?owner=local`]) {
      const r = await t.call('GET', p);
      assert.deepEqual(r.json, { workspace: docA }, p);
    }
    const sub = await t.call('PUT', `${WS}/usr_00000000000000000000000001`, { body: docB });
    assert.ok([403, 404, 405].includes(sub.status), `PUT with an id in the path: ${sub.status}`);
    assert.deepEqual((await t.call('GET', WS)).json, { workspace: docA });
  });

  test('a damaged workspaces.json is 503 WORKSPACE_DAMAGED on GET and PUT, is left as it is, and other routes still work', async () => {
    const t = await personal();
    await fs.mkdir(userConfigDir(), { recursive: true });
    await fs.writeFile(configFile(), '{ "version": 1, damaged');
    const g = await t.call('GET', WS);
    assert.equal(g.status, 503, g.text);
    assert.equal(g.json.code, 'WORKSPACE_DAMAGED');
    const p = await t.call('PUT', WS, { body: docA });
    assert.equal(p.status, 503, p.text);
    assert.equal(p.json.code, 'WORKSPACE_DAMAGED');
    assert.equal(await fs.readFile(configFile(), 'utf8'), '{ "version": 1, damaged');
    assert.equal((await t.call('GET', '/api/status')).status, 200);
    assert.equal((await t.call('GET', '/api/health')).status, 200);
    await fs.rm(configFile());
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// shared mode
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

const put = (t, who, doc, o = {}) => t.call('PUT', WS, { cookie: t.c[who], body: doc, ...o });
const get = (t, who, p = WS) => t.call('GET', p, { cookie: t.c[who] });
const auditCount = async (t) => (await fs.readFile(path.join(t.dir, 'audit.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).length;
const stored = async (t) => JSON.parse(await fs.readFile(path.join(t.dir, 'workspaces.json'), 'utf8'));

describe('shared mode: each account has its own workspace', () => {
  test('two members each save and read their own document; neither sees the other', async () => {
    const t = await boot();
    assert.deepEqual((await get(t, 'editor')).json, { workspace: null });
    assert.equal((await put(t, 'editor', docA)).status, 200);
    assert.deepEqual((await get(t, 'editor2')).json, { workspace: null }, 'B has nothing yet, and does not see A\'s');
    assert.equal((await put(t, 'editor2', docB)).status, 200);
    const a = await get(t, 'editor');
    const b = await get(t, 'editor2');
    assert.deepEqual(a.json, { workspace: docA });
    assert.deepEqual(b.json, { workspace: docB });
    assert.ok(!a.text.includes('BRAVO'), 'A never sees B\'s state');
    assert.ok(!b.text.includes('ALPHA'), 'B never sees A\'s state');
    const onDisk = await stored(t);
    assert.deepEqual(onDisk.workspaces[t.users.editor.id], docA);
    assert.deepEqual(onDisk.workspaces[t.users.editor2.id], docB);
    assert.deepEqual(Object.keys(onDisk.workspaces).sort(), [t.users.editor.id, t.users.editor2.id].sort());
    // A overwrites; B is unaffected
    assert.equal((await put(t, 'editor', { v: 9, again: true })).status, 200);
    assert.deepEqual((await get(t, 'editor2')).json, { workspace: docB });
  });

  test('A can not read B by query string, path, header or body: the account is always the session\'s', async () => {
    const t = await boot();
    await put(t, 'editor', docA);
    await put(t, 'editor2', docB);
    const bId = t.users.editor2.id;
    const aId = t.users.editor.id;
    for (const p of [`${WS}?user=${bId}`, `${WS}?owner=${bId}`, `${WS}?id=${bId}&user=${bId}`, `${WS}?user=${bId}&user=${aId}`, `${WS}?owner=local`, `${WS}?__proto__=1`]) {
      const r = await get(t, 'editor', p);
      assert.equal(r.status, 200, p);
      assert.deepEqual(r.json, { workspace: docA }, p);
      assert.ok(!r.text.includes('BRAVO'), p);
    }
    const viaHeader = await t.call('GET', WS, { cookie: t.c.editor, headers: { 'x-storyforge-user': bId, 'x-user': bId, 'x-user-id': bId } });
    assert.deepEqual(viaHeader.json, { workspace: docA });
    for (const p of [`${WS}/`, `${WS}/${bId}`, `${WS}/${bId}/`, `${WS}/local`, `${WS}/..%2f${bId}`, `${WS}%2f${bId}`, `/api/me/workspaces/${bId}`, `/api/me/${bId}/workspace`]) {
      const r = await get(t, 'editor', p);
      if (p.includes(bId)) assert.ok([403, 404, 405].includes(r.status), `GET ${p} -> ${r.status} ${r.text.slice(0, 120)}`);
      assert.ok(!r.text.includes('BRAVO'), `GET ${p} leaked B: ${r.text.slice(0, 120)}`);
    }
    // writes: nothing in the request can aim a save at B
    const before = await stored(t);
    for (const [p, body] of [
      [`${WS}?user=${bId}`, { v: 1, hijack: 'via query' }],
      [`${WS}?owner=${bId}`, { v: 1, hijack: 'via owner query' }],
      [`${WS}/${bId}`, { v: 1, hijack: 'via path' }],
      [`${WS}/`, { v: 1, hijack: 'via slash' }],
      [WS, { v: 1, owner: bId, user: bId, hijack: 'via body' }],
    ]) {
      const r = await t.call('PUT', p, { cookie: t.c.editor, body });
      assert.ok(r.status === 200 || [403, 404, 405].includes(r.status), `PUT ${p} -> ${r.status}`);
    }
    const after = await stored(t);
    assert.deepEqual(after.workspaces[bId], before.workspaces[bId], 'B\'s stored workspace never changed');
    assert.deepEqual((await get(t, 'editor2')).json, { workspace: docB });
    assert.equal(JSON.stringify(after.workspaces[aId]).includes('hijack'), true, 'whatever was accepted landed on A (the caller)');
  });

  test('a viewer, a reviewer, an owner and a member limited to some books can all save and read their own', async () => {
    const t = await boot();
    const limit = await t.call('PUT', `/api/shared/members/${t.users.editor.id}`, { cookie: t.c.owner, body: { books: { [BOOK]: 'viewer' } } });
    assert.equal(limit.status, 200, limit.text);
    const docs = {};
    for (const who of ['viewer', 'reviewer', 'owner', 'editor']) {
      docs[who] = { v: 1, who, marker: `state-of-${who}` };
      const w = await put(t, who, docs[who]);
      assert.equal(w.status, 200, `${who}: ${w.text}`);
    }
    for (const who of Object.keys(docs)) {
      const r = await get(t, who);
      assert.equal(r.status, 200, who);
      assert.deepEqual(r.json, { workspace: docs[who] }, `${who} reads back exactly their own`);
    }
    assert.equal(Object.keys((await stored(t)).workspaces).length, 4);
  });

  test('a share-link session is refused 403 on GET and PUT, and nothing is stored', async () => {
    const t = await boot();
    for (const who of ['share', 'exportShare']) {
      const g = await get(t, who);
      assert.equal(g.status, 403, `${who} GET: ${g.text}`);
      assert.ok(!g.text.includes('workspace":{'), 'no workspace data in the refusal');
      const p = await put(t, who, docA);
      assert.equal(p.status, 403, `${who} PUT: ${p.text}`);
    }
    await put(t, 'editor', docB);
    const g = await get(t, 'share');
    assert.equal(g.status, 403);
    assert.ok(!g.text.includes('BRAVO'));
    assert.deepEqual(Object.keys((await stored(t)).workspaces), [t.users.editor.id], 'only the member\'s own entry exists');
  });

  test('signed out is 401 on GET and PUT, and a forged or garbage session is the same', async () => {
    const t = await boot();
    await put(t, 'editor', docA);
    for (const cookie of [undefined, 'sf_session=' + 'A'.repeat(43), 'sf_session=', 'sf_share=' + 'B'.repeat(43)]) {
      const g = await t.call('GET', WS, { cookie });
      assert.equal(g.status, 401, `GET ${cookie}: ${g.text}`);
      assert.ok(!g.text.includes('ALPHA'));
      const p = await t.call('PUT', WS, { cookie, body: docB });
      assert.equal(p.status, 401, `PUT ${cookie}: ${p.text}`);
    }
    assert.deepEqual((await get(t, 'editor')).json, { workspace: docA });
  });

  test('a PUT from another origin, without an Origin, or with the wrong Host is 403 and saves nothing', async () => {
    const t = await boot();
    for (const [what, o] of [
      ['another origin', { origin: 'http://evil.example' }],
      ['Origin null', { origin: 'null' }],
      ['no Origin', { origin: null }],
      ['wrong Host', { headers: { Host: 'evil.example' } }],
    ]) {
      const r = await put(t, 'editor', docA, o);
      assert.equal(r.status, 403, `${what}: ${r.text}`);
      if (what === 'another origin') assert.equal(r.json.code, 'ORIGIN');
    }
    const noHeaders = await put(t, 'editor', docA, { guard: false });
    assert.equal(noHeaders.status, 403);
    assert.deepEqual((await get(t, 'editor')).json, { workspace: null }, 'none of them saved');
    assert.equal((await put(t, 'editor', docA)).status, 200, 'the same request done right works');
  });

  test('a workspace PUT adds no audit line and no library change; the refusal of a share does not either', async () => {
    const t = await boot();
    const n0 = await auditCount(t);
    const lib = await libSnap(t.root);
    assert.equal((await put(t, 'editor', docA)).status, 200);
    assert.equal((await put(t, 'viewer', docB)).status, 200);
    assert.equal((await get(t, 'editor')).status, 200);
    assert.equal(await auditCount(t), n0, 'saving and reading workspace state is not audited');
    assert.deepEqual(await libSnap(t.root), lib);
  });

  test('bad documents and bodies are 400 in shared mode too, and the member\'s last good document stays', async () => {
    const t = await boot();
    await put(t, 'editor', docA);
    assert.equal((await put(t, 'editor', '{ nope')).status, 400);
    for (const doc of [{ v: 0 }, { v: '1' }, {}, [], null, { v: 1, pad: 'x'.repeat(WORKSPACE_MAX_BYTES + 1) }]) {
      const r = await put(t, 'editor', JSON.stringify(doc));
      assert.equal(r.status, 400, JSON.stringify(doc).slice(0, 50));
    }
    assert.deepEqual((await get(t, 'editor')).json, { workspace: docA });
  });

  test('removing a member deletes only their workspace entry', async () => {
    const t = await boot();
    await put(t, 'editor', docA);
    await put(t, 'editor2', docB);
    await put(t, 'owner', { v: 1, who: 'owner' });
    const bId = t.users.editor2.id;
    const del = await t.call('DELETE', `/api/shared/members/${bId}`, { cookie: t.c.owner });
    assert.equal(del.status, 200, del.text);
    const after = await stored(t);
    assert.equal(bId in after.workspaces, false, 'B\'s entry is gone');
    assert.deepEqual(after.workspaces[t.users.editor.id], docA);
    assert.deepEqual(after.workspaces[t.users.owner.id], { v: 1, who: 'owner' });
    assert.equal(JSON.stringify(after).includes('BRAVO'), false, 'none of B\'s content remains in the file');
    assert.equal((await get(t, 'editor2')).status, 401, 'B\'s session died with the account');
    assert.deepEqual((await get(t, 'editor')).json, { workspace: docA });
  });

  test('a refused member removal (an editor trying) deletes nothing', async () => {
    const t = await boot();
    await put(t, 'editor2', docB);
    const r = await t.call('DELETE', `/api/shared/members/${t.users.editor2.id}`, { cookie: t.c.editor });
    assert.equal(r.status, 403);
    assert.deepEqual((await get(t, 'editor2')).json, { workspace: docB });
  });

  test('a damaged workspaces.json is 503 on GET and PUT, stays as it is, and other routes still work', async () => {
    const t = await boot();
    const text = JSON.stringify({ version: 1, workspaces: { 'not-an-id': { v: 1 } } });
    await fs.writeFile(path.join(t.dir, 'workspaces.json'), text);
    for (const who of ['editor', 'owner']) {
      const g = await get(t, who);
      assert.equal(g.status, 503, g.text);
      assert.equal(g.json.code, 'WORKSPACE_DAMAGED');
      const p = await put(t, who, docA);
      assert.equal(p.status, 503, p.text);
      assert.equal(p.json.code, 'WORKSPACE_DAMAGED');
    }
    assert.equal(await fs.readFile(path.join(t.dir, 'workspaces.json'), 'utf8'), text, 'never overwritten');
    assert.equal((await get(t, 'editor', '/api/status')).status, 200);
    assert.equal((await get(t, 'editor', '/api/books')).status, 200);
    assert.equal((await get(t, 'editor', '/api/auth/me')).json.user.role, 'editor');
    // a signed-out or share caller is still refused by the gate first, not told the file is damaged
    assert.equal((await t.call('GET', WS)).status, 401);
    assert.equal((await get(t, 'share')).status, 403);
    // removing a member while the file is damaged still works and leaves the file alone
    const del = await t.call('DELETE', `/api/shared/members/${t.users.editor2.id}`, { cookie: t.c.owner });
    assert.equal(del.status, 200, del.text);
    assert.equal(await fs.readFile(path.join(t.dir, 'workspaces.json'), 'utf8'), text);
  });
});

test('shared mode: a second server over the same shared folder reads what the first saved (it is stored, not just in memory)', async () => {
  const t = await boot();
  await put(t, 'editor', docA);
  const { openWorkspaces } = await import('../../../packages/shared/src/index.mjs');
  const w = await openWorkspaces(t.dir);
  assert.deepEqual(w.get(t.users.editor.id), { ok: true, workspace: docA });
  assert.deepEqual(w.get(t.users.editor2.id), { ok: true, workspace: null });
});
