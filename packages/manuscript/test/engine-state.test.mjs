import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ENGINE_GATES, ENGINE_STAGES, ENGINE_STAGE_LABELS, applyGate, parseEngineState, parseReportHeader } from '../src/index.mjs';

const YAML_BLOCK = `book: <id>
stage: S0            # current stage id
confirmed: []        # confirmed ids
cycle: 1
draft:
  last_chapter: 0
  acts_read: []
world:
  mode: null
  gap_item: null
  blocked_chapter: null
history: []
`;
const BEFORE = '# Pipeline state\n\nSome prose with a `code` span.\r\n\n';
const AFTER = '\nStage ids:\nS0 Author & voice\n\n```\nnot yaml\n```\n';
const doc = (yaml = YAML_BLOCK) => `${BEFORE}\`\`\`yaml\n${yaml}\`\`\`\n${AFTER}`;
const gate = (body, stage, action, extra = {}) => applyGate(body, { stage, action, date: '2026-11-28', by: 'Ada', ...extra });

test('stage tables: order, gates and labels agree', () => {
  assert.equal(ENGINE_STAGES.join(' '), 'S0 S1 S2 S3 S4 S5a S5 S6 S7 S8 S9 S10 S11 S12');
  assert.deepEqual([...ENGINE_GATES], ENGINE_STAGES.filter((s) => !['S4', 'S5', 'S6'].includes(s)));
  for (const s of ENGINE_STAGES) assert.equal(typeof ENGINE_STAGE_LABELS[s], 'string', s);
  assert.equal(ENGINE_STAGE_LABELS.S5a, 'Act checkpoint');
});

test('parseEngineState: the seeded block, missing fence, bad YAML, not a mapping, unknown stage ids', () => {
  const ok = parseEngineState(doc());
  assert.equal(ok.problem, null);
  assert.deepEqual(ok.state, { book: '<id>', stage: 'S0', confirmed: [], cycle: 1, draft: { last_chapter: 0, acts_read: [] }, world: { mode: null, gap_item: null, blocked_chapter: null }, history: [] });
  assert.equal(parseEngineState('no fence here').state, null);
  assert.match(parseEngineState('no fence here').problem, /no yaml/);
  assert.match(parseEngineState('```yaml\na: [unclosed\n```\n').problem, /not valid YAML/);
  assert.match(parseEngineState('```yaml\n- a\n- b\n```\n').problem, /mapping/);
  assert.equal(parseEngineState('```yml\nstage: S3\n```\n').state.stage, 'S3');
  const odd = parseEngineState('```yaml\nbook: b1\nconfirmed: [S0, S99, S1]\n```\n');
  assert.deepEqual(odd.state.confirmed, ['S0', 'S1']);
  assert.match(odd.problem, /S99/);
  assert.equal(odd.state.cycle, 1);
});

test('applyGate confirm: appends, adds a history row, refuses a repeat and a non-gate', () => {
  const a = gate(doc(), 'S0', 'confirm', { note: ' voice locked ' });
  assert.ok(a.body, JSON.stringify(a));
  const s = parseEngineState(a.body).state;
  assert.deepEqual(s.confirmed, ['S0']);
  assert.deepEqual(s.history, [{ stage: 'S0', action: 'confirmed', date: '2026-11-28', by: 'Ada', note: 'voice locked' }]);
  assert.deepEqual(Object.keys(s), ['book', 'stage', 'confirmed', 'cycle', 'draft', 'world', 'history']);
  const keys = (b) => [...b.matchAll(/^([a-z_]+):/gm)].map((m) => m[1]).join(',');
  assert.equal(keys(a.body), keys(doc()));
  const b = gate(a.body, 'S1', 'confirm');
  assert.deepEqual(parseEngineState(b.body).state.confirmed, ['S0', 'S1']);
  assert.equal(parseEngineState(b.body).state.history[1].note, undefined);
  assert.equal(gate(a.body, 'S0', 'confirm').error.code, 'ALREADY');
  assert.equal(gate(doc(), 'S4', 'confirm').error.code, 'NOT_GATE');
  assert.equal(gate(doc(), 'S99', 'confirm').error.code, 'BAD_STAGE');
  assert.equal(gate(doc(), 'S0', 'nope').error.code, 'BAD_ACTION');
  assert.equal(gate('no fence', 'S0', 'confirm').error.code, 'BAD_STATE');
});

test('applyGate revert: removes the stage and every later one, S5a sits between S4 and S5', () => {
  let body = doc();
  for (const s of ['S0', 'S1', 'S2', 'S3', 'S5a', 'S7']) body = gate(body, s, 'confirm').body;
  assert.deepEqual(parseEngineState(body).state.confirmed, ['S0', 'S1', 'S2', 'S3', 'S5a', 'S7']);
  const r = gate(body, 'S5a', 'revert', { note: 'rework act 1' });
  const s = parseEngineState(r.body).state;
  assert.deepEqual(s.confirmed, ['S0', 'S1', 'S2', 'S3']);
  assert.deepEqual(s.history.at(-1), { stage: 'S5a', action: 'reverted', date: '2026-11-28', by: 'Ada', note: 'rework act 1' });
  assert.equal(s.history.length, 7);
  assert.equal(gate(r.body, 'S7', 'revert').error.code, 'NOT_CONFIRMED');
  assert.deepEqual(parseEngineState(gate(body, 'S2', 'revert').body).state.confirmed, ['S0', 'S1']);
  assert.deepEqual(parseEngineState(gate(body, 'S3', 'revert').body).state.confirmed, ['S0', 'S1', 'S2']);
  // S7 is after S5a, so reverting S7 keeps S5a
  assert.deepEqual(parseEngineState(gate(body, 'S7', 'revert').body).state.confirmed, ['S0', 'S1', 'S2', 'S3', 'S5a']);
});

test('applyGate: every byte outside the yaml fence is unchanged', () => {
  const body = doc();
  const fenceAt = body.indexOf('```yaml\n') + '```yaml\n'.length;
  const closeAt = body.indexOf('```\n', fenceAt);
  const out = gate(gate(body, 'S0', 'confirm').body, 'S0', 'revert').body;
  assert.equal(out.slice(0, fenceAt), body.slice(0, fenceAt));
  const tail = body.slice(closeAt);
  assert.equal(out.slice(out.length - tail.length), tail);
  assert.ok(out.length > body.length);
  // a body whose second fence is also yaml: only the first is touched
  const two = `${body}\n\`\`\`yaml\nstage: S9\n\`\`\`\n`;
  const t = gate(two, 'S0', 'confirm').body;
  assert.ok(t.endsWith('\n```yaml\nstage: S9\n```\n'));
});

const header = (o = {}) => {
  const h = { report: 'reader', book: 'b1', chapter: '03', verdict: 'FAIL', blocking: 2, warnings: 1, questions: 0, iteration: 1, ...o };
  return `---\n${Object.entries(h).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n# Reader report\n`;
};

test('parseReportHeader: good header, chapter stays a string', () => {
  const { header: h, problem } = parseReportHeader(header());
  assert.equal(problem, null);
  assert.deepEqual(h, { report: 'reader', book: 'b1', chapter: '03', verdict: 'FAIL', blocking: 2, warnings: 1, questions: 0, iteration: 1 });
  assert.equal(parseReportHeader(header({ chapter: '01-03', verdict: 'PASS', blocking: 0 })).header.chapter, '01-03');
  assert.equal(parseReportHeader(header({ chapter: 'n/a', verdict: 'N/A', blocking: 0 })).problem, null);
});

test('parseReportHeader: not a report, malformed and inconsistent headers', () => {
  assert.deepEqual(parseReportHeader('# just a doc\n'), { header: null, problem: null });
  assert.deepEqual(parseReportHeader('---\ntitle: x\n---\nbody'), { header: null, problem: null });
  assert.match(parseReportHeader('---\nreport: [oops\n---\nbody').problem, /not valid YAML/);
  const missing = parseReportHeader(header({ questions: undefined, book: undefined }));
  assert.match(missing.problem, /missing book, questions/);
  assert.equal(missing.header.questions, null);
  const nan = parseReportHeader(header({ warnings: 'many' }));
  assert.match(nan.problem, /warnings is not a number/);
  assert.equal(nan.header.report, 'reader');
  assert.match(parseReportHeader(header({ verdict: 'FAIL', blocking: 0 })).problem, /FAIL with no blocking/);
  assert.match(parseReportHeader(header({ verdict: 'PASS', blocking: 3 })).problem, /PASS with blocking/);
  assert.match(parseReportHeader(header({ verdict: 'MAYBE' })).problem, /verdict must be/);
});
