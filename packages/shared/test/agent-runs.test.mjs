// The in-app agent's run record: bounded, newest first, content-free (closed keys), and never overwritten when damaged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AGENT_RUNS_MAX_PER_BOOK, AGENT_RUN_STATUSES, agentRunRowProblem, openAgentRuns } from '../src/index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-agentruns-'));
const BOOK = 'book_01S5000000000000000000000A';
const SESSION = '11111111-2222-4333-8444-555555555555';
const file = (dir) => path.join(dir, 'agent-runs.json');
const row = (extra = {}) => ({
  book: BOOK,
  session_id: SESSION,
  model: 'opus',
  started_at: '2026-11-30T10:00:00.000Z',
  ended_at: null,
  status: 'running',
  stage: 'S4',
  turns: null,
  duration_ms: null,
  cost_usd: null,
  input_tokens: null,
  output_tokens: null,
  limits: { minutes: 60, budget_usd: 5 },
  error: null,
  ...extra,
});

test('start then list: newest first, the file is created, an id is filled in, a given UUID id is kept', async () => {
  const dir = tmp();
  const s = await openAgentRuns(dir);
  assert.deepEqual(s.list(BOOK), { ok: true, rows: [] });
  const first = await s.start(row());
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.match(first.row.id, /^run_[0-9a-f]{12}$/);
  assert.equal(fs.existsSync(file(dir)), true);
  const uuid = '99999999-2222-4333-8444-555555555555';
  const second = await s.start(row({ id: uuid, limits: { minutes: 5, budget_usd: null } }));
  assert.equal(second.ok, true, JSON.stringify(second));
  assert.equal(second.row.id, uuid);
  assert.deepEqual(s.list(BOOK).rows.map((r) => r.id), [uuid, first.row.id]);
  assert.deepEqual(s.list(BOOK, { limit: 1 }).rows.map((r) => r.id), [uuid]);
  assert.deepEqual(s.list('book_other').rows, []);
  assert.equal((await s.start(row({ id: uuid }))).ok, false, 'a duplicate id is refused');
  // a second open reads the same rows back, and the file has the documented top level
  const again = await openAgentRuns(dir);
  assert.deepEqual(again.list(BOOK).rows.map((r) => r.id), [uuid, first.row.id]);
  const onDisk = JSON.parse(fs.readFileSync(file(dir), 'utf8'));
  assert.equal(onDisk.version, 1);
  assert.deepEqual(Object.keys(onDisk.books), [BOOK]);
});

test('finish changes only the outcome fields and validates the result', async () => {
  const dir = tmp();
  const s = await openAgentRuns(dir);
  const { row: r } = await s.start(row());
  const done = await s.finish(BOOK, r.id, { status: 'completed', ended_at: '2026-11-30T10:05:00.000Z', turns: 7, duration_ms: 300000, cost_usd: 0.42, input_tokens: 10, output_tokens: 20, stage: 'S5' });
  assert.equal(done.ok, true, JSON.stringify(done));
  assert.equal(done.row.status, 'completed');
  assert.equal(done.row.turns, 7);
  assert.equal(done.row.limits.minutes, 60);
  assert.equal(s.list(BOOK).rows[0].cost_usd, 0.42);
  assert.equal((await openAgentRuns(dir)).list(BOOK).rows[0].status, 'completed', 'saved');
  for (const patch of [{ book: 'x' }, { id: 'run_000000000000' }, { limits: { minutes: 1, budget_usd: null } }, { prompt: 'secret text' }]) {
    assert.equal((await s.finish(BOOK, r.id, patch)).ok, false, JSON.stringify(patch));
  }
  for (const patch of [{ status: 'weird' }, { turns: -1 }, { cost_usd: 'x' }, { error: 'x'.repeat(201) }, { error: 'two\nlines' }, { ended_at: 'yesterday' }]) {
    const x = await s.finish(BOOK, r.id, patch);
    assert.equal(x.ok, false, JSON.stringify(patch));
    assert.equal(x.code, 'BAD_ARGS');
  }
  assert.equal((await s.finish(BOOK, 'run_ffffffffffff', { status: 'failed' })).code, 'NOT_FOUND');
  assert.equal((await s.finish('book_other', r.id, { status: 'failed' })).code, 'NOT_FOUND');
  assert.equal(s.list(BOOK).rows[0].status, 'completed', 'refused patches changed nothing');
  assert.equal((await s.finish(BOOK, r.id, { error: 'x'.repeat(200) })).ok, true);
});

test('closed keys: an unknown key, a missing key or an odd value is refused, so book text cannot be stored', async () => {
  const s = await openAgentRuns(tmp());
  for (const extra of [{ prompt: 'chapter text' }, { messages: [] }, { text: 'x' }, { limits: { minutes: 60, budget_usd: 5, note: 'x' } }]) {
    assert.equal((await s.start(row(extra))).ok, false, JSON.stringify(extra));
  }
  for (const bad of [{ status: 'done' }, { book: '../x' }, { session_id: 'abc' }, { model: 'a b' }, { started_at: 'now' }, { stage: 'S 4!' }, { limits: { minutes: 0, budget_usd: null } },
    { limits: { minutes: 61, budget_usd: 5 } }, { limits: { minutes: 60, budget_usd: 0 } }, { limits: { minutes: 60 } }, { error: 'x'.repeat(201) }, { turns: 1.5 }, { cost_usd: -1 }]) {
    assert.equal((await s.start(row(bad))).ok, false, JSON.stringify(bad));
  }
  const missing = row({ id: 'run_000000000000' });
  delete missing.stage;
  assert.match(agentRunRowProblem(missing), /row\.stage is required/);
  assert.equal(agentRunRowProblem(row({ id: 'run_000000000000' })), null);
  for (const status of AGENT_RUN_STATUSES) assert.equal(agentRunRowProblem(row({ id: 'run_000000000000', status })), null, status);
  assert.deepEqual(AGENT_RUN_STATUSES, ['running', 'completed', 'stopped', 'timed_out', 'over_budget', 'failed', 'interrupted']);
});

test('caps: 100 rows per book (the oldest go), 1000 books', async () => {
  const dir = tmp();
  const s = await openAgentRuns(dir);
  assert.equal(AGENT_RUNS_MAX_PER_BOOK, 100);
  let firstId = null;
  for (let i = 0; i < AGENT_RUNS_MAX_PER_BOOK + 5; i++) {
    const r = await s.start(row({ status: 'completed', ended_at: '2026-11-30T10:01:00.000Z' }));
    assert.equal(r.ok, true, JSON.stringify(r));
    if (i === 0) firstId = r.row.id;
  }
  const rows = s.list(BOOK).rows;
  assert.equal(rows.length, 100);
  assert.equal(rows.some((r) => r.id === firstId), false, 'the oldest was dropped');
  // 1000 books fit, the 1001st is refused; an existing book still takes rows
  const books = {};
  for (let i = 0; i < 1000; i++) books[`b${i}`] = [];
  const full = tmp();
  fs.writeFileSync(file(full), JSON.stringify({ version: 1, books }));
  const f = await openAgentRuns(full);
  const refused = await f.start(row({ book: 'one-too-many' }));
  assert.equal(refused.ok, false);
  assert.equal(refused.code, 'FULL');
  assert.equal((await f.start(row({ book: 'b7' }))).ok, true);
  // a file over the caps is damaged
  const over = tmp();
  fs.writeFileSync(file(over), JSON.stringify({ version: 1, books: { [BOOK]: Array.from({ length: 101 }, (_, i) => ({ ...row(), id: `run_${String(i).padStart(12, '0')}` })) } }));
  assert.equal((await openAgentRuns(over)).list(BOOK).code, 'AGENT_RUNS_DAMAGED');
});

test('a damaged file is refused by every method and left exactly as it was', async () => {
  for (const content of ['{ not json', JSON.stringify({ version: 2, books: {} }), JSON.stringify({ version: 1, books: { [BOOK]: [{ ...row(), id: 'run_000000000000', prompt: 'leak' }] } }), JSON.stringify([])]) {
    const dir = tmp();
    fs.writeFileSync(file(dir), content);
    const s = await openAgentRuns(dir);
    const listed = s.list(BOOK);
    assert.equal(listed.ok, false);
    assert.equal(listed.code, 'AGENT_RUNS_DAMAGED');
    assert.equal((await s.start(row())).code, 'AGENT_RUNS_DAMAGED');
    assert.equal((await s.finish(BOOK, 'run_000000000000', { status: 'failed' })).code, 'AGENT_RUNS_DAMAGED');
    assert.equal((await s.markInterrupted()).code, 'AGENT_RUNS_DAMAGED');
    assert.equal(fs.readFileSync(file(dir), 'utf8'), content, 'left untouched');
  }
});

test('markInterrupted: every running row becomes interrupted with an end time, the rows that changed come back, others are left alone', async () => {
  const dir = tmp();
  const s = await openAgentRuns(dir);
  assert.deepEqual(await s.markInterrupted(), { ok: true, rows: [] }, 'nothing to do on an empty record');
  const other = 'book_other';
  const a = (await s.start(row())).row;
  const done = (await s.start(row({ status: 'completed', ended_at: '2026-11-30T10:01:00.000Z' }))).row;
  const b = (await s.start(row({ book: other, session_id: '22222222-2222-4333-8444-555555555555' }))).row;
  const swept = await s.markInterrupted();
  assert.equal(swept.ok, true);
  assert.deepEqual(swept.rows.map((r) => r.id).sort(), [a.id, b.id].sort());
  for (const r of swept.rows) {
    assert.equal(r.status, 'interrupted');
    assert.equal(new Date(r.ended_at).toISOString(), r.ended_at);
  }
  assert.equal(swept.rows.find((r) => r.id === b.id).book, other);
  assert.equal(swept.rows.find((r) => r.id === b.id).session_id, '22222222-2222-4333-8444-555555555555');
  const kept = s.list(BOOK).rows;
  assert.equal(kept.find((r) => r.id === done.id).status, 'completed');
  assert.equal(kept.find((r) => r.id === a.id).status, 'interrupted');
  // saved, and a second sweep changes nothing
  const reopened = await openAgentRuns(dir);
  assert.equal(reopened.list(other).rows[0].status, 'interrupted');
  assert.deepEqual(await reopened.markInterrupted(), { ok: true, rows: [] });
});
