// v3 Phase 9 M5 (ADR 0013): listActivityFeed, the per-book activity feed computed from receipts. Receipt files are written straight into a temp copy of
// valid/salt-orchard (so the times are exact); the repository reads them like any others.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { buildReceipt, receiptPath } from '@storyforge/receipts';
import { createFsRepository } from '../src/index.mjs';
import { copyFixture } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const GHOST = 'book_01S5ZZZZZZZZZZZZZZZZZZZZZZ';
const SCENE = 'scene_01S50000000000000000000003';
const SCENE_PATH = 'manuscript/act-01-low-water/ch-001-the-drowned-rows/0020-the-key.md';
const ENTRY = 'entry_01S5000000000000000000000K';
const THREAD = 'thread_01S5000000000000000000000T';
const MIN = 60 * 1000;
const T0 = Date.UTC(2026, 10, 30, 8, 0, 0);
const SECRET = 'Zebra-quartz secret sentence that must never be in the feed.';

let seq = 0;
async function setup() {
  const root = await copyFixture('valid/salt-orchard');
  const repository = createFsRepository(root, { watch: false, pollMs: 0, clock: () => T0 });
  return { root, repository };
}
/** Write one receipt file. `min` is minutes after T0. */
async function receipt(root, { min, id = SCENE, rel = SCENE_PATH, actor = 'author', operation = 'author.edit', workflow = 'editor', by } = {}) {
  seq += 1;
  const at = new Date(T0 + min * MIN).toISOString();
  const rid = `rcpt_01S5R${String(seq).padStart(21, '0')}`;
  const built = buildReceipt({ id: rid, at, actor, operation, workflow, target: { id, path: rel }, before_sha256: '', after_sha256: '', summary: SECRET, beforeBytes: `${SECRET}\n`, afterBytes: `${SECRET} more\n`,...(by ? { by } : {}) });
  const file = path.join(root, ...receiptPath(at, rid).split('/'));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, built.text);
  return rid;
}
const ILSE = { id: 'usr_01S5000000000000000000000I', name: 'Ilse' };
const EDDIE = { id: 'usr_01S5000000000000000000000E', name: 'Eddie' };

test('unknown book is null; a book with no receipts has an empty feed', async () => {
  const { repository } = await setup();
  assert.equal(await repository.listActivityFeed(GHOST), null);
  assert.deepEqual(await repository.listActivityFeed(BOOK), []);
});

test('rows are newest first, carry the closed field list and never any text', async () => {
  const { root, repository } = await setup();
  const a = await receipt(root, { min: 0, by: ILSE });
  const b = await receipt(root, { min: 120, id: ENTRY, rel: 'codex/characters/pell.md', operation: 'external.change', actor: 'external', workflow: 'watcher' });
  const rows = await repository.listActivityFeed(BOOK);
  assert.deepEqual(rows.map((r) => r.id), [b, a]);
  const [first, second] = rows;
  assert.deepEqual(Object.keys(first).sort(), ['action', 'actor', 'at', 'count', 'id', 'last_at', 'target', 'who', 'workflow']);
  assert.deepEqual(Object.keys(first.target).sort(), ['id', 'kind', 'label', 'path']);
  assert.deepEqual(first.who, { id: null, name: null });
  assert.deepEqual(second.who, { id: ILSE.id, name: 'Ilse' });
  assert.deepEqual([second.actor, second.action, second.workflow, second.count], ['author', 'author.edit', 'editor', 1]);
  assert.equal(second.at, new Date(T0).toISOString());
  assert.equal(second.last_at, second.at);
  assert.equal(JSON.stringify(rows).includes('Zebra-quartz'), false, 'no summary, diff or prompt text');
});

test('folding: the same person, actor, action and target within 30 minutes of the previous receipt make one row', async () => {
  const { root, repository } = await setup();
  await receipt(root, { min: 0, by: ILSE });
  await receipt(root, { min: 25, by: ILSE });
  await receipt(root, { min: 50, by: ILSE }); // 25 from the previous: still the same run
  const newest = await receipt(root, { min: 51, by: ILSE });
  const rows = await repository.listActivityFeed(BOOK);
  assert.equal(rows.length, 1);
  assert.deepEqual([rows[0].count, rows[0].id, rows[0].at, rows[0].last_at], [4, newest, new Date(T0).toISOString(), new Date(T0 + 51 * MIN).toISOString()]);
});

test('folding stops at a gap over 30 minutes, another person, another action or another target', async () => {
  const { root, repository } = await setup();
  await receipt(root, { min: 0, by: ILSE });
  await receipt(root, { min: 31, by: ILSE }); // gap of 31 minutes: a new row
  await receipt(root, { min: 32, by: EDDIE }); // another person
  await receipt(root, { min: 33, by: EDDIE, operation: 'undo', workflow: 'undo' }); // another action
  await receipt(root, { min: 34, by: EDDIE, operation: 'undo', workflow: 'undo', id: ENTRY, rel: 'codex/characters/pell.md' }); // another target
  const rows = await repository.listActivityFeed(BOOK);
  assert.deepEqual(rows.map((r) => r.count), [1, 1, 1, 1, 1]);
  assert.deepEqual(rows.map((r) => r.who.name), ['Eddie', 'Eddie', 'Eddie', 'Ilse', 'Ilse']);
});

test('folding compares anonymous writers by name and id both (null = null folds, a name does not fold with null)', async () => {
  const { root, repository } = await setup();
  await receipt(root, { min: 0 });
  await receipt(root, { min: 1 });
  await receipt(root, { min: 2, by: { name: 'Pat' } });
  const rows = await repository.listActivityFeed(BOOK);
  assert.deepEqual(rows.map((r) => [r.who.id, r.who.name, r.count]), [[null, 'Pat', 1], [null, null, 2]]);
});

test('target kinds come from the id prefix, else from the path', async () => {
  const { root, repository } = await setup();
  const cases = [
    [SCENE, SCENE_PATH, 'scene'],
    [ENTRY, 'codex/characters/pell.md', 'entry'],
    [THREAD, 'planning/threads/brass-key.md', 'thread'],
    ['event_01S5000000000000000000000X', 'planning/timeline/the-flood.md', 'event'],
    ['chap_01S5000000000000000000000X', 'manuscript/act-01-low-water/ch-001-the-drowned-rows/chapter.md', 'chapter'],
    [BOOK, 'book.md', 'book'],
    ['', 'planning/tasks/fix-the-ferry.md', 'task'],
    ['', 'notes/ideas.md', 'note'],
    ['', 'research/tidal-ranges.md', 'note'],
    ['', 'publish/cover.txt', 'file'],
  ];
  let min = 0;
  for (const [id, rel] of cases) await receipt(root, { min: (min += 100), id, rel });
  const rows = await repository.listActivityFeed(BOOK);
  assert.deepEqual(rows.map((r) => r.target.kind).reverse(), cases.map((c) => c[2]));
});

test('labels: the title from resolveRefs where there is one, else the file name without its extension (archived or missing targets too)', async () => {
  const { root, repository } = await setup();
  await receipt(root, { min: 0, id: SCENE, rel: SCENE_PATH });
  await receipt(root, { min: 100, id: THREAD, rel: 'planning/threads/brass-key.md' });
  await receipt(root, { min: 200, id: 'scene_01S50000000000000000000099', rel: 'manuscript/act-01-low-water/ch-001-the-drowned-rows/0099-vanished-scene.md' });
  await receipt(root, { min: 300, id: '', rel: 'publish/cover-notes.txt' });
  const rows = await repository.listActivityFeed(BOOK);
  const [file, gone, thread, scene] = rows.map((r) => r.target.label);
  const titles = await repository.resolveRefs(BOOK, [{ kind: 'scene', id: SCENE }, { kind: 'thread', id: THREAD }]);
  assert.equal(scene, titles[0].title);
  assert.equal(thread, 'The brass key');
  assert.equal(gone, '0099-vanished-scene');
  assert.equal(file, 'cover-notes');
  assert.equal(rows[3].target.path, SCENE_PATH);
});

test('limit counts rows after folding and is clamped to 1..200', async () => {
  const { root, repository } = await setup();
  for (let i = 0; i < 4; i += 1) await receipt(root, { min: i, by: ILSE }); // folds into one row
  for (let i = 0; i < 5; i += 1) await receipt(root, { min: 200 + i * 100, id: ENTRY, rel: 'codex/characters/pell.md', by: EDDIE }); // five rows
  assert.equal((await repository.listActivityFeed(BOOK)).length, 6);
  assert.equal((await repository.listActivityFeed(BOOK, { limit: 3 })).length, 3);
  const all = await repository.listActivityFeed(BOOK, { limit: 6 });
  assert.equal(all.at(-1).count, 4, 'the folded row is one of the six');
  assert.equal((await repository.listActivityFeed(BOOK, { limit: 0 })).length, 1, 'clamped up to 1');
  assert.equal((await repository.listActivityFeed(BOOK, { limit: 5000 })).length, 6, 'clamped down to 200');
});

test('baseline receipts (the snapshot before a first tracked change) are left out', async () => {
  const { root, repository } = await setup();
  await receipt(root, { min: 0, actor: 'system', operation: 'baseline' });
  const edit = await receipt(root, { min: 1, by: ILSE });
  const rows = await repository.listActivityFeed(BOOK);
  assert.deepEqual(rows.map((r) => [r.id, r.action]), [[edit, 'author.edit']]);
});
