// v3 Phase 9 M2: editorial passes (planning/passes/<slug>.md), the deferred review list (planning/review/deferred.md) and chapter ids in the book outline.
// Everything runs through the repository over a temp copy of valid/salt-orchard; the clock is a stub, so created / at never depend on today's date.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@storyforge/format';
import { createFsRepository } from '../src/index.mjs';
import { copyFixture } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const CHAP_PROLOGUE = 'chap_01S5000000000000000000000D';
const CHAP_ONE = 'chap_01S5000000000000000000000E';
const CHAP_TWO = 'chap_01S5000000000000000000000F';
const T0 = Date.UTC(2026, 10, 20, 8, 0, 0); // 2026-11-20T08:00:00.000Z
const sha = (b) => createHash('sha256').update(b).digest('hex');
const plain = (v) => JSON.parse(JSON.stringify(v));

async function setup() {
  const root = await copyFixture('valid/salt-orchard');
  const clock = { t: T0 };
  const repository = createFsRepository(root, { watch: false, pollMs: 0, clock: () => clock.t });
  return { root, repository, clock, tick: (ms = 60_000) => (clock.t += ms) };
}
const file = (root, rel) => path.join(root, ...rel.split('/'));
const read = (root, rel) => fs.readFile(file(root, rel), 'utf8');
const readBytes = (root, rel) => fs.readFile(file(root, rel));
const exists = (root, rel) => fs.stat(file(root, rel)).then(() => true, () => false);
const errors = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code}|${d.file}|${d.location}`);
const fmId = (text) => /^id: (note_[0-9A-Z]{26})$/m.exec(text)?.[1];
const REF_A = 'task:fix-arrival-eyes';
const REF_B = 'suggestion:sug_01ABC';
const REF_C = 'continuity:cf1-e85d78f4354c4ffc';

// ------------------------------------------------------------------------------------------------ createPass

test('createPass: slug from the title, file under planning/passes/, active, created from the clock, empty lists, valid library', async () => {
  const { root, repository } = await setup();
  const r = await repository.createPass(BOOK, { title: 'Continuity sweep' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.slug, 'continuity-sweep');
  assert.equal(r.file, 'planning/passes/continuity-sweep.md');
  assert.match(r.id, /^note_[0-9A-Z]{26}$/);
  const text = await read(root, r.file);
  assert.equal(fmId(text), r.id);
  assert.match(text, /^schema: storyforge\.pass\/v1$/m);
  const [p] = await repository.listPasses(BOOK);
  assert.deepEqual(
    { slug: p.slug, title: p.title, status: p.status, created: p.created, goals: p.goals, chapters_reviewed: p.chapters_reviewed, items: p.items, path: p.path },
    { slug: 'continuity-sweep', title: 'Continuity sweep', status: 'active', created: '2026-11-20T08:00:00.000Z', goals: [], chapters_reviewed: [], items: [], path: r.file },
  );
  assert.equal(p.sha256, sha(await readBytes(root, r.file)));
  assert.deepEqual(await errors(root), []);
});

test('createPass: goals are kept (trimmed, done defaults to false); a title with quotes, a colon and non-ASCII round-trips exactly', async () => {
  const { root, repository } = await setup();
  const title = 'He said "hi": a — b 潮';
  const r = await repository.createPass(BOOK, { title: `  ${title}  `, goals: [{ text: '  Check eyes ', done: true }, { text: 'Fix: the tide' }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  const [p] = await repository.listPasses(BOOK);
  assert.equal(p.title, title);
  assert.deepEqual(p.goals, [{ text: 'Check eyes', done: true }, { text: 'Fix: the tide', done: false }]);
  assert.deepEqual(await errors(root), []);
});

test('createPass: a taken slug gets -2, -3; an archived pass keeps its slug taken', async () => {
  const { root, repository, tick } = await setup();
  const a = await repository.createPass(BOOK, { title: 'Pass' });
  tick();
  const b = await repository.createPass(BOOK, { title: 'Pass' });
  tick();
  const c = await repository.createPass(BOOK, { title: 'Pass' });
  assert.deepEqual([a.slug, b.slug, c.slug], ['pass', 'pass-2', 'pass-3']);
  const arch = await repository.archivePass(BOOK, 'pass-2');
  assert.equal(arch.ok, true, JSON.stringify(arch));
  tick();
  const d = await repository.createPass(BOOK, { title: 'Pass' });
  assert.equal(d.slug, 'pass-4', 'pass-2 is archived but still taken');
  assert.ok(await exists(root, 'archive/planning/passes/pass-2.md'));
  const e = await repository.archivePass(BOOK, 'pass');
  assert.equal(e.ok, true);
  tick();
  assert.equal((await repository.createPass(BOOK, { title: 'Pass' })).slug, 'pass-5');
  assert.deepEqual(await errors(root), []);
});

test('createPass: a title with no letters still gets a slug; a very long title is cut to a usable slug', async () => {
  const { repository } = await setup();
  const odd = await repository.createPass(BOOK, { title: '!!!' });
  assert.equal(odd.ok, true, JSON.stringify(odd));
  assert.match(odd.slug, /^[0-9a-z-]+$/);
  const long = await repository.createPass(BOOK, { title: `${'word '.repeat(24)}end`.slice(0, 120) });
  assert.equal(long.ok, true, JSON.stringify(long));
  assert.ok(long.slug.length <= 60 && !long.slug.endsWith('-'), long.slug);
});

test('createPass: BAD_ARGS for no title, a blank, multi-line, control-character or over-120 title; the 120-character title is fine; nothing is written', async () => {
  const { root, repository } = await setup();
  for (const title of [undefined, null, '', '   ', 'a\nb', 'a\u0007b', 'x'.repeat(121), 5, {}]) {
    const r = await repository.createPass(BOOK, { title });
    assert.equal(r.ok, false, JSON.stringify(title));
    assert.equal(r.code, 'BAD_ARGS');
    assert.equal(r.field, 'title');
  }
  assert.equal((await repository.createPass(BOOK, {})).code, 'BAD_ARGS');
  assert.equal(await exists(root, 'planning/passes'), false, 'no folder was made');
  assert.equal((await repository.createPass(BOOK, { title: 'x'.repeat(120) })).ok, true);
});

test('createPass: BAD_ARGS for bad goals (empty, blank, too long, multi-line text, done not a bool, not a list, over 30); exactly 30 and a 200-character text are fine', async () => {
  const { root, repository } = await setup();
  const bad = [
    [{ text: '' }], [{ text: '   ' }], [{ text: 'x'.repeat(201) }], [{ text: 'a\nb' }], [{ text: 5 }], ['just text'], [null], [{ text: 'ok', done: 'yes' }], [{ text: 'ok', done: 1 }],
    'goals', {}, Array.from({ length: 31 }, (_, i) => ({ text: `g${i}` })),
  ];
  for (const goals of bad) {
    const r = await repository.createPass(BOOK, { title: 'T', goals });
    assert.equal(r.code, 'BAD_ARGS', JSON.stringify(goals).slice(0, 60));
    assert.equal(r.field, 'goals');
  }
  assert.equal(await exists(root, 'planning/passes'), false);
  assert.equal((await repository.createPass(BOOK, { title: 'T', goals: Array.from({ length: 30 }, (_, i) => ({ text: `g${i}` })) })).ok, true);
  assert.equal((await repository.createPass(BOOK, { title: 'T2', goals: [{ text: 'x'.repeat(200) }] })).ok, true);
  assert.deepEqual(await errors(root), []);
});

test('createPass: NOT_FOUND for an unknown book; listPasses and getDeferred answer null for it', async () => {
  const { repository } = await setup();
  const ghost = 'book_01S5ZZZZZZZZZZZZZZZZZZZZZZ';
  assert.equal((await repository.createPass(ghost, { title: 'T' })).code, 'NOT_FOUND');
  assert.equal(await repository.listPasses(ghost), null);
  assert.equal(await repository.getDeferred(ghost), null);
  assert.equal((await repository.updatePass(ghost, 'x', { title: 'T' })).code, 'NOT_FOUND');
  assert.equal((await repository.archivePass(ghost, 'x')).code, 'NOT_FOUND');
  assert.equal((await repository.setDeferred(ghost, REF_A, true)).code, 'NOT_FOUND');
});

// ------------------------------------------------------------------------------------------------ listPasses

test('listPasses: empty before any pass; newest first by created, then by title; archived passes are not listed', async () => {
  const { repository, clock, tick } = await setup();
  assert.deepEqual(await repository.listPasses(BOOK), []);
  await repository.createPass(BOOK, { title: 'First' });
  tick();
  await repository.createPass(BOOK, { title: 'Second' });
  tick();
  await repository.createPass(BOOK, { title: 'Third' });
  assert.deepEqual((await repository.listPasses(BOOK)).map((p) => p.title), ['Third', 'Second', 'First']);
  // two with the same created time: title order
  const t = clock.t;
  await repository.createPass(BOOK, { title: 'Beta' });
  clock.t = t;
  await repository.createPass(BOOK, { title: 'Alpha' });
  assert.deepEqual((await repository.listPasses(BOOK)).map((p) => p.title).slice(0, 2), ['Alpha', 'Beta']);
  await repository.archivePass(BOOK, 'third');
  assert.ok(!(await repository.listPasses(BOOK)).some((p) => p.slug === 'third'));
});

// ------------------------------------------------------------------------------------------------ updatePass

async function onePass(extra = {}) {
  const ctx = await setup();
  const made = await repository_create(ctx, extra);
  return { ...ctx, made };
}
async function repository_create(ctx, extra) {
  const r = await ctx.repository.createPass(BOOK, { title: 'Sweep', ...extra });
  assert.equal(r.ok, true, JSON.stringify(r));
  ctx.tick();
  return r;
}
const current = async (ctx) => (await ctx.repository.listPasses(BOOK)).find((p) => p.slug === 'sweep');

test('updatePass: title, status, goals, chapters_reviewed and items each change only that field; each list replaces the old one', async () => {
  const ctx = await onePass({ goals: [{ text: 'old goal' }] });
  const { repository, root } = ctx;
  const base = await current(ctx);
  const upd = async (patch) => {
    const r = await repository.updatePass(BOOK, 'sweep', patch);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.unchanged, undefined);
    return current(ctx);
  };
  const keep = (p, ...skip) => Object.fromEntries(Object.entries(p).filter(([k]) => !['sha256', ...skip].includes(k)));

  let p = await upd({ title: 'Renamed sweep' });
  assert.equal(p.title, 'Renamed sweep');
  assert.deepEqual(keep(p, 'title'), keep(base, 'title'));
  assert.equal(p.slug, 'sweep', 'the slug and file name do not follow the title');
  assert.ok(await exists(root, 'planning/passes/sweep.md'));

  const before = p;
  p = await upd({ status: 'done' });
  assert.equal(p.status, 'done');
  assert.deepEqual(keep(p, 'status'), keep(before, 'status'));
  p = await upd({ status: 'active' });
  assert.equal(p.status, 'active');

  p = await upd({ goals: [{ text: 'new one', done: true }, { text: 'new two' }] });
  assert.deepEqual(p.goals, [{ text: 'new one', done: true }, { text: 'new two', done: false }], 'the old goal is replaced');
  p = await upd({ goals: [] });
  assert.deepEqual(p.goals, []);

  p = await upd({ chapters_reviewed: [CHAP_ONE, CHAP_TWO] });
  assert.deepEqual(p.chapters_reviewed, [CHAP_ONE, CHAP_TWO]);
  p = await upd({ chapters_reviewed: [CHAP_PROLOGUE, CHAP_PROLOGUE] });
  assert.deepEqual(p.chapters_reviewed, [CHAP_PROLOGUE], 'duplicates are dropped; the old list is replaced');

  p = await upd({ items: [REF_A, REF_B, REF_C] });
  assert.deepEqual(p.items, [REF_A, REF_B, REF_C]);
  p = await upd({ items: [REF_B] });
  assert.deepEqual(p.items, [REF_B]);
  assert.deepEqual(p.chapters_reviewed, [CHAP_PROLOGUE], 'other lists untouched');
  assert.equal(p.created, base.created, 'created is never changed');
  assert.deepEqual(await errors(root), []);
});

test('updatePass: several fields in one call; the id and the body are kept', async () => {
  const ctx = await onePass();
  const { repository, root } = ctx;
  const rel = 'planning/passes/sweep.md';
  const id = fmId(await read(root, rel));
  await fs.appendFile(file(root, rel), 'My notes for this pass.\n\nSecond paragraph.\n');
  const r = await repository.updatePass(BOOK, 'sweep', { status: 'done', items: [REF_A], title: 'Done sweep' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const text = await read(root, rel);
  assert.equal(fmId(text), id);
  assert.ok(text.endsWith('My notes for this pass.\n\nSecond paragraph.\n'), 'body kept');
  const p = await current(ctx);
  assert.deepEqual([p.status, p.title, p.items], ['done', 'Done sweep', [REF_A]]);
  assert.equal(r.sha256, sha(await readBytes(root, rel)));
});

test('updatePass: the same values again is unchanged and leaves the file byte for byte alone', async () => {
  const ctx = await onePass({ goals: [{ text: 'a', done: true }] });
  const { repository, root } = ctx;
  await repository.updatePass(BOOK, 'sweep', { items: [REF_A], chapters_reviewed: [CHAP_ONE] });
  const before = await readBytes(root, 'planning/passes/sweep.md');
  const r = await repository.updatePass(BOOK, 'sweep', { title: 'Sweep', status: 'active', goals: [{ text: 'a', done: true }], items: [REF_A], chapters_reviewed: [CHAP_ONE] });
  assert.equal(r.ok, true);
  assert.equal(r.unchanged, true);
  assert.equal(r.sha256, sha(before));
  assert.ok((await readBytes(root, 'planning/passes/sweep.md')).equals(before));
});

test('updatePass: BAD_ARGS for an unknown key (naming it), an empty patch, a non-object patch, and bad values per field; nothing is written', async () => {
  const ctx = await onePass();
  const { repository, root } = ctx;
  const before = await readBytes(root, 'planning/passes/sweep.md');
  for (const key of ['slug', 'id', 'created', 'body', 'colour']) {
    const r = await repository.updatePass(BOOK, 'sweep', { [key]: 'x' });
    assert.equal(r.code, 'BAD_ARGS', key);
    assert.equal(r.field, key);
  }
  assert.equal((await repository.updatePass(BOOK, 'sweep', { title: 'ok', colour: 'x' })).code, 'BAD_ARGS', 'one bad key spoils the whole patch');
  assert.equal((await repository.updatePass(BOOK, 'sweep', {})).code, 'BAD_ARGS');
  for (const patch of [null, [], 'title', 5]) assert.equal((await repository.updatePass(BOOK, 'sweep', patch)).code, 'BAD_ARGS', JSON.stringify(patch));
  const bad = [
    ['title', ''], ['title', 'a\nb'], ['title', 'x'.repeat(121)], ['title', 7], ['title', null],
    ['status', 'paused'], ['status', 'DONE'], ['status', null],
    ['goals', [{ text: '' }]], ['goals', [{ text: 'a\nb' }]], ['goals', [{ text: 'x'.repeat(201) }]], ['goals', [{ text: 'a', done: 'no' }]], ['goals', 'x'],
    ['goals', Array.from({ length: 31 }, (_, i) => ({ text: `g${i}` }))],
    ['chapters_reviewed', ['chap_short']], ['chapters_reviewed', ['scene_01S50000000000000000000002']], ['chapters_reviewed', 'chap_x'], ['chapters_reviewed', [5]],
    ['items', ['note:abc']], ['items', ['task:']], ['items', ['task:has space']], ['items', 'task:x'], ['items', [REF_A, 7]],
  ];
  for (const [field, value] of bad) {
    const r = await repository.updatePass(BOOK, 'sweep', { [field]: value });
    assert.equal(r.code, 'BAD_ARGS', `${field}: ${JSON.stringify(value).slice(0, 50)}`);
    assert.equal(r.field, field);
  }
  assert.ok((await readBytes(root, 'planning/passes/sweep.md')).equals(before));
});

test('updatePass: list limits (30 goals, 1000 chapters, 2000 items) are the edge of what is accepted', async () => {
  const ctx = await onePass();
  const { repository, root } = ctx;
  const chap = (i) => `chap_${String(i).padStart(26, '0')}`;
  const ok = await repository.updatePass(BOOK, 'sweep', { goals: Array.from({ length: 30 }, (_, i) => ({ text: `g${i}` })), chapters_reviewed: Array.from({ length: 1000 }, (_, i) => chap(i)), items: Array.from({ length: 2000 }, (_, i) => `task:t${i}`) });
  assert.equal(ok.ok, true, JSON.stringify(ok).slice(0, 200));
  assert.deepEqual(await errors(root), []);
  assert.equal((await repository.updatePass(BOOK, 'sweep', { chapters_reviewed: Array.from({ length: 1001 }, (_, i) => chap(i)) })).code, 'BAD_ARGS');
  assert.equal((await repository.updatePass(BOOK, 'sweep', { items: Array.from({ length: 2001 }, (_, i) => `task:t${i}`) })).code, 'BAD_ARGS');
});

test('updatePass: NOT_FOUND for an unknown or archived slug', async () => {
  const ctx = await onePass();
  const { repository } = ctx;
  assert.equal((await repository.updatePass(BOOK, 'nope', { title: 'T' })).code, 'NOT_FOUND');
  assert.equal((await repository.updatePass(BOOK, undefined, { title: 'T' })).code, 'NOT_FOUND');
  await repository.archivePass(BOOK, 'sweep');
  assert.equal((await repository.updatePass(BOOK, 'sweep', { title: 'T' })).code, 'NOT_FOUND');
});

test('updatePass: baseSha256 of the current file works; a stale one is CONFLICT and writes nothing', async () => {
  const ctx = await onePass();
  const { repository, root } = ctx;
  const rel = 'planning/passes/sweep.md';
  const first = (await current(ctx)).sha256;
  const ok = await repository.updatePass(BOOK, 'sweep', { title: 'Second' }, { baseSha256: first });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const after = await readBytes(root, rel);
  const stale = await repository.updatePass(BOOK, 'sweep', { title: 'Third' }, { baseSha256: first });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'CONFLICT');
  assert.ok((await readBytes(root, rel)).equals(after));
  // an edit made outside the app also makes the author's copy stale
  await fs.appendFile(file(root, rel), 'edited elsewhere\n');
  const stale2 = await repository.updatePass(BOOK, 'sweep', { title: 'Fourth' }, { baseSha256: ok.sha256 });
  assert.equal(stale2.code, 'CONFLICT');
  // an unchanged update with a stale base is still a conflict (the author is looking at old text)
  assert.equal((await repository.updatePass(BOOK, 'sweep', { title: 'Second' }, { baseSha256: first })).code, 'CONFLICT');
});

// ------------------------------------------------------------------------------------------------ archivePass

test('archivePass: moves the file under archive/ (never deletes it), drops it from the list; a second archive is NOT_FOUND', async () => {
  const ctx = await onePass({ goals: [{ text: 'keep me' }] });
  const { repository, root } = ctx;
  const bytes = await readBytes(root, 'planning/passes/sweep.md');
  const r = await repository.archivePass(BOOK, 'sweep');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.archived, 'archive/planning/passes/sweep.md');
  assert.equal(await exists(root, 'planning/passes/sweep.md'), false);
  assert.ok((await readBytes(root, 'archive/planning/passes/sweep.md')).equals(bytes), 'the content moved intact');
  assert.deepEqual(await repository.listPasses(BOOK), []);
  assert.equal((await repository.archivePass(BOOK, 'sweep')).code, 'NOT_FOUND');
  assert.equal((await repository.archivePass(BOOK, 'never-existed')).code, 'NOT_FOUND');
  assert.deepEqual(await errors(root), []);
});

// ------------------------------------------------------------------------------------------------ a broken file elsewhere does not block

test('a hand-made invalid file elsewhere does not block writes: only NEW errors roll a write back', async () => {
  const ctx = await setup();
  const { repository, root } = ctx;
  const broken = '---\nschema: storyforge.pass/v1\nid: note_01H00000000000000000000099\nslug: broken\ntitle: "Broken"\nstatus: paused\n---\n';
  await fs.mkdir(file(root, 'planning/passes'), { recursive: true });
  await fs.writeFile(file(root, 'planning/passes/broken.md'), broken);
  const known = await errors(root);
  assert.deepEqual(known, ['E102|planning/passes/broken.md|status']);
  const made = await repository.createPass(BOOK, { title: 'Good' });
  assert.equal(made.ok, true, JSON.stringify(made));
  assert.equal((await repository.updatePass(BOOK, 'good', { items: [REF_A] })).ok, true);
  assert.equal((await repository.setDeferred(BOOK, REF_A, true)).ok, true);
  assert.equal((await repository.setDeferred(BOOK, REF_A, false)).ok, true);
  assert.equal((await repository.archivePass(BOOK, 'good')).ok, true);
  assert.deepEqual(await errors(root), known, 'the pre-existing error is still the only one');
  assert.equal(await read(root, 'planning/passes/broken.md'), broken, 'the hand-made file is untouched');
  // the broken pass can still be listed (with safe defaults) and fixed through the app
  const listed = (await repository.listPasses(BOOK)).find((p) => p.slug === 'broken');
  assert.equal(listed.status, 'active');
  const fix = await repository.updatePass(BOOK, 'broken', { status: 'done' });
  assert.equal(fix.ok, true, JSON.stringify(fix));
  assert.deepEqual(await errors(root), []);
});

// ------------------------------------------------------------------------------------------------ deferred list

const DEFERRED = 'planning/review/deferred.md';

test('getDeferred: [] when there is no file; setDeferred(on) creates the file with an id, ref, at (clock) and by', async () => {
  const { repository, root } = await setup();
  assert.deepEqual(await repository.getDeferred(BOOK), []);
  assert.equal(await exists(root, DEFERRED), false);
  const r = await repository.setDeferred(BOOK, REF_A, true, { by: 'user_01H00000000000000000000001' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual([r.ref, r.deferred], [REF_A, true]);
  assert.deepEqual(plain(await repository.getDeferred(BOOK)), [{ ref: REF_A, at: '2026-11-20T08:00:00.000Z', by: 'user_01H00000000000000000000001' }]);
  const text = await read(root, DEFERRED);
  assert.match(text, /^schema: storyforge\.review-state\/v1$/m);
  assert.match(fmId(text) ?? '', /^note_[0-9A-Z]{26}$/);
  assert.deepEqual(await errors(root), []);
});

test('setDeferred: a later defer rewrites the file but keeps its id; items keep their order; by is optional', async () => {
  const { repository, root, tick } = await setup();
  await repository.setDeferred(BOOK, REF_A, true, { by: 'local' });
  const id = fmId(await read(root, DEFERRED));
  tick();
  await repository.setDeferred(BOOK, REF_B, true);
  tick();
  await repository.setDeferred(BOOK, REF_C, true, { by: '' });
  assert.equal(fmId(await read(root, DEFERRED)), id, 'the id survives rewrites');
  assert.deepEqual(plain(await repository.getDeferred(BOOK)), [
    { ref: REF_A, at: '2026-11-20T08:00:00.000Z', by: 'local' },
    { ref: REF_B, at: '2026-11-20T08:01:00.000Z' },
    { ref: REF_C, at: '2026-11-20T08:02:00.000Z' },
  ]);
  assert.deepEqual(await errors(root), []);
});

test('setDeferred: reopening removes only that ref, keeps the id and leaves a valid empty list; reopening the last one keeps the file', async () => {
  const { repository, root, tick } = await setup();
  await repository.setDeferred(BOOK, REF_A, true);
  tick();
  await repository.setDeferred(BOOK, REF_B, true);
  const id = fmId(await read(root, DEFERRED));
  const r = await repository.setDeferred(BOOK, REF_A, false);
  assert.equal(r.ok, true);
  assert.deepEqual([r.ref, r.deferred], [REF_A, false]);
  assert.deepEqual((await repository.getDeferred(BOOK)).map((d) => d.ref), [REF_B]);
  await repository.setDeferred(BOOK, REF_B, false);
  assert.deepEqual(await repository.getDeferred(BOOK), []);
  assert.equal(fmId(await read(root, DEFERRED)), id);
  assert.deepEqual(await errors(root), []);
  // and it can be deferred again
  assert.equal((await repository.setDeferred(BOOK, REF_B, true)).ok, true);
  assert.deepEqual((await repository.getDeferred(BOOK)).map((d) => d.ref), [REF_B]);
});

test('setDeferred: deferring a deferred ref or reopening one that is not is unchanged and writes nothing (no file made by a reopen)', async () => {
  const { repository, root, tick } = await setup();
  const none = await repository.setDeferred(BOOK, REF_A, false);
  assert.equal(none.ok, true);
  assert.equal(none.unchanged, true);
  assert.equal(await exists(root, DEFERRED), false, 'reopening on a book with no list makes no file');
  await repository.setDeferred(BOOK, REF_A, true, { by: 'local' });
  const before = await readBytes(root, DEFERRED);
  tick();
  const again = await repository.setDeferred(BOOK, REF_A, true, { by: 'someone-else' });
  assert.equal(again.ok, true);
  assert.equal(again.unchanged, true);
  assert.equal((await repository.setDeferred(BOOK, REF_B, false)).unchanged, true);
  assert.ok((await readBytes(root, DEFERRED)).equals(before));
  assert.deepEqual(plain(await repository.getDeferred(BOOK)), [{ ref: REF_A, at: '2026-11-20T08:00:00.000Z', by: 'local' }], 'the first at and by stand');
});

test('setDeferred: BAD_ARGS for a ref that is not suggestion:/task:/continuity: plus 1..80 id characters; nothing is written', async () => {
  const { repository, root } = await setup();
  for (const ref of [undefined, null, '', 5, 'task:', 'note:abc', 'task:has space', 'task:a:b', `task:${'x'.repeat(81)}`, 'TASK:abc', 'task:abc\n']) {
    for (const on of [true, false]) {
      const r = await repository.setDeferred(BOOK, ref, on);
      assert.equal(r.code, 'BAD_ARGS', `${JSON.stringify(ref)} ${on}`);
      assert.equal(r.field, 'ref');
    }
  }
  assert.equal(await exists(root, DEFERRED), false);
  assert.equal((await repository.setDeferred(BOOK, `task:${'x'.repeat(80)}`, true)).ok, true, '80 characters is the edge');
  assert.equal((await repository.setDeferred(BOOK, 'task:a', true)).ok, true, '1 character is the edge');
});

test('getDeferred: ignores malformed entries in a hand-made list; a file at another path is not the deferred list', async () => {
  const { repository, root } = await setup();
  await fs.mkdir(file(root, 'planning/review'), { recursive: true });
  const text = ['---', 'schema: storyforge.review-state/v1', 'id: note_01H00000000000000000000051', 'deferred:', '  - { ref: "task:ok", at: "2026-11-05T10:00:00Z", by: "u1" }', '  - { ref: "bogus:x", at: "2026-11-05T10:00:00Z" }', '  - { ref: "suggestion:s2", at: "2026-11-06T10:00:00Z" }', '---', ''].join('\n');
  await fs.writeFile(file(root, DEFERRED), text);
  assert.deepEqual(plain(await repository.getDeferred(BOOK)), [{ ref: 'task:ok', at: '2026-11-05T10:00:00Z', by: 'u1' }, { ref: 'suggestion:s2', at: '2026-11-06T10:00:00Z' }]);
});

// ------------------------------------------------------------------------------------------------ chapter ids in the outline

const chaptersOf = (book) => book.acts.flatMap((a) => a.chapters).map((c) => [c.chapter, c.id]);
const SALT_IDS = [[0, CHAP_PROLOGUE], [1, CHAP_ONE], [2, CHAP_TWO], [3, undefined]];

test('getBook (read from the files): a chapter with a chapter.md carries its id, one without has no id key at all', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  const book = plain(await repository.getBook(BOOK));
  assert.deepEqual(chaptersOf(book), SALT_IDS);
  const noChapterMd = book.acts.flatMap((a) => a.chapters).find((c) => c.chapter === 3);
  assert.equal(Object.hasOwn(noChapterMd, 'id'), false);
  const withId = book.acts.flatMap((a) => a.chapters).find((c) => c.chapter === 1);
  assert.equal(withId.title, 'The Drowned Rows', 'the other chapter fields are still there');
  assert.equal(withId.scenes.length > 0, true);
});

test('getBook (read through the index): same ids as the file path, and the whole detail is identical', async () => {
  const filesRoot = await copyFixture('valid/salt-orchard');
  const indexRoot = await copyFixture('valid/salt-orchard');
  const files = createFsRepository(filesRoot, { watch: false, pollMs: 0 });
  const fromFiles = plain(await files.getBook(BOOK));
  const repository = createFsRepository(indexRoot, { watch: false, pollMs: 0 });
  await repository.rebuildIndex();
  assert.equal(plain(await repository.indexStatus(BOOK)).state, 'fresh');
  const fromIndex = plain(await repository.getBook(BOOK));
  assert.deepEqual(chaptersOf(fromIndex), SALT_IDS);
  assert.deepEqual(fromIndex, fromFiles);
  assert.equal(Object.hasOwn(fromIndex.acts.flatMap((a) => a.chapters).find((c) => c.chapter === 3), 'id'), false);
});

test('getBook: a chapter.md without a usable id gives no id (not null, not undefined)', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const rel = 'manuscript/act-01-low-water/ch-002-the-grafting/chapter.md';
  const text = await fs.readFile(file(root, rel), 'utf8');
  await fs.writeFile(file(root, rel), text.replace(/^id: .*\r?\n/m, ''));
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  const book = plain(await repository.getBook(BOOK));
  const ch = book.acts.flatMap((a) => a.chapters).find((c) => c.chapter === 2);
  assert.equal(Object.hasOwn(ch, 'id'), false);
  assert.deepEqual(chaptersOf(book).filter(([, id]) => id).map(([n]) => n), [0, 1]);
});
