// V3-P7 section 3: declarative extensions over HTTP. GET /api/extensions, GET /api/extensions/active, POST /api/extensions/:slug/approve and /revoke, safe mode,
// and the owner-only approval in shared mode. Real servers on 127.0.0.1 over copies of the tidewater fixture (a library: three books); manifests are written
// into the copy's _extensions/ folder.
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { createAudit, openSettings, openSharedData } from '../../../packages/shared/src/index.mjs';
import { userConfigDir } from '../../../packages/store/src/index.mjs';
import { createServer } from '../src/server.mjs';
import { createSharedGate } from '../src/shared-gate.mjs';
import { call, closeAll, cookieOf, PW } from './shared-helpers.mjs';
import { close, copyFixture, listen, snapshot } from './helpers.mjs';

const SO = 'book_01W10000000000000000000006'; // Salt Orchard Two (series tidewater)
const servers = [];
const repos = [];
after(async () => {
  for (const s of servers.splice(0)) await close(s);
  for (const r of repos.splice(0)) await r.close();
  await closeAll();
});

const CONTRIBUTES = {
  modes: [{ id: 'desk', label: 'Revision desk', icon: 'check', views: ['manuscript', 'continuity', 'tasks'] }],
  themes: { harbour: { '--bg': '#1B1D1F', '--text': '#ECE6DA', '--accent': '#5FA8D3' } },
  layouts: { Editing: { name: 'Editing', rail: { shown: false }, pinned: ['goal', 'notes'] } },
};
/** An extension.md. `over` replaces top-level keys (undefined leaves the key out). */
const manifest = (over = {}) => {
  const fm = { schema: 'storyforge.extension/v1', id: 'note_01S8000000000000000000EX01', extension: 'revision-pack', name: 'Revision pack', version: '1.2.0', api: 1, description: 'One line.', contributes: CONTRIBUTES, ...over };
  return `---\n${Object.entries(fm).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${typeof v === 'object' && v !== null ? JSON.stringify(v) : v}`).join('\n')}\n---\nWhat it adds, in plain words.\n`;
};
const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');
const put = async (root, slug, text) => {
  await fs.mkdir(path.join(root, '_extensions', slug), { recursive: true });
  await fs.writeFile(path.join(root, '_extensions', slug, 'extension.md'), text);
};
const libSnap = (root) => snapshot(root, { skipStoryforge: true });
const EMPTY = { modes: [], themes: [], layouts: [] };

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// personal mode
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

/** A personal-mode server over tidewater with its own user config folder. `prep(root)` writes manifests before the server starts. */
async function personal({ safeMode, prep } = {}) {
  const config = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-ext-config-'));
  Object.assign(process.env, { APPDATA: path.join(config, 'AppData'), XDG_CONFIG_HOME: path.join(config, 'xdg') });
  const root = await copyFixture('valid/tidewater');
  if (prep) await prep(root);
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repository);
  const server = createServer({ repository, ...(safeMode === undefined ? {} : { safeMode }) });
  servers.push(server);
  const port = await listen(server);
  return {
    root, port, approvals: () => path.join(userConfigDir(), 'extensions.json'),
    call: (m, p, o) => call(port, m, p, o),
    list: async () => (await call(port, 'GET', '/api/extensions')).json,
    active: async () => (await call(port, 'GET', '/api/extensions/active')).json,
    approve: (slug, body) => call(port, 'POST', `/api/extensions/${slug}/approve`, { body }),
    revoke: (slug) => call(port, 'POST', `/api/extensions/${slug}/revoke`, { body: {} }),
  };
}
const find = (list, slug) => list.extensions.find((e) => e.extension === slug);

describe('personal mode', () => {
  test('no _extensions folder: an empty list, nothing active, and the status says safeMode false', async () => {
    const t = await personal();
    const list = await call(t.port, 'GET', '/api/extensions');
    assert.equal(list.status, 200, list.text);
    assert.deepEqual(list.json, { safeMode: false, extensions: [] });
    const active = await call(t.port, 'GET', '/api/extensions/active');
    assert.equal(active.status, 200);
    assert.deepEqual(active.json, { safeMode: false, modes: [], themes: {}, layouts: {} });
    assert.equal((await call(t.port, 'GET', '/api/status')).json.safeMode, false);
  });

  test('statuses: unapproved, invalid (E102) and invalid (W316, an API from the future); a problem is listed and nothing is contributed', async () => {
    const good = manifest();
    const t = await personal({
      prep: async (root) => {
        await put(root, 'revision-pack', good);
        await put(root, 'bad-one', manifest({ extension: 'bad-one', id: 'note_01S8000000000000000000EX02', version: 'x' }));
        await put(root, 'newer', manifest({ extension: 'newer', id: 'note_01S8000000000000000000EX03', api: 3 }));
        await put(root, 'broken', '---\n: : bad\n  - [\n---\nx');
      },
    });
    const list = await t.list();
    assert.deepEqual(list.extensions.map((e) => e.extension), ['bad-one', 'broken', 'newer', 'revision-pack']);
    const rp = find(list, 'revision-pack');
    assert.equal(rp.status, 'unapproved');
    assert.deepEqual(Object.keys(rp).sort(), ['body', 'contributes', 'description', 'extension', 'manifest_sha256', 'name', 'problems', 'status', 'version']);
    assert.equal(rp.name, 'Revision pack');
    assert.equal(rp.version, '1.2.0');
    assert.equal(rp.description, 'One line.');
    assert.equal(rp.body, 'What it adds, in plain words.');
    assert.deepEqual(rp.problems, []);
    assert.deepEqual(rp.contributes, CONTRIBUTES);
    assert.equal(rp.manifest_sha256, sha(good));
    const bad = find(list, 'bad-one');
    assert.equal(bad.status, 'invalid');
    assert.ok(bad.problems.some((p) => p.code === 'E102' && p.location === 'version'));
    assert.deepEqual(bad.contributes, { modes: [], themes: {}, layouts: {} }, 'an invalid manifest shows nothing it would have contributed');
    const newer = find(list, 'newer');
    assert.equal(newer.status, 'invalid');
    assert.ok(newer.problems.some((p) => p.code === 'W316' && p.location === 'api'));
    assert.equal(find(list, 'broken').status, 'invalid');
    assert.deepEqual(await t.active(), { safeMode: false, modes: [], themes: {}, layouts: {} }, 'nothing is approved, so nothing is contributed');
  });

  test('approve: the exact sha is recorded; the extension is active; /active is namespaced and carries only what was approved', async () => {
    const text = manifest();
    const t = await personal({ prep: (root) => put(root, 'revision-pack', text) });
    const before = await libSnap(t.root);
    const r = await t.approve('revision-pack', { manifest_sha256: sha(text) });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.ok, true);
    assert.deepEqual(Object.keys(r.json.approved).sort(), ['at', 'by', 'contributes', 'manifest_sha256', 'version']);
    assert.equal(r.json.approved.version, '1.2.0');
    assert.equal(r.json.approved.manifest_sha256, sha(text));
    assert.deepEqual(r.json.approved.contributes, { modes: ['desk'], themes: ['harbour'], layouts: ['Editing'] });
    assert.equal(r.json.approved.by, 'local');
    assert.ok(!Number.isNaN(Date.parse(r.json.approved.at)));
    const list = await t.list();
    const rp = find(list, 'revision-pack');
    assert.equal(rp.status, 'active');
    assert.deepEqual(rp.approved, r.json.approved);
    assert.equal(rp.added, undefined);
    assert.equal(rp.removed, undefined);
    assert.deepEqual(await t.active(), {
      safeMode: false,
      modes: [{ id: 'ext:revision-pack:desk', extension: 'revision-pack', label: 'Revision desk', icon: 'check', views: ['manuscript', 'continuity', 'tasks'] }],
      themes: { 'ext:revision-pack:harbour': { extension: 'revision-pack', label: 'Revision pack: harbour', tokens: CONTRIBUTES.themes.harbour } },
      layouts: { 'ext:revision-pack:Editing': { extension: 'revision-pack', label: 'Revision pack: Editing', layout: CONTRIBUTES.layouts.Editing } },
    });
    const stored = JSON.parse(await fs.readFile(t.approvals(), 'utf8'));
    assert.deepEqual(stored, { version: 1, approved: { 'revision-pack': r.json.approved } }, 'kept in the user config folder');
    assert.deepEqual(await libSnap(t.root), before, 'nothing in the library changed');
  });

  test('approve refuses: a stale sha is 409 MANIFEST_CHANGED, an invalid manifest 409 INVALID, an unknown extension 404, a bad body 400; none records anything', async () => {
    const t = await personal({
      prep: async (root) => {
        await put(root, 'revision-pack', manifest());
        await put(root, 'bad-one', manifest({ extension: 'bad-one', id: 'note_01S8000000000000000000EX02', version: 'x' }));
        await put(root, 'newer', manifest({ extension: 'newer', id: 'note_01S8000000000000000000EX03', api: 3 }));
      },
    });
    const stale = await t.approve('revision-pack', { manifest_sha256: sha('something else') });
    assert.equal(stale.status, 409);
    assert.equal(stale.json.code, 'MANIFEST_CHANGED');
    const invalid = await t.approve('bad-one', { manifest_sha256: find(await t.list(), 'bad-one').manifest_sha256 });
    assert.equal(invalid.status, 409);
    assert.equal(invalid.json.code, 'INVALID');
    assert.ok(invalid.json.problems.some((p) => p.location === 'version'));
    const future = await t.approve('newer', { manifest_sha256: find(await t.list(), 'newer').manifest_sha256 });
    assert.equal(future.status, 409);
    assert.equal(future.json.code, 'INVALID');
    assert.equal((await t.approve('nope-pack', { manifest_sha256: sha('x') })).status, 404);
    for (const body of [{}, { manifest_sha256: 5 }, { manifest_sha256: 'short' }, { manifest_sha256: sha('x').toUpperCase() }]) {
      const r = await t.approve('revision-pack', body);
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.code, 'BAD_ARGS');
    }
    assert.equal((await t.approve('Bad%20Slug', { manifest_sha256: sha('x') })).status, 400, 'not a slug');
    assert.deepEqual((await t.list()).extensions.map((e) => e.status), ['invalid', 'invalid', 'unapproved']);
    await assert.rejects(fs.stat(t.approvals()), 'nothing was recorded');
  });

  test('editing the manifest after approval: changed, nothing contributed, and added/removed say what differs; approving again makes it active', async () => {
    const v1 = manifest();
    const t = await personal({ prep: (root) => put(root, 'revision-pack', v1) });
    assert.equal((await t.approve('revision-pack', { manifest_sha256: sha(v1) })).status, 200);
    assert.equal(find(await t.list(), 'revision-pack').status, 'active');
    // v2: version bump, a second mode and a theme added, the layout removed
    const c2 = {
      modes: [...CONTRIBUTES.modes, { id: 'proof', label: 'Proofing', icon: 'search', views: ['style'] }],
      themes: { ...CONTRIBUTES.themes, dusk: { '--bg': '#101010' } },
    };
    const v2 = manifest({ version: '1.3.0', contributes: c2 });
    await put(t.root, 'revision-pack', v2);
    const list = await t.list();
    const rp = find(list, 'revision-pack');
    assert.equal(rp.status, 'changed');
    assert.equal(rp.version, '1.3.0');
    assert.equal(rp.approved.version, '1.2.0', 'what was approved is still shown');
    assert.deepEqual(rp.added, { modes: ['proof'], themes: ['dusk'], layouts: [] });
    assert.deepEqual(rp.removed, { modes: [], themes: [], layouts: ['Editing'] });
    assert.deepEqual(rp.contributes, { modes: c2.modes, themes: c2.themes, layouts: {} }, 'the new manifest is shown so the owner can review it');
    assert.deepEqual(await t.active(), { safeMode: false, modes: [], themes: {}, layouts: {} }, 'nothing is contributed, not even the part that was approved');
    const stale = await t.approve('revision-pack', { manifest_sha256: sha(v1) });
    assert.equal(stale.status, 409, 'the hash of the old bytes no longer approves');
    assert.equal(stale.json.code, 'MANIFEST_CHANGED');
    const again = await t.approve('revision-pack', { manifest_sha256: sha(v2) });
    assert.equal(again.status, 200, again.text);
    const now = find(await t.list(), 'revision-pack');
    assert.equal(now.status, 'active');
    assert.equal(now.approved.version, '1.3.0');
    assert.deepEqual((await t.active()).modes.map((m) => m.id), ['ext:revision-pack:desk', 'ext:revision-pack:proof']);
    // a single changed byte is enough, even in the description text
    await put(t.root, 'revision-pack', `${v2} `);
    assert.equal(find(await t.list(), 'revision-pack').status, 'changed');
    assert.deepEqual(find(await t.list(), 'revision-pack').added, EMPTY);
    // an edit that breaks the manifest is invalid (and contributes nothing); fixing it back to the approved bytes makes it active again
    await put(t.root, 'revision-pack', manifest({ version: 'x' }));
    assert.equal(find(await t.list(), 'revision-pack').status, 'invalid');
    assert.deepEqual((await t.active()).modes, []);
    await put(t.root, 'revision-pack', v2);
    assert.equal(find(await t.list(), 'revision-pack').status, 'active');
  });

  test('revoke: back to unapproved, nothing contributed, the approval is gone from the file; revoking again, or an unknown extension, is fine', async () => {
    const text = manifest();
    const t = await personal({ prep: (root) => put(root, 'revision-pack', text) });
    await t.approve('revision-pack', { manifest_sha256: sha(text) });
    assert.equal((await t.active()).modes.length, 1);
    const r = await t.revoke('revision-pack');
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json, { ok: true });
    const rp = find(await t.list(), 'revision-pack');
    assert.equal(rp.status, 'unapproved');
    assert.equal(rp.approved, undefined);
    assert.deepEqual(await t.active(), { safeMode: false, modes: [], themes: {}, layouts: {} });
    assert.deepEqual(JSON.parse(await fs.readFile(t.approvals(), 'utf8')), { version: 1, approved: {} });
    assert.equal((await t.revoke('revision-pack')).status, 200);
    assert.equal((await t.revoke('never-heard-of-it')).status, 200);
    assert.equal((await t.revoke('Bad%20Slug')).status, 400, 'not a slug');
  });

  test('the write routes need the write header and a JSON body', async () => {
    const text = manifest();
    const t = await personal({ prep: (root) => put(root, 'revision-pack', text) });
    const noHeader = await call(t.port, 'POST', '/api/extensions/revision-pack/approve', { body: { manifest_sha256: sha(text) }, guard: false });
    assert.equal(noHeader.status, 403);
    assert.equal((await call(t.port, 'POST', '/api/extensions/revision-pack/approve', { body: '{ nope' })).status, 400);
    assert.equal((await call(t.port, 'POST', '/api/extensions/revision-pack/approve', { body: [] })).status, 400);
    assert.equal((await call(t.port, 'GET', '/api/extensions/revision-pack/approve')).status, 404, 'a GET of a write path is not a read route');
    assert.equal((await call(t.port, 'PUT', '/api/extensions/revision-pack/approve', { body: {} })).status, 405);
    assert.equal((await call(t.port, 'POST', '/api/extensions/revision-pack/approve/extra', { body: {} })).status, 405);
    assert.equal((await t.list()).extensions[0].status, 'unapproved');
  });

  test('safe mode (server option): every extension is safe-mode, /active is empty, approve still records, status says safeMode', async () => {
    const text = manifest();
    const t = await personal({ safeMode: true, prep: async (root) => { await put(root, 'revision-pack', text); await put(root, 'bad-one', manifest({ extension: 'bad-one', id: 'note_01S8000000000000000000EX02', version: 'x' })); } });
    const list = await t.list();
    assert.equal(list.safeMode, true);
    assert.deepEqual(list.extensions.map((e) => e.status), ['safe-mode', 'safe-mode']);
    assert.ok(find(list, 'bad-one').problems.length > 0, 'the problems are still shown');
    assert.deepEqual(await t.active(), { safeMode: true, modes: [], themes: {}, layouts: {} });
    assert.equal((await call(t.port, 'GET', '/api/status')).json.safeMode, true);
    const r = await t.approve('revision-pack', { manifest_sha256: sha(text) });
    assert.equal(r.status, 200, 'approve still records in safe mode');
    assert.equal(find(await t.list(), 'revision-pack').approved.manifest_sha256, sha(text));
    assert.deepEqual(await t.active(), { safeMode: true, modes: [], themes: {}, layouts: {} }, 'approved, and still nothing contributed');
    assert.equal((await t.approve('bad-one', { manifest_sha256: sha('x') })).status, 409);
    assert.ok(JSON.parse(await fs.readFile(t.approvals(), 'utf8')).approved['revision-pack']);
    // the books themselves are untouched by safe mode
    assert.equal((await call(t.port, 'GET', '/api/books')).json.length, 3);
  });

  test('safe mode from the command line: --safe-mode and STORYFORGE_SAFE_MODE=1 reach the server (main.mjs reads them once at start)', async () => {
    const src = await fs.readFile(new URL('../src/main.mjs', import.meta.url), 'utf8');
    assert.match(src, /argv\.includes\('--safe-mode'\) \|\| process\.env\.STORYFORGE_SAFE_MODE === '1'/);
    assert.match(src, /createServer\(\{[^}]*safeMode \}\)/);
    const help = await fs.readFile(new URL('../src/help.mjs', import.meta.url), 'utf8');
    assert.match(help, /--safe-mode/);
    assert.match(help, /STORYFORGE_SAFE_MODE/);
  });

  test('removing the folder: the list loses the extension, nothing is contributed, every book is still readable, and the approval stays in the store', async () => {
    const text = manifest();
    const t = await personal({ prep: (root) => put(root, 'revision-pack', text) });
    await t.approve('revision-pack', { manifest_sha256: sha(text) });
    const books = (await call(t.port, 'GET', '/api/books')).json;
    assert.equal(books.length, 3);
    await fs.rm(path.join(t.root, '_extensions'), { recursive: true });
    assert.deepEqual((await t.list()).extensions, []);
    assert.deepEqual(await t.active(), { safeMode: false, modes: [], themes: {}, layouts: {} });
    assert.deepEqual((await call(t.port, 'GET', '/api/books')).json, books, 'books are read as before');
    assert.equal((await call(t.port, 'GET', `/api/books/${SO}`)).status, 200);
    assert.ok(JSON.parse(await fs.readFile(t.approvals(), 'utf8')).approved['revision-pack'], 'the approval stays, harmlessly');
    // putting the very same bytes back makes it active again; the same name with other bytes is changed
    await put(t.root, 'revision-pack', text);
    assert.equal(find(await t.list(), 'revision-pack').status, 'active');
    await put(t.root, 'revision-pack', manifest({ version: '1.2.1' }));
    assert.equal(find(await t.list(), 'revision-pack').status, 'changed');
    await assert.doesNotReject(t.revoke('revision-pack'));
  });

  test('_extensions is not a book: the library still lists three books, and its problems show in the library diagnostics', async () => {
    const t = await personal({
      prep: async (root) => {
        await put(root, 'revision-pack', manifest());
        await put(root, 'bad-one', manifest({ extension: 'bad-one', id: 'note_01S8000000000000000000EX02', version: 'x' }));
        await fs.writeFile(path.join(root, '_extensions', 'revision-pack', 'book.md'), '---\nschema: storyforge.book/v1\nid: book_01S8000000000000000000EX99\nslug: sneaky\ntitle: Sneaky\nprofile: fiction\nstatus: drafting\n---\n');
      },
    });
    assert.equal((await call(t.port, 'GET', '/api/books')).json.length, 3);
    const lib = (await call(t.port, 'GET', '/api/library')).json;
    assert.ok(lib.diagnostics.some((d) => d.code === 'E102' && d.file === '_extensions/bad-one/extension.md' && d.location === 'version'), JSON.stringify(lib.diagnostics).slice(0, 400));
  });

  test('a damaged extensions.json: the reads still work (nothing is approved, so nothing is contributed), approve is 503 and the file is left as it is', async () => {
    const text = manifest();
    const t = await personal({ prep: (root) => put(root, 'revision-pack', text) });
    await fs.mkdir(path.dirname(t.approvals()), { recursive: true });
    await fs.writeFile(t.approvals(), '{ not json');
    // the store opens lazily on first use, so make the damaged file the first thing the server meets
    const t2 = await personalOver(t.root);
    assert.equal(find(await t2.list(), 'revision-pack').status, 'unapproved');
    assert.deepEqual((await t2.active()).modes, []);
    const r = await t2.approve('revision-pack', { manifest_sha256: sha(text) });
    assert.equal(r.status, 503);
    assert.equal(r.json.code, 'EXTENSIONS_DAMAGED');
    assert.equal(await fs.readFile(t.approvals(), 'utf8'), '{ not json');
    assert.equal((await call(t2.port, 'GET', '/api/books')).status, 200);
  });
});

/** A second server over an existing library copy, in the same config folder (so a file placed there is the first thing it meets). */
async function personalOver(root) {
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repository);
  const server = createServer({ repository });
  servers.push(server);
  const port = await listen(server);
  return {
    port,
    list: async () => (await call(port, 'GET', '/api/extensions')).json,
    active: async () => (await call(port, 'GET', '/api/extensions/active')).json,
    approve: (slug, body) => call(port, 'POST', `/api/extensions/${slug}/approve`, { body }),
  };
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// shared mode
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

const tokenOf = (link) => link.split('#token=')[1];

/** A shared-mode server over tidewater with an owner; `t.join(name, { role, books })` adds a member. */
async function shared(prep) {
  const root = await copyFixture('valid/tidewater');
  if (prep) await prep(root);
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
  const t = { root, dir, port, c: {}, users: {}, call: (m, p, o) => call(port, m, p, o) };
  const init = await data.initOwner('ilse', 'Ilse');
  assert.equal(init.ok, true);
  const setup = await t.call('POST', '/api/auth/setup', { body: { token: init.token, password: PW } });
  assert.equal(setup.status, 200, setup.text);
  t.c.owner = cookieOf(setup, 'sf_session');
  t.users.owner = setup.json.user;
  t.join = async (name, { role = 'editor', books } = {}) => {
    const inv = await t.call('POST', '/api/shared/invites', { cookie: t.c.owner, body: { role, ...(books === undefined ? {} : { books }) } });
    assert.equal(inv.status, 201, inv.text);
    const acc = await t.call('POST', '/api/auth/invite/accept', { body: { token: tokenOf(inv.json.link), username: name, display_name: name, password: PW } });
    assert.equal(acc.status, 200, acc.text);
    t.c[name] = cookieOf(acc, 'sf_session');
    t.users[name] = acc.json.user;
  };
  return t;
}

describe('shared mode', () => {
  test('the owner approves; the approval is kept in the shared-data folder, by the owner; a limited member reads the same list and /active', async () => {
    const text = manifest();
    const t = await shared((root) => put(root, 'revision-pack', text));
    await t.join('maren');
    const lim = await t.call('PUT', `/api/shared/members/${t.users.maren.id}`, { cookie: t.c.owner, body: { books: { [SO]: 'editor' } } });
    assert.equal(lim.status, 200, lim.text);
    const approve = await t.call('POST', '/api/extensions/revision-pack/approve', { cookie: t.c.owner, body: { manifest_sha256: sha(text) } });
    assert.equal(approve.status, 200, approve.text);
    assert.equal(approve.json.approved.by, t.users.owner.id);
    const stored = JSON.parse(await fs.readFile(path.join(t.dir, 'extensions.json'), 'utf8'));
    assert.equal(stored.approved['revision-pack'].manifest_sha256, sha(text));
    const ownerList = await t.call('GET', '/api/extensions', { cookie: t.c.owner });
    const memberList = await t.call('GET', '/api/extensions', { cookie: t.c.maren });
    assert.equal(memberList.status, 200, memberList.text);
    assert.deepEqual(memberList.json, ownerList.json);
    assert.equal(memberList.json.extensions[0].status, 'active');
    const memberActive = await t.call('GET', '/api/extensions/active', { cookie: t.c.maren });
    assert.equal(memberActive.status, 200, memberActive.text);
    assert.deepEqual(memberActive.json, (await t.call('GET', '/api/extensions/active', { cookie: t.c.owner })).json);
    assert.equal(memberActive.json.modes[0].id, 'ext:revision-pack:desk');
    // the audit names the approval
    const log = (await fs.readFile(path.join(t.dir, 'audit.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));
    const line = log.findLast((l) => l.event === 'admin.extension-approve');
    assert.ok(line, 'admin.extension-approve is in the audit');
    assert.equal(line.target, 'revision-pack');
  });

  test('a limited member (and every non-owner) can GET but approve and revoke are 403; anonymous is 401; nothing changes', async () => {
    const text = manifest();
    const t = await shared((root) => put(root, 'revision-pack', text));
    await t.join('maren');
    await t.join('rev', { role: 'reviewer' });
    await t.join('view', { role: 'viewer' });
    await t.join('edit');
    assert.equal((await t.call('PUT', `/api/shared/members/${t.users.maren.id}`, { cookie: t.c.owner, body: { books: { [SO]: 'editor' } } })).status, 200);
    const before = await libSnap(t.root);
    for (const who of ['maren', 'rev', 'view', 'edit']) {
      assert.equal((await t.call('GET', '/api/extensions', { cookie: t.c[who] })).status, 200, `${who} reads the list`);
      assert.equal((await t.call('GET', '/api/extensions/active', { cookie: t.c[who] })).status, 200, `${who} reads /active`);
      const a = await t.call('POST', '/api/extensions/revision-pack/approve', { cookie: t.c[who], body: { manifest_sha256: sha(text) } });
      assert.equal(a.status, 403, `${who} approve: ${a.text}`);
      assert.equal((await t.call('POST', '/api/extensions/revision-pack/revoke', { cookie: t.c[who], body: {} })).status, 403, `${who} revoke`);
    }
    for (const [m, p] of [['GET', '/api/extensions'], ['GET', '/api/extensions/active'], ['POST', '/api/extensions/revision-pack/approve'], ['POST', '/api/extensions/revision-pack/revoke']]) {
      assert.equal((await t.call(m, p, { body: m === 'POST' ? {} : undefined })).status, 401, `anonymous ${m} ${p}`);
    }
    assert.equal((await t.call('GET', '/api/extensions', { cookie: t.c.owner })).json.extensions[0].status, 'unapproved', 'nothing was approved');
    await assert.rejects(fs.stat(path.join(t.dir, 'extensions.json')));
    assert.deepEqual(await libSnap(t.root), before);
    // the owner revokes
    assert.equal((await t.call('POST', '/api/extensions/revision-pack/approve', { cookie: t.c.owner, body: { manifest_sha256: sha(text) } })).status, 200);
    assert.equal((await t.call('POST', '/api/extensions/revision-pack/revoke', { cookie: t.c.owner, body: {} })).status, 200);
    assert.equal((await t.call('GET', '/api/extensions', { cookie: t.c.maren })).json.extensions[0].status, 'unapproved');
  });

  test('safe mode in shared mode: the member sees safeMode in /api/status, an empty /active, and the owner can still approve', async () => {
    const text = manifest();
    const root = await copyFixture('valid/tidewater');
    await put(root, 'revision-pack', text);
    // a shared server with the safeMode option (boot() has no seam for it, so the pieces are made here)
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-shared-data-'));
    const data = await openSharedData(dir);
    const settings = await openSettings(dir);
    const audit = createAudit(dir);
    const gate = createSharedGate({ data, publicUrl: null, bindHost: '127.0.0.1', aiForMembers: () => settings.get().ai_for_members, audit: (e) => audit.append(e) });
    const repository = createFsRepository(root, { watch: false, pollMs: 0 });
    repos.push(repository);
    const server = createServer({ repository, safeMode: true, shared: { gate, data, settings, audit: (e) => audit.append(e), publicUrl: null, dir } });
    servers.push(server);
    const port = await listen(server);
    const init = await data.initOwner('ilse', 'Ilse');
    const setup = await call(port, 'POST', '/api/auth/setup', { body: { token: init.token, password: PW } });
    const owner = cookieOf(setup, 'sf_session');
    assert.equal((await call(port, 'GET', '/api/status', { cookie: owner })).json.safeMode, true);
    assert.deepEqual((await call(port, 'GET', '/api/extensions/active', { cookie: owner })).json, { safeMode: true, modes: [], themes: {}, layouts: {} });
    assert.equal((await call(port, 'POST', '/api/extensions/revision-pack/approve', { cookie: owner, body: { manifest_sha256: sha(text) } })).status, 200);
    assert.deepEqual((await call(port, 'GET', '/api/extensions/active', { cookie: owner })).json.modes, []);
  });
});
