// ADR 0017 in the store: a write made under an actor that carries an agent run id (`aiMadeRun`) gets the `ai_made` mark on item files and is refused (AUTHOR_OWNED) when it
// would change an existing item the author owns; any other write is untouched.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { aiMadeHash, isAiOwned, readAiMade } from '../../format/src/index.mjs';
import { openStore, runAsActor, runAsActorTracked } from '../src/index.mjs';
import { copyFixture, readOrNull, sha256, snapshot } from './helpers.mjs';

const THREAD = 'planning/threads/brass-key.md';
const NEW_THREAD = 'planning/threads/wren-debt.md';
const NEW_CANVAS = 'planning/canvases/world-map.canvas';
const CHAPTER_LIKE = 'manuscript/act-01-low-water/ch-009-new-one/chapter.md';
const ACTOR = { kind: 'plugin', id: 'eph_TESTGRANT', name: 'story-engine', aiMadeRun: 'run-1' };
const thread = (title) => Buffer.from(`---\nschema: storyforge.thread/v1\nid: thread_01S5000000000000000000009Z\nslug: wren-debt\ntitle: ${title}\nkind: promise\nstatus: planned\n---\nBody.\n`, 'utf8');
const canvas = (n) => Buffer.from(`${JSON.stringify({ nodes: Array.from({ length: n }, (_, i) => ({ id: `n${i}`, type: 'text', text: 'x', x: 0, y: 0, width: 10, height: 10 })), edges: [] }, null, '\t')}\n`, 'utf8');

test('an engine write creates an item with a valid ai_made mark, and the journal records the stamped content', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const store = await openStore(root);
  const r = await runAsActor(ACTOR, () => store.create(NEW_THREAD, thread('The debt')));
  assert.equal(r.ok, true, JSON.stringify(r));
  const text = (await fs.readFile(path.join(root, NEW_THREAD))).toString('utf8');
  const mark = readAiMade(text);
  assert.equal(mark?.run, 'run-1');
  assert.equal(mark.sha256, aiMadeHash(text));
  assert.equal(isAiOwned(text), true);
  assert.equal(r.sha256, sha256(Buffer.from(text, 'utf8')), 'the sha the store reports is the stamped content');
  const entry = (await store.journal()).find((e) => e.opId === r.opId);
  assert.equal(entry.files.find((f) => f.rel === NEW_THREAD).after_sha256, sha256(Buffer.from(text, 'utf8')), 'the journal holds the stamped sha');
  assert.equal(entry.actor.aiMadeRun, undefined, 'the run id is not part of the journal actor');
});

test('an engine update of an AI-owned item stays owned with a new hash; after an author edit it is refused and nothing is written', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const store = await openStore(root);
  await runAsActor(ACTOR, () => store.create(NEW_THREAD, thread('The debt')));
  const first = await store.read(NEW_THREAD);
  const u = await runAsActor(ACTOR, () => store.write(NEW_THREAD, thread('The debt, again'), { baseSha256: first.sha256 }));
  assert.equal(u.ok, true, JSON.stringify(u));
  const second = (await fs.readFile(path.join(root, NEW_THREAD))).toString('utf8');
  assert.equal(isAiOwned(second), true);
  assert.notEqual(readAiMade(second).sha256, readAiMade(first.bytes.toString('utf8')).sha256);
  // the author edits it (no actor): the mark no longer matches
  const edited = Buffer.from(second.replace('The debt, again', 'The debt, mine'), 'utf8');
  assert.equal((await store.write(NEW_THREAD, edited, { baseSha256: sha256(Buffer.from(second, 'utf8')) })).ok, true);
  assert.equal(isAiOwned(edited.toString('utf8')), false);
  const before = await snapshot(root);
  const { value, refused } = await runAsActorTracked(ACTOR, () => store.write(NEW_THREAD, thread('Engine wins?'), { baseSha256: sha256(edited) }));
  assert.equal(value.ok, false);
  assert.equal(value.code, 'AUTHOR_OWNED');
  assert.equal(value.path, NEW_THREAD);
  assert.deepEqual(refused, [NEW_THREAD]);
  assert.deepEqual(await snapshot(root), before, 'nothing changed on disk');
});

test('a batch is refused as a whole when one of its files belongs to the author', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const store = await openStore(root);
  const before = await snapshot(root);
  const author = await store.read(THREAD); // a fixture thread has no mark: it is the author's
  const r = await runAsActor(ACTOR, () => store.batch('test', {}, async (tx) => {
    await tx.create(NEW_THREAD, thread('New one'));
    await tx.write(THREAD, Buffer.from(`${author.bytes.toString('utf8')}more\n`, 'utf8'), { baseSha256: author.sha256 });
  }));
  assert.equal(r.ok, false);
  assert.equal(r.code, 'AUTHOR_OWNED');
  assert.deepEqual(await snapshot(root), before);
});

test('canvases carry the mark too, and a canvas the author changed is refused', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const store = await openStore(root);
  const c = await runAsActor(ACTOR, () => store.create(NEW_CANVAS, canvas(1)));
  assert.equal(c.ok, true, JSON.stringify(c));
  const text = (await fs.readFile(path.join(root, NEW_CANVAS))).toString('utf8');
  assert.equal(readAiMade(text, 'canvas')?.run, 'run-1');
  assert.equal(isAiOwned(text, 'canvas'), true);
  const author = canvas(2);
  assert.equal((await store.write(NEW_CANVAS, author, { baseSha256: sha256(Buffer.from(text, 'utf8')) })).ok, true);
  const r = await runAsActor(ACTOR, () => store.write(NEW_CANVAS, canvas(3), { baseSha256: sha256(author) }));
  assert.equal(r.code, 'AUTHOR_OWNED');
});

test('files that are not items (a chapter file, a task, a workspace doc) are neither stamped nor protected', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const store = await openStore(root);
  const doc = Buffer.from('---\nschema: storyforge.task/v1\nid: task_01S50000000000000000000001\ntitle: Look\n---\nx\n', 'utf8');
  assert.equal((await runAsActor(ACTOR, () => store.create('planning/tasks/look.md', doc))).ok, true);
  assert.deepEqual(await readOrNull(path.join(root, 'planning/tasks/look.md')), doc, 'no mark added');
  assert.equal((await runAsActor(ACTOR, () => store.create(CHAPTER_LIKE, Buffer.from('---\nschema: storyforge.chapter/v1\nchapter: 1\n---\n', 'utf8')))).ok, true);
  assert.equal(readAiMade((await fs.readFile(path.join(root, CHAPTER_LIKE))).toString('utf8')), null);
  const plain = await store.read('planning/tasks/look.md');
  assert.equal((await runAsActor(ACTOR, () => store.write('planning/tasks/look.md', Buffer.from(`${doc}y\n`, 'utf8'), { baseSha256: plain.sha256 }))).ok, true);
});

test('a write without an agent run id (an author, or a plain plugin token) is untouched: no mark, no refusal', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const store = await openStore(root);
  const plugin = { kind: 'plugin', id: 'eph_OTHER', name: 'some-plugin' };
  const made = thread('Plain');
  assert.equal((await runAsActor(plugin, () => store.create(NEW_THREAD, made))).ok, true);
  assert.deepEqual(await readOrNull(path.join(root, NEW_THREAD)), made, 'written byte for byte');
  const author = await store.read(THREAD);
  const next = Buffer.from(`${author.bytes.toString('utf8')}more\n`, 'utf8');
  assert.equal((await runAsActor(plugin, () => store.write(THREAD, next, { baseSha256: author.sha256 }))).ok, true);
  assert.equal((await store.write(NEW_THREAD, thread('Author edit'), { baseSha256: sha256(made) })).ok, true);
});

test('moving or removing an author-owned item under an agent grant is refused; its own AI-owned item can be moved', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const store = await openStore(root);
  const author = await store.read(THREAD);
  const gone = await runAsActor(ACTOR, () => store.archive(THREAD, { baseSha256: author.sha256 }));
  assert.equal(gone.code, 'AUTHOR_OWNED');
  assert.ok(await readOrNull(path.join(root, THREAD)));
  await runAsActor(ACTOR, () => store.create(NEW_THREAD, thread('Mine to move')));
  const mine = await store.read(NEW_THREAD);
  assert.equal((await runAsActor(ACTOR, () => store.archive(NEW_THREAD, { baseSha256: mine.sha256 }))).ok, true);
});
