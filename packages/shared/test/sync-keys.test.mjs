// ADR 0016: the device sync key store: hash-only storage, per-member keys, the live-key cap, fail-closed on a damaged file, and a throttled last_used.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openSyncKeys, SYNC_KEYS_MAX_PER_USER } from '../src/index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-synckeys-'));
const uid = (n) => `usr_${String(n).padStart(26, '0')}`;
const A = uid(1);
const B = uid(2);
const file = (dir) => path.join(dir, 'sync-keys.json');
/** A clock the test moves by hand. */
const clock = (start = '2030-01-01T00:00:00.000Z') => {
  let t = Date.parse(start);
  return { now: () => new Date(t), advance: (ms) => (t += ms) };
};

test('create returns the key once; list shows public fields only; resolve finds the owner', async () => {
  const dir = tmp();
  const s = await openSyncKeys(dir);
  assert.deepEqual(s.list(A), { ok: true, keys: [] });
  const made = await s.create(A, '  Laptop  ');
  assert.equal(made.ok, true, JSON.stringify(made));
  assert.match(made.key, /^sfs_[A-Za-z0-9_-]{43}$/);
  assert.equal(made.record.name, 'Laptop', 'the name is trimmed');
  assert.match(made.record.id, /^syk_[0-9A-HJKMNP-TV-Z]{26}$/);
  assert.equal(made.record.last_used, null);
  assert.equal(made.record.revoked, null);
  assert.equal('key_hash' in made.record, false);
  assert.equal('key' in made.record, false);
  const listed = s.list(A);
  assert.equal(listed.keys.length, 1);
  assert.deepEqual(Object.keys(listed.keys[0]).sort(), ['created', 'id', 'last_used', 'name', 'revoked']);
  assert.deepEqual(s.list(B), { ok: true, keys: [] }, 'another member sees nothing');
  assert.deepEqual(await s.resolve(made.key), { id: made.record.id, owner: A, name: 'Laptop' });
});

test('only the sha256 is stored: the key never appears in the file', async () => {
  const dir = tmp();
  const s = await openSyncKeys(dir);
  const made = await s.create(A, 'Laptop');
  const raw = fs.readFileSync(file(dir), 'utf8');
  assert.equal(raw.includes(made.key), false);
  assert.equal(raw.includes(made.key.slice(4)), false, 'not even without the prefix');
  const stored = JSON.parse(raw);
  assert.equal(stored.version, 1);
  assert.match(stored.keys[0].key_hash, /^[0-9a-f]{64}$/);
  const again = await openSyncKeys(dir);
  assert.equal((await again.resolve(made.key))?.owner, A, 'survives a reopen');
});

test('resolve refuses unknown, wrongly shaped, non-string and revoked keys', async () => {
  const s = await openSyncKeys(tmp());
  const made = await s.create(A, 'Laptop');
  const wrong = [
    `sfs_${'A'.repeat(43)}`, // right shape, never made
    made.key.slice(4), // no prefix
    `${made.key}x`, // too long
    made.key.slice(0, -1), // too short
    made.key.replace('sfs_', 'sfp_'),
    '',
    null,
    undefined,
    42,
    {},
  ];
  for (const k of wrong) assert.equal(await s.resolve(k), null, String(k));
  assert.notEqual(await s.resolve(made.key), null);
  const rev = await s.revoke(A, made.record.id);
  assert.equal(rev.ok, true);
  assert.notEqual(rev.record.revoked, null);
  assert.equal(await s.resolve(made.key), null, 'a revoked key is refused');
  assert.equal(s.list(A).keys[0].revoked !== null, true, 'revoked keys stay listed');
});

test('revoke: another member\'s key and an unknown id are NOT_FOUND; revoking twice is fine', async () => {
  const s = await openSyncKeys(tmp());
  const made = await s.create(A, 'Laptop');
  const other = await s.revoke(B, made.record.id);
  assert.equal(other.ok, false);
  assert.equal(other.code, 'NOT_FOUND');
  assert.notEqual(await s.resolve(made.key), null, 'the key still works');
  assert.equal((await s.revoke(A, 'syk_00000000000000000000000000')).code, 'NOT_FOUND');
  const first = await s.revoke(A, made.record.id);
  const second = await s.revoke(A, made.record.id);
  assert.equal(second.ok, true);
  assert.equal(second.record.revoked, first.record.revoked, 'the first revoke time is kept');
});

test('BAD_ARGS for a bad owner or name; NAME_TAKEN only among live keys, per member', async () => {
  const s = await openSyncKeys(tmp());
  assert.equal((await s.create('nobody', 'x')).code, 'BAD_ARGS');
  for (const name of ['', '   ', 'x'.repeat(61), 'two\nlines', 42, null, undefined]) {
    const r = await s.create(A, name);
    assert.equal(r.ok, false, String(name));
    assert.equal(r.code, 'BAD_ARGS', String(name));
  }
  assert.equal((await s.create(A, 'x'.repeat(60))).ok, true, '60 characters is the limit');
  const one = await s.create(A, 'Laptop');
  assert.equal((await s.create(A, ' Laptop ')).code, 'NAME_TAKEN', 'compared after trimming');
  assert.equal((await s.create(B, 'Laptop')).ok, true, 'another member may use the name');
  await s.revoke(A, one.record.id);
  assert.equal((await s.create(A, 'Laptop')).ok, true, 'a revoked key frees its name');
});

test('TOO_MANY at the 21st live key; revoking one makes room; the cap is per member', async () => {
  assert.equal(SYNC_KEYS_MAX_PER_USER, 20);
  const s = await openSyncKeys(tmp());
  const ids = [];
  for (let i = 0; i < 20; i++) {
    const r = await s.create(A, `device ${i}`);
    assert.equal(r.ok, true, `key ${i}`);
    ids.push(r.record.id);
  }
  const over = await s.create(A, 'one too many');
  assert.equal(over.ok, false);
  assert.equal(over.code, 'TOO_MANY');
  assert.equal(s.list(A).keys.length, 20, 'nothing was added');
  assert.equal((await s.create(B, 'mine')).ok, true);
  await s.revoke(A, ids[0]);
  assert.equal((await s.create(A, 'one too many')).ok, true);
});

test('list is newest first and includes revoked keys', async () => {
  const c = clock();
  const s = await openSyncKeys(tmp(), { now: c.now });
  const a = await s.create(A, 'first');
  c.advance(1000);
  const b = await s.create(A, 'second');
  await s.revoke(A, a.record.id);
  assert.deepEqual(s.list(A).keys.map((k) => k.name), ['second', 'first']);
  assert.equal(s.list(A).keys[0].id, b.record.id);
});

test('removeOwner drops that member\'s keys (live and revoked) and leaves the others', async () => {
  const dir = tmp();
  const s = await openSyncKeys(dir);
  const a1 = await s.create(A, 'one');
  const a2 = await s.create(A, 'two');
  await s.revoke(A, a2.record.id);
  const b1 = await s.create(B, 'mine');
  assert.deepEqual(await s.removeOwner(A), { ok: true });
  assert.equal(await s.resolve(a1.key), null);
  assert.deepEqual(s.list(A), { ok: true, keys: [] });
  assert.notEqual(await s.resolve(b1.key), null);
  const stored = JSON.parse(fs.readFileSync(file(dir), 'utf8'));
  assert.deepEqual(stored.keys.map((k) => k.owner), [B]);
  assert.deepEqual(await s.removeOwner(uid(9)), { ok: true }, 'a member with no keys is fine');
});

test('a damaged file: SYNC_KEYS_DAMAGED everywhere, resolve is null, and the file is left exactly as it was', async () => {
  const damage = [
    '{ not json',
    '[]',
    '{"version":2,"keys":[]}',
    '{"version":1}',
    JSON.stringify({ version: 1, keys: [{ id: 'syk_00000000000000000000000001', owner: A, name: 'x', key_hash: 'nothex', created: '2030-01-01T00:00:00.000Z', last_used: null, revoked: null }] }),
    JSON.stringify({ version: 1, keys: [{ id: 'syk_00000000000000000000000001', owner: A, name: 'x', key_hash: 'a'.repeat(64), created: '2030-01-01T00:00:00.000Z', last_used: null, revoked: null, extra: 1 }] }),
  ];
  for (const text of damage) {
    const dir = tmp();
    fs.writeFileSync(file(dir), text);
    const s = await openSyncKeys(dir);
    assert.equal(s.list(A).code, 'SYNC_KEYS_DAMAGED', text);
    assert.equal((await s.create(A, 'x')).code, 'SYNC_KEYS_DAMAGED', text);
    assert.equal((await s.revoke(A, 'syk_00000000000000000000000001')).code, 'SYNC_KEYS_DAMAGED', text);
    assert.equal(await s.resolve(`sfs_${'A'.repeat(43)}`), null, text);
    assert.equal((await s.removeOwner(A)).ok, false, text);
    assert.equal(fs.readFileSync(file(dir), 'utf8'), text, `left unchanged: ${text}`);
  }
});

test('a damaged file never lets a previously valid key resolve', async () => {
  const dir = tmp();
  const s = await openSyncKeys(dir);
  const made = await s.create(A, 'Laptop');
  fs.writeFileSync(file(dir), '{ broken');
  const reopened = await openSyncKeys(dir);
  assert.equal(await reopened.resolve(made.key), null);
  assert.equal(fs.readFileSync(file(dir), 'utf8'), '{ broken');
});

test('last_used is touched on first use, then at most once a minute', async () => {
  const dir = tmp();
  const c = clock();
  const s = await openSyncKeys(dir, { now: c.now });
  const made = await s.create(A, 'Laptop');
  const lastUsed = () => s.list(A).keys[0].last_used;
  assert.equal(lastUsed(), null);
  await s.resolve(made.key);
  const first = lastUsed();
  assert.equal(first, c.now().toISOString());
  const mtime = () => fs.readFileSync(file(dir), 'utf8');
  const before = mtime();
  c.advance(59_000);
  await s.resolve(made.key);
  assert.equal(lastUsed(), first, 'under a minute: not touched');
  assert.equal(mtime(), before, 'and the file was not rewritten');
  c.advance(1_000);
  await s.resolve(made.key);
  assert.equal(lastUsed(), c.now().toISOString(), 'a minute later: touched');
  assert.notEqual(lastUsed(), first);
});
