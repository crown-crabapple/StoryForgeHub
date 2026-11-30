// V3-P5 section 4: the findings parser, plus buildContext with a role, objects and the review task.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SYSTEM_PROMPTS, buildContext, parseFindings } from '../src/index.mjs';

const A = 'scene:scene_01S50000000000000000000002';
const B = 'entry:entry_01S5000000000000000000000G';

test('a well-formed line parses, with cited flags from the allowed refs', () => {
  const r = parseFindings(`FINDING: Maren knows the key too early. | EVIDENCE: ${A}, ${B} | CONFIDENCE: High`, [A]);
  assert.deepEqual(r, {
    findings: [{ text: 'Maren knows the key too early.', evidence: [{ ref: A, cited: true }, { ref: B, cited: false }], confidence: 'high' }],
    unparsed: [],
  });
});

test('a finding with no cited evidence is kept; an empty evidence list is allowed', () => {
  const r = parseFindings(`FINDING: Pace drags. | EVIDENCE: ${B} | CONFIDENCE: low\nFINDING: No source. | EVIDENCE:  | CONFIDENCE: medium`, new Set([A]));
  assert.equal(r.findings.length, 2);
  assert.equal(r.findings[0].evidence[0].cited, false);
  assert.deepEqual(r.findings[1].evidence, []);
});

test('lines that do not match go to unparsed, nothing is dropped; blank lines are ignored', () => {
  const r = parseFindings(`Here are my findings:\n\nFINDING: ok | EVIDENCE: ${A} | CONFIDENCE: low\nFINDING: bad confidence | EVIDENCE: ${A} | CONFIDENCE: certain\r\n- bullet`, [A]);
  assert.equal(r.findings.length, 1);
  assert.deepEqual(r.unparsed, ['Here are my findings:', `FINDING: bad confidence | EVIDENCE: ${A} | CONFIDENCE: certain`, '- bullet']);
});

test('duplicate refs in one finding collapse, and at most 100 findings are kept (the rest are unparsed)', () => {
  const one = parseFindings(`FINDING: x | EVIDENCE: ${A}, ${A} | CONFIDENCE: low`, [A]);
  assert.equal(one.findings[0].evidence.length, 1);
  const many = parseFindings(Array.from({ length: 105 }, (_, i) => `FINDING: n${i} | EVIDENCE: ${A} | CONFIDENCE: low`).join('\n'), [A]);
  assert.equal(many.findings.length, 100);
  assert.equal(many.unparsed.length, 5);
});

test('empty and non-string replies give nothing', () => {
  assert.deepEqual(parseFindings('', []), { findings: [], unparsed: [] });
  assert.deepEqual(parseFindings(undefined, undefined), { findings: [], unparsed: [] });
});

const profile = { name: 'p', model: 'm', baseUrl: 'http://127.0.0.1:1', locality: 'local', contextBudget: 8000 };
const file = { path: 'manuscript/a.md', text: 'Some prose.', sha256: 'x', bytes: 11 };

test('no role and no objects: chat and rewrite output is the plain system prompt and the unchanged user text', () => {
  const chat = buildContext({ task: 'chat', instruction: 'Hi', files: [file] }, profile).package.messages;
  assert.deepEqual(chat, [
    { role: 'system', content: SYSTEM_PROMPTS.chat },
    { role: 'user', content: 'Project files for background:\n\n--- FILE: manuscript/a.md ---\nSome prose.\n--- END FILE ---\n\nRequest:\nHi' },
  ]);
  const rw = buildContext({ task: 'rewrite', instruction: 'Tighten', selectionText: 'Long.', files: [] }, profile).package.messages;
  assert.deepEqual(rw, [
    { role: 'system', content: SYSTEM_PROMPTS.rewrite },
    { role: 'user', content: 'Passage to rewrite:\n<<<PASSAGE\nLong.\nPASSAGE>>>\n\nInstruction:\nTighten' },
  ]);
  const withEmpty = buildContext({ task: 'chat', instruction: 'Hi', files: [file], objects: [], role: null }, profile).package.messages;
  assert.deepEqual(withEmpty, chat);
});

test('a role builds the system message exactly as the contract shows', () => {
  const role = { name: 'Line editor', body: 'Edit lines.', constraints: ['Keep dialogue tags.', 'No new facts.'], review_criteria: ['Rhythm'] };
  const sys = buildContext({ task: 'chat', instruction: 'Hi', role, files: [] }, profile).package.messages[0].content;
  assert.equal(sys, `${SYSTEM_PROMPTS.chat}\n\nRole: Line editor\nEdit lines.\n\nConstraints:\n- Keep dialogue tags.\n- No new facts.\nReview criteria:\n- Rhythm`);
});

test('role headings appear only when there are items', () => {
  const bare = buildContext({ task: 'chat', instruction: 'Hi', role: { name: 'R', body: 'B', constraints: [], review_criteria: [] }, files: [] }, profile).package.messages[0].content;
  assert.equal(bare, `${SYSTEM_PROMPTS.chat}\n\nRole: R\nB`);
  const crit = buildContext({ task: 'chat', instruction: 'Hi', role: { name: 'R', body: 'B', review_criteria: ['X'] }, files: [] }, profile).package.messages[0].content;
  assert.equal(crit, `${SYSTEM_PROMPTS.chat}\n\nRole: R\nB\n\nReview criteria:\n- X`);
});

test('the role text counts against the budget like the instruction', () => {
  const tight = { ...profile, contextBudget: 100 };
  assert.equal(buildContext({ task: 'chat', instruction: 'Hi', files: [] }, tight).ok, true);
  const r = buildContext({ task: 'chat', instruction: 'Hi', role: { name: 'R', body: 'x'.repeat(2000) }, files: [] }, tight);
  assert.equal(r.ok, false);
  assert.equal(r.code, 'OVER_BUDGET');
});

test('objects put an OBJECTS block at the start of the user message', () => {
  const objects = [{ ref: A, title: 'Arrival', path: 'manuscript/arrival.md' }, { ref: B, title: 'Maren', path: 'codex/maren.md' }];
  const user = buildContext({ task: 'review', instruction: 'Check it', objects, files: [file] }, profile).package.messages[1].content;
  assert.ok(user.startsWith(`--- OBJECTS ---\n${A} = Arrival (manuscript/arrival.md)\n${B} = Maren (codex/maren.md)\n`));
  assert.ok(user.indexOf('--- OBJECTS ---') < user.indexOf('--- FILE:'));
  assert.ok(user.endsWith('Request:\nCheck it'));
});

test('objects count against the budget', () => {
  const objects = Array.from({ length: 50 }, (_, i) => ({ ref: `scene:scene_${i}`, title: 't'.repeat(40), path: 'p.md' }));
  const r = buildContext({ task: 'chat', instruction: 'Hi', objects, files: [] }, { ...profile, contextBudget: 100 });
  assert.equal(r.ok, false);
});

test('the review task uses its own system prompt and needs no selection', () => {
  const built = buildContext({ task: 'review', instruction: 'Look for gaps', files: [] }, profile);
  assert.equal(built.ok, true);
  const [sys, user] = built.package.messages;
  assert.equal(sys.content, SYSTEM_PROMPTS.review);
  assert.match(SYSTEM_PROMPTS.review, /FINDING: <one sentence> \| EVIDENCE: <ref>, <ref> \| CONFIDENCE: high\|medium\|low/);
  assert.equal(user.content, 'Request:\nLook for gaps');
});
