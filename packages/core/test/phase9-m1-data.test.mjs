// v3 Phase 9 M1: the book metadata writer's new keys (draft_version, word_target, planned_chapters / planned_scenes, milestones, cover), book summaries that carry them,
// and setTaskPriority. checkBookMetadata / withBookMetadata are pure; the repository cases run over a temp copy of valid/salt-orchard.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { createFsRepository } from '../src/index.mjs';
import { checkBookMetadata, withBookMetadata } from '../src/fs-writes.mjs';
import { copyFixture } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const SRC = '---\nschema: storyforge.book/v1\ntitle: T\nword_target: 90000\nlanguage: en\n---\nBody stays.\n';
const sha = (b) => createHash('sha256').update(b).digest('hex');

const check = (patch) => checkBookMetadata(patch);
const values = (patch) => {
  const c = check(patch);
  assert.ok(c.ok, JSON.stringify(c));
  return c.values;
};
const apply = (patch, src = SRC) => {
  const r = withBookMetadata(Buffer.from(src, 'utf8'), values(patch));
  assert.ok(r.ok, JSON.stringify(r));
  return { ...r, text: r.buf.toString('utf8') };
};

// ------------------------------------------------------------------------------------------------ checkBookMetadata

test('check: planned_chapters / planned_scenes accept whole numbers and numeric strings; "" and null remove', () => {
  assert.deepEqual(values({ planned_chapters: 30, planned_scenes: '120' }), { planned_chapters: 30, planned_scenes: 120 });
  assert.deepEqual(values({ planned_chapters: ' 7 ' }), { planned_chapters: 7 });
  assert.deepEqual(values({ planned_chapters: '', planned_scenes: null }), { planned_chapters: null, planned_scenes: null });
  assert.deepEqual(values({ planned_chapters: 1 }), { planned_chapters: 1 });
});

test('check: planned_* refuse 0, negatives, fractions, junk text, booleans and absurd sizes, naming the field', () => {
  for (const key of ['planned_chapters', 'planned_scenes']) {
    for (const bad of [0, '0', -1, 1.5, 'abc', '1.5', '-2', true, [], {}, 10_000_001]) {
      const c = check({ [key]: bad });
      assert.equal(c.ok, false, `${key}: ${JSON.stringify(bad)}`);
      assert.equal(c.code, 'BAD_ARGS');
      assert.equal(c.field, key);
    }
  }
});

test('check: word_target allows 0 and numeric strings, refuses negatives and fractions', () => {
  assert.deepEqual(values({ word_target: 0 }), { word_target: 0 });
  assert.deepEqual(values({ word_target: '0' }), { word_target: 0 });
  assert.deepEqual(values({ word_target: '80000' }), { word_target: 80000 });
  assert.deepEqual(values({ word_target: null }), { word_target: null });
  for (const bad of [-1, 2.5, 'lots']) {
    const c = check({ word_target: bad });
    assert.equal(c.ok, false, String(bad));
    assert.equal(c.field, 'word_target');
  }
});

test('check: draft_version is trimmed text up to 32 characters on one line; "" and null remove', () => {
  assert.deepEqual(values({ draft_version: '  Draft 2 ' }), { draft_version: 'Draft 2' });
  assert.deepEqual(values({ draft_version: 'd'.repeat(32) }), { draft_version: 'd'.repeat(32) });
  assert.deepEqual(values({ draft_version: '' }), { draft_version: null });
  assert.deepEqual(values({ draft_version: null }), { draft_version: null });
  for (const bad of ['d'.repeat(33), 'two\nlines', 5]) {
    const c = check({ draft_version: bad });
    assert.equal(c.ok, false, JSON.stringify(bad));
    assert.equal(c.field, 'draft_version');
  }
});

test('check: milestones are normalised (fixed order, only done / done_at / target); an empty map or null removes', () => {
  const v = values({ milestones: { publish: { done: false }, outline: { done: true, done_at: '2026-01-05', target: '' } } });
  assert.deepEqual(Object.keys(v.milestones), ['outline', 'publish']);
  assert.deepEqual(v.milestones, { outline: { done: true, done_at: '2026-01-05' }, publish: { done: false } });
  assert.deepEqual(values({ milestones: { revision: { done: false, target: '2026-12-31', done_at: null } } }).milestones, { revision: { done: false, target: '2026-12-31' } });
  assert.deepEqual(values({ milestones: {} }), { milestones: null });
  assert.deepEqual(values({ milestones: null }), { milestones: null });
});

test('check: milestones refuse an unknown stage, a bad date, a non-boolean done, an unknown inner key and non-objects, field milestones', () => {
  const bads = [
    { proofreading: { done: true } },
    { outline: { done: true, done_at: '2026-02-30' } },
    { outline: { done: true, target: '2026-13-01' } },
    { outline: { done: true, target: 'soon' } },
    { outline: { done: true, target: '2026-1-5' } },
    { outline: { done: 'yes' } },
    { outline: {} },
    { outline: { done: true, note: 'x' } },
    { outline: true },
    { outline: null },
    ['outline'],
    'outline',
    5,
  ];
  for (const bad of bads) {
    const c = check({ milestones: bad });
    assert.equal(c.ok, false, JSON.stringify(bad));
    assert.equal(c.code, 'BAD_ARGS');
    assert.equal(c.field, 'milestones');
  }
  assert.equal(check({ milestones: { outline: { done: true, done_at: '2024-02-29' } } }).ok, true, 'a leap day is a day');
  assert.equal(check({ milestones: { outline: { done: true, done_at: '2025-02-29' } } }).ok, false, 'a non-leap 29 February is not');
});

test('check: cover must be a png / jpg / jpeg / webp / gif path under assets/; "" and null remove', () => {
  assert.deepEqual(values({ cover: 'assets/covers/front.png' }), { cover: 'assets/covers/front.png' });
  assert.deepEqual(values({ cover: ' assets/covers/Front.JPG ' }), { cover: 'assets/covers/Front.JPG' });
  assert.deepEqual(values({ cover: '' }), { cover: null });
  assert.deepEqual(values({ cover: null }), { cover: null });
  for (const bad of ['front.png', 'assets/covers/front.pdf', 'assets/notes.txt', 'assets/../book.md', 'assets/../../x.png', '/assets/a.png', 'assets\\a.png', 'assets/', 'assets/.hidden.png', 'other/a.png', 5, ['assets/a.png']]) {
    const c = check({ cover: bad });
    assert.equal(c.ok, false, JSON.stringify(bad));
    assert.equal(c.field, 'cover');
  }
});

test('check: an unknown key is still refused, and the old keys still work alongside the new', () => {
  const c = check({ title: 'nope' });
  assert.equal(c.ok, false);
  assert.equal(c.field, 'title');
  assert.deepEqual(values({ subtitle: 'S', planned_chapters: 3 }), { subtitle: 'S', planned_chapters: 3 });
});

// ------------------------------------------------------------------------------------------------ withBookMetadata

test('write: numbers are written plain, a milestone map as one JSON line, draft_version as text; the body is untouched', () => {
  const r = apply({ planned_chapters: 30, planned_scenes: '120', word_target: 0, draft_version: 'Draft 2', milestones: { first_draft: { done: false, target: '2026-06-30' }, outline: { done: true, done_at: '2026-01-05' } } });
  assert.equal(r.changed, true);
  assert.match(r.text, /^planned_chapters: 30$/m);
  assert.match(r.text, /^planned_scenes: 120$/m);
  assert.match(r.text, /^word_target: 0$/m, 'a changed word_target is rewritten in place');
  assert.doesNotMatch(r.text, /word_target: 90000/);
  assert.match(r.text, /^draft_version: Draft 2$/m);
  const line = r.text.split('\n').find((l) => l.startsWith('milestones:'));
  assert.ok(line, 'one milestones line');
  assert.deepEqual(JSON.parse(line.slice('milestones: '.length)), { outline: { done: true, done_at: '2026-01-05' }, first_draft: { done: false, target: '2026-06-30' } });
  assert.equal(r.text.split('\n').filter((l) => l.startsWith('milestones:')).length, 1);
  assert.ok(r.text.endsWith('---\nBody stays.\n'));
});

test('write: a milestone line reads back as a valid YAML map (dates stay strings)', async () => {
  const { parse } = await import('yaml');
  const r = apply({ milestones: { outline: { done: true, done_at: '2026-01-05' } } });
  const fm = parse(r.text.split('---')[1]);
  assert.deepEqual(fm.milestones, { outline: { done: true, done_at: '2026-01-05' } });
  assert.equal(typeof fm.milestones.outline.done_at, 'string');
  assert.equal(typeof parse(apply({ draft_version: '2' }).text.split('---')[1]).draft_version, 'string', 'a numeric-looking draft_version stays text');
});

test('write: rewriting the same values changes nothing, byte for byte (numbers, draft_version, milestones in any key order)', () => {
  const patch = { planned_chapters: 30, planned_scenes: 120, draft_version: 'Draft 2', milestones: { outline: { done: true, done_at: '2026-01-05' }, publish: { done: false, target: '2027-01-01' } } };
  const first = apply(patch);
  assert.equal(first.changed, true);
  const second = apply(patch, first.text);
  assert.equal(second.changed, false);
  assert.equal(second.text, first.text);
  const reordered = apply({ milestones: { publish: { target: '2027-01-01', done: false }, outline: { done_at: '2026-01-05', done: true } }, planned_chapters: '30' }, first.text);
  assert.equal(reordered.changed, false);
  assert.equal(reordered.text, first.text);
});

test('write: removal drops the whole line; removing an absent key changes nothing', () => {
  const full = apply({ planned_chapters: 30, draft_version: 'D', milestones: { outline: { done: true } } }).text;
  const out = apply({ planned_chapters: '', draft_version: null, milestones: {} }, full);
  assert.equal(out.changed, true);
  assert.doesNotMatch(out.text, /planned_chapters|draft_version|milestones/);
  assert.equal(out.text, SRC);
  const again = apply({ planned_scenes: null, milestones: null, draft_version: '' });
  assert.equal(again.changed, false);
  assert.equal(again.text, SRC);
});

test('write: changing one milestone date rewrites only the milestones line', () => {
  const a = apply({ milestones: { outline: { done: false, target: '2026-03-01' } } }).text;
  const b = apply({ milestones: { outline: { done: false, target: '2026-04-01' } } }, a);
  assert.equal(b.changed, true);
  const diff = b.text.split('\n').map((l, i) => (l === a.split('\n')[i] ? null : l)).filter(Boolean);
  assert.equal(diff.length, 1);
  assert.match(diff[0], /^milestones: /);
});

// ------------------------------------------------------------------------------------------------ repository

async function repo() {
  const root = await copyFixture('valid/salt-orchard');
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  return { root, repository };
}
const bookMd = (root) => fs.readFile(path.join(root, 'book.md'), 'utf8');

test('setBookMetadata: new keys round trip into listBooks and getBook (milestones null and planned null when absent)', async () => {
  const { root, repository } = await repo();
  const before = (await repository.listBooks())[0];
  assert.equal(before.draft_version, null);
  assert.equal(before.planned_chapters, null);
  assert.equal(before.planned_scenes, null);
  assert.equal(before.milestones, null);
  const patch = { draft_version: 'Draft 3', planned_chapters: 28, planned_scenes: '96', word_target: 0, milestones: { outline: { done: true, done_at: '2026-01-05' }, revision: { done: false, target: '2026-09-01' } } };
  const r = await repository.setBookMetadata(BOOK, patch);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual([...r.changed].sort(), ['draft_version', 'milestones', 'planned_chapters', 'planned_scenes', 'word_target']);
  assert.equal(r.sha256, sha(await fs.readFile(path.join(root, 'book.md'))));
  const want = { draft_version: 'Draft 3', planned_chapters: 28, planned_scenes: 96, milestones: { outline: { done: true, done_at: '2026-01-05' }, revision: { done: false, target: '2026-09-01' } } };
  const pick = (b) => ({ draft_version: b.draft_version, planned_chapters: b.planned_chapters, planned_scenes: b.planned_scenes, milestones: b.milestones });
  assert.deepEqual(pick((await repository.listBooks())[0]), want, 'listBooks');
  assert.deepEqual(pick(await repository.getBook(BOOK)), want, 'getBook');
  await repository.rebuildIndex(BOOK);
  assert.deepEqual(pick((await repository.listBooks())[0]), want, 'listBooks after an index rebuild');
  assert.deepEqual(pick(await repository.getBook(BOOK)), want, 'getBook after an index rebuild');
  // removal brings the nulls back
  const gone = await repository.setBookMetadata(BOOK, { draft_version: '', planned_chapters: null, planned_scenes: '', milestones: {} });
  assert.equal(gone.ok, true);
  assert.deepEqual(pick((await repository.listBooks())[0]), { draft_version: null, planned_chapters: null, planned_scenes: null, milestones: null });
  assert.deepEqual(pick(await repository.getBook(BOOK)), { draft_version: null, planned_chapters: null, planned_scenes: null, milestones: null });
});

test('setBookMetadata: writing the same values again is a no-op that leaves the file untouched', async () => {
  const { root, repository } = await repo();
  const patch = { draft_version: 'D1', planned_chapters: 10, milestones: { outline: { done: true } } };
  assert.equal((await repository.setBookMetadata(BOOK, patch)).ok, true);
  const bytes = await bookMd(root);
  const again = await repository.setBookMetadata(BOOK, patch);
  assert.equal(again.ok, true);
  assert.deepEqual(again.changed, []);
  assert.equal(again.unchanged, true);
  assert.equal(await bookMd(root), bytes);
});

test('setBookMetadata: word_target 0 is allowed and removing it works', async () => {
  const { root, repository } = await repo();
  assert.equal((await repository.setBookMetadata(BOOK, { word_target: 0 })).ok, true);
  assert.match(await bookMd(root), /^word_target: 0$/m);
  assert.equal((await repository.setBookMetadata(BOOK, { word_target: null })).ok, true);
  assert.doesNotMatch(await bookMd(root), /word_target/);
});

test('setBookMetadata: cover must exist in the book (BAD_ARGS, field cover, nothing written); an existing image is set; "" removes', async () => {
  const { root, repository } = await repo();
  const before = await bookMd(root);
  const missing = await repository.setBookMetadata(BOOK, { cover: 'assets/covers/nope.png' });
  assert.equal(missing.ok, false);
  assert.equal(missing.code, 'BAD_ARGS');
  assert.equal(missing.field, 'cover');
  assert.equal(await bookMd(root), before);
  for (const bad of ['book.md', 'assets/../book.md', 'assets/readme.txt', '../x.png']) {
    const r = await repository.setBookMetadata(BOOK, { cover: bad });
    assert.deepEqual([r.ok, r.code, r.field], [false, 'BAD_ARGS', 'cover'], bad);
  }
  assert.equal(await bookMd(root), before);
  await fs.mkdir(path.join(root, 'assets', 'covers'), { recursive: true });
  await fs.writeFile(path.join(root, 'assets', 'covers', 'front.png'), PNG);
  const set = await repository.setBookMetadata(BOOK, { cover: 'assets/covers/front.png' });
  assert.equal(set.ok, true, JSON.stringify(set));
  assert.match(await bookMd(root), /^cover: assets\/covers\/front\.png$/m);
  assert.equal((await repository.listBooks())[0].cover_state, 'image');
  const off = await repository.setBookMetadata(BOOK, { cover: '' });
  assert.equal(off.ok, true);
  assert.doesNotMatch(await bookMd(root), /^cover:/m);
});

test('setBookMetadata: a bad value is BAD_ARGS with the field and writes nothing; a stale base is CONFLICT', async () => {
  const { root, repository } = await repo();
  const before = await bookMd(root);
  for (const [patch, field] of [
    [{ planned_chapters: 0 }, 'planned_chapters'],
    [{ planned_scenes: 'x' }, 'planned_scenes'],
    [{ draft_version: 'x'.repeat(33) }, 'draft_version'],
    [{ milestones: { nope: { done: true } } }, 'milestones'],
    [{ milestones: { outline: { done: true, done_at: '2026-02-30' } } }, 'milestones'],
    // one bad key refuses the whole patch
    [{ planned_chapters: 5, draft_version: 'a\nb' }, 'draft_version'],
  ]) {
    const r = await repository.setBookMetadata(BOOK, patch);
    assert.deepEqual([r.ok, r.code, r.field], [false, 'BAD_ARGS', field], JSON.stringify(patch));
  }
  assert.equal(await bookMd(root), before);
  const stale = await repository.setBookMetadata(BOOK, { planned_chapters: 5 }, { baseSha256: 'f'.repeat(64) });
  assert.deepEqual([stale.ok, stale.code], [false, 'CONFLICT']);
  assert.equal(await bookMd(root), before);
  const unknown = await repository.setBookMetadata('book_01ZZZZZZZZZZZZZZZZZZZZZZZZ', { planned_chapters: 5 });
  assert.deepEqual([unknown.ok, unknown.code], [false, 'NOT_FOUND']);
});

// ------------------------------------------------------------------------------------------------ setTaskPriority

async function withTask(title = 'Fix the eyes') {
  const t = await repo();
  const made = await t.repository.createTask(BOOK, { title });
  assert.equal(made.ok, true, JSON.stringify(made));
  const file = path.join(t.root, ...made.file.split('/'));
  return { ...t, made, file, read: () => fs.readFile(file, 'utf8') };
}

test('tasks: a task with no priority line summarises priority null; GET list carries it', async () => {
  const { repository, made } = await withTask();
  const list = await repository.listTasks(BOOK);
  assert.equal(list.tasks.find((t) => t.id === made.id).priority, null);
  assert.equal((await repository.getTask(BOOK, made.id)).task.priority, null);
});

test('setTaskPriority: set inserts one line right after status; summaries carry it; by id or slug', async () => {
  const { repository, made, read } = await withTask();
  const before = await read();
  const r = await repository.setTaskPriority(BOOK, made.id, 'high');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.priority, 'high');
  assert.equal(r.id, made.id);
  const after = await read();
  const lines = after.split('\n');
  assert.equal(lines[lines.indexOf('status: open') + 1], 'priority: high');
  assert.equal(after.replace('priority: high\n', ''), before, 'nothing else changed');
  assert.equal(r.sha256, sha(Buffer.from(after)));
  assert.equal((await repository.listTasks(BOOK)).tasks[0].priority, 'high');
  assert.equal((await repository.getTask(BOOK, made.id)).task.priority, 'high');
  const bySlug = await repository.setTaskPriority(BOOK, made.slug, 'low');
  assert.equal(bySlug.ok, true);
  assert.equal((await repository.listTasks(BOOK)).tasks[0].priority, 'low');
});

test('setTaskPriority: replace rewrites the one line; the same value again changes nothing', async () => {
  const { repository, made, read } = await withTask();
  await repository.setTaskPriority(BOOK, made.id, 'high');
  const high = await read();
  const r = await repository.setTaskPriority(BOOK, made.id, 'medium');
  assert.equal(r.ok, true);
  const medium = await read();
  assert.equal(medium, high.replace('priority: high', 'priority: medium'));
  assert.equal(medium.split('\n').filter((l) => l.startsWith('priority:')).length, 1);
  const same = await repository.setTaskPriority(BOOK, made.id, 'medium');
  assert.equal(same.ok, true);
  assert.equal(await read(), medium);
});

test('setTaskPriority: null removes the line; removing when there is none is a no-op; the status survives', async () => {
  const { repository, made, read } = await withTask();
  const original = await read();
  assert.equal((await repository.setTaskPriority(BOOK, made.id, null)).ok, true, 'nothing to remove');
  assert.equal(await read(), original);
  await repository.setTaskPriority(BOOK, made.id, 'low');
  await repository.setTaskStatus(BOOK, made.id, 'doing');
  const r = await repository.setTaskPriority(BOOK, made.id, null);
  assert.equal(r.ok, true);
  assert.equal(r.priority, null);
  const text = await read();
  assert.doesNotMatch(text, /^priority:/m);
  assert.match(text, /^status: doing$/m);
  assert.equal((await repository.listTasks(BOOK)).tasks[0].priority, null);
});

test('setTaskPriority: a stale base is CONFLICT and writes nothing; the current base works', async () => {
  const { repository, made, read, file } = await withTask();
  const before = await read();
  const stale = await repository.setTaskPriority(BOOK, made.id, 'high', { baseSha256: 'a'.repeat(64) });
  assert.deepEqual([stale.ok, stale.code], [false, 'CONFLICT']);
  assert.equal(await read(), before);
  const good = await repository.setTaskPriority(BOOK, made.id, 'high', { baseSha256: sha(await fs.readFile(file)) });
  assert.equal(good.ok, true);
  const changedUnderneath = sha(Buffer.from(before));
  const again = await repository.setTaskPriority(BOOK, made.id, 'low', { baseSha256: changedUnderneath });
  assert.deepEqual([again.ok, again.code], [false, 'CONFLICT'], 'the base from before the first edit is now stale');
  assert.match(await read(), /^priority: high$/m);
});

test('setTaskPriority: a bad value is BAD_ARGS, an unknown task or book is NOT_FOUND; nothing is written', async () => {
  const { repository, made, read } = await withTask();
  const before = await read();
  for (const bad of ['urgent', 'High', '', undefined, 3, true]) {
    const r = await repository.setTaskPriority(BOOK, made.id, bad);
    assert.deepEqual([r.ok, r.code], [false, 'BAD_ARGS'], String(bad));
  }
  assert.equal((await repository.setTaskPriority(BOOK, 'note_01ZZZZZZZZZZZZZZZZZZZZZZZZ', 'high')).code, 'NOT_FOUND');
  assert.equal((await repository.setTaskPriority(BOOK, 'no-such-slug', 'high')).code, 'NOT_FOUND');
  assert.equal((await repository.setTaskPriority('book_01ZZZZZZZZZZZZZZZZZZZZZZZZ', made.id, 'high')).code, 'NOT_FOUND');
  assert.equal(await read(), before);
});

test('setTaskPriority: a task whose priority line has a comment is refused REFUSED_UNSIMPLE_FIELD on removal', async () => {
  const { repository, made, read, file } = await withTask();
  await fs.writeFile(file, (await read()).replace(/^status: open$/m, 'status: open\npriority: high # keep'));
  const before = await read();
  const r = await repository.setTaskPriority(BOOK, made.id, null);
  assert.deepEqual([r.ok, r.code], [false, 'REFUSED_UNSIMPLE_FIELD']);
  assert.equal(await read(), before);
});
