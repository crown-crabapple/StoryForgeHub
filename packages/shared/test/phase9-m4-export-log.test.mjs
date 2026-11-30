// Phase 9 M4: the export history store: bounded, newest first, owner-filtered, content-free, and never overwritten when damaged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EXPORT_LOG_FORMATS, EXPORT_LOG_MAX_PER_BOOK, exportRowProblem, openExportLog } from '../src/index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-exportlog-'));
const uid = (n) => `usr_${String(n).padStart(26, '0')}`;
const A = uid(1);
const B = uid(2);
const BOOK = 'my-book';
const file = (dir) => path.join(dir, 'export-log.json');
const row = (extra = {}) => ({
  owner: A,
  book: BOOK,
  edition: 'first-edition',
  format: 'epub',
  include: 'manuscript',
  filename: 'my-book.epub',
  bytes: 12345,
  outcome: 'completed',
  ...extra,
});

test('add then list: newest first, the file is created, id and time are filled in', async () => {
  const dir = tmp();
  const s = await openExportLog(dir);
  assert.deepEqual(s.list(BOOK, {}), { ok: true, rows: [] });
  const first = await s.add(BOOK, row());
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.match(first.row.id, /^exp_[0-9a-f]{12}$/);
  assert.equal(new Date(first.row.at).toISOString(), first.row.at);
  assert.equal(fs.existsSync(file(dir)), true);
  const second = await s.add(BOOK, row({ format: 'pdf', edition: null, bytes: null, outcome: 'failed' }));
  assert.equal(second.ok, true, JSON.stringify(second));
  const listed = s.list(BOOK, {}).rows;
  assert.deepEqual(listed.map((r) => r.id), [second.row.id, first.row.id]);
  assert.deepEqual(s.list(BOOK, { limit: 1 }).rows.map((r) => r.id), [second.row.id]);
  assert.deepEqual((await openExportLog(dir)).list(BOOK, {}).rows, listed, 'survives a reopen');
  assert.deepEqual(s.list('other-book', {}).rows, []);
});

test('list filters by owner when given, and returns copies', async () => {
  const s = await openExportLog(tmp());
  await s.add(BOOK, row({ owner: A }));
  await s.add(BOOK, row({ owner: B }));
  await s.add(BOOK, row({ owner: 'local' }));
  assert.equal(s.list(BOOK, {}).rows.length, 3);
  assert.deepEqual(s.list(BOOK, { owner: B }).rows.map((r) => r.owner), [B]);
  s.list(BOOK, {}).rows[0].filename = 'changed.epub';
  assert.equal(s.list(BOOK, {}).rows[0].filename, 'my-book.epub');
});

test('at most 200 rows per book; the oldest are dropped', async () => {
  const s = await openExportLog(tmp());
  const ids = [];
  for (let i = 0; i < EXPORT_LOG_MAX_PER_BOOK + 3; i += 1) ids.push((await s.add(BOOK, row({ bytes: i }))).row.id);
  const rows = s.list(BOOK, {}).rows;
  assert.equal(EXPORT_LOG_MAX_PER_BOOK, 200);
  assert.equal(rows.length, 200);
  assert.equal(rows[0].id, ids.at(-1));
  assert.equal(rows.at(-1).id, ids[3]);
  await s.add('book-two', row());
  assert.equal(s.list(BOOK, {}).rows.length, 200, 'another book does not touch the cap');
});

test('a row with an unknown key is refused, and nothing is stored', async () => {
  const dir = tmp();
  const s = await openExportLog(dir);
  for (const extra of [{ content: 'chapter text' }, { text: 'x' }, { data: 'AAAA' }, { path: 'C:/x' }, { code: 'X' }]) {
    const r = await s.add(BOOK, row(extra));
    assert.equal(r.ok, false, JSON.stringify(extra));
    assert.equal(r.code, 'BAD_ARGS');
  }
  assert.deepEqual(s.list(BOOK, {}).rows, []);
  assert.equal(fs.existsSync(file(dir)), false);
});

test('shape checks: every field refuses bad values, every key is required', async () => {
  const s = await openExportLog(tmp());
  const bad = [
    { id: 'exp_1' }, { id: 'EXP_000000000001' }, { id: 'run_000000000001' },
    { at: 'yesterday' }, { at: '2026-11-01' }, { at: 5 },
    { owner: 'someone' }, { owner: 'usr_short' }, { owner: null },
    { book: 'Not A Slug' }, { book: '' }, { book: 'a'.repeat(101) }, { book: 5 },
    { edition: 'Not A Slug' }, { edition: '' }, { edition: 'a'.repeat(61) }, { edition: 5 },
    { format: 'rtf' }, { format: 'html' }, { format: 'EPUB' }, { format: null },
    { include: 'all' }, { include: null },
    { filename: '' }, { filename: 'a'.repeat(256) }, { filename: 'a/b.epub' }, { filename: 'a\\b.epub' }, { filename: 'a\nb.epub' },
    { filename: 'a\tb.epub' }, { filename: 'a\u0000b.epub' }, { filename: 5 },
    { bytes: -1 }, { bytes: 1.5 }, { bytes: '10' }, { bytes: NaN },
    { outcome: 'done' }, { outcome: null },
  ];
  for (const extra of bad) assert.equal((await s.add(BOOK, row(extra))).ok, false, JSON.stringify(extra));
  for (const k of ['owner', 'book', 'edition', 'format', 'include', 'filename', 'bytes', 'outcome']) {
    const r = row();
    delete r[k];
    assert.equal((await s.add(BOOK, r)).ok, false, `${k} is required`);
  }
  assert.equal((await s.add(BOOK, 'text')).ok, false);
  assert.equal((await s.add('', row())).ok, false);
  assert.deepEqual(s.list(BOOK, {}).rows, []);
  for (const format of EXPORT_LOG_FORMATS) assert.equal((await s.add(BOOK, row({ format }))).ok, true, format);
  for (const include of ['manuscript', 'summary', 'evidence']) assert.equal((await s.add(BOOK, row({ include }))).ok, true, include);
  for (const outcome of ['completed', 'failed', 'cancelled']) assert.equal((await s.add(BOOK, row({ outcome }))).ok, true, outcome);
  assert.equal((await s.add(BOOK, row({ owner: 'local', edition: null, bytes: 0, filename: 'My Book (v2).epub' }))).ok, true);
  assert.equal(exportRowProblem(row({ id: 'exp_0123456789ab', at: '2026-11-01T00:00:00.000Z' })), null);
});

test('removeOwner drops one person everywhere; a missing owner is fine and writes nothing', async () => {
  const dir = tmp();
  const s = await openExportLog(dir);
  assert.deepEqual(await s.removeOwner(A), { ok: true });
  assert.equal(fs.existsSync(file(dir)), false);
  await s.add(BOOK, row({ owner: A }));
  await s.add(BOOK, row({ owner: B }));
  await s.add('book-two', row({ owner: A }));
  assert.deepEqual(await s.removeOwner(A), { ok: true });
  assert.deepEqual(s.list(BOOK, {}).rows.map((r) => r.owner), [B]);
  assert.deepEqual(s.list('book-two', {}).rows, []);
  assert.deepEqual((await openExportLog(dir)).list(BOOK, {}).rows.map((r) => r.owner), [B]);
});

test('a save failure rolls the in-memory list back', async () => {
  const base = tmp();
  const dir = path.join(base, 'data');
  fs.mkdirSync(dir);
  const s = await openExportLog(dir);
  const ok = await s.add(BOOK, row());
  assert.equal(ok.ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.writeFileSync(dir, 'a file where the folder was');
  await assert.rejects(() => s.add(BOOK, row({ format: 'pdf' })));
  await assert.rejects(() => s.add('book-two', row()));
  assert.deepEqual(s.list(BOOK, {}).rows.map((r) => r.id), [ok.row.id], 'the failed add is not listed');
  assert.deepEqual(s.list('book-two', {}).rows, []);
});

test('a damaged file refuses everything with EXPORT_LOG_DAMAGED and is never rewritten', async () => {
  const one = { id: 'exp_000000000001', at: '2026-11-01T00:00:00.000Z', ...row() };
  const cases = {
    'invalid JSON': '{ not json',
    'empty file': '',
    'wrong top level': '[]',
    'wrong version': JSON.stringify({ version: 2, books: {} }),
    'a row with content': JSON.stringify({ version: 1, books: { [BOOK]: [{ ...one, content: 'secret prose' }] } }),
    'a row with a bad format': JSON.stringify({ version: 1, books: { [BOOK]: [{ ...one, format: 'rtf' }] } }),
    'too many rows': JSON.stringify({ version: 1, books: { [BOOK]: Array.from({ length: 201 }, () => one) } }),
  };
  for (const [name, text] of Object.entries(cases)) {
    const dir = tmp();
    fs.writeFileSync(file(dir), text);
    const s = await openExportLog(dir);
    assert.equal(s.list(BOOK, {}).code, 'EXPORT_LOG_DAMAGED', name);
    assert.equal((await s.add(BOOK, row())).code, 'EXPORT_LOG_DAMAGED', name);
    assert.equal((await s.removeOwner(A)).ok, false, name);
    assert.equal(fs.readFileSync(file(dir), 'utf8'), text, `${name}: left as it is`);
  }
  const dir = tmp();
  fs.writeFileSync(file(dir), JSON.stringify({ version: 1, books: { [BOOK]: [one] } }));
  assert.equal((await openExportLog(dir)).list(BOOK, {}).rows.length, 1, 'a valid file loads');
});
