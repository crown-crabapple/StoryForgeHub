// ADR 0007 per-user workspace store: one workspaces.json, keyed by account, bounded, and never overwritten when damaged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WORKSPACE_MAX_BYTES, WORKSPACE_MAX_USERS, openWorkspaces, workspaceProblem } from '../src/index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-workspaces-'));
/** A valid account id: `usr_` and 26 ULID characters (decimal digits are ULID characters). */
const uid = (n) => `usr_${String(n).padStart(26, '0')}`;
const A = uid(1);
const B = uid(2);
const file = (dir) => path.join(dir, 'workspaces.json');
const DOC = { v: 1, mode: 'write', tabs: ['a', 'b'], nested: { open: [1, 2, 3] } };

test('get on a missing file is ok with no workspace', async () => {
  const w = await openWorkspaces(tmp());
  assert.deepEqual(w.get(A), { ok: true, workspace: null });
  assert.deepEqual(w.get('local'), { ok: true, workspace: null });
});

test('set then get round-trips, per owner, and the first save creates the file', async () => {
  const dir = tmp();
  const w = await openWorkspaces(dir);
  assert.deepEqual(await w.set(A, DOC), { ok: true });
  assert.equal(fs.existsSync(file(dir)), true);
  assert.deepEqual(w.get(A), { ok: true, workspace: DOC });
  assert.deepEqual(w.get(B), { ok: true, workspace: null }, 'another owner has nothing');
  assert.deepEqual(await w.set(B, { v: 2, other: true }), { ok: true });
  assert.deepEqual(w.get(A).workspace, DOC, 'saving B left A alone');
  assert.deepEqual(w.get(B).workspace, { v: 2, other: true });
  assert.deepEqual(await w.set('local', { v: 1, who: 'me' }), { ok: true });
  assert.deepEqual(w.get('local').workspace, { v: 1, who: 'me' });
  assert.deepEqual(await w.set(A, { v: 1, replaced: true }), { ok: true });
  assert.deepEqual(w.get(A).workspace, { v: 1, replaced: true }, 'a second save replaces, not merges');
});

test('get returns a copy, and set stores a copy: mutating either never changes the store', async () => {
  const w = await openWorkspaces(tmp());
  const doc = { v: 1, tabs: ['a'] };
  await w.set(A, doc);
  doc.tabs.push('mutated after set');
  const got = w.get(A).workspace;
  assert.deepEqual(got, { v: 1, tabs: ['a'] });
  got.tabs.push('mutated after get');
  got.v = 99;
  assert.deepEqual(w.get(A).workspace, { v: 1, tabs: ['a'] });
});

test('a reopened store reads what was saved', async () => {
  const dir = tmp();
  const w = await openWorkspaces(dir);
  await w.set(A, DOC);
  await w.set(B, { v: 3 });
  const again = await openWorkspaces(dir);
  assert.deepEqual(again.get(A), { ok: true, workspace: DOC });
  assert.deepEqual(again.get(B), { ok: true, workspace: { v: 3 } });
});

test('bad owners are refused on get and set, and nothing is written', async () => {
  const dir = tmp();
  const w = await openWorkspaces(dir);
  const bad = ['', 'usr_short', '__proto__', 'constructor', 'local2', 'Local', ' local', 'usr_' + 'I'.repeat(26), 'usr_' + '0'.repeat(27), uid(1).replace('usr_', 'USR_'), 42, null, undefined, {}];
  for (const owner of bad) {
    const g = w.get(owner);
    assert.equal(g.ok, false, `get(${String(owner)})`);
    assert.equal(g.code, 'BAD_ARGS');
    const s = await w.set(owner, DOC);
    assert.equal(s.ok, false, `set(${String(owner)})`);
    assert.equal(s.code, 'BAD_ARGS');
  }
  assert.equal(fs.existsSync(file(dir)), false, 'no refused set created a file');
  assert.equal(Object.prototype.polluted, undefined);
});

test('bad documents are refused and the stored one survives', async () => {
  const dir = tmp();
  const w = await openWorkspaces(dir);
  await w.set(A, DOC);
  const huge = { v: 1, pad: 'x'.repeat(WORKSPACE_MAX_BYTES + 1) };
  for (const doc of [null, undefined, [], [{ v: 1 }], 'text', 7, true, {}, { v: 0 }, { v: -1 }, { v: '1' }, { v: 1.5 }, { v: null }, huge, Object.create(null)]) {
    const r = await w.set(A, doc);
    assert.equal(r.ok, false, JSON.stringify(doc)?.slice(0, 40));
    assert.equal(r.code, 'BAD_ARGS');
    assert.notEqual(workspaceProblem(doc), null);
  }
  assert.deepEqual(w.get(A).workspace, DOC);
  assert.deepEqual((await openWorkspaces(dir)).get(A).workspace, DOC, 'and so does the file');
});

test('the size limit is exact: 64 KiB of JSON is fine, one byte more is not (bytes, not characters)', async () => {
  const w = await openWorkspaces(tmp());
  const overhead = Buffer.byteLength(JSON.stringify({ v: 1, p: '' }));
  const exact = { v: 1, p: 'x'.repeat(WORKSPACE_MAX_BYTES - overhead) };
  assert.equal(Buffer.byteLength(JSON.stringify(exact)), WORKSPACE_MAX_BYTES);
  assert.equal(workspaceProblem(exact), null);
  assert.deepEqual(await w.set(A, exact), { ok: true });
  assert.equal(workspaceProblem({ v: 1, p: 'x'.repeat(WORKSPACE_MAX_BYTES - overhead + 1) }) === null, false);
  // 3-byte characters: the character count is under the limit, the byte count is over
  const wide = { v: 1, p: '€'.repeat(Math.ceil(WORKSPACE_MAX_BYTES / 3)) };
  assert.ok(JSON.stringify(wide).length < WORKSPACE_MAX_BYTES);
  assert.equal((await w.set(B, wide)).ok, false);
  assert.equal(workspaceProblem({ v: 1 }), null);
  assert.equal(workspaceProblem({ v: 1000000, extra: { deep: [] } }), null);
});

test('WORKSPACE_MAX_USERS: a full file takes no new owner, still updates and frees existing ones', async () => {
  assert.equal(WORKSPACE_MAX_USERS, 1000);
  const dir = tmp();
  const workspaces = Object.fromEntries(Array.from({ length: WORKSPACE_MAX_USERS }, (_, i) => [uid(i + 1), { v: 1, n: i }]));
  fs.writeFileSync(file(dir), JSON.stringify({ version: 1, workspaces }));
  const w = await openWorkspaces(dir);
  assert.equal(w.get(uid(1000)).ok, true);
  const extra = uid(5000);
  const full = await w.set(extra, DOC);
  assert.equal(full.ok, false);
  assert.equal(full.code, 'FULL');
  assert.deepEqual(w.get(extra), { ok: true, workspace: null });
  assert.deepEqual(await w.set(uid(7), { v: 2 }), { ok: true }, 'an existing owner can still save');
  assert.deepEqual(await w.remove(uid(8)), { ok: true });
  assert.deepEqual(await w.set(extra, DOC), { ok: true }, 'room again after a removal');
  assert.deepEqual((await openWorkspaces(dir)).get(extra).workspace, DOC);
});

test('a file with more owners than the limit is damaged', async () => {
  const dir = tmp();
  const workspaces = Object.fromEntries(Array.from({ length: WORKSPACE_MAX_USERS + 1 }, (_, i) => [uid(i + 1), { v: 1 }]));
  fs.writeFileSync(file(dir), JSON.stringify({ version: 1, workspaces }));
  assert.equal((await openWorkspaces(dir)).get(A).code, 'WORKSPACE_DAMAGED');
});

test('remove deletes one owner only; a missing owner is fine and writes nothing', async () => {
  const dir = tmp();
  const w = await openWorkspaces(dir);
  assert.deepEqual(await w.remove(A), { ok: true }, 'nothing stored yet');
  assert.equal(fs.existsSync(file(dir)), false, 'removing a missing owner did not create the file');
  await w.set(A, DOC);
  await w.set(B, { v: 1 });
  assert.deepEqual(await w.remove(A), { ok: true });
  assert.deepEqual(w.get(A), { ok: true, workspace: null });
  assert.deepEqual(w.get(B).workspace, { v: 1 });
  const onDisk = JSON.parse(fs.readFileSync(file(dir), 'utf8'));
  assert.deepEqual(Object.keys(onDisk.workspaces), [B]);
  assert.deepEqual(await w.remove(A), { ok: true }, 'removing twice is fine');
  assert.deepEqual((await openWorkspaces(dir)).get(A).workspace, null);
});

test('a damaged file refuses get, set and remove with WORKSPACE_DAMAGED and is never rewritten', async () => {
  const good = (extra = {}) => JSON.stringify({ version: 1, workspaces: { [A]: { v: 1 } }, ...extra });
  const cases = {
    'invalid JSON': '{ not json',
    'empty file': '',
    'wrong top level (array)': '[]',
    'wrong top level (string)': '"x"',
    'wrong version': JSON.stringify({ version: 2, workspaces: {} }),
    'missing workspaces': JSON.stringify({ version: 1 }),
    'workspaces is an array': JSON.stringify({ version: 1, workspaces: [] }),
    'bad owner key': JSON.stringify({ version: 1, workspaces: { 'usr_short': { v: 1 } } }),
    'proto owner key': '{"version":1,"workspaces":{"__proto__":{"v":1}}}',
    'entry is not an object': JSON.stringify({ version: 1, workspaces: { [A]: 'text' } }),
    'entry without v': JSON.stringify({ version: 1, workspaces: { [A]: { tabs: [] } } }),
    'entry with v 0': JSON.stringify({ version: 1, workspaces: { [A]: { v: 0 } } }),
    'one good entry, one bad': JSON.stringify({ version: 1, workspaces: { [A]: { v: 1 }, [B]: [] } }),
    'entry over the size limit': JSON.stringify({ version: 1, workspaces: { [A]: { v: 1, pad: 'x'.repeat(WORKSPACE_MAX_BYTES) } } }),
  };
  assert.notEqual(good(), '');
  for (const [name, text] of Object.entries(cases)) {
    const dir = tmp();
    fs.writeFileSync(file(dir), text);
    const w = await openWorkspaces(dir); // never throws
    for (const owner of [A, B, 'local']) assert.equal(w.get(owner).code, 'WORKSPACE_DAMAGED', `${name}: get`);
    const g = w.get(A);
    assert.equal(g.ok, false);
    assert.match(g.message, /workspaces\.json/);
    const s = await w.set(A, DOC);
    assert.equal(s.ok, false, `${name}: set`);
    assert.equal(s.code, 'WORKSPACE_DAMAGED');
    const r = await w.remove(A);
    assert.equal(r.ok, false, `${name}: remove`);
    assert.equal(fs.readFileSync(file(dir), 'utf8'), text, `${name}: the file's bytes are unchanged`);
    assert.deepEqual(fs.readdirSync(dir), ['workspaces.json'], `${name}: no stray files`);
  }
});

test('a damaged file also refuses a bad owner as damaged (the file is the first problem), and a valid one still works', async () => {
  const dir = tmp();
  fs.writeFileSync(file(dir), 'garbage');
  const w = await openWorkspaces(dir);
  assert.equal(w.get('').code, 'WORKSPACE_DAMAGED');
  const ok = await openWorkspaces(tmp());
  assert.equal(ok.get('').code, 'BAD_ARGS');
});

test('a "__proto__" key in a document is stored as data and pollutes nothing', async () => {
  const dir = tmp();
  const w = await openWorkspaces(dir);
  const doc = JSON.parse('{"v":1,"__proto__":{"polluted":"yes"},"nested":{"__proto__":{"deep":"yes"}}}');
  assert.deepEqual(await w.set(A, doc), { ok: true });
  const check = (ws) => {
    assert.equal(({}).polluted, undefined);
    assert.equal(({}).deep, undefined);
    assert.equal(ws.polluted, undefined, 'not inherited');
    assert.equal(Object.getPrototypeOf(ws), Object.prototype);
    assert.deepEqual(Object.getOwnPropertyDescriptor(ws, '__proto__')?.value, { polluted: 'yes' }, 'kept as an own data key');
    assert.deepEqual(Object.getOwnPropertyDescriptor(ws.nested, '__proto__')?.value, { deep: 'yes' });
  };
  check(w.get(A).workspace);
  check((await openWorkspaces(dir)).get(A).workspace);
  assert.equal(Object.prototype.polluted, undefined);
});

test('concurrent sets for two owners both persist', async () => {
  const dir = tmp();
  const w = await openWorkspaces(dir);
  const results = await Promise.all([w.set(A, { v: 1, who: 'a' }), w.set(B, { v: 1, who: 'b' }), w.set('local', { v: 1, who: 'l' }), w.set(A, { v: 2, who: 'a2' })]);
  assert.deepEqual(results, [{ ok: true }, { ok: true }, { ok: true }, { ok: true }]);
  const again = await openWorkspaces(dir);
  assert.deepEqual(again.get(A).workspace, { v: 2, who: 'a2' }, 'the later save of the same owner wins');
  assert.deepEqual(again.get(B).workspace, { v: 1, who: 'b' });
  assert.deepEqual(again.get('local').workspace, { v: 1, who: 'l' });
});

test('two sets and a remove issued together leave the file consistent with memory', async () => {
  const dir = tmp();
  const w = await openWorkspaces(dir);
  await w.set(A, { v: 1 });
  await Promise.all([w.set(B, { v: 1, b: true }), w.remove(A)]);
  const again = await openWorkspaces(dir);
  assert.deepEqual(again.get(A).workspace, null);
  assert.deepEqual(again.get(B).workspace, { v: 1, b: true });
});
