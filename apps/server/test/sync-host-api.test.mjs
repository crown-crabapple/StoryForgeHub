// ADR 0016: the host side of library sync. A shared-mode server answers /api/sync/v1 for a device sync key only (never a cookie, a plugin token or an OAuth
// token), acts as the member who made the key under their current role and book list, writes one atomic journaled batch per apply, and audits every call.
// Also the member routes that make, list and revoke the caller's own keys.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import os from 'node:os';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { createAudit, openSettings, openSharedData } from '../../../packages/shared/src/index.mjs';
import { createServer } from '../src/server.mjs';
import { createSharedGate } from '../src/shared-gate.mjs';
import { close, copyFixture, listen } from './helpers.mjs';
import { BOOK, OTHER_BOOK, PW, boot, call, closeAll, cookieOf } from './shared-helpers.mjs';
import { bootPersonal, closeAll as closePersonal } from './plugin-helpers.mjs';

const libraryServers = [];
const libraryRepos = [];
after(async () => {
  for (const srv of libraryServers.splice(0)) await close(srv);
  for (const r of libraryRepos.splice(0)) await r.close?.();
  await closeAll();
  await closePersonal();
});

const SCENE_REL = 'manuscript/act-01-low-water/ch-001-the-drowned-rows/0010-arrival.md';
const NEW_BOOK = 'book_01S5000000000000000000000N';
const sha = (buf) => createHash('sha256').update(buf).digest('hex');
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const onDisk = (t, rel) => fs.readFile(path.join(t.root, ...rel.split('/')));
const auditLines = async (t) => (await fs.readFile(path.join(t.dir, 'audit.jsonl'), 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l));

/** One request with `Authorization: Bearer`, no cookie. */
const bearer = (t, key, method, pathname, body) =>
  call(t.port, method, pathname, { guard: false, origin: null, body, headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) } });

/** A key made through the member route, as `role`. */
async function makeKey(t, role, name = 'Laptop') {
  const r = await t.call('POST', '/api/me/sync-keys', { cookie: t.c[role], body: { name } });
  assert.equal(r.status, 201, r.text);
  return r.json;
}

describe('device sync keys: the member routes', () => {
  test('every role can make, list and revoke its own key; the key is shown once and never listed', async () => {
    const t = await boot();
    for (const role of ['owner', 'editor', 'reviewer', 'viewer']) {
      const made = await makeKey(t, role, `${role} laptop`);
      assert.equal(made.ok, true);
      assert.match(made.key, /^sfs_[A-Za-z0-9_-]{43}$/);
      assert.equal(made.record.name, `${role} laptop`);
      const list = await t.call('GET', '/api/me/sync-keys', { cookie: t.c[role] });
      assert.equal(list.status, 200, list.text);
      assert.equal(list.json.keys.length, 1);
      assert.equal(list.json.keys[0].id, made.record.id);
      assert.equal(list.text.includes(made.key), false, 'the key is not listed');
      assert.equal(list.text.includes('key_hash'), false, 'nor its hash');
      assert.equal('key' in list.json.keys[0], false);
      const rev = await t.call('POST', `/api/me/sync-keys/${made.record.id}/revoke`, { cookie: t.c[role], body: {} });
      assert.equal(rev.status, 200, rev.text);
      assert.notEqual(rev.json.record.revoked, null);
      assert.equal(rev.text.includes('key_hash'), false);
      assert.notEqual((await t.call('GET', '/api/me/sync-keys', { cookie: t.c[role] })).json.keys[0].revoked, null);
    }
  });

  test('a member sees only their own keys; another member cannot revoke yours (404) and the key keeps working', async () => {
    const t = await boot();
    const mine = await makeKey(t, 'editor');
    await makeKey(t, 'reviewer', 'reviewer laptop');
    const list = await t.call('GET', '/api/me/sync-keys', { cookie: t.c.editor });
    assert.deepEqual(list.json.keys.map((k) => k.id), [mine.record.id]);
    const rev = await t.call('POST', `/api/me/sync-keys/${mine.record.id}/revoke`, { cookie: t.c.reviewer, body: {} });
    assert.equal(rev.status, 404, rev.text);
    assert.equal((await bearer(t, mine.key, 'GET', '/api/sync/v1/me')).status, 200);
    const unknown = await t.call('POST', '/api/me/sync-keys/syk_00000000000000000000000000/revoke', { cookie: t.c.editor, body: {} });
    assert.equal(unknown.status, 404);
  });

  test('bad names are 400, a duplicate live name is 409, the 21st live key is 409; anonymous and share-link visitors are refused', async () => {
    const t = await boot();
    assert.equal((await t.call('POST', '/api/me/sync-keys', { cookie: t.c.editor, body: { name: '' } })).status, 400);
    assert.equal((await t.call('POST', '/api/me/sync-keys', { cookie: t.c.editor, body: {} })).status, 400);
    await makeKey(t, 'editor', 'Laptop');
    const dup = await t.call('POST', '/api/me/sync-keys', { cookie: t.c.editor, body: { name: 'Laptop' } });
    assert.equal(dup.status, 409);
    assert.equal(dup.json.code, 'NAME_TAKEN');
    for (let i = 1; i < 20; i++) await makeKey(t, 'editor', `d${i}`);
    const over = await t.call('POST', '/api/me/sync-keys', { cookie: t.c.editor, body: { name: 'one more' } });
    assert.equal(over.status, 409);
    assert.equal(over.json.code, 'TOO_MANY');

    assert.equal((await t.call('GET', '/api/me/sync-keys')).status, 401);
    assert.equal((await t.call('POST', '/api/me/sync-keys', { body: { name: 'x' } })).status, 401);
    for (const share of ['share', 'exportShare']) {
      const g = await t.call('GET', '/api/me/sync-keys', { cookie: t.c[share] });
      assert.ok([401, 403].includes(g.status), `${share} list: ${g.status}`);
      const p = await t.call('POST', '/api/me/sync-keys', { cookie: t.c[share], body: { name: 'x' } });
      assert.ok([401, 403].includes(p.status), `${share} create: ${p.status} ${p.text}`);
      assert.equal(p.text.includes('sfs_'), false);
    }
    assert.equal((await t.call('GET', '/api/me/sync-keys', { cookie: t.c.owner })).json.keys.length, 0, 'no key was made for anyone else');
  });

  test('creating and revoking are audited by key id, never with the key itself', async () => {
    const t = await boot();
    const made = await makeKey(t, 'editor');
    await t.call('POST', `/api/me/sync-keys/${made.record.id}/revoke`, { cookie: t.c.editor, body: {} });
    const log = await auditLines(t);
    const create = log.findLast((l) => l.event === 'self.me-sync-key-create');
    const revoke = log.findLast((l) => l.event === 'self.me-sync-key-revoke');
    assert.equal(create?.target, made.record.id);
    assert.equal(revoke?.target, made.record.id);
    assert.equal(create.actor, t.users.editor.id);
    assert.equal(JSON.stringify(log).includes(made.key), false);
  });

  test('personal mode: the routes do not exist (404), sync keys included', async () => {
    const t = await bootPersonal();
    assert.equal((await t.member('GET', '/api/me/sync-keys')).status, 404);
    assert.equal((await t.member('POST', '/api/me/sync-keys', { name: 'x' })).status, 404);
    assert.equal((await t.member('GET', '/api/sync/v1/me')).status, 404);
    assert.equal((await t.member('GET', '/api/sync/v1/books')).status, 404);
  });
});

describe('sync host: authentication', () => {
  test('no bearer, garbage, a plugin-token-shaped bearer and a cookie alone are all 401 TOKEN', async () => {
    const t = await boot();
    const made = await makeKey(t, 'editor');
    const none = await bearer(t, null, 'GET', '/api/sync/v1/me');
    assert.equal(none.status, 401);
    assert.equal(none.json.code, 'TOKEN');
    for (const bad of ['garbage', `sfs_${'A'.repeat(43)}`, `sfs_${'A'.repeat(10)}`, 'A'.repeat(43), `sfp_${'A'.repeat(43)}`, made.key.slice(4)]) {
      const r = await bearer(t, bad, 'GET', '/api/sync/v1/me');
      assert.equal(r.status, 401, bad);
      assert.equal(r.json.code, 'TOKEN', bad);
    }
    const cookieOnly = await call(t.port, 'GET', '/api/sync/v1/me', { cookie: t.c.owner });
    assert.equal(cookieOnly.status, 401, 'a session cookie is never accepted');
    const cookieAndBad = await call(t.port, 'GET', '/api/sync/v1/me', { cookie: t.c.owner, headers: { authorization: 'Bearer garbage' } });
    assert.equal(cookieAndBad.status, 401);
    const writes = await bearer(t, 'garbage', 'POST', `/api/sync/v1/books/${BOOK}/apply`, { files: [] });
    assert.equal(writes.status, 401);
  });

  test('a revoked key is 401 at once', async () => {
    const t = await boot();
    const made = await makeKey(t, 'editor');
    assert.equal((await bearer(t, made.key, 'GET', '/api/sync/v1/me')).status, 200);
    await t.call('POST', `/api/me/sync-keys/${made.record.id}/revoke`, { cookie: t.c.editor, body: {} });
    assert.equal((await bearer(t, made.key, 'GET', '/api/sync/v1/me')).status, 401);
    assert.equal((await bearer(t, made.key, 'GET', '/api/sync/v1/books')).status, 401);
  });

  test('removing the member makes their key 401 and their key list is gone', async () => {
    const t = await boot();
    const made = await makeKey(t, 'editor');
    const other = await makeKey(t, 'editor2');
    assert.equal((await bearer(t, made.key, 'GET', '/api/sync/v1/books')).status, 200);
    const gone = await t.call('DELETE', `/api/shared/members/${t.users.editor.id}`, { cookie: t.c.owner });
    assert.equal(gone.status, 200, gone.text);
    assert.equal((await bearer(t, made.key, 'GET', '/api/sync/v1/me')).status, 401);
    assert.equal((await bearer(t, made.key, 'GET', `/api/sync/v1/books/${BOOK}/manifest`)).status, 401);
    assert.equal((await bearer(t, other.key, 'GET', '/api/sync/v1/me')).status, 200, 'another member\'s key is untouched');
    const stored = JSON.parse(await fs.readFile(path.join(t.dir, 'sync-keys.json'), 'utf8'));
    assert.deepEqual(stored.keys.map((k) => k.owner), [t.users.editor2.id]);
  });

  test('an unknown route or a wrong method with a good key is 404, not a crash', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'owner')).key;
    assert.equal((await bearer(t, k, 'GET', '/api/sync/v1/nothing')).status, 404);
    assert.equal((await bearer(t, k, 'POST', '/api/sync/v1/me', {})).status, 404);
    assert.equal((await bearer(t, k, 'GET', `/api/sync/v1/books/${BOOK}/manifest/extra`)).status, 404);
  });
});

describe('sync host: me, books, manifest, file', () => {
  test('me names the member and the key; books lists the book with the member\'s role', async () => {
    const t = await boot();
    const made = await makeKey(t, 'reviewer', 'Reviewer laptop');
    const me = await bearer(t, made.key, 'GET', '/api/sync/v1/me');
    assert.equal(me.status, 200, me.text);
    assert.equal(me.json.user.id, t.users.reviewer.id);
    assert.equal(me.json.user.username, 'reviewer-user');
    assert.deepEqual(me.json.key, { id: made.record.id, name: 'Reviewer laptop' });
    assert.equal(typeof me.json.server.version, 'string');
    assert.equal(me.text.includes('key_hash'), false);
    assert.equal(me.text.includes('password'), false);

    const books = await bearer(t, made.key, 'GET', '/api/sync/v1/books');
    assert.equal(books.status, 200, books.text);
    const mine = books.json.books.find((b) => b.id === BOOK);
    assert.ok(mine, books.text);
    assert.equal(mine.role, 'reviewer');
    assert.equal(typeof mine.slug, 'string');
    assert.equal(typeof mine.title, 'string');
  });

  test('manifest: sorted syncable files with sha256 and size, no .storyforge/ or provenance/, and every hash matches the file route and the disk', async () => {
    const t = await boot();
    // something inside the places sync must never show
    await fs.mkdir(path.join(t.root, 'provenance'), { recursive: true });
    await fs.writeFile(path.join(t.root, 'provenance', 'note.json'), '{}');
    const k = (await makeKey(t, 'viewer')).key;
    const m = await bearer(t, k, 'GET', `/api/sync/v1/books/${BOOK}/manifest`);
    assert.equal(m.status, 200, m.text);
    assert.equal(m.json.book.id, BOOK);
    assert.equal(m.json.role, 'viewer');
    const files = m.json.files;
    assert.ok(files.length > 3);
    assert.ok(files.some((f) => f.path === 'book.md'));
    assert.ok(files.some((f) => f.path === SCENE_REL));
    assert.deepEqual(files.map((f) => f.path), [...files.map((f) => f.path)].sort(), 'sorted by path');
    for (const f of files) {
      assert.equal(f.path.startsWith('.storyforge/'), false, f.path);
      assert.equal(f.path.startsWith('provenance/'), false, f.path);
      assert.match(f.sha256, /^[0-9a-f]{64}$/);
      assert.equal(typeof f.size, 'number');
    }
    for (const f of files.slice(0, 12)) {
      const r = await bearer(t, k, 'GET', `/api/sync/v1/books/${BOOK}/file?path=${encodeURIComponent(f.path)}`);
      assert.equal(r.status, 200, `${f.path}: ${r.text.slice(0, 100)}`);
      assert.equal(r.json.path, f.path);
      assert.equal(r.json.sha256, f.sha256, `${f.path}: manifest and file route agree`);
      const bytes = Buffer.from(r.json.bytes_b64, 'base64');
      assert.equal(sha(bytes), f.sha256, `${f.path}: the bytes hash to the sha256`);
      assert.equal(bytes.length, f.size);
      assert.deepEqual(bytes, await onDisk(t, f.path));
    }
  });

  test('file: a missing file is 404; ../, .storyforge/ and provenance/ paths and a missing path are 400 BAD_PATH', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'viewer')).key;
    const get = (p) => bearer(t, k, 'GET', `/api/sync/v1/books/${BOOK}/file${p === undefined ? '' : `?path=${encodeURIComponent(p)}`}`);
    for (const p of ['../x', '../../etc/passwd', '.storyforge/x', '.storyforge/journal/x', 'provenance/x', '/abs', 'a/../../b', undefined]) {
      const r = await get(p);
      assert.equal(r.status, 400, `${p}: ${r.text}`);
      assert.equal(r.json.code, 'BAD_PATH', String(p));
    }
    assert.equal((await get('manuscript/nope.md')).status, 404);
  });

  test('a book id the server does not have is 404 for a full-access member; a malformed id is refused', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'owner')).key;
    assert.equal((await bearer(t, k, 'GET', `/api/sync/v1/books/${NEW_BOOK}/manifest`)).status, 404);
    const bad = await bearer(t, k, 'GET', '/api/sync/v1/books/not-a-book/manifest');
    assert.ok([400, 403, 404].includes(bad.status), String(bad.status));
  });

  test('a limited member with no access to the book: manifest, file and apply are 403, and the book is absent from /books', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'editor')).key;
    const lim = await t.call('PUT', `/api/shared/members/${t.users.editor.id}`, { cookie: t.c.owner, body: { books: { [OTHER_BOOK]: 'editor' } } });
    assert.equal(lim.status, 200, lim.text);
    const m = await bearer(t, k, 'GET', `/api/sync/v1/books/${BOOK}/manifest`);
    assert.equal(m.status, 403, m.text);
    assert.equal(m.json.code, 'ROLE');
    assert.equal((await bearer(t, k, 'GET', `/api/sync/v1/books/${BOOK}/file?path=book.md`)).status, 403);
    const before = await onDisk(t, 'book.md');
    const ap = await bearer(t, k, 'POST', `/api/sync/v1/books/${BOOK}/apply`, { files: [{ path: 'book.md', base_sha256: sha(before), bytes_b64: b64('changed') }] });
    assert.equal(ap.status, 403);
    assert.deepEqual(await onDisk(t, 'book.md'), before);
    const books = await bearer(t, k, 'GET', '/api/sync/v1/books');
    assert.equal(books.status, 200);
    assert.equal(books.json.books.some((b) => b.id === BOOK), false);
  });

  test('a per-book role is used: a member limited to viewer on the book can read but not apply', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'editor')).key;
    assert.equal((await t.call('PUT', `/api/shared/members/${t.users.editor.id}`, { cookie: t.c.owner, body: { books: { [BOOK]: 'viewer' } } })).status, 200);
    const books = await bearer(t, k, 'GET', '/api/sync/v1/books');
    assert.equal(books.json.books.find((b) => b.id === BOOK)?.role, 'viewer');
    assert.equal((await bearer(t, k, 'GET', `/api/sync/v1/books/${BOOK}/manifest`)).status, 200);
    const before = await onDisk(t, 'book.md');
    const ap = await bearer(t, k, 'POST', `/api/sync/v1/books/${BOOK}/apply`, { files: [{ path: 'book.md', base_sha256: sha(before), bytes_b64: b64('x') }] });
    assert.equal(ap.status, 403);
  });
});

describe('sync host: apply', () => {
  /** The current manifest entry for a path, read with `key`. */
  const entry = async (t, key, rel) => (await bearer(t, key, 'GET', `/api/sync/v1/books/${BOOK}/manifest`)).json.files.find((f) => f.path === rel);
  const apply = (t, key, files) => bearer(t, key, 'POST', `/api/sync/v1/books/${BOOK}/apply`, { files });

  test('an editor key writes a changed file at its current sha: 200, bytes on disk, op_id and new sha256 returned', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'editor')).key;
    const base = await entry(t, k, SCENE_REL);
    const next = `${(await onDisk(t, SCENE_REL)).toString('utf8')}\nA line added by sync.\n`;
    const r = await apply(t, k, [{ path: SCENE_REL, base_sha256: base.sha256, bytes_b64: b64(next) }]);
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.ok, true);
    assert.match(r.json.op_id, /^\d{8}T\d{9}Z-[0-9A-HJKMNP-TV-Z]{6}$/);
    assert.deepEqual(r.json.files, [{ path: SCENE_REL, sha256: sha(Buffer.from(next)) }]);
    assert.equal((await onDisk(t, SCENE_REL)).toString('utf8'), next);
    assert.equal((await entry(t, k, SCENE_REL)).sha256, sha(Buffer.from(next)), 'the manifest reflects the write');
  });

  test('the owner key may write too', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'owner')).key;
    const base = await entry(t, k, 'book.md');
    const next = `${(await onDisk(t, 'book.md')).toString('utf8')}\n`;
    assert.equal((await apply(t, k, [{ path: 'book.md', base_sha256: base.sha256, bytes_b64: b64(next) }])).status, 200);
  });

  test('a stale base is 409 CONFLICT naming the path and the current sha, and NOTHING in the batch is written', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'editor')).key;
    const scene = await entry(t, k, SCENE_REL);
    const book = await entry(t, k, 'book.md');
    const sceneBefore = await onDisk(t, SCENE_REL);
    const bookBefore = await onDisk(t, 'book.md');
    const journalBefore = (await bearer(t, k, 'GET', '/api/sync/v1/me')).status; // touch only
    assert.equal(journalBefore, 200);
    // the valid file comes first so that a non-atomic apply would have written it before reaching the stale one
    const r = await apply(t, k, [
      { path: 'book.md', base_sha256: book.sha256, bytes_b64: b64(`${bookBefore.toString('utf8')}\nchanged\n`) },
      { path: SCENE_REL, base_sha256: 'f'.repeat(64), bytes_b64: b64('stale write') },
    ]);
    assert.equal(r.status, 409, r.text);
    assert.equal(r.json.code, 'CONFLICT');
    assert.equal(r.json.path, SCENE_REL);
    assert.equal(r.json.current_sha256, scene.sha256);
    assert.deepEqual(await onDisk(t, 'book.md'), bookBefore, 'the valid file was not written');
    assert.deepEqual(await onDisk(t, SCENE_REL), sceneBefore);
    // and the same batch with the right base now succeeds, so the refusal was about the base
    const ok = await apply(t, k, [
      { path: 'book.md', base_sha256: book.sha256, bytes_b64: b64(`${bookBefore.toString('utf8')}\nchanged\n`) },
      { path: SCENE_REL, base_sha256: scene.sha256, bytes_b64: b64('fresh write') },
    ]);
    assert.equal(ok.status, 200, ok.text);
  });

  test('a file that was edited on the host after the manifest was read conflicts', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'editor')).key;
    const base = await entry(t, k, SCENE_REL);
    const edited = await t.call('POST', `/api/books/${BOOK}/goal`, { cookie: t.c.owner, body: { daily_word_goal: 777 } });
    assert.equal(edited.status, 200, edited.text);
    const bookNow = await entry(t, k, 'book.md');
    const r = await apply(t, k, [{ path: 'book.md', base_sha256: sha('old'), bytes_b64: b64('mine') }]);
    assert.equal(r.status, 409);
    assert.equal(r.json.current_sha256, bookNow.sha256);
    assert.ok(base);
  });

  test('create (base null) and remove work; creating over an existing file and removing with a stale base conflict', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'editor')).key;
    const rel = 'notes/from-sync.md';
    const made = await apply(t, k, [{ path: rel, base_sha256: null, bytes_b64: b64('hello\n') }]);
    assert.equal(made.status, 200, made.text);
    assert.equal((await onDisk(t, rel)).toString('utf8'), 'hello\n');
    assert.equal((await entry(t, k, rel)).sha256, sha(Buffer.from('hello\n')));

    const again = await apply(t, k, [{ path: rel, base_sha256: null, bytes_b64: b64('other') }]);
    assert.equal(again.status, 409, 'creating over an existing file is a conflict');
    assert.equal(again.json.path, rel);
    assert.equal((await onDisk(t, rel)).toString('utf8'), 'hello\n');

    const stale = await apply(t, k, [{ path: rel, base_sha256: 'e'.repeat(64), bytes_b64: null }]);
    assert.equal(stale.status, 409);
    assert.equal(stale.json.current_sha256, sha(Buffer.from('hello\n')));
    await onDisk(t, rel);

    const gone = await apply(t, k, [{ path: rel, base_sha256: sha(Buffer.from('hello\n')), bytes_b64: null }]);
    assert.equal(gone.status, 200, gone.text);
    assert.deepEqual(gone.json.files, [{ path: rel, sha256: null }]);
    await assert.rejects(onDisk(t, rel), { code: 'ENOENT' });
    assert.equal(await entry(t, k, rel), undefined);
  });

  test('viewer and reviewer keys are 403 and write nothing', async () => {
    const t = await boot();
    const before = await onDisk(t, 'book.md');
    for (const role of ['viewer', 'reviewer']) {
      const k = (await makeKey(t, role, `${role} key`)).key;
      const base = await entry(t, k, 'book.md');
      const r = await apply(t, k, [{ path: 'book.md', base_sha256: base.sha256, bytes_b64: b64('nope') }]);
      assert.equal(r.status, 403, `${role}: ${r.text}`);
      assert.equal(r.json.code, 'ROLE');
      const c = await apply(t, k, [{ path: 'notes/x.md', base_sha256: null, bytes_b64: b64('nope') }]);
      assert.equal(c.status, 403, role);
    }
    assert.deepEqual(await onDisk(t, 'book.md'), before);
    await assert.rejects(onDisk(t, 'notes/x.md'), { code: 'ENOENT' });
  });

  test('bad requests are 400 and write nothing: bad path, duplicate path, bad sha, bad base64, remove without a base, empty list, bad JSON', async () => {
    const t = await boot();
    const k = (await makeKey(t, 'editor')).key;
    const before = await onDisk(t, 'book.md');
    const sh = sha(before);
    const cases = [
      [[{ path: '../escape.md', base_sha256: null, bytes_b64: b64('x') }], 'BAD_PATH'],
      [[{ path: '.storyforge/x', base_sha256: null, bytes_b64: b64('x') }], 'BAD_PATH'],
      [[{ path: 'provenance/x', base_sha256: null, bytes_b64: b64('x') }], 'BAD_PATH'],
      [[{ path: 'a.md', base_sha256: null, bytes_b64: b64('x') }, { path: 'a.md', base_sha256: null, bytes_b64: b64('y') }], 'BAD_ARGS'],
      [[{ path: 'book.md', base_sha256: 'short', bytes_b64: b64('x') }], 'BAD_ARGS'],
      [[{ path: 'book.md', base_sha256: sh, bytes_b64: '***' }], 'BAD_ARGS'],
      [[{ path: 'book.md', base_sha256: null, bytes_b64: null }], 'BAD_ARGS'],
      [[], 'BAD_ARGS'],
    ];
    for (const [files, code] of cases) {
      const r = await apply(t, k, files);
      assert.equal(r.status, 400, JSON.stringify(files));
      assert.equal(r.json.code, code, JSON.stringify(files));
    }
    const notJson = await call(t.port, 'POST', `/api/sync/v1/books/${BOOK}/apply`, { guard: false, origin: null, body: '{nope', headers: { authorization: `Bearer ${k}`, 'content-type': 'application/json' } });
    assert.equal(notJson.status, 400);
    const noType = await call(t.port, 'POST', `/api/sync/v1/books/${BOOK}/apply`, { guard: false, origin: null, body: '{"files":[]}', headers: { authorization: `Bearer ${k}` } });
    assert.equal(noType.status, 415);
    assert.deepEqual(await onDisk(t, 'book.md'), before);
    await assert.rejects(onDisk(t, 'a.md'), { code: 'ENOENT' });
    await assert.rejects(fs.readFile(path.join(t.root, '..', 'escape.md')), { code: 'ENOENT' });
  });

  test('the batch is journaled with an actor of kind sync (the key id and name) and one Undo restores it', async () => {
    const t = await boot();
    const made = await makeKey(t, 'editor', 'Writing desk');
    const k = made.key;
    const original = await onDisk(t, SCENE_REL);
    const base = await entry(t, k, SCENE_REL);
    const r = await apply(t, k, [
      { path: SCENE_REL, base_sha256: base.sha256, bytes_b64: b64('replaced by sync\n') },
      { path: 'notes/new-from-sync.md', base_sha256: null, bytes_b64: b64('brand new\n') },
    ]);
    assert.equal(r.status, 200, r.text);
    assert.equal((await onDisk(t, SCENE_REL)).toString('utf8'), 'replaced by sync\n');

    const feed = await t.call('GET', `/api/books/${BOOK}/ai-activity`, { cookie: t.c.owner });
    assert.equal(feed.status, 200, feed.text);
    const item = feed.json.activity.find((i) => i.opId === r.json.op_id);
    assert.ok(item, feed.text);
    assert.equal(item.actor.kind, 'sync');
    assert.equal(item.actor.id, made.record.id);
    assert.equal(item.actor.name, 'Writing desk');
    assert.deepEqual([...item.files].sort(), [SCENE_REL, 'notes/new-from-sync.md'].sort());
    assert.equal(item.undoable, true, 'a batch that created files is undoable');
    assert.equal(item.undone, false);

    const undo = await t.call('POST', `/api/books/${BOOK}/ops/${item.opId}/restore`, { cookie: t.c.owner, body: {} });
    assert.equal(undo.status, 200, undo.text);
    assert.deepEqual(await onDisk(t, SCENE_REL), original, 'the scene is as it was');
    await assert.rejects(onDisk(t, 'notes/new-from-sync.md'), { code: 'ENOENT' }, 'the created file is gone');
    const after2 = await t.call('GET', `/api/books/${BOOK}/ai-activity`, { cookie: t.c.owner });
    assert.equal(after2.json.activity.find((i) => i.opId === item.opId).undone, true);
  });

  test('exactly one sync.apply audit event is written per apply, with the key id as actor and the book as target, and never the key', async () => {
    const t = await boot();
    const made = await makeKey(t, 'editor');
    const base = await entry(t, made.key, SCENE_REL);
    const before = (await auditLines(t)).filter((l) => l.event === 'sync.apply').length;
    assert.equal(before, 0);
    const r = await apply(t, made.key, [{ path: SCENE_REL, base_sha256: base.sha256, bytes_b64: b64('audited\n') }]);
    assert.equal(r.status, 200, r.text);
    const log = await auditLines(t);
    const events = log.filter((l) => l.event === 'sync.apply');
    assert.equal(events.length, 1, JSON.stringify(events));
    assert.equal(events[0].actor, made.record.id);
    assert.equal(events[0].target, BOOK);
    assert.equal(events[0].result, 200);
    assert.equal(JSON.stringify(log).includes(made.key), false);
    // other routes are audited under their own names
    assert.ok(log.some((l) => l.event === 'sync.manifest'));
    // a refused call is audited with its status
    await apply(t, made.key, [{ path: SCENE_REL, base_sha256: 'f'.repeat(64), bytes_b64: b64('x') }]);
    const refused = (await auditLines(t)).filter((l) => l.event === 'sync.apply');
    assert.equal(refused.length, 2);
    assert.equal(refused[1].result, 409);
  });
});

describe('sync host: uploading a book the host does not have', () => {
  const LANTERN = 'book_01V1000000000000000000000B';

  /** A shared-mode server over the multi-book library fixture, with an owner and an editor. */
  async function bootLibrary() {
    const root = await copyFixture('valid/library');
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-shared-data-'));
    const data = await openSharedData(dir);
    const settings = await openSettings(dir);
    const audit = createAudit(dir);
    const gate = createSharedGate({ data, publicUrl: null, bindHost: '127.0.0.1', aiForMembers: () => settings.get().ai_for_members, audit: (e) => audit.append(e) });
    const repository = createFsRepository(root, { watch: false, pollMs: 0 });
    libraryRepos.push(repository);
    await repository.rebuildIndex();
    const server = createServer({ repository, shared: { gate, data, settings, audit: (e) => audit.append(e), publicUrl: null, dir } });
    libraryServers.push(server);
    const port = await listen(server);
    const t = { root, dir, port, c: {}, users: {}, call: (m, p, o) => call(port, m, p, o) };
    const init = await data.initOwner('ilse', 'Ilse');
    const setup = await t.call('POST', '/api/auth/setup', { body: { token: init.token, password: PW } });
    assert.equal(setup.status, 200, setup.text);
    t.c.owner = cookieOf(setup, 'sf_session');
    t.users.owner = setup.json.user;
    const inv = await t.call('POST', '/api/shared/invites', { cookie: t.c.owner, body: { role: 'editor' } });
    const acc = await t.call('POST', '/api/auth/invite/accept', { body: { token: inv.json.link.split('#token=')[1], username: 'editor-user', display_name: 'The editor', password: PW } });
    assert.equal(acc.status, 200, acc.text);
    t.c.editor = cookieOf(acc, 'sf_session');
    return t;
  }

  /** Every file of Lantern Hill, read through the sync routes, with the book id swapped. */
  async function bookFiles(t, key, id) {
    const m = await bearer(t, key, 'GET', `/api/sync/v1/books/${LANTERN}/manifest`);
    assert.equal(m.status, 200, m.text);
    const files = [];
    for (const f of m.json.files) {
      const r = await bearer(t, key, 'GET', `/api/sync/v1/books/${LANTERN}/file?path=${encodeURIComponent(f.path)}`);
      let content = r.json.bytes_b64;
      if (f.path === 'book.md') content = b64(Buffer.from(content, 'base64').toString('utf8').replace(LANTERN, id));
      files.push({ path: f.path, bytes_b64: content });
    }
    return files;
  }

  test('the owner key creates a new book: 201, listed in /books and readable; the same id again is 409 EXISTS; an editor key is 403', async () => {
    const t = await bootLibrary();
    const owner = (await makeKey(t, 'owner')).key;
    const editor = (await makeKey(t, 'editor')).key;
    const files = await bookFiles(t, owner, NEW_BOOK);
    assert.ok(files.length > 2);

    const denied = await bearer(t, editor, 'POST', '/api/sync/v1/books', { folder: 'new-book', files });
    assert.equal(denied.status, 403, denied.text);
    assert.equal((await bearer(t, owner, 'GET', '/api/sync/v1/books')).json.books.some((b) => b.id === NEW_BOOK), false, 'the refusal made nothing');
    await assert.rejects(fs.stat(path.join(t.root, 'new-book')), { code: 'ENOENT' });

    const made = await bearer(t, owner, 'POST', '/api/sync/v1/books', { folder: 'new-book', files });
    assert.equal(made.status, 201, made.text);
    assert.equal(made.json.ok, true);
    assert.equal(made.json.book.id, NEW_BOOK);
    assert.equal((await fs.stat(path.join(t.root, 'new-book', 'book.md'))).isFile(), true);
    const books = await bearer(t, owner, 'GET', '/api/sync/v1/books');
    const listed = books.json.books.find((b) => b.id === NEW_BOOK);
    assert.ok(listed, books.text);
    assert.equal(listed.role, 'owner');
    assert.ok(books.json.books.some((b) => b.id === LANTERN), 'the original is still there');
    const m = await bearer(t, owner, 'GET', `/api/sync/v1/books/${NEW_BOOK}/manifest`);
    assert.equal(m.status, 200, m.text);
    assert.ok(m.json.files.some((f) => f.path === 'book.md'));

    const again = await bearer(t, owner, 'POST', '/api/sync/v1/books', { folder: 'another-folder', files });
    assert.equal(again.status, 409, again.text);
    assert.equal(again.json.code, 'EXISTS');
    await assert.rejects(fs.stat(path.join(t.root, 'another-folder')), { code: 'ENOENT' });
    const log = await auditLines(t);
    assert.equal(log.filter((l) => l.event === 'sync.book-create' && l.result === 201).length, 1);
  });

  test('a new id into a folder that already exists is 409 and the existing folder is untouched', async () => {
    const t = await bootLibrary();
    const owner = (await makeKey(t, 'owner')).key;
    const files = await bookFiles(t, owner, NEW_BOOK);
    const before = await fs.readFile(path.join(t.root, 'lantern-hill', 'book.md'));
    const r = await bearer(t, owner, 'POST', '/api/sync/v1/books', { folder: 'lantern-hill', files });
    assert.equal(r.status, 409, r.text);
    assert.deepEqual(await fs.readFile(path.join(t.root, 'lantern-hill', 'book.md')), before);
  });
});

describe('sync host: bad uploads', () => {
  test('are 400: no folder, a bad folder, no files, no book.md, a bad path, bad base64', async () => {
    const t = await boot();
    const owner = (await makeKey(t, 'owner')).key;
    const good = [{ path: 'book.md', bytes_b64: b64(`---\nid: ${NEW_BOOK}\n---\n`) }];
    const cases = [
      { files: good },
      { folder: 'a/b', files: good },
      { folder: '..', files: good },
      { folder: 'ok', files: [] },
      { folder: 'ok', files: [{ path: 'notes/a.md', bytes_b64: b64('x') }] },
      { folder: 'ok', files: [...good, { path: '../x.md', bytes_b64: b64('x') }] },
      { folder: 'ok', files: [...good, { path: '.storyforge/x', bytes_b64: b64('x') }] },
      { folder: 'ok', files: [{ path: 'book.md', bytes_b64: '%%%' }] },
    ];
    for (const body of cases) {
      const r = await bearer(t, owner, 'POST', '/api/sync/v1/books', body);
      assert.equal(r.status, 400, `${JSON.stringify(body).slice(0, 120)} -> ${r.text}`);
    }
    assert.equal((await bearer(t, owner, 'GET', '/api/sync/v1/books')).json.books.some((b) => b.id === NEW_BOOK), false);
  });
});
