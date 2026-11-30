// v3 Phase 9 M1 (additive within v1): book fields planned_chapters, planned_scenes, draft_version, milestones; task priority; research stage and priority.
// Each case edits a temp copy of valid/salt-orchard and compares the diagnostics with the untouched copy's.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate, DRAFT_VERSION_MAX, MILESTONE_KEYS } from '../src/index.mjs';
import { VALID } from './helpers.mjs';

const keys = (r) => r.diagnostics.map((d) => `${d.code} | ${d.file} | ${d.location}`).sort();
const bases = [];
after(() => {
  for (const b of bases.splice(0)) fs.rmSync(b, { recursive: true, force: true });
});
function copy() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fmt-p9-'));
  bases.push(base);
  const root = path.join(base, 'salt-orchard');
  fs.cpSync(path.join(VALID, 'salt-orchard'), root, { recursive: true });
  return root;
}
/** The diagnostics added by `lines` inserted into book.md's front matter. */
async function addedBook(lines) {
  const root = copy();
  const before = keys(await validate(root));
  const file = path.join(root, 'book.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\r?\nprofile:/, (m) => `\n${lines.join('\n')}${m}`));
  return keys(await validate(root)).filter((k) => !before.includes(k));
}
/** The diagnostics added by a new file (rel, content). */
async function addedFile(rel, content) {
  const root = copy();
  const before = keys(await validate(root));
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return keys(await validate(root)).filter((k) => !before.includes(k));
}

test('exports: DRAFT_VERSION_MAX is 32 and MILESTONE_KEYS is the six stages in order', () => {
  assert.equal(DRAFT_VERSION_MAX, 32);
  assert.deepEqual(MILESTONE_KEYS, ['outline', 'first_draft', 'revision', 'beta_read', 'final_edit', 'publish']);
});

test('a book with all the new fields is valid and adds no diagnostics', async () => {
  const ms = '{ outline: { done: true, done_at: "2026-01-05" }, first_draft: { done: false, target: "2026-06-30" }, publish: { done: false } }';
  assert.deepEqual(await addedBook(['planned_chapters: 30', 'planned_scenes: 120', 'draft_version: "Draft 2"', `milestones: ${ms}`]), []);
  const all = MILESTONE_KEYS.map((k) => `  ${k}: { done: true, done_at: "2026-02-28", target: "2026-03-01" }`).join('\n');
  assert.deepEqual(await addedBook([`milestones:\n${all}`]), []);
});

test('boundaries that are fine: draft_version of exactly 32 characters, planned_chapters 1, an empty milestones map', async () => {
  assert.deepEqual(await addedBook([`draft_version: "${'d'.repeat(DRAFT_VERSION_MAX)}"`, 'planned_chapters: 1', 'planned_scenes: 1', 'milestones: {}']), []);
});

test('milestones: an unknown stage is E102 at milestones.<stage>', async () => {
  assert.deepEqual(await addedBook(['milestones: { proofreading: { done: true } }']), ['E102 | book.md | milestones.proofreading']);
});

test('milestones: a stage that is not a mapping is E102 at milestones.<stage>', async () => {
  assert.deepEqual(await addedBook(['milestones: { outline: true }']), ['E102 | book.md | milestones.outline']);
});

test('milestones: done that is not a boolean (or missing) is E102 at milestones.<stage>.done', async () => {
  assert.deepEqual(await addedBook(['milestones: { outline: { done: "yes" } }']), ['E102 | book.md | milestones.outline.done']);
  assert.deepEqual(await addedBook(['milestones: { outline: { done: 1 } }']), ['E102 | book.md | milestones.outline.done']);
  assert.deepEqual(await addedBook(['milestones: { revision: { target: "2026-05-01" } }']), ['E102 | book.md | milestones.revision.done']);
});

test('milestones: a bad date is E102 at the date key (2026-02-30 is not a day; neither are other shapes)', async () => {
  assert.deepEqual(await addedBook(['milestones: { outline: { done: true, done_at: "2026-02-30" } }']), ['E102 | book.md | milestones.outline.done_at']);
  assert.deepEqual(await addedBook(['milestones: { beta_read: { done: false, target: "next spring" } }']), ['E102 | book.md | milestones.beta_read.target']);
  assert.deepEqual(await addedBook(['milestones: { beta_read: { done: false, target: "2026-1-5" } }']), ['E102 | book.md | milestones.beta_read.target']);
  assert.deepEqual(await addedBook(['milestones: { beta_read: { done: false, target: 20260105 } }']), ['E102 | book.md | milestones.beta_read.target']);
});

test('milestones: an unknown inner key is E102 at milestones.<stage>.<key>', async () => {
  assert.deepEqual(await addedBook(['milestones: { outline: { done: true, note: "x" } }']), ['E102 | book.md | milestones.outline.note']);
});

test('draft_version: longer than 32 characters, or with a line break, is E102 at draft_version', async () => {
  assert.deepEqual(await addedBook([`draft_version: "${'d'.repeat(DRAFT_VERSION_MAX + 1)}"`]), ['E102 | book.md | draft_version']);
  assert.deepEqual(await addedBook(['draft_version: "two\\nlines"']), ['E102 | book.md | draft_version']);
});

test('planned_chapters / planned_scenes: 0, a negative number, a fraction or text is E102 at that key', async () => {
  assert.deepEqual(await addedBook(['planned_chapters: 0']), ['E102 | book.md | planned_chapters']);
  assert.deepEqual(await addedBook(['planned_scenes: 0']), ['E102 | book.md | planned_scenes']);
  assert.deepEqual(await addedBook(['planned_chapters: -3']), ['E102 | book.md | planned_chapters']);
  assert.deepEqual(await addedBook(['planned_scenes: 2.5']), ['E102 | book.md | planned_scenes']);
  assert.deepEqual(await addedBook(['planned_chapters: "many"']), ['E102 | book.md | planned_chapters']);
});

const TASK = (extra) => `---\nschema: storyforge.task/v1\nid: note_01S50000000000000000000T01\nslug: fix-eyes\ntitle: Fix the eyes\nstatus: open\n${extra}---\nBody.\n`;

test('task priority: high, medium and low are valid; none is valid; anything else is E102 at priority', async () => {
  assert.deepEqual(await addedFile('planning/tasks/fix-eyes.md', TASK('')), []);
  for (const p of ['high', 'medium', 'low']) assert.deepEqual(await addedFile('planning/tasks/fix-eyes.md', TASK(`priority: ${p}\n`)), [], p);
  assert.deepEqual(await addedFile('planning/tasks/fix-eyes.md', TASK('priority: urgent\n')), ['E102 | planning/tasks/fix-eyes.md | priority']);
  assert.deepEqual(await addedFile('planning/tasks/fix-eyes.md', TASK('priority: High\n')), ['E102 | planning/tasks/fix-eyes.md | priority']);
});

/** research/tidal-ranges.md with extra front-matter lines after `canon:`. */
async function addedResearch(lines) {
  const root = copy();
  const before = keys(await validate(root));
  const file = path.join(root, 'research', 'tidal-ranges.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/canon: false(\r?\n)/, (m) => `${m}${lines.join('\n')}\n`));
  return keys(await validate(root)).filter((k) => !before.includes(k));
}

test('research stage and priority: every allowed value is valid; anything else is E102 at that key', async () => {
  for (const s of ['idea', 'explore', 'refine', 'decide']) assert.deepEqual(await addedResearch([`stage: ${s}`]), [], s);
  for (const p of ['high', 'medium', 'low']) assert.deepEqual(await addedResearch([`priority: ${p}`]), [], p);
  assert.deepEqual(await addedResearch(['stage: done']), ['E102 | research/tidal-ranges.md | stage']);
  assert.deepEqual(await addedResearch(['priority: urgent']), ['E102 | research/tidal-ranges.md | priority']);
  assert.deepEqual(await addedResearch(['stage: done', 'priority: urgent']), ['E102 | research/tidal-ranges.md | priority', 'E102 | research/tidal-ranges.md | stage']);
});
