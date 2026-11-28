// The AI Workspace pipeline (2026-11 design): step states and counts from real data, set-up progress, the level a step needs, and the rail,
// header, tabs, workshop and status line as rendered.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { LEDGER_PARTS, STAGES, attentionCount, levelAllows, pipelineSteps, setupProgress, stateChapterCount } from '../src/workspace/pipeline.js';

let vite;
let ui;
before(async () => {
  vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  ui = await vite.ssrLoadModule('/src/workspace/WorkspaceShell.jsx');
});
after(async () => {
  await vite?.close();
});

const label = (id) => ({ off: 'Off', advisor: 'Advisor', planner: 'Planner', cowriter: 'Co-writer' })[id] ?? id;
const DOCS = [
  { path: 'workspace/book' },
  { path: 'workspace/style' },
  { path: 'development/endings' },
  { path: 'state/chapter-01/situation', workspace: 'state', chapter: 1 },
  { path: 'state/chapter-02/situation', workspace: 'state', chapter: 2 },
  { path: 'state/chapter-02/knowledge', workspace: 'state', chapter: 2 },
];
const FACTS = { level: 'planner', levelLabel: label, docs: DOCS, missingStarters: 0, stateChapters: 2, overdue: 1, tasksOpen: 2, waiting: 0, changes: 3 };

test('pipeline: eight steps in five stages (Story Engine is the optional last one), each state and count from the data', () => {
  const steps = pipelineSteps(FACTS);
  assert.deepEqual(steps.map((s) => s.key), ['overview', 'docs', 'state', 'ledgers', 'tasks', 'suggestions', 'activity', 'engine']);
  assert.deepEqual([...new Set(steps.map((s) => s.stage))], STAGES.map((s) => s.label));
  const by = Object.fromEntries(steps.map((s) => [s.key, s]));
  assert.deepEqual([by.overview.chip, by.overview.state], ['Planner', 'done']);
  assert.deepEqual([by.docs.chip, by.docs.state], ['3 docs', 'done'], 'state docs are not counted as workspace docs');
  assert.deepEqual([by.state.chip, by.state.state], ['2 chapters', 'done']);
  assert.deepEqual([by.ledgers.chip, by.ledgers.state], ['1 overdue', 'attention']);
  assert.deepEqual([by.tasks.chip, by.tasks.state], ['2 open', 'attention']);
  assert.deepEqual([by.suggestions.chip, by.suggestions.state], ['0 waiting', 'idle']);
  assert.deepEqual([by.activity.chip, by.activity.state], ['3 changes', 'idle']);
  assert.equal(attentionCount(steps), 2);
  assert.deepEqual(setupProgress(steps), { done: 3, total: 4, percent: 75 });
});

test('pipeline: unknown counts are blank and idle (never a made-up number); missing starters and level Off need setting up', () => {
  const steps = pipelineSteps({ level: null, docs: null, missingStarters: null, stateChapters: null, overdue: null, tasksOpen: null, waiting: null, changes: null });
  assert.ok(steps.every((s) => s.chip === '' && s.state === 'idle'));
  const fresh = Object.fromEntries(pipelineSteps({ ...FACTS, level: 'off', missingStarters: 2, stateChapters: 0, overdue: 0 }).map((s) => [s.key, s]));
  assert.equal(fresh.overview.state, 'idle');
  assert.deepEqual([fresh.docs.chip, fresh.docs.state], ['not set up', 'attention']);
  assert.deepEqual([fresh.state.chip, fresh.state.state], ['none yet', 'idle']);
  assert.deepEqual([fresh.ledgers.chip, fresh.ledgers.state], ['nothing overdue', 'idle']);
});

test('pipeline: the Suggestions step follows its module', () => {
  assert.ok(!pipelineSteps({ ...FACTS, suggestionsOn: false }).some((s) => s.key === 'suggestions'));
});

test('levelAllows: the level each step needs, null for read-only steps', () => {
  assert.equal(levelAllows('overview', 'off'), null);
  assert.equal(levelAllows('activity', 'off'), null);
  assert.equal(levelAllows('docs', 'advisor'), false);
  assert.equal(levelAllows('docs', 'planner'), true);
  assert.equal(levelAllows('tasks', 'advisor'), true);
  assert.equal(levelAllows('suggestions', 'off'), false);
});

test('stateChapterCount: chapters with at least one state doc', () => {
  assert.equal(stateChapterCount({ docs: DOCS }), 2);
  assert.equal(stateChapterCount(null), null);
  assert.deepEqual(LEDGER_PARTS.map((p) => p.key), ['promises', 'questions', 'clues', 'cast', 'knowledge', 'events']);
});

test('rail: every step is a real link with its state in words; the open one is marked; progress is a labelled progressbar', () => {
  const steps = pipelineSteps(FACTS);
  const html = renderToStaticMarkup(h(ui.PipelineRail, { bookId: 'b1', title: 'The Salt Road', levelLabel: 'Planner', steps, active: 'ledgers', progress: setupProgress(steps), waiting: attentionCount(steps) }));
  assert.equal((html.match(/<a /g) ?? []).length, 8);
  assert.match(html, /<a href="\/books\/b1\/workspace\?section=ledgers" class="ws-step" aria-current="page" data-state="attention">/);
  assert.match(html, /<span class="sr-only">, needs you<\/span>/);
  assert.match(html, /<span class="sr-only">, set up<\/span>/);
  assert.match(html, /role="progressbar" aria-label="Workspace set up"[^>]*aria-valuetext="3 of 4 steps set up"/);
  assert.match(html, /2 steps need you/);
  assert.match(html, /aria-label="AI Workspace sections"/);
});

test('header: names the step, the level it needs and whether this book allows it, the files and one action', () => {
  const html = renderToStaticMarkup(h(ui.StepHeader, { step: 'docs', level: 'advisor', levelLabel: label, files: ['workspace/book'], action: h('button', { type: 'button' }, 'Set up workspace') }));
  assert.match(html, /<h1>Workspace docs<\/h1>/);
  assert.match(html, /The AI works here at <strong>Planner<\/strong> or above\./);
  assert.match(html, /This book is Advisor, so the AI only reads here\./);
  assert.match(html, /<code>workspace\/book<\/code>/);
  assert.match(html, />Set up workspace</);
  assert.match(renderToStaticMarkup(h(ui.StepHeader, { step: 'activity', level: 'off', levelLabel: label })), /Read by every AI connection/);
});

test('tabs: real links, the current one marked; none drawn when the step has no tabs', () => {
  const html = renderToStaticMarkup(h(ui.CompanionTabs, { label: 'Chapters', tabs: [{ key: '1', label: 'Chapter 1', href: '/x?chapter=1', current: false }, { key: '2', label: 'Chapter 2', href: '/x?chapter=2', current: true }] }));
  assert.match(html, /<nav aria-label="Chapters" class="ws-tabs">/);
  assert.match(html, /aria-current="page">Chapter 2</);
  assert.equal(renderToStaticMarkup(h(ui.CompanionTabs, { label: 'x', tabs: [] })), '');
});

test('workshop: without a provider it says how to get one and that connections work on the book directly; no invented conversation', () => {
  const html = renderToStaticMarkup(h(ui.WorkshopPane, { panel: null }));
  assert.match(html, /Set up an AI provider/);
  assert.match(html, /AI connections such as Claude Desktop work on the book directly/);
  assert.match(renderToStaticMarkup(h(ui.WorkshopPane, { panel: null, aiOn: false })), /The AI module is off/);
});

test('status line: the latest real AI change, and an Activity button that opens the drawer', () => {
  const items = [{ opId: 'o1', actor: { name: 'mcp-claude-desktop' }, at: '2026-11-26T14:03:00Z', summary: 'Proposed 3 changes to Chapter 2' }];
  const html = renderToStaticMarkup(h(ui.StatusBar, { items, drawer: h('p', null, 'list') }));
  assert.match(html, /Last AI change: <strong>claude-desktop<\/strong> · Proposed 3 changes to Chapter 2/);
  assert.match(html, /aria-expanded="false"[^>]*>.*Activity \(1\)/);
  assert.doesNotMatch(html, />list</, 'the drawer starts closed');
  assert.match(renderToStaticMarkup(h(ui.StatusBar, { items: [], drawer: null })), /No AI connection has changed this book yet\./);
});
