// V3-P7 section 3: the extension approval store: one extensions.json, keyed by extension slug, bounded, and never overwritten when damaged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXTENSION_APPROVALS_MAX, approvalProblem, openExtensionApprovals } from '../src/index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-extensions-'));
const file = (dir) => path.join(dir, 'extensions.json');
const SHA = 'a'.repeat(64);
const rec = (over = {}) => ({ version: '1.2.0', manifest_sha256: SHA, contributes: { modes: ['desk'], themes: ['harbour'], layouts: [] }, at: '2026-11-29T10:00:00.000Z', by: 'local', ...over });

test('list and get on a missing file: nothing approved, and no file is created', async () => {
  const dir = tmp();
  const s = await openExtensionApprovals(dir);
  assert.deepEqual(s.list(), { ok: true, approved: {} });
  assert.deepEqual(s.get('revision-pack'), { ok: true, approval: null });
  assert.equal(fs.existsSync(file(dir)), false);
});

test('approve then get and list round-trip, per slug; a second approve replaces; the file has the documented shape', async () => {
  const dir = tmp();
  const s = await openExtensionApprovals(dir);
  assert.deepEqual(await s.approve('revision-pack', rec()), { ok: true });
  assert.deepEqual(s.get('revision-pack'), { ok: true, approval: rec() });
  assert.deepEqual(s.get('other-pack'), { ok: true, approval: null });
  assert.deepEqual(await s.approve('other-pack', rec({ version: '0.1.0' })), { ok: true });
  assert.deepEqual(Object.keys(s.list().approved).sort(), ['other-pack', 'revision-pack']);
  assert.deepEqual(await s.approve('revision-pack', rec({ version: '2.0.0', manifest_sha256: 'b'.repeat(64) })), { ok: true });
  assert.equal(s.get('revision-pack').approval.version, '2.0.0', 'replaced, not merged');
  assert.equal(s.get('other-pack').approval.version, '0.1.0', 'another extension was left alone');
  const onDisk = JSON.parse(fs.readFileSync(file(dir), 'utf8'));
  assert.equal(onDisk.version, 1);
  assert.deepEqual(Object.keys(onDisk.approved).sort(), ['other-pack', 'revision-pack']);
  assert.deepEqual(Object.keys(onDisk.approved['revision-pack']).sort(), ['at', 'by', 'contributes', 'manifest_sha256', 'version']);
});

test('a reopened store reads what was saved', async () => {
  const dir = tmp();
  const s = await openExtensionApprovals(dir);
  await s.approve('revision-pack', rec());
  const again = await openExtensionApprovals(dir);
  assert.deepEqual(again.get('revision-pack'), { ok: true, approval: rec() });
});

test('get and list return copies, and approve stores a copy', async () => {
  const s = await openExtensionApprovals(tmp());
  const r = rec();
  await s.approve('revision-pack', r);
  r.contributes.modes.push('mutated after approve');
  const got = s.get('revision-pack').approval;
  assert.deepEqual(got.contributes.modes, ['desk']);
  got.contributes.modes.push('mutated after get');
  s.list().approved['revision-pack'].version = '9.9.9';
  assert.deepEqual(s.get('revision-pack').approval, rec());
});

test('revoke removes one approval; a missing one is fine and writes nothing', async () => {
  const dir = tmp();
  const s = await openExtensionApprovals(dir);
  assert.deepEqual(await s.revoke('revision-pack'), { ok: true });
  assert.equal(fs.existsSync(file(dir)), false, 'revoking nothing created no file');
  await s.approve('revision-pack', rec());
  await s.approve('other-pack', rec());
  assert.deepEqual(await s.revoke('revision-pack'), { ok: true });
  assert.deepEqual(s.get('revision-pack'), { ok: true, approval: null });
  assert.equal(s.get('other-pack').approval.version, '1.2.0');
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file(dir), 'utf8')).approved), ['other-pack']);
  assert.deepEqual((await openExtensionApprovals(dir)).get('revision-pack'), { ok: true, approval: null });
});

test('bad slugs are refused on every call, and nothing is written', async () => {
  const dir = tmp();
  const s = await openExtensionApprovals(dir);
  for (const slug of ['', 'Bad Slug', '__proto__', 'a--b', '-a', 'a-', 'A', 'a/b', '../x', 42, null, undefined, {}]) {
    assert.equal(s.get(slug).code, 'BAD_ARGS', `get(${String(slug)})`);
    assert.equal((await s.approve(slug, rec())).code, 'BAD_ARGS', `approve(${String(slug)})`);
    assert.equal((await s.revoke(slug)).code, 'BAD_ARGS', `revoke(${String(slug)})`);
  }
  assert.equal(fs.existsSync(file(dir)), false);
  assert.equal(Object.prototype.polluted, undefined);
});

test('bad records are refused and the stored one survives', async () => {
  const dir = tmp();
  const s = await openExtensionApprovals(dir);
  await s.approve('revision-pack', rec());
  const bads = [
    null, undefined, [], 'text', 7, {},
    rec({ version: '' }), rec({ version: 1 }),
    rec({ manifest_sha256: 'A'.repeat(64) }), rec({ manifest_sha256: 'a'.repeat(63) }), rec({ manifest_sha256: undefined }),
    rec({ contributes: null }), rec({ contributes: { modes: [], themes: [] } }), rec({ contributes: { modes: [1], themes: [], layouts: [] } }), rec({ contributes: { modes: 'desk', themes: [], layouts: [] } }),
    rec({ at: '' }), rec({ at: 5 }), rec({ by: undefined }), rec({ by: 5 }),
    rec({ contributes: { modes: ['x'.repeat(20000)], themes: [], layouts: [] } }),
  ];
  for (const bad of bads) {
    const r = await s.approve('revision-pack', bad);
    assert.equal(r.ok, false, JSON.stringify(bad)?.slice(0, 60));
    assert.equal(r.code, 'BAD_ARGS');
    assert.notEqual(approvalProblem(bad), null);
  }
  assert.equal(approvalProblem(rec()), null);
  assert.deepEqual(s.get('revision-pack').approval, rec());
  assert.deepEqual((await openExtensionApprovals(dir)).get('revision-pack').approval, rec(), 'and so does the file');
});

test('EXTENSION_APPROVALS_MAX: a full file takes no new extension, still updates and frees existing ones', async () => {
  const dir = tmp();
  const approved = Object.fromEntries(Array.from({ length: EXTENSION_APPROVALS_MAX }, (_, i) => [`ext-${i}`, rec()]));
  fs.writeFileSync(file(dir), JSON.stringify({ version: 1, approved }));
  const s = await openExtensionApprovals(dir);
  assert.equal(s.get('ext-499').ok, true);
  const full = await s.approve('one-more', rec());
  assert.equal(full.code, 'FULL');
  assert.deepEqual(await s.approve('ext-7', rec({ version: '3.0.0' })), { ok: true }, 'an existing extension can still be approved again');
  assert.deepEqual(await s.revoke('ext-8'), { ok: true });
  assert.deepEqual(await s.approve('one-more', rec()), { ok: true }, 'room again after a revoke');
});

test('a damaged file is refused, never overwritten, and other stores keep working', async () => {
  for (const text of ['{ not json', JSON.stringify([]), JSON.stringify({ version: 2, approved: {} }), JSON.stringify({ version: 1 }), JSON.stringify({ version: 1, approved: { 'Bad Key': rec() } }), JSON.stringify({ version: 1, approved: { 'revision-pack': { version: '1' } } })]) {
    const dir = tmp();
    fs.writeFileSync(file(dir), text);
    const s = await openExtensionApprovals(dir);
    assert.equal(s.list().code, 'EXTENSIONS_DAMAGED', text);
    assert.equal(s.get('revision-pack').code, 'EXTENSIONS_DAMAGED');
    assert.equal((await s.approve('revision-pack', rec())).code, 'EXTENSIONS_DAMAGED');
    assert.equal((await s.revoke('revision-pack')).code, 'EXTENSIONS_DAMAGED');
    assert.equal(fs.readFileSync(file(dir), 'utf8'), text, 'left exactly as it was');
  }
});

test('two approvals at once both land (writes are serialised)', async () => {
  const dir = tmp();
  const s = await openExtensionApprovals(dir);
  await Promise.all(['a-pack', 'b-pack', 'c-pack', 'd-pack'].map((slug) => s.approve(slug, rec())));
  assert.deepEqual(Object.keys((await openExtensionApprovals(dir)).list().approved).sort(), ['a-pack', 'b-pack', 'c-pack', 'd-pack']);
});
