// AI Studio: the Today landing view and the confirm-before-run panel. Pure helpers (run status words, limit choices and defaults, attention items, next action, the Claude prompt,
// recent runs, outcome text), the chat controller sending and reusing limits against a mocked fetch, and render tests of Today, the confirm panel, the header limits and a message outcome.
// No browser, no network.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
const BOOK = 'salt-orchard';
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const text = (markup) => decode(markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim();
const hrefs = (markup) => [...markup.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((x) => decode(x[1]));
const buttons = (markup) => [...markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((x) => ({ attrs: x[1], text: text(x[2]) }));

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['studio-model.js', 'agent-model.js', 'agent-controller.js', 'model.js', 'AgentChat.jsx', 'RunConfirm.jsx', 'StudioToday.jsx']) {
    Object.assign(m, { [p]: await vite.ssrLoadModule(`/src/workspace/${p}`) });
  }
});
after(async () => {
  await vite?.close();
});
const sm = () => m['studio-model.js'];

const ENGINE_IDS = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5a', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12'];
const GATES = new Set(['S0', 'S1', 'S2', 'S3', 'S5a', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12']);
const STAGES = ENGINE_IDS.map((id) => ({ id, label: `Stage ${id}`, gate: GATES.has(id) }));
const ENGINE = (stage = 'S3', confirmed = ['S0', 'S1', 'S2'], extra = {}) => ({
  set_up: true,
  state: { stage, confirmed, cycle: 1, draft: { last_chapter: 2, acts_read: [] }, world: { mode: null, gap_item: null, blocked_chapter: null }, history: [] },
  state_sha256: 'c'.repeat(64),
  state_problem: null,
  stages: STAGES,
  reports: [
    { path: 'reports/ch01-voice', title: 'Chapter 1 voice', updated_at: '2026-11-20T10:00:00.000Z', header: { verdict: 'PASS', blocking: 0 }, problem: null },
    { path: 'reports/ch02-voice', title: 'Chapter 2 voice', updated_at: '2026-11-22T10:00:00.000Z', header: { verdict: 'FAIL', blocking: 2 }, problem: null },
  ],
  ...extra,
});
const PREVIEW = (extra = {}) => ({
  available: true, code: null, reason: null, models: ['opus', 'sonnet'], default_model: 'opus', ai_level: 'planner', permissions: ['read', 'propose', 'workspace', 'plan', 'draft'], tools: ['Read', 'Write'],
  engine_dir: 'C:\\Books\\salt-orchard\\engine', set_up: true, stage: { current: 'S3', label: 'Stage S3', next: 'S4', next_label: 'Stage S4' },
  limits: { default_minutes: 60, max_minutes: 60, default_budget_usd: 5, max_budget_usd: 100 }, running: null, ...extra,
});
const NOW = Date.parse('2026-11-30T12:00:00.000Z');
const RUN = (n, extra = {}) => ({
  id: `r${n}`, session_id: 's1', model: 'opus', started_at: new Date(NOW - n * 3600 * 1000).toISOString(), ended_at: null, status: 'completed', stage: 'S3', turns: 4, duration_ms: 125000, cost_usd: 0.4213,
  input_tokens: 10, output_tokens: 20, limits: { minutes: 60, budget_usd: 5 }, error: null, ...extra,
});

describe('words and limits', () => {
  test('a run status in words', () => {
    const words = Object.fromEntries(['running', 'completed', 'stopped', 'timed_out', 'over_budget', 'failed', 'interrupted'].map((s) => [s, sm().runStatusWords(s)]));
    assert.deepEqual(words, { running: 'Running', completed: 'Completed', stopped: 'Stopped', timed_out: 'Time limit reached', over_budget: 'Spend limit reached', failed: 'Failed', interrupted: 'Interrupted' });
  });

  test('a message outcome in plain words; a completed run says nothing', () => {
    assert.equal(sm().outcomeText('completed'), '');
    assert.equal(sm().outcomeText(undefined), '');
    assert.match(sm().outcomeText('timed_out'), /time limit/);
    assert.match(sm().outcomeText('over_budget'), /spend limit/);
    assert.match(sm().outcomeText('stopped'), /You stopped/);
    assert.match(sm().outcomeText('failed'), /failed/);
    assert.match(sm().outcomeText('interrupted'), /interrupted/);
  });

  test('the limit choices are 15, 30 and 60 minutes and $1, $5, $20, $50 or no limit; the server\'s maximum trims them', () => {
    const c = sm().limitChoices(PREVIEW());
    assert.deepEqual(c.minutes.map((x) => x.value), [15, 30, 60]);
    assert.deepEqual(c.budgets.map((x) => [x.value, x.label]), [[1, '$1'], [5, '$5'], [20, '$20'], [50, '$50'], [null, 'No limit']]);
    const small = sm().limitChoices(PREVIEW({ limits: { default_minutes: 30, max_minutes: 30, default_budget_usd: 5, max_budget_usd: 20 } }));
    assert.deepEqual(small.minutes.map((x) => x.value), [15, 30]);
    assert.deepEqual(small.budgets.map((x) => x.value), [1, 5, 20, null]);
  });

  test('defaults come from the preview (60 minutes, $5); a remembered choice wins while it is still offered', () => {
    assert.deepEqual(sm().defaultLimits(PREVIEW()), { minutes: 60, budget_usd: 5 });
    assert.deepEqual(sm().defaultLimits(PREVIEW(), { minutes: 30, budget_usd: null }), { minutes: 30, budget_usd: null });
    assert.deepEqual(sm().defaultLimits(PREVIEW(), { minutes: 45, budget_usd: 7 }), { minutes: 60, budget_usd: 5 }, 'an option that is not offered is ignored');
    assert.deepEqual(sm().defaultLimits(PREVIEW({ limits: { default_minutes: 20, max_minutes: 60, default_budget_usd: 3, max_budget_usd: 100 } })), { minutes: 60, budget_usd: 5 });
  });

  test('the last choice is kept in storage, and a broken or missing storage is not an error', () => {
    const store = new Map();
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    assert.equal(sm().recallLimits(storage), null);
    sm().rememberLimits(storage, { minutes: 15, budget_usd: null });
    assert.deepEqual(sm().recallLimits(storage), { minutes: 15, budget_usd: null });
    assert.equal(sm().recallLimits({ getItem: () => 'not json' }), null);
    assert.equal(sm().recallLimits({ getItem: () => { throw new Error('blocked'); } }), null);
    assert.equal(sm().recallLimits(null), null);
    assert.doesNotThrow(() => sm().rememberLimits({ setItem: () => { throw new Error('full'); } }, { minutes: 15, budget_usd: 1 }));
    assert.doesNotThrow(() => sm().rememberLimits(null, { minutes: 15, budget_usd: 1 }));
  });

  test('the limits go into the message body only when there are some', () => {
    const { messageRequest } = m['agent-model.js'];
    assert.deepEqual(messageRequest(BOOK, 's1', { text: 'Go', model: 'opus', limits: { minutes: 30, budget_usd: null } }).body, { text: 'Go', model: 'opus', limits: { minutes: 30, budget_usd: null } });
    assert.deepEqual(messageRequest(BOOK, 's1', { text: 'Go' }).body, { text: 'Go' });
    assert.equal(sm().limitsText({ minutes: 60, budget_usd: 5 }), '60 min · $5 spend limit');
    assert.equal(sm().limitsText({ minutes: 15, budget_usd: null }), '15 min · no spend limit');
    assert.equal(sm().limitsText(null), '');
  });

  test('what the agent can change, and where it runs, in words', () => {
    const lines = sm().abilityLines(PREVIEW());
    assert.match(lines[0], /Planner/);
    assert.match(lines[1], /read the book; suggest edits[^;]*; write workspace docs and ledgers; change the plan; create new chapters and scenes as drafts/);
    assert.equal(sm().whereItRuns('engine'), 'On this computer, with your Claude login; files only in engine.');
  });
});

describe('Today: the next action, the Claude prompt, attention and recent runs', () => {
  test('at a gate stage the agent can continue and the gate can be confirmed; a stage without a gate has none; a viewer has neither', () => {
    const at3 = sm().nextAction(ENGINE(), { agentAvailable: true });
    assert.deepEqual([at3.setUp, at3.stageId, at3.stageLabel, at3.progressText, at3.canContinue], [true, 'S3', 'Stage S3', 'Stage 4 of 14', true]);
    assert.equal(at3.gate.stage, 'S3');
    assert.match(at3.gate.note, /records your approval of Stage S3/);
    assert.equal(sm().nextAction(ENGINE('S4', ['S0', 'S1', 'S2', 'S3']), { agentAvailable: true }).gate, null);
    assert.equal(sm().nextAction(ENGINE(), { agentAvailable: false }).canContinue, false);
    const viewer = sm().nextAction(ENGINE(), { agentAvailable: true, readOnly: true });
    assert.deepEqual([viewer.canContinue, viewer.gate], [false, null]);
    assert.deepEqual([sm().nextAction({ set_up: false }, { agentAvailable: true }).setUp, sm().nextAction({ set_up: false }, { agentAvailable: true }).canContinue], [false, false]);
  });

  test('the Claude prompt names the book, its id and the stage, and points at the connector and engine/CLAUDE.md', () => {
    const p = sm().claudePrompt({ title: 'The Salt Archive', bookId: BOOK, stageId: 'S3', stageLabel: 'Architect scaffold' });
    assert.ok(p.includes('"The Salt Archive"'));
    assert.ok(p.includes(`book id: ${BOOK}`));
    assert.ok(p.includes('Architect scaffold (S3)'));
    assert.ok(p.includes('StoryForge connector'));
    assert.ok(p.includes('engine/CLAUDE.md'));
    assert.ok(sm().claudePrompt({ title: 'T', bookId: 'b' }).includes('its first stage'));
  });

  test('attention items: only things with a destination, in a fixed order', () => {
    const engine = ENGINE('S4', ['S0', 'S1', 'S2', 'S3'], { state_problem: 'bad yaml', state: { ...ENGINE().state, stage: 'S4', world: { mode: 'gap', gap_item: 'the salt tax', blocked_chapter: 8 } } });
    const items = sm().attentionItems({ bookId: BOOK, engine, openSuggestions: 2 });
    assert.deepEqual(items.map((i) => [i.key, i.text, i.href]), [
      ['state', 'The pipeline state could not be read: bad yaml', `/books/${BOOK}/workspace?section=docs&doc=workspace%2Fpipeline-state`],
      ['blocked', 'Chapter 8 is blocked', `/books/${BOOK}/workspace?section=state&chapter=8`],
      ['gap', 'Worldbuilding gap: the salt tax', null],
      ['report:reports/ch02-voice', 'Chapter 2 voice: 2 blocking findings', `/books/${BOOK}/workspace?section=docs&doc=reports%2Fch02-voice`],
      ['suggestions', '2 open suggestions', `/books/${BOOK}/workspace?section=suggestions`],
    ]);
    assert.equal(sm().attentionItems({ bookId: BOOK, engine: ENGINE(), openSuggestions: 1 }).at(-1).text, '1 open suggestion');
    assert.deepEqual(sm().attentionItems({ bookId: BOOK, engine: ENGINE('S3', ['S0'], { reports: [] }), openSuggestions: 0 }), []);
    assert.deepEqual(sm().attentionItems({ bookId: BOOK, engine: null }), []);
  });

  test('recent runs: the newest five, status in words, the stage\'s name, when, how long, what it cost', () => {
    const runs = [RUN(7), RUN(1, { status: 'timed_out', cost_usd: 0 }), RUN(2, { status: 'over_budget', stage: 'S9' }), RUN(3), RUN(4), RUN(5), RUN(6)];
    const rows = sm().recentRuns({ runs }, ENGINE(), NOW);
    assert.equal(rows.length, 5);
    assert.deepEqual(rows.map((r) => r.id), ['r1', 'r2', 'r3', 'r4', 'r5']);
    assert.deepEqual(rows[0], { id: 'r1', canUndo: false, status: 'timed_out', statusText: 'Time limit reached', stage: 'Stage S3', when: '1 h ago', duration: '2 min', cost: '' });
    assert.deepEqual([rows[1].statusText, rows[1].stage, rows[1].cost], ['Spend limit reached', 'Stage S9', '$0.42']);
    assert.deepEqual(sm().recentRuns(null, ENGINE(), NOW), []);
    assert.equal(sm().durationText(42000), '42 s');
    assert.equal(sm().durationText(3900000), '1 h 5 min');
    assert.equal(sm().whenText(new Date(NOW - 30000).toISOString(), NOW), 'just now');
    assert.equal(sm().whenText('2026-11-01T10:00:00.000Z', NOW), '2026-11-01');
  });
});

describe('render: Today', () => {
  // the component reads the clock itself, so these runs are dated against it
  const RUN_NOW = (n, extra = {}) => ({ ...RUN(n, extra), started_at: new Date(Date.now() - n * 3600 * 1000).toISOString() });
  const today = (props) => renderToStaticMarkup(h(m['StudioToday.jsx'].StudioToday, { bookId: BOOK, title: 'The Salt Archive', engine: ENGINE(), agentAvailable: true, openSuggestions: 0, runs: { runs: [RUN_NOW(1, { status: 'stopped' })] }, ...props }));

  test('at a stage: its label and number, Continue with the agent, Copy Claude prompt, Refresh, and the gate with its note', () => {
    const markup = today({});
    assert.match(markup, /<h1[^>]*>Stage S3<\/h1>/);
    assert.ok(text(markup).includes('Stage 4 of 14'));
    assert.ok(text(markup).includes('The Salt Archive'));
    const names = buttons(markup).map((b) => b.text);
    assert.deepEqual(names.filter((t) => /Continue|Copy|Refresh|Confirm/.test(t)), ['Continue with the agent', 'Copy Claude prompt', 'Refresh', 'Confirm']);
    assert.ok(buttons(markup).some((b) => b.text === 'Confirm' && /aria-label="Confirm Stage S3"/.test(b.attrs)));
    assert.ok(text(markup).includes('records your approval of Stage S3'));
    assert.ok(!text(markup).includes('Ready for approval'));
  });

  test('the next action comes before the gate, the attention list and the runs', () => {
    const t = text(today({}));
    assert.ok(t.indexOf('Next action') < t.indexOf('Gate') && t.indexOf('Gate') < t.indexOf('Needs your attention') && t.indexOf('Needs your attention') < t.indexOf('Recent runs'));
  });

  test('not set up: the heading says so and the one action is the existing Set up button; there is no next-action card', () => {
    const markup = today({ engine: { set_up: false, stages: STAGES, state: null, reports: [] } });
    assert.match(markup, /<h1[^>]*>Story Engine is not set up<\/h1>/);
    assert.deepEqual(buttons(markup).map((b) => b.text), ['Set up Story Engine docs']);
    assert.ok(!text(markup).includes('Next action'));
  });

  test('without the agent there is no Continue, the prompt is still there and the page says why; the runs are left out', () => {
    const markup = today({ agentAvailable: false, runs: null });
    assert.ok(!buttons(markup).some((b) => /Continue/.test(b.text)));
    assert.ok(buttons(markup).some((b) => b.text === 'Copy Claude prompt'));
    assert.ok(text(markup).includes('not available here'));
    assert.ok(!text(markup).includes('Recent runs'));
  });

  test('a viewer sees the stage and the lists but no Continue, Confirm or Set up', () => {
    const markup = today({ readOnly: true });
    assert.ok(!buttons(markup).some((b) => /Continue|Confirm|Set up/.test(b.text)));
    assert.match(markup, /<h1[^>]*>Stage S3<\/h1>/);
  });

  test('Needs your attention lists linked items, or says nothing needs you', () => {
    const markup = today({ openSuggestions: 3 });
    assert.deepEqual(hrefs(markup), [`/books/${BOOK}/workspace?section=docs&doc=reports%2Fch02-voice`, `/books/${BOOK}/workspace?section=suggestions`]);
    assert.ok(text(markup).includes('Chapter 2 voice: 2 blocking findings'));
    assert.ok(text(markup).includes('3 open suggestions'));
    const quiet = today({ engine: ENGINE('S3', ['S0', 'S1', 'S2'], { reports: [] }) });
    assert.ok(text(quiet).includes('Nothing needs you right now.'));
  });

  test('Recent runs: the status in words with stage, when, duration; empty says so; an unavailable agent (no runs) hides it', () => {
    const markup = today({ runs: { runs: [RUN_NOW(1, { status: 'timed_out' }), RUN_NOW(2, { status: 'failed', cost_usd: null })] } });
    assert.match(markup, /data-status="timed_out"[^>]*><strong>Time limit reached<\/strong>/);
    assert.ok(text(markup).includes('Time limit reached · Stage S3 · 1 h ago · 2 min · $0.42'));
    assert.ok(text(markup).includes('Failed · Stage S3 · 2 h ago · 2 min'));
    assert.ok(text(today({ runs: { runs: [] } })).includes('has not run on this book yet'));
    assert.ok(!text(today({ runs: null })).includes('Recent runs'));
  });

  test('while the engine loads Today says so', () => {
    const markup = today({ engine: null });
    assert.ok(text(markup).includes('Loading'));
    assert.ok(!buttons(markup).some((b) => /Continue/.test(b.text)));
  });
});

describe('render: the run confirm panel', () => {
  const confirm = (props) => renderToStaticMarkup(h(m['RunConfirm.jsx'].RunConfirm, { preview: PREVIEW(), model: '', text: 'Continue with Stage S3.', onStart: () => {}, onCancel: () => {}, ...props }));

  test('defaults: the default model, 60 minutes, $5; what it can change; where it runs; Start and Cancel', () => {
    const markup = confirm({});
    assert.match(markup, /<option value="opus" selected="">opus<\/option><option value="sonnet">sonnet<\/option>/);
    assert.match(markup, /<option value="15">15 minutes<\/option><option value="30">30 minutes<\/option><option value="60" selected="">60 minutes<\/option>/);
    assert.match(markup, /<option value="1">\$1<\/option><option value="5" selected="">\$5<\/option><option value="20">\$20<\/option><option value="50">\$50<\/option><option value="none">No limit<\/option>/);
    assert.ok(text(markup).includes('Continue with Stage S3.'));
    assert.ok(text(markup).includes('The AI level is Planner'));
    assert.ok(text(markup).includes('On this computer, with your Claude login; files only in C:\\Books\\salt-orchard\\engine.'));
    assert.deepEqual(buttons(markup).map((b) => b.text), ['Cancel', 'Start']);
    assert.ok(!buttons(markup).find((b) => b.text === 'Start').attrs.includes('disabled'));
  });

  test('the model chosen in the composer and the viewer\'s remembered limits are what it starts with', () => {
    const markup = confirm({ model: 'sonnet', remembered: { minutes: 30, budget_usd: null } });
    assert.match(markup, /<option value="sonnet" selected="">sonnet<\/option>/);
    assert.match(markup, /<option value="30" selected="">30 minutes<\/option>/);
    assert.match(markup, /<option value="none" selected="">No limit<\/option>/);
  });

  test('while the agent is already working Start is off and says why', () => {
    const markup = confirm({ preview: PREVIEW({ running: { run_id: 'r1' } }) });
    assert.ok(buttons(markup).find((b) => b.text === 'Start').attrs.includes('disabled'));
    assert.ok(text(markup).includes('already working'));
  });

  test('unavailable or still loading: the reason or a wait line, and only Cancel', () => {
    const off = confirm({ preview: PREVIEW({ available: false, code: 'NO_CLI', reason: 'The Claude CLI is not installed.' }) });
    assert.ok(text(off).includes('The Claude CLI is not installed.'));
    assert.deepEqual(buttons(off).map((b) => b.text), ['Cancel']);
    const wait = confirm({ preview: null, loading: true });
    assert.ok(text(wait).includes('Checking what the agent can do'));
    assert.deepEqual(buttons(wait).map((b) => b.text), ['Cancel']);
    assert.ok(text(confirm({ preview: null })).includes('not available right now'));
  });
});

describe('render: the header limits and a run outcome in the chat', () => {
  test('the header shows the limits chosen for the conversation, and nothing before they are chosen', () => {
    const header = (limits) => renderToStaticMarkup(h(m['AgentChat.jsx'].AgentHeader, { bookId: BOOK, title: 'Stage S3', agent: 'Architect', limits }));
    assert.ok(text(header({ minutes: 30, budget_usd: 5 })).includes('Limits: 30 min · $5 spend limit'));
    assert.ok(!text(header(null)).includes('Limits'));
  });

  test('a message shows its outcome in words (and still its error); a completed one shows no notice', () => {
    const msg = (extra) => renderToStaticMarkup(h(m['AgentChat.jsx'].AgentMessage, { agent: 'Verity', message: { id: 'a1', role: 'agent', text: 'Partly done.', tools: [], ...extra } }));
    const timed = msg({ outcome: 'timed_out' });
    assert.match(timed, /<p class="aw-msg-outcome" data-outcome="timed_out">This run reached its time limit and was stopped\./);
    const failed = msg({ outcome: 'failed', error: 'The CLI exited with code 1.' });
    assert.ok(text(failed).includes('This run failed.'));
    assert.match(failed, /<p class="error aw-msg-error" role="alert">The CLI exited with code 1\.<\/p>/);
    assert.ok(!msg({ outcome: 'completed' }).includes('aw-msg-outcome'));
    assert.ok(!msg({}).includes('aw-msg-outcome'));
  });
});

describe('the chat controller sends and reuses the limits', () => {
  const AGENT = { available: true, code: null, reason: null, models: ['opus'], default_model: 'opus', running: null, sessions: [] };
  const LIMITS = { minutes: 30, budget_usd: 20 };

  function mockFetch(calls) {
    const respond = (status, json) => ({ ok: status < 300, status, json: async () => json });
    let n = 0;
    return async (url, init = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url, body: init.body ? JSON.parse(init.body) : null });
      if (url === `/api/books/${BOOK}/agent`) return respond(200, AGENT);
      if (url === `/api/books/${BOOK}/agent/sessions` && method === 'POST') return respond(201, { id: 'new1', title: 'Go' });
      if (url.endsWith('/sessions/new1/messages')) return respond(202, { run_id: `r${++n}` });
      if (url.includes('/events')) return respond(200, { events: [{ kind: 'done', ok: true, cost: 0, error: null }], next: 1, done: true });
      if (url.endsWith('/sessions/new1')) return respond(200, { id: 'new1', title: 'Go', messages: [] });
      return respond(404, null);
    };
  }

  test('the confirmed limits go with the first message, stay in state, and ride along with the next one', async () => {
    const real = globalThis.fetch;
    const calls = [];
    globalThis.fetch = mockFetch(calls);
    try {
      const c = m['agent-controller.js'].createAgentController({ bookId: BOOK, delay: async () => {} });
      await c.load();
      assert.equal(c.state.limits, null);
      assert.equal(await c.send('Go', 'opus', LIMITS), true);
      assert.deepEqual(c.state.limits, LIMITS);
      await c.idle();
      assert.deepEqual(c.state.limits, LIMITS, 'still the conversation\'s limits after the run');
      assert.equal(await c.send('And more', 'opus'), true);
      await c.idle();
      const posts = calls.filter((x) => x.url.endsWith('/messages')).map((x) => x.body);
      assert.deepEqual(posts, [{ text: 'Go', model: 'opus', limits: LIMITS }, { text: 'And more', model: 'opus', limits: LIMITS }]);
      assert.equal(await c.newSession(), true);
      assert.equal(c.state.limits, null, 'a new conversation has chosen no limits yet');
      c.dispose();
    } finally {
      globalThis.fetch = real;
    }
  });

  test('a message sent without limits in a conversation that has none sends no limits field', async () => {
    const real = globalThis.fetch;
    const calls = [];
    globalThis.fetch = mockFetch(calls);
    try {
      const c = m['agent-controller.js'].createAgentController({ bookId: BOOK, delay: async () => {} });
      await c.load();
      await c.send('Go', 'opus');
      await c.idle();
      assert.deepEqual(calls.find((x) => x.url.endsWith('/messages')).body, { text: 'Go', model: 'opus' });
      assert.equal(c.state.limits, null);
      c.dispose();
    } finally {
      globalThis.fetch = real;
    }
  });
});
