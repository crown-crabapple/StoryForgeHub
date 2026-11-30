// v3 Phase 9 M2 (additive within v1): storyforge.pass/v1 and storyforge.review-state/v1, their limits, and where they may live.
// Each case adds a file to a temp copy of valid/salt-orchard and compares the diagnostics with the untouched copy's.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate, REVIEW_REF_RE, PASS_LIMITS } from '../src/index.mjs';
import { VALID } from './helpers.mjs';

const keys = (r) => r.diagnostics.map((d) => `${d.code} | ${d.file} | ${d.location}`).sort();
const bases = [];
after(() => {
  for (const b of bases.splice(0)) fs.rmSync(b, { recursive: true, force: true });
});
function copy() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fmt-p9m2-'));
  bases.push(base);
  const root = path.join(base, 'salt-orchard');
  fs.cpSync(path.join(VALID, 'salt-orchard'), root, { recursive: true });
  return root;
}
async function addedFile(rel, content) {
  const root = copy();
  const before = keys(await validate(root));
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return keys(await validate(root)).filter((k) => !before.includes(k));
}

const CHAP = 'chap_01S5000000000000000000000E';
const PASS_FILE = 'planning/passes/sweep.md';
const pass = (extra = {}, { omit = [] } = {}) => {
  const fm = { schema: 'storyforge.pass/v1', id: 'note_01H00000000000000000000050', slug: 'sweep', title: '"Sweep"', status: 'active', ...extra };
  for (const k of omit) delete fm[k];
  return `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\nNotes.\n`;
};
const addedPass = (extra, opts) => addedFile(PASS_FILE, pass(extra, opts));
const DEFERRED_FILE = 'planning/review/deferred.md';
const state = (deferred) => `---\nschema: storyforge.review-state/v1\nid: note_01H00000000000000000000051\ndeferred: ${deferred}\n---\n`;
const addedState = (deferred, rel = DEFERRED_FILE) => addedFile(rel, state(deferred));
const goal = (text, done = false) => `{ text: ${JSON.stringify(text)}, done: ${done} }`;

test('exports: REVIEW_REF_RE accepts the three ref kinds and nothing else', () => {
  for (const ok of ['suggestion:sug_01ABC', 'task:fix-arrival-eyes', 'continuity:cf1-e85d78f4354c4ffc', 'task:a', `task:${'x'.repeat(80)}`]) assert.match(ok, REVIEW_REF_RE);
  for (const bad of ['', 'task:', 'note:abc', 'task:has space', 'task:a:b', `task:${'x'.repeat(81)}`, 'Task:abc', 'task:abc\n', ' task:abc']) assert.doesNotMatch(bad, REVIEW_REF_RE, JSON.stringify(bad));
  assert.deepEqual({ ...PASS_LIMITS }, { title: 120, goals: 30, goalText: 200, chapters: 1000, items: 2000, deferred: 2000 });
});

test('pass: a full valid pass adds no diagnostics', async () => {
  const extra = {
    created: '"2026-11-04T09:00:00Z"',
    goals: `[${goal('Check eyes', true)}, ${goal('Fix the tide table')}]`,
    chapters_reviewed: `["${CHAP}"]`,
    items: '["task:fix-arrival-eyes", "suggestion:sug_01ABC", "continuity:cf1-e85d78f4354c4ffc"]',
  };
  assert.deepEqual(await addedPass(extra), []);
});

test('pass: only the required fields (slug, title, status) is valid; status done is valid', async () => {
  assert.deepEqual(await addedPass({}), []);
  assert.deepEqual(await addedPass({ status: 'done' }), []);
});

test('pass: each missing required field is E102 at that field', async () => {
  for (const k of ['slug', 'title', 'status']) {
    const got = await addedPass({}, { omit: [k] });
    assert.deepEqual(got, [`E102 | ${PASS_FILE} | ${k}`]);
  }
});

test('pass: a bad status is E102 at status', async () => {
  for (const s of ['paused', 'Active', '""']) assert.deepEqual(await addedPass({ status: s }), [`E102 | ${PASS_FILE} | status`], s);
});

test('pass: a title with a control character or over 120 characters is E102 at title; exactly 120 is fine', async () => {
  assert.deepEqual(await addedPass({ title: '"a\\nb"' }), [`E102 | ${PASS_FILE} | title`]);
  assert.deepEqual(await addedPass({ title: JSON.stringify('t'.repeat(121)) }), [`E102 | ${PASS_FILE} | title`]);
  assert.deepEqual(await addedPass({ title: JSON.stringify('t'.repeat(120)) }), []);
});

test('pass goals: empty text, whitespace text, too-long text, newline text are E102 at goals[i].text', async () => {
  for (const text of ['', '   ', 'x'.repeat(201), 'one\ntwo']) {
    assert.deepEqual(await addedPass({ goals: `[${goal('fine')}, ${goal(text)}]` }), [`E102 | ${PASS_FILE} | goals[1].text`], JSON.stringify(text).slice(0, 20));
  }
  assert.deepEqual(await addedPass({ goals: `[${goal('x'.repeat(200))}]` }), [], 'exactly 200 is fine');
  assert.deepEqual(await addedPass({ goals: '[just a string]' }), [`E102 | ${PASS_FILE} | goals[0].text`]);
});

test('pass goals: done must be a boolean (missing, a string or a number is E102 at goals[i].done)', async () => {
  assert.deepEqual(await addedPass({ goals: '[{ text: "a", done: "yes" }]' }), [`E102 | ${PASS_FILE} | goals[0].done`]);
  assert.deepEqual(await addedPass({ goals: '[{ text: "a", done: 1 }]' }), [`E102 | ${PASS_FILE} | goals[0].done`]);
  assert.deepEqual(await addedPass({ goals: '[{ text: "a" }]' }), [`E102 | ${PASS_FILE} | goals[0].done`]);
});

test('pass goals: 30 goals are fine, 31 is E102 at goals; empty lists are fine', async () => {
  const many = (n) => `[${Array.from({ length: n }, (_, i) => goal(`g${i}`)).join(', ')}]`;
  assert.deepEqual(await addedPass({ goals: many(30) }), []);
  assert.deepEqual(await addedPass({ goals: many(31) }), [`E102 | ${PASS_FILE} | goals`]);
  assert.deepEqual(await addedPass({ goals: '[]', chapters_reviewed: '[]', items: '[]' }), []);
});

test('pass chapters_reviewed: a bad chapter id is E102 at chapters_reviewed[i]', async () => {
  for (const bad of ['"chap_short"', '"scene_01S5000000000000000000000E"', '"01S5000000000000000000000E"', '42']) {
    assert.deepEqual(await addedPass({ chapters_reviewed: `["${CHAP}", ${bad}]` }), [`E102 | ${PASS_FILE} | chapters_reviewed[1]`], bad);
  }
});

test('pass items: a bad ref is E102 at items[i]', async () => {
  for (const bad of ['"note:abc"', '"task:"', '"task:a b"', '7', '"suggestion"']) {
    assert.deepEqual(await addedPass({ items: `["task:ok", ${bad}]` }), [`E102 | ${PASS_FILE} | items[1]`], bad);
  }
});

test('pass: an x-* field is not reported', async () => {
  assert.deepEqual(await addedPass({ 'x-mine': '1' }), []);
});

test('pass placement: outside planning/passes/ is W201; any file name under it is fine', async () => {
  assert.deepEqual(await addedFile('planning/tasks/sweep.md', pass()), ['W201 | planning/tasks/sweep.md | schema']);
  assert.deepEqual(await addedFile('sweep.md', pass()), ['W201 | sweep.md | schema']);
  assert.deepEqual(await addedFile('planning/passes/other-name.md', pass()), []);
});

test('review-state: a valid file adds no diagnostics; with and without by; an empty list; 2000 is fine, 2001 is E102', async () => {
  const one = '{ ref: "task:t1", at: "2026-11-05T10:00:00.000Z", by: "user_01H00000000000000000000001" }';
  const two = '{ ref: "suggestion:s1", at: "2026-11-05T10:00:00Z" }';
  assert.deepEqual(await addedState(`[${one}, ${two}]`), []);
  assert.deepEqual(await addedState('[]'), []);
  const many = (n) => `[${Array.from({ length: n }, (_, i) => `{ ref: "task:t${i}", at: "2026-11-05T10:00:00Z" }`).join(', ')}]`;
  assert.deepEqual(await addedState(many(PASS_LIMITS.deferred)), []);
  assert.deepEqual(await addedState(many(PASS_LIMITS.deferred + 1)), [`E102 | ${DEFERRED_FILE} | deferred`]);
});

test('review-state: an item without at, with a bad date, a bad ref, a non-string by, or not a map is E102 at deferred[i].<key>', async () => {
  assert.deepEqual(await addedState('[{ ref: "task:t1" }]'), [`E102 | ${DEFERRED_FILE} | deferred[0].at`]);
  assert.deepEqual(await addedState('[{ ref: "task:t1", at: "yesterday" }]'), [`E102 | ${DEFERRED_FILE} | deferred[0].at`]);
  assert.deepEqual(await addedState('[{ ref: "task:t1", at: 5 }]'), [`E102 | ${DEFERRED_FILE} | deferred[0].at`]);
  assert.deepEqual(await addedState('[{ ref: "bogus:t1", at: "2026-11-05T10:00:00Z" }]'), [`E102 | ${DEFERRED_FILE} | deferred[0].ref`]);
  assert.deepEqual(await addedState('[{ at: "2026-11-05T10:00:00Z" }]'), [`E102 | ${DEFERRED_FILE} | deferred[0].ref`]);
  assert.deepEqual(await addedState('[{ ref: "task:t1", at: "2026-11-05T10:00:00Z", by: 3 }]'), [`E102 | ${DEFERRED_FILE} | deferred[0].by`]);
  assert.deepEqual(await addedState('["task:t1"]'), [`E102 | ${DEFERRED_FILE} | deferred[0]`]);
});

test('review-state placement: only planning/review/deferred.md is allowed (W201 anywhere else)', async () => {
  const ok = '[{ ref: "task:t1", at: "2026-11-05T10:00:00Z" }]';
  assert.deepEqual(await addedState(ok, 'planning/review/other.md'), ['W201 | planning/review/other.md | schema']);
  assert.deepEqual(await addedState(ok, 'planning/deferred.md'), ['W201 | planning/deferred.md | schema']);
  assert.deepEqual(await addedState(ok, 'planning/passes/deferred.md'), ['W201 | planning/passes/deferred.md | schema']);
});
