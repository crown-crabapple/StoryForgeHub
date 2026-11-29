// V3-P5 section 5: the AI run store: bounded, newest first, owner-filtered, text-free, and never overwritten when damaged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AI_RUNS_MAX_PER_BOOK, openAiRuns } from '../src/index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-airuns-'));
const uid = (n) => `usr_${String(n).padStart(26, '0')}`;
const A = uid(1);
const B = uid(2);
const BOOK = 'book_01S5000000000000000000000A';
const file = (dir) => path.join(dir, 'ai-runs.json');
const run = (extra = {}) => ({
  owner: A,
  task: 'chat',
  refs: 2,
  files: 3,
  profileId: 'prof1',
  model: 'sonnet',
  locality: 'cloud',
  tokens: { prompt: 100, completion: 20, estimated: true },
  contextSha256: 'a'.repeat(64),
  outcome: 'completed',
  ...extra,
});

test('add then list: newest first, the file is created, id and time are filled in', async () => {
  const dir = tmp();
  const s = await openAiRuns(dir);
  assert.deepEqual(s.list(BOOK, {}), { ok: true, runs: [] });
  const first = await s.add(BOOK, run({ prompt: { slug: 'tighten' } }));
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.match(first.run.id, /^run_[0-9a-f]{12}$/);
  assert.equal(new Date(first.run.at).toISOString(), first.run.at);
  assert.equal(fs.existsSync(file(dir)), true);
  const second = await s.add(BOOK, run({ task: 'review', role: 'line-editor', findings: 4 }));
  const listed = s.list(BOOK, {}).runs;
  assert.deepEqual(listed.map((r) => r.id), [second.run.id, first.run.id]);
  assert.deepEqual(s.list(BOOK, { limit: 1 }).runs.map((r) => r.id), [second.run.id]);
  const again = await openAiRuns(dir);
  assert.deepEqual(again.list(BOOK, {}).runs, listed, 'survives a reopen');
  assert.deepEqual(s.list('book_other', {}).runs, []);
});

test('list filters by owner when given', async () => {
  const s = await openAiRuns(tmp());
  await s.add(BOOK, run({ owner: A }));
  await s.add(BOOK, run({ owner: B }));
  await s.add(BOOK, run({ owner: 'local' }));
  assert.equal(s.list(BOOK, {}).runs.length, 3);
  assert.deepEqual(s.list(BOOK, { owner: B }).runs.map((r) => r.owner), [B]);
  assert.deepEqual(s.list(BOOK, { owner: A, limit: 5 }).runs.map((r) => r.owner), [A]);
});

test('at most 200 runs per book; the oldest are dropped', async () => {
  const s = await openAiRuns(tmp());
  const ids = [];
  for (let i = 0; i < AI_RUNS_MAX_PER_BOOK + 3; i += 1) ids.push((await s.add(BOOK, run({ refs: i }))).run.id);
  const runs = s.list(BOOK, {}).runs;
  assert.equal(runs.length, 200);
  assert.equal(runs[0].id, ids.at(-1));
  assert.equal(runs.at(-1).id, ids[3]);
  await s.add('book_two', run());
  assert.equal(s.list(BOOK, {}).runs.length, 200, 'another book does not touch the cap');
});

test('a run holding text is refused, and nothing is stored', async () => {
  const dir = tmp();
  const s = await openAiRuns(dir);
  const cases = [
    { instruction: 'Rewrite this' },
    { reply: 'text' },
    { text: 'x' },
    { selection: 'x' },
    { fileText: 'x' },
    { promptText: 'x' },
    { prompt: { slug: 'a', text: 'Do the thing' } },
    { tokens: { prompt: 1, completion: 1, estimated: false, reply: 'x' } },
    { prompt: { slug: 'Has Spaces And Text' } },
    { role: 'You are a strict editor.' },
    { model: 'm\nsecond line' },
  ];
  for (const extra of cases) {
    const r = await s.add(BOOK, run(extra));
    assert.equal(r.ok, false, JSON.stringify(extra));
    assert.equal(r.code, 'BAD_ARGS');
  }
  assert.deepEqual(s.list(BOOK, {}).runs, []);
  assert.equal(fs.existsSync(file(dir)), false);
});

test('shape checks: owner, task, outcome, numbers, hash, missing fields', async () => {
  const s = await openAiRuns(tmp());
  const bad = [{ owner: 'someone' }, { owner: 'usr_short' }, { task: 'summarise' }, { outcome: 'done' }, { refs: -1 }, { files: 1.5 }, { locality: 'moon' }, { contextSha256: 'abc' }, { code: 'lower case' }, { findings: 'many' }, { id: 'run_1' }, { at: 'yesterday' }, { tokens: { prompt: 1, completion: 1 } }];
  for (const extra of bad) assert.equal((await s.add(BOOK, run(extra))).ok, false, JSON.stringify(extra));
  const noModel = run();
  delete noModel.model;
  assert.equal((await s.add(BOOK, noModel)).ok, false);
  assert.equal((await s.add(BOOK, 'text')).ok, false);
  assert.equal((await s.add(BOOK, run({ outcome: 'failed', code: 'PROVIDER_ERROR', prompt: { workflow: 'polish', step: 1 }, owner: 'local' }))).ok, true);
});

test('removeOwner drops one person everywhere; a missing owner is fine and writes nothing', async () => {
  const dir = tmp();
  const s = await openAiRuns(dir);
  assert.deepEqual(await s.removeOwner(A), { ok: true });
  assert.equal(fs.existsSync(file(dir)), false);
  await s.add(BOOK, run({ owner: A }));
  await s.add(BOOK, run({ owner: B }));
  await s.add('book_two', run({ owner: A }));
  assert.deepEqual(await s.removeOwner(A), { ok: true });
  assert.deepEqual(s.list(BOOK, {}).runs.map((r) => r.owner), [B]);
  assert.deepEqual(s.list('book_two', {}).runs, []);
  assert.deepEqual((await openAiRuns(dir)).list(BOOK, {}).runs.map((r) => r.owner), [B]);
});

test('list returns copies', async () => {
  const s = await openAiRuns(tmp());
  await s.add(BOOK, run());
  s.list(BOOK, {}).runs[0].model = 'changed';
  assert.equal(s.list(BOOK, {}).runs[0].model, 'sonnet');
});

test('a damaged file refuses everything with AI_RUNS_DAMAGED and is never rewritten', async () => {
  const one = { id: 'run_000000000001', at: '2026-11-01T00:00:00.000Z', ...run() };
  const cases = {
    'invalid JSON': '{ not json',
    'empty file': '',
    'wrong top level': '[]',
    'wrong version': JSON.stringify({ version: 2, books: {} }),
    'a run with text': JSON.stringify({ version: 1, books: { [BOOK]: [{ ...one, reply: 'secret prose' }] } }),
    'too many runs': JSON.stringify({ version: 1, books: { [BOOK]: Array.from({ length: 201 }, () => one) } }),
  };
  for (const [name, text] of Object.entries(cases)) {
    const dir = tmp();
    fs.writeFileSync(file(dir), text);
    const s = await openAiRuns(dir);
    assert.equal(s.list(BOOK, {}).code, 'AI_RUNS_DAMAGED', name);
    assert.equal((await s.add(BOOK, run())).code, 'AI_RUNS_DAMAGED', name);
    assert.equal((await s.removeOwner(A)).ok, false, name);
    assert.equal(fs.readFileSync(file(dir), 'utf8'), text, `${name}: left as it is`);
  }
  const dir = tmp();
  fs.writeFileSync(file(dir), JSON.stringify({ version: 1, books: { [BOOK]: [one] } }));
  assert.equal((await openAiRuns(dir)).list(BOOK, {}).runs.length, 1, 'a valid file loads');
});
