// v3 Phase 9 M3: story decisions (planning/decisions/<slug>.md), inspiration image notes (assets/inspiration/<stem>-<ext>.md), chapter images, and the Codex
// additions (canon_level, facts, states, the built-in rule type) as the repository serves them.
// Everything runs through the repository over a temp copy of valid/salt-orchard; the clock is a stub, so created never depends on today's date.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@storyforge/format';
import { createFsRepository } from '../src/index.mjs';
import { copyFixture } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const GHOST = 'book_01S5ZZZZZZZZZZZZZZZZZZZZZZ';
const CHAP_ONE = 'chap_01S5000000000000000000000E';
const CHAP_TWO = 'chap_01S5000000000000000000000F';
const SCENE = 'scene_01S50000000000000000000002';
const SALT_ENTRY = 'entry_01S5000000000000000000000M';
const T0 = Date.UTC(2026, 10, 20, 8, 0, 0); // 2026-11-20T08:00:00.000Z
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PNG2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9, 9]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const sha = (b) => createHash('sha256').update(b).digest('hex');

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
const put = async (root, rel, bytes) => {
  await fs.mkdir(path.dirname(file(root, rel)), { recursive: true });
  await fs.writeFile(file(root, rel), bytes);
};
const diagnostics = async (root) => (await validate(root)).diagnostics;
const errors = async (root) => (await diagnostics(root)).filter((d) => d.severity === 'error').map((d) => `${d.code}|${d.file}|${d.location}`);
/** Every diagnostic (any severity) on one file. */
const onFile = async (root, rel) => (await diagnostics(root)).filter((d) => d.file === rel).map((d) => `${d.code}|${d.location}`);
const fmId = (text) => /^id: (note_[0-9A-Z]{26})$/m.exec(text)?.[1];
const fmLine = (text, key) => new RegExp(`^${key}: (.*)$`, 'm').exec(text)?.[1];
const dirSnapshot = async (root, dir) => ((await exists(root, dir)) ? (await fs.readdir(file(root, dir))).sort() : null);
const find = async (repository, slug) => (await repository.listDecisions(BOOK)).find((d) => d.slug === slug);

// ================================================================================================ createDecision

test('createDecision: title only gives slug from the title, file under planning/decisions/, open, created from the clock, empty fields, valid library', async () => {
  const { root, repository } = await setup();
  const r = await repository.createDecision(BOOK, { title: 'Who finds the key?' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.slug, 'who-finds-the-key');
  assert.equal(r.file, 'planning/decisions/who-finds-the-key.md');
  assert.match(r.id, /^note_[0-9A-Z]{26}$/);
  assert.ok(r.opId, 'the batch is journaled (Undo)');
  const text = await read(root, r.file);
  assert.equal(fmId(text), r.id);
  assert.match(text, /^schema: storyforge\.decision\/v1$/m);
  const [d] = await repository.listDecisions(BOOK);
  assert.deepEqual(
    { id: d.id, slug: d.slug, title: d.title, question: d.question, status: d.status, alternatives: d.alternatives, chosen: d.chosen, implications: d.implications, links: d.links, created: d.created, path: d.path, rationale: d.rationale },
    { id: r.id, slug: 'who-finds-the-key', title: 'Who finds the key?', question: '', status: 'open', alternatives: [], chosen: null, implications: [], links: [], created: '2026-11-20T08:00:00.000Z', path: r.file, rationale: '' },
  );
  assert.equal(d.sha256, sha(await readBytes(root, r.file)));
  assert.deepEqual(await errors(root), []);
  assert.deepEqual(await onFile(root, r.file), [], 'no warning either (placement is right)');
});

test('createDecision: every field is kept, the rationale becomes the body, and the file round-trips through listDecisions', async () => {
  const { root, repository } = await setup();
  const rationale = 'Maren is closer to the theme.\n\nPell stays a witness.\n';
  const r = await repository.createDecision(BOOK, {
    title: '  He said "hi": a — b 潮  ',
    question: '  Who finds the key first?  ',
    alternatives: [{ key: 'maren', text: 'Maren finds it', note: ' Closer to the theme ' }, { key: 'pell', text: 'Pell finds it' }],
    chosen: 'maren',
    status: 'decided',
    implications: ['Pell needs a new scene', 'Chapter 2 changes'],
    links: ['ilse-hollis', SALT_ENTRY, CHAP_ONE],
    rationale,
  });
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = await find(repository, r.slug);
  assert.deepEqual(
    { title: d.title, question: d.question, status: d.status, chosen: d.chosen, alternatives: d.alternatives, implications: d.implications, links: d.links, rationale: d.rationale },
    {
      title: 'He said "hi": a — b 潮',
      question: 'Who finds the key first?',
      status: 'decided',
      chosen: 'maren',
      alternatives: [{ key: 'maren', text: 'Maren finds it', note: 'Closer to the theme' }, { key: 'pell', text: 'Pell finds it' }],
      implications: ['Pell needs a new scene', 'Chapter 2 changes'],
      links: ['ilse-hollis', SALT_ENTRY, CHAP_ONE],
      rationale,
    },
  );
  assert.deepEqual(await errors(root), []);
});

test('createDecision: alternative keys are made from the text, a repeat gets -2, -3; an explicit key is kept; an empty note is dropped', async () => {
  const { root, repository } = await setup();
  const r = await repository.createDecision(BOOK, {
    title: 'Keys',
    alternatives: [{ text: 'Maren finds it' }, { text: 'Maren finds it' }, { text: 'Maren finds it' }, { key: 'custom', text: 'Anything' }, { text: '!!!', note: '   ' }],
  });
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = await find(repository, 'keys');
  assert.deepEqual(d.alternatives.map((a) => a.key).slice(0, 4), ['maren-finds-it', 'maren-finds-it-2', 'maren-finds-it-3', 'custom']);
  assert.match(d.alternatives[4].key, /^[a-z0-9]+(-[a-z0-9]+)*$/, 'a text with no letters still gets a usable key');
  assert.equal(Object.hasOwn(d.alternatives[4], 'note'), false);
  assert.equal(new Set(d.alternatives.map((a) => a.key)).size, 5, 'keys are unique');
  assert.deepEqual(await errors(root), []);
});

test('createDecision: a derived key can be chosen right away (decided in one call)', async () => {
  const { root, repository } = await setup();
  const r = await repository.createDecision(BOOK, { title: 'Pick', alternatives: [{ text: 'Alpha' }, { text: 'Beta' }], chosen: 'beta', status: 'decided' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = await find(repository, 'pick');
  assert.deepEqual([d.status, d.chosen], ['decided', 'beta']);
  assert.deepEqual(await errors(root), []);
});

test('createDecision: an explicit key that repeats an earlier (even derived) key is BAD_ARGS at alternatives', async () => {
  const { root, repository } = await setup();
  for (const alternatives of [[{ key: 'a', text: 'One' }, { key: 'a', text: 'Two' }], [{ text: 'A' }, { key: 'a', text: 'Two' }]]) {
    const r = await repository.createDecision(BOOK, { title: 'Dup', alternatives });
    assert.equal(r.code, 'BAD_ARGS', JSON.stringify(alternatives));
    assert.equal(r.field, 'alternatives');
  }
  assert.equal(await exists(root, 'planning/decisions'), false);
});

test('createDecision: links repeated in the list are stored once', async () => {
  const { repository } = await setup();
  await repository.createDecision(BOOK, { title: 'Links', links: ['a', 'b', 'a', 'a'] });
  assert.deepEqual((await find(repository, 'links')).links, ['a', 'b']);
});

test('createDecision: a taken slug gets -2, -3; an archived decision keeps its slug taken', async () => {
  const { root, repository, tick } = await setup();
  const a = await repository.createDecision(BOOK, { title: 'Same' });
  tick();
  const b = await repository.createDecision(BOOK, { title: 'Same' });
  tick();
  const c = await repository.createDecision(BOOK, { title: 'Same' });
  assert.deepEqual([a.slug, b.slug, c.slug], ['same', 'same-2', 'same-3']);
  assert.equal((await repository.archiveDecision(BOOK, 'same-2')).ok, true);
  tick();
  assert.equal((await repository.createDecision(BOOK, { title: 'Same' })).slug, 'same-4', 'same-2 is archived but still taken');
  assert.ok(await exists(root, 'archive/planning/decisions/same-2.md'));
  assert.deepEqual(await errors(root), []);
});

test('createDecision: a title with no letters still gets a slug; a very long title is cut to a usable slug', async () => {
  const { repository } = await setup();
  const odd = await repository.createDecision(BOOK, { title: '!!!' });
  assert.equal(odd.ok, true, JSON.stringify(odd));
  assert.match(odd.slug, /^[0-9a-z-]+$/);
  const long = await repository.createDecision(BOOK, { title: `${'word '.repeat(40)}end`.slice(0, 200) });
  assert.equal(long.ok, true, JSON.stringify(long));
  assert.ok(long.slug.length <= 60 && !long.slug.endsWith('-'), long.slug);
});

test('createDecision: BAD_ARGS for no title, a blank, multi-line, control-character or over-200 title; a 200-character title is fine; nothing is written', async () => {
  const { root, repository } = await setup();
  for (const title of [undefined, null, '', '   ', 'a\nb', 'a\u0007b', 'x'.repeat(201), 5, {}]) {
    const r = await repository.createDecision(BOOK, { title });
    assert.equal(r.ok, false, JSON.stringify(title));
    assert.equal(r.code, 'BAD_ARGS');
    assert.equal(r.field, 'title');
  }
  assert.equal((await repository.createDecision(BOOK, {})).code, 'BAD_ARGS');
  assert.equal((await repository.createDecision(BOOK)).code, 'BAD_ARGS');
  for (const args of [null, 'title', 5]) assert.equal((await repository.createDecision(BOOK, args)).code, 'BAD_ARGS', JSON.stringify(args));
  assert.equal(await exists(root, 'planning/decisions'), false, 'no folder was made');
  assert.equal((await repository.createDecision(BOOK, { title: 'x'.repeat(200) })).ok, true);
});

test('createDecision: BAD_ARGS (naming the field) for a bad question, status, chosen, implications, links, rationale; nothing is written', async () => {
  const { root, repository } = await setup();
  const alts = [{ key: 'a', text: 'A' }];
  const bad = [
    ['question', 'q'.repeat(501)], ['question', 5], ['question', {}],
    ['status', 'closed'], ['status', 'DECIDED'], ['status', 5],
    ['chosen', 'Bad Key'], ['chosen', 5], ['chosen', 'zzz'],
    ['implications', 'x'], ['implications', ['']], ['implications', ['a\nb']], ['implications', ['x'.repeat(301)]], ['implications', [5]], ['implications', Array.from({ length: 31 }, (_, i) => `i${i}`)],
    ['links', 'x'], ['links', ['has space']], ['links', ['']], ['links', ['x'.repeat(121)]], ['links', [5]], ['links', Array.from({ length: 101 }, (_, i) => `l${i}`)],
    ['rationale', 5], ['rationale', 'r'.repeat(20001)], ['rationale', {}],
  ];
  for (const [field, value] of bad) {
    const r = await repository.createDecision(BOOK, { title: 'T', alternatives: alts, [field]: value });
    assert.equal(r.code, 'BAD_ARGS', `${field}: ${JSON.stringify(value).slice(0, 40)}`);
    assert.equal(r.field, field, `${field}: ${JSON.stringify(value).slice(0, 40)}`);
  }
  assert.equal(await exists(root, 'planning/decisions'), false);
});

test('createDecision: BAD_ARGS for bad alternatives (not a list, over 20, no text, blank, multi-line or over-300 text, bad explicit key, long note, non-string note)', async () => {
  const { root, repository } = await setup();
  const bad = [
    'x', {}, Array.from({ length: 21 }, (_, i) => ({ text: `t${i}` })),
    [{ key: 'a' }], [{ text: '' }], [{ text: '   ' }], [{ text: 'a\nb' }], [{ text: 'x'.repeat(301) }], [{ text: 5 }], ['just text'], [null],
    [{ key: 'Bad Key', text: 'T' }], [{ key: 'a_b', text: 'T' }], [{ key: 'x'.repeat(41), text: 'T' }], [{ key: 'a--b', text: 'T' }],
    [{ text: 'T', note: 'n'.repeat(1001) }], [{ text: 'T', note: 5 }],
  ];
  for (const alternatives of bad) {
    const r = await repository.createDecision(BOOK, { title: 'T', alternatives });
    assert.equal(r.code, 'BAD_ARGS', JSON.stringify(alternatives).slice(0, 60));
    assert.equal(r.field, 'alternatives');
  }
  assert.equal(await exists(root, 'planning/decisions'), false);
  for (const [i, alternatives] of [Array.from({ length: 20 }, (_, n) => ({ text: `t${n}` })), [{ key: 'x'.repeat(40), text: 'x'.repeat(300), note: 'n'.repeat(1000) }]].entries()) {
    const ok = await repository.createDecision(BOOK, { title: `Edge ${i}`, alternatives });
    assert.equal(ok.ok, true, `edge ${i}: ${JSON.stringify(ok).slice(0, 120)}`);
  }
  assert.deepEqual(await errors(root), []);
});

test('createDecision: edge counts that are accepted (30 implications of 300 characters, 100 links, a 500-character question, a 20000-character rationale)', async () => {
  const { root, repository } = await setup();
  const r = await repository.createDecision(BOOK, {
    title: 'Edges',
    question: 'q'.repeat(500),
    implications: Array.from({ length: 30 }, () => 'i'.repeat(300)),
    links: Array.from({ length: 100 }, (_, i) => `l${i}`),
    rationale: 'r'.repeat(20000),
  });
  assert.equal(r.ok, true, JSON.stringify(r).slice(0, 200));
  assert.deepEqual(await errors(root), []);
});

test('createDecision: status decided needs a chosen alternative, and chosen must name one; both are BAD_ARGS at chosen; open with a choice is fine', async () => {
  const { root, repository } = await setup();
  const alts = [{ key: 'a', text: 'A' }, { key: 'b', text: 'B' }];
  for (const args of [{ status: 'decided' }, { status: 'decided', alternatives: alts }, { status: 'decided', alternatives: alts, chosen: 'zzz' }, { alternatives: alts, chosen: 'zzz' }, { chosen: 'a' }]) {
    const r = await repository.createDecision(BOOK, { title: 'T', ...args });
    assert.equal(r.code, 'BAD_ARGS', JSON.stringify(args));
    assert.equal(r.field, 'chosen');
  }
  assert.equal(await exists(root, 'planning/decisions'), false);
  assert.equal((await repository.createDecision(BOOK, { title: 'Open choice', alternatives: alts, chosen: 'a' })).ok, true);
  assert.equal((await repository.createDecision(BOOK, { title: 'Null choice', alternatives: alts, chosen: null })).ok, true);
  assert.deepEqual(await errors(root), []);
});

test('createDecision: NOT_FOUND for an unknown book; the reads answer null for it', async () => {
  const { repository } = await setup();
  assert.equal((await repository.createDecision(GHOST, { title: 'T' })).code, 'NOT_FOUND');
  assert.equal(await repository.listDecisions(GHOST), null);
  assert.equal((await repository.updateDecision(GHOST, 'x', { title: 'T' })).code, 'NOT_FOUND');
  assert.equal((await repository.archiveDecision(GHOST, 'x')).code, 'NOT_FOUND');
  assert.equal(await repository.listInspiration(GHOST), null);
  assert.equal((await repository.setInspirationNote(GHOST, { asset: 'assets/inspiration/a.png' })).code, 'NOT_FOUND');
  assert.equal((await repository.archiveInspiration(GHOST, 'assets/inspiration/a.png')).code, 'NOT_FOUND');
  assert.equal(await repository.listChapterImages(GHOST), null);
});

// ================================================================================================ listDecisions

test('listDecisions: [] before any decision; open ones first then decided, each by title; archived are not listed', async () => {
  const { repository, tick } = await setup();
  assert.deepEqual(await repository.listDecisions(BOOK), []);
  const alts = [{ key: 'a', text: 'A' }];
  await repository.createDecision(BOOK, { title: 'Zulu open' });
  tick();
  await repository.createDecision(BOOK, { title: 'Alpha decided', alternatives: alts, chosen: 'a', status: 'decided' });
  tick();
  await repository.createDecision(BOOK, { title: 'Bravo open' });
  tick();
  await repository.createDecision(BOOK, { title: 'Charlie decided', alternatives: alts, chosen: 'a', status: 'decided' });
  tick();
  await repository.createDecision(BOOK, { title: 'Gone' });
  assert.deepEqual((await repository.listDecisions(BOOK)).map((d) => d.title), ['Bravo open', 'Gone', 'Zulu open', 'Alpha decided', 'Charlie decided']);
  await repository.archiveDecision(BOOK, 'gone');
  assert.deepEqual((await repository.listDecisions(BOOK)).map((d) => d.title), ['Bravo open', 'Zulu open', 'Alpha decided', 'Charlie decided']);
});

test('listDecisions: a hand-made decision with a few fields missing is listed with safe defaults', async () => {
  const { root, repository } = await setup();
  await put(root, 'planning/decisions/hand.md', '---\nschema: storyforge.decision/v1\nid: note_01H00000000000000000000070\nslug: hand\ntitle: "By hand"\nstatus: open\n---\nWritten in an editor.\n');
  const [d] = await repository.listDecisions(BOOK);
  assert.deepEqual(
    { slug: d.slug, title: d.title, question: d.question, status: d.status, alternatives: d.alternatives, chosen: d.chosen, implications: d.implications, links: d.links, created: d.created, rationale: d.rationale },
    { slug: 'hand', title: 'By hand', question: '', status: 'open', alternatives: [], chosen: null, implications: [], links: [], created: null, rationale: 'Written in an editor.\n' },
  );
});

// ================================================================================================ updateDecision

async function oneDecision(extra = {}) {
  const ctx = await setup();
  const r = await ctx.repository.createDecision(BOOK, { title: 'Sweep', alternatives: [{ key: 'a', text: 'Option A' }, { key: 'b', text: 'Option B' }, { key: 'c', text: 'Option C' }], rationale: 'The reasons.\n', ...extra });
  assert.equal(r.ok, true, JSON.stringify(r));
  ctx.tick();
  return { ...ctx, made: r };
}
const current = (ctx) => find(ctx.repository, 'sweep');
const keep = (d, ...skip) => Object.fromEntries(Object.entries(d).filter(([k]) => !['sha256', ...skip].includes(k)));

test('updateDecision: title, question, status, alternatives, chosen, implications, links and rationale each change only that field; the id, slug and created never change', async () => {
  const ctx = await oneDecision({ links: ['old'] });
  const { repository, root } = ctx;
  const base = await current(ctx);
  const upd = async (patch) => {
    const r = await repository.updateDecision(BOOK, 'sweep', patch);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.unchanged, undefined);
    assert.ok(r.opId, 'journaled');
    return current(ctx);
  };

  let d = await upd({ title: 'Renamed' });
  assert.equal(d.title, 'Renamed');
  assert.deepEqual(keep(d, 'title'), keep(base, 'title'));
  assert.ok(await exists(root, 'planning/decisions/sweep.md'), 'the file name does not follow the title');

  let prev = d;
  d = await upd({ question: 'What now?' });
  assert.deepEqual([d.question, keep(d, 'question')], ['What now?', keep(prev, 'question')]);
  d = await upd({ question: '' });
  assert.equal(d.question, '', 'an empty question clears it');
  await upd({ question: 'Back' });
  d = await upd({ question: null });
  assert.equal(d.question, '', 'null clears it too');

  prev = d;
  d = await upd({ chosen: 'b' });
  assert.deepEqual([d.chosen, d.status], ['b', 'open'], 'a choice alone does not decide');
  assert.deepEqual(keep(d, 'chosen'), keep(prev, 'chosen'));
  prev = d;
  d = await upd({ status: 'decided' });
  assert.deepEqual([d.status, d.chosen], ['decided', 'b']);
  assert.deepEqual(keep(d, 'status'), keep(prev, 'status'));
  d = await upd({ status: 'open' });
  assert.deepEqual([d.status, d.chosen], ['open', 'b'], 'reopening keeps the choice');

  d = await upd({ alternatives: [{ key: 'a', text: 'New A', note: 'why' }, { key: 'b', text: 'New B' }] });
  assert.deepEqual(d.alternatives, [{ key: 'a', text: 'New A', note: 'why' }, { key: 'b', text: 'New B' }], 'the old list is replaced');
  d = await upd({ implications: ['one', 'two'] });
  assert.deepEqual(d.implications, ['one', 'two']);
  d = await upd({ implications: [] });
  assert.deepEqual(d.implications, []);
  d = await upd({ links: ['x', 'y'] });
  assert.deepEqual(d.links, ['x', 'y'], 'the old links are replaced');
  d = await upd({ rationale: 'New reasons.\n' });
  assert.equal(d.rationale, 'New reasons.\n');
  d = await upd({ rationale: '' });
  assert.equal(d.rationale, '');
  assert.deepEqual([d.id, d.slug, d.created, d.path], [base.id, base.slug, base.created, base.path]);
  assert.deepEqual(await errors(root), []);
});

test('updateDecision: the body is kept when no rationale is given; several fields in one call; the answer carries the new sha256', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const rel = ctx.made.file;
  const r = await repository.updateDecision(BOOK, 'sweep', { status: 'decided', chosen: 'c', title: 'Decided sweep', implications: ['x'] });
  assert.equal(r.ok, true, JSON.stringify(r));
  const text = await read(root, rel);
  assert.equal(fmId(text), ctx.made.id);
  assert.ok(text.endsWith('The reasons.\n'), 'body kept');
  const d = await current(ctx);
  assert.deepEqual([d.status, d.chosen, d.title, d.implications], ['decided', 'c', 'Decided sweep', ['x']]);
  assert.equal(r.sha256, sha(await readBytes(root, rel)));
  assert.equal(r.slug, 'sweep');
});

test('updateDecision: the same values again is unchanged, writes nothing and returns the current sha256', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const rel = ctx.made.file;
  const before = await readBytes(root, rel);
  const r = await repository.updateDecision(BOOK, 'sweep', { title: 'Sweep', rationale: 'The reasons.\n', status: 'open', implications: [], links: [] });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.unchanged, true);
  assert.equal(r.sha256, sha(before));
  assert.ok((await readBytes(root, rel)).equals(before));
});

test('updateDecision: removing the chosen alternative clears the choice and reopens a decided decision', async () => {
  const ctx = await oneDecision({ chosen: 'c', status: 'decided' });
  const { repository, root } = ctx;
  assert.deepEqual([(await current(ctx)).status, (await current(ctx)).chosen], ['decided', 'c']);
  const r = await repository.updateDecision(BOOK, 'sweep', { alternatives: [{ key: 'a', text: 'Option A' }, { key: 'b', text: 'Option B' }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = await current(ctx);
  assert.deepEqual([d.status, d.chosen, d.alternatives.map((a) => a.key)], ['open', null, ['a', 'b']]);
  assert.deepEqual(await errors(root), []);
});

test('updateDecision: removing the chosen alternative on an open decision clears the choice and stays open', async () => {
  const ctx = await oneDecision({ chosen: 'c' });
  const r = await ctx.repository.updateDecision(BOOK, 'sweep', { alternatives: [{ key: 'a', text: 'Option A' }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = await current(ctx);
  assert.deepEqual([d.status, d.chosen], ['open', null]);
});

test('updateDecision: removing the chosen alternative but also giving a new chosen (or a status of open) is honoured; giving status decided without a choice is refused', async () => {
  const ctx = await oneDecision({ chosen: 'c', status: 'decided' });
  const { repository, root } = ctx;
  const before = await readBytes(root, ctx.made.file);
  const bad = await repository.updateDecision(BOOK, 'sweep', { alternatives: [{ key: 'a', text: 'Option A' }], status: 'decided' });
  assert.deepEqual([bad.code, bad.field], ['BAD_ARGS', 'chosen']);
  assert.ok((await readBytes(root, ctx.made.file)).equals(before), 'nothing written');
  const moved = await repository.updateDecision(BOOK, 'sweep', { alternatives: [{ key: 'a', text: 'Option A' }], chosen: 'a' });
  assert.equal(moved.ok, true, JSON.stringify(moved));
  assert.deepEqual([(await current(ctx)).status, (await current(ctx)).chosen], ['decided', 'a']);
  const reopened = await repository.updateDecision(BOOK, 'sweep', { alternatives: [{ key: 'b', text: 'Option B' }], status: 'open' });
  assert.equal(reopened.ok, true, JSON.stringify(reopened));
  assert.deepEqual([(await current(ctx)).status, (await current(ctx)).chosen], ['open', null]);
  assert.deepEqual(await errors(root), []);
});

test('updateDecision: chosen null or "" clears the choice of an open decision; clearing it on a decided one is refused (a decided decision needs a choice)', async () => {
  const ctx = await oneDecision({ chosen: 'a' });
  const { repository } = ctx;
  for (const gone of [null, '']) {
    await repository.updateDecision(BOOK, 'sweep', { chosen: 'a' });
    const r = await repository.updateDecision(BOOK, 'sweep', { chosen: gone });
    assert.equal(r.ok, true, JSON.stringify(gone));
    assert.equal((await current(ctx)).chosen, null);
  }
  await repository.updateDecision(BOOK, 'sweep', { chosen: 'a', status: 'decided' });
  const r = await repository.updateDecision(BOOK, 'sweep', { chosen: null });
  assert.deepEqual([r.code, r.field], ['BAD_ARGS', 'chosen']);
  assert.deepEqual([(await current(ctx)).status, (await current(ctx)).chosen], ['decided', 'a']);
});

test('updateDecision: coherence refusals (status decided with no choice, a chosen that is not an alternative) are BAD_ARGS at chosen and write nothing', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const before = await readBytes(root, ctx.made.file);
  for (const patch of [{ status: 'decided' }, { chosen: 'zzz' }, { status: 'decided', chosen: 'zzz' }, { chosen: 'A' }]) {
    const r = await repository.updateDecision(BOOK, 'sweep', patch);
    assert.deepEqual([r.code, r.field], ['BAD_ARGS', 'chosen'], JSON.stringify(patch));
  }
  assert.ok((await readBytes(root, ctx.made.file)).equals(before));
  assert.equal((await repository.updateDecision(BOOK, 'sweep', { status: 'decided', chosen: 'a' })).ok, true);
});

test('updateDecision: BAD_ARGS for an unknown key (naming it), an empty patch, a non-object patch, and bad values per field; nothing is written', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const before = await readBytes(root, ctx.made.file);
  for (const key of ['slug', 'id', 'created', 'body', 'colour', 'path']) {
    const r = await repository.updateDecision(BOOK, 'sweep', { [key]: 'x' });
    assert.equal(r.code, 'BAD_ARGS', key);
    assert.equal(r.field, key);
  }
  assert.equal((await repository.updateDecision(BOOK, 'sweep', { title: 'ok', colour: 'x' })).code, 'BAD_ARGS', 'one bad key spoils the whole patch');
  assert.equal((await repository.updateDecision(BOOK, 'sweep', {})).code, 'BAD_ARGS');
  for (const patch of [null, [], 'title', 5]) assert.equal((await repository.updateDecision(BOOK, 'sweep', patch)).code, 'BAD_ARGS', JSON.stringify(patch));
  const bad = [
    ['title', ''], ['title', 'a\nb'], ['title', 'x'.repeat(201)], ['title', 7], ['title', null],
    ['question', 'q'.repeat(501)], ['question', 5],
    ['status', 'closed'], ['status', null],
    ['alternatives', 'x'], ['alternatives', [{ text: '' }]], ['alternatives', [{ key: 'Bad Key', text: 'T' }]], ['alternatives', [{ key: 'a', text: 'A' }, { key: 'a', text: 'B' }]], ['alternatives', Array.from({ length: 21 }, (_, i) => ({ text: `t${i}` }))],
    ['chosen', 'Bad Key'], ['chosen', 5],
    ['implications', 'x'], ['implications', ['a\nb']], ['implications', [5]], ['implications', Array.from({ length: 31 }, (_, i) => `i${i}`)],
    ['links', 'x'], ['links', ['has space']], ['links', [5]], ['links', Array.from({ length: 101 }, (_, i) => `l${i}`)],
    ['rationale', 5], ['rationale', 'r'.repeat(20001)],
  ];
  for (const [field, value] of bad) {
    const r = await repository.updateDecision(BOOK, 'sweep', { [field]: value });
    assert.equal(r.code, 'BAD_ARGS', `${field}: ${JSON.stringify(value).slice(0, 40)}`);
    assert.equal(r.field, field);
  }
  assert.ok((await readBytes(root, ctx.made.file)).equals(before));
});

test('updateDecision: the list limits (20 alternatives, 30 implications, 100 links) are the edge of what is accepted', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const ok = await repository.updateDecision(BOOK, 'sweep', {
    alternatives: Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, text: `t${i}` })),
    implications: Array.from({ length: 30 }, (_, i) => `i${i}`),
    links: Array.from({ length: 100 }, (_, i) => `l${i}`),
  });
  assert.equal(ok.ok, true, JSON.stringify(ok).slice(0, 200));
  assert.deepEqual(await errors(root), []);
});

test('updateDecision: NOT_FOUND for an unknown, undefined or archived slug', async () => {
  const ctx = await oneDecision();
  const { repository } = ctx;
  assert.equal((await repository.updateDecision(BOOK, 'nope', { title: 'T' })).code, 'NOT_FOUND');
  assert.equal((await repository.updateDecision(BOOK, undefined, { title: 'T' })).code, 'NOT_FOUND');
  await repository.archiveDecision(BOOK, 'sweep');
  assert.equal((await repository.updateDecision(BOOK, 'sweep', { title: 'T' })).code, 'NOT_FOUND');
});

test('updateDecision: baseSha256 of the current file works; a stale one is CONFLICT and writes nothing, also when the patch would change nothing', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const rel = ctx.made.file;
  const first = (await current(ctx)).sha256;
  const ok = await repository.updateDecision(BOOK, 'sweep', { title: 'Second' }, { baseSha256: first });
  assert.equal(ok.ok, true, JSON.stringify(ok));
  const after = await readBytes(root, rel);
  const stale = await repository.updateDecision(BOOK, 'sweep', { title: 'Third' }, { baseSha256: first });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'CONFLICT');
  assert.ok((await readBytes(root, rel)).equals(after));
  await fs.appendFile(file(root, rel), 'edited elsewhere\n');
  assert.equal((await repository.updateDecision(BOOK, 'sweep', { title: 'Fourth' }, { baseSha256: ok.sha256 })).code, 'CONFLICT', 'an outside edit makes the author copy stale');
  assert.equal((await repository.updateDecision(BOOK, 'sweep', { title: 'Second' }, { baseSha256: first })).code, 'CONFLICT');
});

test('updateDecision: a hand-made decision with no created gets one from the clock on its first update; the id is kept', async () => {
  const { root, repository, clock } = await setup();
  await put(root, 'planning/decisions/hand.md', '---\nschema: storyforge.decision/v1\nid: note_01H00000000000000000000070\nslug: hand\ntitle: "By hand"\nstatus: open\n---\nBody.\n');
  const r = await repository.updateDecision(BOOK, 'hand', { title: 'Renamed' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const d = await find(repository, 'hand');
  assert.deepEqual([d.id, d.title, d.created, d.rationale], ['note_01H00000000000000000000070', 'Renamed', new Date(clock.t).toISOString(), 'Body.\n']);
  assert.deepEqual(await errors(root), []);
});

test('updateDecision: the change can be undone with restoreOp and the file is byte for byte what it was', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const before = await readBytes(root, ctx.made.file);
  const r = await repository.updateDecision(BOOK, 'sweep', { title: 'Changed', status: 'decided', chosen: 'a' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(!(await readBytes(root, ctx.made.file)).equals(before));
  const undo = await repository.restoreOp(BOOK, r.opId);
  assert.equal(undo.ok, true, JSON.stringify(undo));
  assert.ok((await readBytes(root, ctx.made.file)).equals(before));
});

// ================================================================================================ archiveDecision

test('archiveDecision: moves the file under archive/ (never deletes it), drops it from the list; a second archive is NOT_FOUND', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const bytes = await readBytes(root, ctx.made.file);
  const r = await repository.archiveDecision(BOOK, 'sweep');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.archived, 'archive/planning/decisions/sweep.md');
  assert.ok(r.opId);
  assert.equal(await exists(root, ctx.made.file), false);
  assert.ok((await readBytes(root, 'archive/planning/decisions/sweep.md')).equals(bytes), 'the content moved intact');
  assert.deepEqual(await repository.listDecisions(BOOK), []);
  assert.equal((await repository.archiveDecision(BOOK, 'sweep')).code, 'NOT_FOUND');
  assert.equal((await repository.archiveDecision(BOOK, 'never-existed')).code, 'NOT_FOUND');
  assert.equal((await repository.archiveDecision(BOOK, undefined)).code, 'NOT_FOUND');
  assert.deepEqual(await errors(root), []);
});

test('archiveDecision: can be undone with restoreOp', async () => {
  const ctx = await oneDecision();
  const { repository, root } = ctx;
  const bytes = await readBytes(root, ctx.made.file);
  const r = await repository.archiveDecision(BOOK, 'sweep');
  const undo = await repository.restoreOp(BOOK, r.opId);
  assert.equal(undo.ok, true, JSON.stringify(undo));
  assert.ok((await readBytes(root, ctx.made.file)).equals(bytes));
  assert.equal((await repository.listDecisions(BOOK)).length, 1);
});

test('a hand-made invalid decision elsewhere does not block writes: only NEW errors roll a write back', async () => {
  const { root, repository } = await setup();
  const broken = '---\nschema: storyforge.decision/v1\nid: note_01H00000000000000000000099\nslug: broken\ntitle: "Broken"\nstatus: decided\n---\n';
  await put(root, 'planning/decisions/broken.md', broken);
  const known = await errors(root);
  assert.deepEqual(known, ['E102|planning/decisions/broken.md|chosen']);
  const made = await repository.createDecision(BOOK, { title: 'Good' });
  assert.equal(made.ok, true, JSON.stringify(made));
  assert.equal((await repository.updateDecision(BOOK, 'good', { implications: ['x'] })).ok, true);
  assert.equal((await repository.archiveDecision(BOOK, 'good')).ok, true);
  assert.deepEqual(await errors(root), known, 'the pre-existing error is still the only one');
  assert.equal(await read(root, 'planning/decisions/broken.md'), broken, 'the hand-made file is untouched');
});

// ================================================================================================ inspiration

const IMG = 'assets/inspiration/storm.png';
const NOTE = 'assets/inspiration/storm--png.md';
async function withImages(files = { 'storm.png': PNG }) {
  const ctx = await setup();
  for (const [name, bytes] of Object.entries(files)) await put(ctx.root, `assets/inspiration/${name}`, bytes);
  return ctx;
}
const listed = async (repository, asset) => (await repository.listInspiration(BOOK)).find((i) => i.asset === asset);

test('listInspiration: [] with no assets/inspiration folder; an image with no note has empty caption, tags, links and null created / note_path', async () => {
  const { repository, root } = await setup();
  assert.deepEqual(await repository.listInspiration(BOOK), []);
  await put(root, IMG, PNG);
  assert.deepEqual(await repository.listInspiration(BOOK), [
    { asset: IMG, url: `/api/books/${BOOK}/attachments?path=${encodeURIComponent(IMG)}`, caption: '', tags: [], links: [], created: null, note_path: null },
  ]);
  assert.deepEqual(await errors(root), []);
});

test('listInspiration: only images directly in the folder are listed (png jpg jpeg webp gif in any case); notes, other files, dot files and sub-folders are not', async () => {
  const { repository, root } = await withImages({
    'a.png': PNG, 'b.jpg': JPG, 'c.jpeg': JPG, 'd.webp': PNG, 'e.gif': PNG, 'F.PNG': PNG,
    'notes.txt': Buffer.from('x'), 'logo.svg': Buffer.from('<svg/>'), 'doc.pdf': Buffer.from('%PDF'), '.hidden.png': PNG, 'noext': PNG,
  });
  await put(root, 'assets/inspiration/sub/inner.png', PNG);
  await put(root, 'assets/inspiration/a--png.md', 'not a note\n');
  assert.deepEqual((await repository.listInspiration(BOOK)).map((i) => i.asset), ['a.png', 'b.jpg', 'c.jpeg', 'd.webp', 'e.gif', 'F.PNG'].map((n) => `assets/inspiration/${n}`).sort((x, y) => x.localeCompare(y)));
  await put(root, 'assets/covers/cover.png', PNG);
  assert.equal((await repository.listInspiration(BOOK)).some((i) => i.asset.includes('covers')), false);
});

test('listInspiration: the url is the attachments route with the asset path encoded, and the book id encoded', async () => {
  const { repository } = await withImages({ 'my pic.png': PNG });
  const [i] = await repository.listInspiration(BOOK);
  assert.equal(i.url, `/api/books/${BOOK}/attachments?path=assets%2Finspiration%2Fmy%20pic.png`);
});

test('listInspiration: a hand-made note is joined to its image by `asset`; a note whose image is gone and a note under assets/drafts/ are not listed', async () => {
  const { repository, root } = await withImages();
  await put(root, 'assets/inspiration/hand-note.md', `---\nschema: storyforge.asset-note/v1\nid: note_01H00000000000000000000071\nasset: "${IMG}"\ncreated: "2026-11-01T10:00:00.000Z"\nsha256: ${'a'.repeat(64)}\ncaption: "By hand"\ntags: ["x"]\nlinks: ["y"]\n---\n`);
  await put(root, 'assets/inspiration/orphan--png.md', `---\nschema: storyforge.asset-note/v1\nid: note_01H00000000000000000000072\nasset: "assets/inspiration/gone.png"\ncreated: "2026-11-01T10:00:00.000Z"\nsha256: ${'a'.repeat(64)}\ncaption: "Orphan"\n---\n`);
  const list = await repository.listInspiration(BOOK);
  assert.equal(list.length, 1);
  assert.deepEqual({ ...list[0], url: undefined }, { asset: IMG, url: undefined, caption: 'By hand', tags: ['x'], links: ['y'], created: '2026-11-01T10:00:00.000Z', note_path: 'assets/inspiration/hand-note.md' });
});

test('listInspiration: noted images come newest note first, then images without a note by name', async () => {
  const { repository, tick } = await withImages({ 'a.png': PNG, 'b.png': PNG, 'c.png': PNG, 'd.png': PNG });
  await repository.setInspirationNote(BOOK, { asset: 'assets/inspiration/c.png', caption: 'first' });
  tick();
  await repository.setInspirationNote(BOOK, { asset: 'assets/inspiration/a.png', caption: 'second' });
  assert.deepEqual((await repository.listInspiration(BOOK)).map((i) => i.asset.split('/')[2]), ['a.png', 'c.png', 'b.png', 'd.png']);
});

test('setInspirationNote: creates assets/inspiration/<stem>-<ext>.md with schema, id, asset, created (clock), the image sha256, caption, tags and links; the library validates', async () => {
  const { repository, root } = await withImages();
  const r = await repository.setInspirationNote(BOOK, { asset: IMG, caption: '  Low tide at dusk  ', tags: [' mood ', 'water', 'mood'], links: ['salt-orchard', SALT_ENTRY, 'salt-orchard'] });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual([r.asset, r.note_path], [IMG, NOTE]);
  assert.ok(r.opId, 'journaled');
  const text = await read(root, NOTE);
  assert.match(text, /^schema: storyforge\.asset-note\/v1$/m);
  assert.match(fmId(text) ?? '', /^note_[0-9A-Z]{26}$/);
  assert.equal(fmLine(text, 'sha256'), sha(PNG));
  const i = await listed(repository, IMG);
  assert.deepEqual({ caption: i.caption, tags: i.tags, links: i.links, created: i.created, note_path: i.note_path }, { caption: 'Low tide at dusk', tags: ['mood', 'water'], links: ['salt-orchard', SALT_ENTRY], created: '2026-11-20T08:00:00.000Z', note_path: NOTE });
  assert.deepEqual(await errors(root), []);
  assert.deepEqual(await onFile(root, NOTE), [], 'no warning: the note is in the right place');
});

test('setInspirationNote: a bare call (no caption, tags or links) writes an empty note; a caption with quotes, a colon and non-ASCII round-trips exactly', async () => {
  const { repository, root } = await withImages({ 'storm.png': PNG, 'wave.png': PNG });
  assert.equal((await repository.setInspirationNote(BOOK, { asset: IMG })).ok, true);
  const empty = await listed(repository, IMG);
  assert.deepEqual([empty.caption, empty.tags, empty.links], ['', [], []]);
  const caption = 'He said "hi": a — b 潮';
  assert.equal((await repository.setInspirationNote(BOOK, { asset: 'assets/inspiration/wave.png', caption })).ok, true);
  assert.equal((await listed(repository, 'assets/inspiration/wave.png')).caption, caption);
  assert.deepEqual(await errors(root), []);
});

test('setInspirationNote: the note name is the file name with every dot as two hyphens; each extension has its own note', async () => {
  const { repository } = await withImages({ 'a.b.png': PNG, 'pic.png': PNG, 'pic.jpg': JPG, 'UP.PNG': PNG });
  const note = async (name) => (await repository.setInspirationNote(BOOK, { asset: `assets/inspiration/${name}`, caption: name })).note_path;
  assert.equal(await note('a.b.png'), 'assets/inspiration/a--b--png.md');
  assert.equal(await note('pic.png'), 'assets/inspiration/pic--png.md');
  assert.equal(await note('pic.jpg'), 'assets/inspiration/pic--jpg.md');
  assert.equal(await note('UP.PNG'), 'assets/inspiration/UP--PNG.md', 'the name is kept as it is');
  assert.equal((await listed(repository, 'assets/inspiration/pic.png')).caption, 'pic.png');
  assert.equal((await listed(repository, 'assets/inspiration/pic.jpg')).caption, 'pic.jpg');
});

test('setInspirationNote: two images whose names differ only by dot or hyphen keep their own notes', async () => {
  const { repository, root } = await withImages({ 'a.b.png': PNG, 'a-b.png': PNG2 });
  assert.equal((await repository.setInspirationNote(BOOK, { asset: 'assets/inspiration/a.b.png', caption: 'dotted' })).ok, true);
  assert.equal((await repository.setInspirationNote(BOOK, { asset: 'assets/inspiration/a-b.png', caption: 'hyphened' })).ok, true);
  assert.equal((await listed(repository, 'assets/inspiration/a.b.png')).caption, 'dotted', 'the first image must not lose its note to the second');
  assert.equal((await listed(repository, 'assets/inspiration/a-b.png')).caption, 'hyphened');
  assert.deepEqual(await errors(root), []);
});

test('setInspirationNote: a rewrite keeps the note id and created, replaces the rest, and records the sha256 of the image as it is now', async () => {
  const { repository, root, tick } = await withImages();
  await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'first', tags: ['a'], links: ['x'] });
  const id = fmId(await read(root, NOTE));
  const created = (await listed(repository, IMG)).created;
  tick();
  await put(root, IMG, PNG2);
  const r = await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'second' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.unchanged, undefined);
  const text = await read(root, NOTE);
  assert.equal(fmId(text), id, 'the id survives rewrites');
  assert.equal(fmLine(text, 'sha256'), sha(PNG2));
  const i = await listed(repository, IMG);
  assert.deepEqual({ caption: i.caption, tags: i.tags, links: i.links, created: i.created }, { caption: 'second', tags: [], links: [], created });
  assert.deepEqual(await errors(root), []);
});

test('setInspirationNote: the same values again is unchanged and leaves the file byte for byte alone', async () => {
  const { repository, root, tick } = await withImages();
  await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'c', tags: ['t'], links: ['l'] });
  const before = await readBytes(root, NOTE);
  tick();
  const r = await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'c', tags: ['t'], links: ['l'] });
  assert.equal(r.ok, true);
  assert.equal(r.unchanged, true);
  assert.equal(r.opId, undefined, 'nothing was journaled');
  assert.ok((await readBytes(root, NOTE)).equals(before));
});

test('setInspirationNote: BAD_ARGS (field asset) for a missing, non-string, wrong-folder, nested, non-image, dot-segment or dot-file asset; nothing is written', async () => {
  const { repository, root } = await withImages();
  await put(root, 'assets/covers/c.png', PNG);
  await put(root, 'assets/inspiration/sub/inner.png', PNG);
  await put(root, 'assets/inspiration/notes.txt', 'x');
  const before = await dirSnapshot(root, 'assets/inspiration');
  const bad = [undefined, null, '', 5, {}, 'assets/covers/c.png', 'assets/inspiration/sub/inner.png', 'assets/inspiration/notes.txt', 'assets/inspiration/logo.svg', 'assets/inspiration/../covers/c.png', 'assets/inspiration/.hidden.png', 'assets/inspiration/', 'assets/inspiration', 'storm.png', '/assets/inspiration/storm.png', 'assets\\inspiration\\storm.png'];
  for (const asset of bad) {
    const r = await repository.setInspirationNote(BOOK, { asset, caption: 'x' });
    assert.equal(r.code, 'BAD_ARGS', JSON.stringify(asset));
    assert.equal(r.field, 'asset', JSON.stringify(asset));
  }
  assert.equal((await repository.setInspirationNote(BOOK, null)).code, 'BAD_ARGS');
  assert.equal((await repository.setInspirationNote(BOOK)).code, 'BAD_ARGS');
  assert.deepEqual(await dirSnapshot(root, 'assets/inspiration'), before);
});

test('setInspirationNote: BAD_ARGS for a bad caption, tags or links; a 300-character caption, 30 tags of 40 characters and 100 links are fine', async () => {
  const { repository, root } = await withImages();
  const before = await dirSnapshot(root, 'assets/inspiration');
  const bad = [
    ['caption', 'c'.repeat(301)], ['caption', 'a\nb'], ['caption', 'a\u0007b'], ['caption', 5], ['caption', null], ['caption', {}],
    ['tags', 'x'], ['tags', ['']], ['tags', ['   ']], ['tags', ['t'.repeat(41)]], ['tags', ['a\nb']], ['tags', [5]], ['tags', null], ['tags', Array.from({ length: 31 }, (_, i) => `t${i}`)],
    ['links', 'x'], ['links', ['has space']], ['links', ['']], ['links', ['x'.repeat(121)]], ['links', [5]], ['links', null], ['links', Array.from({ length: 101 }, (_, i) => `l${i}`)],
  ];
  for (const [field, value] of bad) {
    const r = await repository.setInspirationNote(BOOK, { asset: IMG, [field]: value });
    assert.equal(r.code, 'BAD_ARGS', `${field}: ${JSON.stringify(value).slice(0, 30)}`);
    assert.equal(r.field, field);
  }
  assert.deepEqual(await dirSnapshot(root, 'assets/inspiration'), before, 'nothing written');
  const ok = await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'c'.repeat(300), tags: Array.from({ length: 30 }, (_, i) => `${String(i).padStart(2, '0')}${'t'.repeat(38)}`), links: Array.from({ length: 100 }, (_, i) => `l${i}`) });
  assert.equal(ok.ok, true, JSON.stringify(ok).slice(0, 200));
  assert.deepEqual(await errors(root), []);
});

test('setInspirationNote: NOT_FOUND when the image is not there (and no note is made)', async () => {
  const { repository, root } = await setup();
  const r = await repository.setInspirationNote(BOOK, { asset: 'assets/inspiration/missing.png', caption: 'x' });
  assert.equal(r.code, 'NOT_FOUND');
  assert.equal(await exists(root, 'assets/inspiration/missing--png.md'), false);
});

test('setInspirationNote: can be undone with restoreOp (the first write removes the note again, a rewrite restores the earlier text)', async () => {
  const { repository, root } = await withImages();
  const first = await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'one' });
  const afterFirst = await readBytes(root, NOTE);
  const second = await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'two' });
  const undoSecond = await repository.restoreOp(BOOK, second.opId);
  assert.equal(undoSecond.ok, true, JSON.stringify(undoSecond));
  assert.ok((await readBytes(root, NOTE)).equals(afterFirst));
  assert.ok(first.opId);
});

test('archiveInspiration: moves the image and its note under archive/, drops them from the list, and the book still validates', async () => {
  const { repository, root } = await withImages({ 'storm.png': PNG, 'keep.png': PNG2 });
  await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'gone soon' });
  const noteBytes = await readBytes(root, NOTE);
  const r = await repository.archiveInspiration(BOOK, IMG);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.archived, `archive/${IMG}`);
  assert.ok(r.opId);
  assert.equal(await exists(root, IMG), false);
  assert.equal(await exists(root, NOTE), false);
  assert.ok((await readBytes(root, `archive/${IMG}`)).equals(PNG), 'the image moved intact');
  assert.ok((await readBytes(root, `archive/${NOTE}`)).equals(noteBytes), 'the note moved intact');
  assert.deepEqual((await repository.listInspiration(BOOK)).map((i) => i.asset), ['assets/inspiration/keep.png']);
  assert.deepEqual(await errors(root), []);
});

test('archiveInspiration: an image with no note is archived alone; a second archive is NOT_FOUND', async () => {
  const { repository, root } = await withImages();
  const r = await repository.archiveInspiration(BOOK, IMG);
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(await exists(root, `archive/${IMG}`), true);
  assert.equal(await exists(root, `archive/${NOTE}`), false);
  assert.equal((await repository.archiveInspiration(BOOK, IMG)).code, 'NOT_FOUND');
  assert.equal((await repository.archiveInspiration(BOOK, 'assets/inspiration/never.png')).code, 'NOT_FOUND');
});

test('archiveInspiration: BAD_ARGS (field asset) for anything but an image directly under assets/inspiration/; nothing moves', async () => {
  const { repository, root } = await withImages();
  await put(root, 'assets/covers/c.png', PNG);
  await put(root, 'assets/inspiration/notes.txt', 'x');
  await put(root, 'assets/inspiration/sub/inner.png', PNG);
  for (const asset of [undefined, null, '', 5, 'assets/covers/c.png', 'assets/inspiration/notes.txt', 'assets/inspiration/sub/inner.png', 'assets/inspiration/', 'storm.png', 'book.md']) {
    const r = await repository.archiveInspiration(BOOK, asset);
    assert.equal(r.code, 'BAD_ARGS', JSON.stringify(asset));
    assert.equal(r.field, 'asset');
  }
  assert.equal(await exists(root, IMG), true);
  assert.equal(await exists(root, 'assets/covers/c.png'), true);
  assert.equal(await exists(root, 'assets/inspiration/sub/inner.png'), true);
});

test('archiveInspiration: can be undone with restoreOp and the image and its note are back', async () => {
  const { repository, root } = await withImages();
  await repository.setInspirationNote(BOOK, { asset: IMG, caption: 'back again' });
  const noteBytes = await readBytes(root, NOTE);
  const r = await repository.archiveInspiration(BOOK, IMG);
  const undo = await repository.restoreOp(BOOK, r.opId);
  assert.equal(undo.ok, true, JSON.stringify(undo));
  assert.ok((await readBytes(root, IMG)).equals(PNG));
  assert.ok((await readBytes(root, NOTE)).equals(noteBytes));
  assert.equal((await listed(repository, IMG)).caption, 'back again');
});

// ================================================================================================ chapter images

const withChapterImage = async (root, rel = 'assets/chapters/opening.png') => {
  await put(root, rel, PNG);
  return rel;
};

test('listChapterImages: [] with no chapter image; a set image is listed with the chapter id, number, path and url; removing it empties the list again', async () => {
  const { repository, root } = await setup();
  assert.deepEqual(await repository.listChapterImages(BOOK), []);
  const rel = await withChapterImage(root);
  const r = await repository.setChapterFields(BOOK, 1, { image: rel });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.opId);
  assert.deepEqual(await repository.listChapterImages(BOOK), [{ id: CHAP_ONE, chapter: 1, image: rel, url: `/api/books/${BOOK}/attachments?path=${encodeURIComponent(rel)}` }]);
  assert.deepEqual(await errors(root), []);
  assert.equal((await repository.setChapterFields(BOOK, 1, { image: null })).ok, true);
  assert.deepEqual(await repository.listChapterImages(BOOK), []);
});

test('listChapterImages: several chapters are listed, each with its own image; a chapter made by the image call (no chapter.md before) is listed too', async () => {
  const { repository, root } = await setup();
  const a = await withChapterImage(root, 'assets/chapters/one.png');
  const b = await withChapterImage(root, 'assets/chapters/two.jpg');
  const c = await withChapterImage(root, 'assets/chapters/three.webp');
  for (const [n, rel] of [[2, b], [1, a], [3, c]]) assert.equal((await repository.setChapterFields(BOOK, n, { image: rel })).ok, true, `chapter ${n}`);
  const list = await repository.listChapterImages(BOOK);
  assert.deepEqual(list.map((i) => [i.chapter, i.image]).sort((x, y) => x[0] - y[0]), [[1, a], [2, b], [3, c]]);
  assert.equal(list.find((i) => i.chapter === 2).id, CHAP_TWO);
  assert.match(list.find((i) => i.chapter === 3).id, /^chap_[0-9A-Z]{26}$/);
  assert.deepEqual(await errors(root), []);
});

test('listChapterImages: an image that is outside assets/ or not an image type is not listed (a hand-made chapter.md)', async () => {
  const { repository, root } = await setup();
  const rel = 'manuscript/act-01-low-water/ch-001-the-drowned-rows/chapter.md';
  const text = await read(root, rel);
  for (const image of ['elsewhere/pic.png', 'assets/notes.txt', 'assets/doc.pdf']) {
    await fs.writeFile(file(root, rel), text.replace('status: drafting\n', `status: drafting\nimage: ${image}\n`));
    assert.deepEqual(await repository.listChapterImages(BOOK), [], image);
  }
});

test('setChapterFields image: a missing file, a path outside assets/ and a non-image are REFUSED_BAD_ARGS and write nothing; the other fields still work', async () => {
  const { repository, root } = await setup();
  const before = await read(root, 'manuscript/act-01-low-water/ch-001-the-drowned-rows/chapter.md');
  for (const image of ['assets/chapters/missing.png', 'elsewhere/pic.png', 'assets/chapters/notes.txt', '../outside.png', 5]) {
    const r = await repository.setChapterFields(BOOK, 1, { image });
    assert.equal(r.ok, false, JSON.stringify(image));
    assert.equal(r.code, 'REFUSED_BAD_ARGS', JSON.stringify(image));
  }
  assert.equal(await read(root, 'manuscript/act-01-low-water/ch-001-the-drowned-rows/chapter.md'), before);
  assert.equal((await repository.setChapterFields(BOOK, 1, { title: 'Still works' })).ok, true);
});

// ================================================================================================ codex: canon level, facts, states, the rule type

const entryOf = async (repository, id = SALT_ENTRY) => (await repository.listCodexEntries(BOOK)).entries.find((e) => e.id === id);

test('listCodexEntries: an entry with none of the new fields has canon_level null and empty facts and states', async () => {
  const { repository } = await setup();
  const { entries } = await repository.listCodexEntries(BOOK);
  assert.ok(entries.length > 0);
  for (const e of entries) assert.deepEqual([e.canon_level, e.facts, e.states], [null, [], []], e.slug);
});

test('setEntryFields (repository): canon_level, facts and states are written and listed back, with scene and chapter ids, and the library validates', async () => {
  const { repository, root } = await setup();
  const facts = [{ text: 'Forty-one rows', scene: SCENE }, { text: 'Floods every spring' }];
  const states = [{ name: 'Flooded', to: CHAP_ONE }, { name: 'Drained', from: CHAP_ONE, to: CHAP_TWO, note: 'After the wall falls' }, { name: 'Dry', from: CHAP_TWO }];
  const r = await repository.setEntryFields(BOOK, SALT_ENTRY, { canonLevel: 'tentative', facts, states });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.opId, 'journaled (Undo)');
  const e = await entryOf(repository);
  assert.deepEqual([e.canon_level, e.facts, e.states, e.status], ['tentative', facts, states, 'canon']);
  assert.deepEqual(await errors(root), []);
  assert.equal((await repository.setEntryFields(BOOK, SALT_ENTRY, { canonLevel: null, facts: [], states: [] })).ok, true);
  const gone = await entryOf(repository);
  assert.deepEqual([gone.canon_level, gone.facts, gone.states], [null, [], []]);
});

test('setEntryFields (repository): a bad canon level, fact or state is refused and the entry is unchanged', async () => {
  const { repository, root } = await setup();
  const before = await read(root, 'codex/locations/salt-orchard.md');
  for (const args of [{ canonLevel: 'main' }, { facts: [{ text: '' }] }, { facts: [{ text: 'ok', scene: CHAP_ONE }] }, { states: [{ name: 'S', from: SCENE }] }, { states: 'x' }]) {
    const r = await repository.setEntryFields(BOOK, SALT_ENTRY, args);
    assert.equal(r.ok, false, JSON.stringify(args));
    assert.equal(r.code, 'REFUSED_BAD_ARGS', JSON.stringify(args));
  }
  assert.equal(await read(root, 'codex/locations/salt-orchard.md'), before);
});

test('listCodexEntries: malformed facts and states in a hand-made entry are left out of the list; an unknown canon_level reads as null', async () => {
  const { repository, root } = await setup();
  const rel = 'codex/locations/salt-orchard.md';
  const text = await read(root, rel);
  const hand = `status: canon\ncanon_level: bogus\nfacts: [{ text: "good", scene: "${SCENE}" }, { text: 5 }, "plain", { text: "no scene" }]\nstates: [{ name: "Fine", from: "${CHAP_ONE}", note: "n" }, { from: "${CHAP_ONE}" }, { name: 7 }]\n`;
  await fs.writeFile(file(root, rel), text.replace('status: canon\n', hand));
  const e = await entryOf(repository);
  assert.equal(e.canon_level, null);
  assert.deepEqual(e.facts, [{ text: 'good', scene: SCENE }, { text: 'no scene' }]);
  assert.deepEqual(e.states, [{ name: 'Fine', from: CHAP_ONE, note: 'n' }]);
});

test('getCodexTypes: the built-in rule type is listed with Statement and Scope when no type file defines it; the other built-ins are unchanged', async () => {
  const { repository } = await setup();
  const types = await repository.getCodexTypes(BOOK);
  assert.deepEqual(types.slice(0, 6).map((t) => t.type), ['character', 'location', 'faction', 'object', 'lore', 'rule']);
  const rule = types.find((t) => t.type === 'rule');
  assert.deepEqual(
    { name: rule.name, plural: rule.plural, fields: rule.fields, builtin: rule.builtin, defined: rule.defined, count: rule.count },
    { name: 'Rule', plural: 'Rules', fields: ['Statement', 'Scope'], builtin: true, defined: false, count: 0 },
  );
  assert.deepEqual(rule.field_defs, [{ label: 'Statement', kind: 'text', choices: [] }, { label: 'Scope', kind: 'text', choices: [] }]);
  for (const t of types.filter((x) => ['character', 'location', 'faction', 'object', 'lore'].includes(x.type))) assert.equal(t.builtin, true, t.type);
});

test('getCodexTypes: a book that defines its own rule type file wins over the default fields; entries of type rule are counted', async () => {
  const { repository, root } = await setup();
  await put(root, 'codex/_types/rule.md', '---\nschema: storyforge.codex-type/v1\nid: note_01H00000000000000000000073\ntype: rule\nname: Law\nplural: Laws\nfields: [Clause]\n---\nHouse laws.\n');
  const made = await repository.createEntry(BOOK, { type: 'rule', name: 'Salt never rots' });
  assert.equal(made.ok, true, JSON.stringify(made));
  assert.equal(made.path, 'codex/rules/salt-never-rots.md');
  const rule = (await repository.getCodexTypes(BOOK)).find((t) => t.type === 'rule');
  assert.deepEqual(
    { name: rule.name, plural: rule.plural, fields: rule.fields, defined: rule.defined, builtin: rule.builtin, count: rule.count },
    { name: 'Law', plural: 'Laws', fields: ['Clause'], defined: true, builtin: true, count: 1 },
  );
  assert.deepEqual(await errors(root), []);
});

test('createEntry type rule (repository): the entry is filed under codex/rules/, appears in the list with type rule, and the rule count goes up', async () => {
  const { repository, root } = await setup();
  const made = await repository.createEntry(BOOK, { type: 'rule', name: 'Salt never rots' });
  assert.equal(made.ok, true, JSON.stringify(made));
  assert.equal(await exists(root, 'codex/rules/salt-never-rots.md'), true);
  assert.equal((await entryOf(repository, made.id)).type, 'rule');
  assert.equal((await repository.getCodexTypes(BOOK)).find((t) => t.type === 'rule').count, 1);
  assert.deepEqual(await errors(root), []);
});
