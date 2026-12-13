// The AI Workspace as a 3-column agent page: the pipeline column, the live agent chat and the reader. Pure helpers (stage groups, the event reducer, tool names, quick
// actions, request shapes), the chat controller driven against a mocked fetch (send, poll, stream, done, refetch), and render tests of every state. No browser, no network.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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
  for (const p of ['agent-model.js', 'agent-controller.js', 'model.js', 'AgentChat.jsx', 'AgentPipeline.jsx', 'AgentReader.jsx', 'WorkspaceShell.jsx']) {
    Object.assign(m, { [p]: await vite.ssrLoadModule(`/src/workspace/${p}`) });
  }
});
after(async () => {
  await vite?.close();
});
const am = () => m['agent-model.js'];

const ENGINE_IDS = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5a', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12'];
const GATES = new Set(['S0', 'S1', 'S2', 'S3', 'S5a', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12']);
const STAGES = ENGINE_IDS.map((id) => ({ id, label: `Stage ${id}`, gate: GATES.has(id) }));
const ENGINE = (stage = 'S3', confirmed = ['S0', 'S1', 'S2']) => ({
  set_up: true,
  state: { stage, confirmed, cycle: 1, draft: { last_chapter: 2, acts_read: [] }, history: [] },
  state_sha256: 'c'.repeat(64),
  state_problem: null,
  stages: STAGES,
  reports: [
    { path: 'reports/ch01-voice', title: 'Chapter 1 voice', updated_at: '2026-11-20T10:00:00.000Z', header: { verdict: 'PASS' }, problem: null },
    { path: 'reports/ch02-voice', title: 'Chapter 2 voice', updated_at: '2026-11-22T10:00:00.000Z', header: { verdict: 'FAIL' }, problem: null },
  ],
});

describe('stages', () => {
  test('the fourteen engine stages group as set up, conceive, draft, revise, finish, each with its agent', () => {
    const board = m['model.js'].engineBoard(ENGINE());
    const groups = am().groupStages(board);
    assert.deepEqual(groups.map((g) => [g.label, g.rows.map((r) => r.id)]), [
      ['Set up', ['S0']],
      ['Conceive', ['S1', 'S2', 'S3']],
      ['Draft', ['S4', 'S5a']],
      ['Revise', ['S5', 'S6', 'S7', 'S8', 'S9']],
      ['Finish', ['S10', 'S11', 'S12']],
    ]);
    const agents = Object.fromEntries(groups.flatMap((g) => g.rows).map((r) => [r.id, r.agent]));
    assert.deepEqual(agents, {
      S0: 'Voice Setup', S1: 'Spark', S2: 'Loremaster', S3: 'Architect', S4: 'Verity (Writer)', S5a: 'Beta Reader', S5: 'Beta Reader', S6: 'Lumen', S7: 'Forge', S8: 'Verity (Writer)', S9: 'Verifier', S10: 'Sable', S11: 'Builder', S12: 'Quill',
    });
    assert.equal(groups.flatMap((g) => g.rows).find((r) => r.id === 'S3').status, 'current');
    assert.equal(groups[0].rows[0].status, 'confirmed');
  });

  test('a stage the groups do not know is kept in an Other group; progress says which stage of how many', () => {
    const board = m['model.js'].engineBoard({ ...ENGINE(), stages: [...STAGES, { id: 'S13', label: 'Extra', gate: false }] });
    assert.deepEqual(am().groupStages(board).at(-1).rows.map((r) => r.id), ['S13']);
    assert.equal(am().stageProgress(m['model.js'].engineBoard(ENGINE())).text, 'Stage 4 of 14');
    assert.equal(am().stageProgress(m['model.js'].engineBoard({ ...ENGINE(), state: { stage: null, confirmed: [] } })).text, 'Not started');
  });

  test('the agent of a stage, without its role for the chat label; the Story Engine when no stage is current', () => {
    assert.equal(am().agentOf('S4'), 'Verity (Writer)');
    assert.equal(am().agentName('S4'), 'Verity');
    assert.equal(am().agentName(null), 'Story Engine');
    assert.equal(am().agentOf('S99'), 'Story Engine');
  });

  test('the header chips are the pipeline state and the newest report', () => {
    assert.deepEqual(am().contextChips(ENGINE()).map((c) => c.path), ['workspace/pipeline-state', 'reports/ch02-voice']);
    assert.deepEqual(am().contextChips({ set_up: false }), []);
  });

  test('the address: no section is Today, section=chat the chat; an unknown one is the overview', () => {
    const { workspaceHref, parseWorkspaceSearch } = m['model.js'];
    assert.equal(parseWorkspaceSearch('').section, 'today');
    assert.equal(parseWorkspaceSearch('?section=today').section, 'today');
    assert.equal(parseWorkspaceSearch('?section=chat').section, 'chat');
    assert.equal(parseWorkspaceSearch('?section=nope').section, 'overview');
    assert.equal(workspaceHref(BOOK), `/books/${BOOK}/workspace`);
    assert.equal(workspaceHref(BOOK, { section: 'chat' }), `/books/${BOOK}/workspace?section=chat`);
    assert.equal(workspaceHref(BOOK, { section: 'overview' }), `/books/${BOOK}/workspace?section=overview`);
    assert.equal(parseWorkspaceSearch('?section=overview').section, 'overview');
  });
});

describe('tool names, prompts and requests', () => {
  test('toolLabel: MCP tools lose their prefix, underscores become spaces, Read/Write/Edit keep their name', () => {
    assert.equal(am().toolLabel('mcp__storyforge__codex_save_doc'), 'save doc');
    assert.equal(am().toolLabel('mcp__storyforge__codex_get_chapter'), 'get chapter');
    assert.equal(am().toolLabel('Read'), 'Read');
    assert.equal(am().toolLabel('Write'), 'Write');
    assert.equal(am().toolLabel('Task'), 'Task');
    assert.ok(am().PATH_TOOLS.has('Edit') && !am().PATH_TOOLS.has('Bash'));
  });

  test('quick actions and the Continue prompt', () => {
    assert.equal(am().continuePrompt('Draft'), 'Continue with Draft.');
    assert.deepEqual(am().quickActions('Draft').map((q) => [q.label, q.prompt]), [
      ['Continue current stage', 'Continue with Draft.'],
      ['Write the next chapter', 'Write the next chapter.'],
      ['Run an alpha read', 'Run an alpha read.'],
      ['Show pipeline status', 'Show pipeline status.'],
    ]);
  });

  test('request shapes', () => {
    assert.deepEqual(am().newSessionRequest(BOOK), { method: 'POST', url: `/api/books/${BOOK}/agent/sessions`, body: {} });
    assert.deepEqual(am().newSessionRequest(BOOK, 'Hello'), { method: 'POST', url: `/api/books/${BOOK}/agent/sessions`, body: { title: 'Hello' } });
    assert.deepEqual(am().messageRequest(BOOK, 's 1', { text: 'Hi', model: 'opus' }), { method: 'POST', url: `/api/books/${BOOK}/agent/sessions/s%201/messages`, body: { text: 'Hi', model: 'opus' } });
    assert.deepEqual(am().messageRequest(BOOK, 's1', { text: 'Hi' }).body, { text: 'Hi' });
    assert.equal(am().eventsUrl(BOOK, 'r1', 7), `/api/books/${BOOK}/agent/runs/r1/events?from=7`);
    assert.deepEqual(am().cancelRequest(BOOK, 'r1'), { method: 'POST', url: `/api/books/${BOOK}/agent/runs/r1/cancel`, body: {} });
    assert.equal(am().agentUrl(BOOK), `/api/books/${BOOK}/agent`);
    assert.equal(am().titleFrom('x'.repeat(100)).length, 60);
  });

  test('every write is sent with the x-storyforge header', async () => {
    const real = globalThis.fetch;
    const calls = [];
    try {
      globalThis.fetch = async (url, init) => {
        calls.push({ url, init });
        return { status: 202, json: async () => ({ run_id: 'r1' }) };
      };
      const { sendRequest } = await vite.ssrLoadModule('/src/continuity/requests.js');
      const out = await sendRequest(am().messageRequest(BOOK, 's1', { text: 'Hi' }));
      assert.deepEqual(out, { status: 202, json: { run_id: 'r1' } });
      assert.equal(calls[0].init.method, 'POST');
      assert.equal(calls[0].init.headers['x-storyforge'], '1');
      assert.deepEqual(JSON.parse(calls[0].init.body), { text: 'Hi' });
    } finally {
      globalThis.fetch = real;
    }
  });

  test('a refusal is put into words', () => {
    assert.match(am().explainAgentFailure(409, { code: 'BUSY' }), /already working/);
    assert.match(am().explainAgentFailure(409, { code: 'AI_OFF' }), /turned off/);
    assert.equal(am().explainAgentFailure(503, { code: 'NO_CLI', reason: 'The Claude CLI is not installed.' }), 'The Claude CLI is not installed.');
    assert.match(am().explainAgentFailure(0, null), /could not be reached/);
  });

  test('cost, tokens and the status line', () => {
    assert.equal(am().formatCost(0.4213), '$0.42');
    assert.equal(am().formatCost(0.001), '<$0.01');
    assert.equal(am().formatCost(0), '');
    assert.equal(am().sessionCost([{ cost: 0.1 }, { cost: null }, { cost: 0.25 }]).toFixed(2), '0.35');
    assert.equal(am().thinkingTokens('x'.repeat(400)), '~100 tokens');
    assert.equal(am().statusText({ running: false, live: null }), 'idle');
    assert.equal(am().statusText({ running: true, live: am().emptyLive() }), 'thinking');
    const running = am().applyEvents(am().emptyLive(), [{ kind: 'tool', id: 't1', name: 'Write', summary: 'chapters/04/draft.md', parent: null }]);
    assert.equal(am().statusText({ running: true, live: running }), 'running Write chapters/04/draft.md');
    assert.equal(am().statusText({ running: true, live: { ...running, tools: [{ ...running.tools[0], ok: true }], text: 'Done' } }), 'writing');
  });
});

describe('the event reducer', () => {
  const EVENTS = [
    { kind: 'session' },
    { kind: 'thinking', delta: 'Let me ', parent: null },
    { kind: 'thinking', delta: 'plan.', parent: null },
    { kind: 'text', delta: 'Hello ', parent: null },
    { kind: 'tool', id: 'task1', name: 'Task', summary: 'check continuity', parent: null },
    { kind: 'tool', id: 'rd1', name: 'Read', summary: 'chapters/01/draft.md', parent: 'task1' },
    { kind: 'text', delta: 'sub-agent chatter', parent: 'task1' },
    { kind: 'tool_result', id: 'rd1', ok: true, summary: 'chapters/01/draft.md · 1,200 words' },
    { kind: 'tool', id: 'sv1', name: 'mcp__storyforge__codex_save_doc', summary: 'reports/ch01', parent: null },
    { kind: 'tool_result', id: 'sv1', ok: false },
    { kind: 'text', delta: 'world.', parent: null },
    { kind: 'done', ok: true, cost: 0.42, usage: { input_tokens: 10 }, error: null },
  ];

  test('text, thinking and tools fold into one live agent message; a sub-agent\'s own text stays out of the reply', () => {
    const live = am().applyEvents(am().emptyLive(), EVENTS);
    assert.equal(live.text, 'Hello world.');
    assert.equal(live.thinking, 'Let me plan.');
    assert.equal(live.done, true);
    assert.equal(live.ok, true);
    assert.equal(live.cost, 0.42);
    assert.deepEqual(live.tools.map((t) => [t.id, t.ok, t.parent]), [['task1', null, null], ['rd1', true, 'task1'], ['sv1', false, null]]);
    assert.equal(live.tools[1].summary, 'chapters/01/draft.md · 1,200 words', 'a result may replace the summary');
    assert.equal(live.tools[2].summary, 'reports/ch01', 'a result without a summary keeps it');
  });

  test('the tree puts a sub-agent\'s tools under their Task card', () => {
    const live = am().applyEvents(am().emptyLive(), EVENTS);
    const tree = am().toolTree(live.tools);
    assert.deepEqual(tree.map((t) => t.id), ['task1', 'sv1']);
    assert.deepEqual(tree[0].children.map((t) => t.id), ['rd1']);
    assert.deepEqual(am().toolTree([{ id: 'x', parent: 'gone' }]).map((t) => t.id), ['x'], 'an orphan is a root');
  });

  test('applying is pure: the old message is unchanged, and a repeated tool event adds nothing', () => {
    const a = am().emptyLive();
    const b = am().applyEvent(a, { kind: 'text', delta: 'x' });
    assert.equal(a.text, '');
    assert.equal(b.text, 'x');
    const t = { kind: 'tool', id: 't', name: 'Read', summary: '' };
    assert.equal(am().applyEvents(a, [t, t]).tools.length, 1);
    assert.equal(am().applyEvent(a, { kind: 'mystery' }), a);
  });

  test('an error ends the message with the error text', () => {
    const live = am().applyEvents(am().emptyLive(), [{ kind: 'done', ok: false, cost: 0, error: 'The run was stopped.' }]);
    assert.deepEqual([live.done, live.ok, live.error, live.cost], [true, false, 'The run was stopped.', 0]);
  });
});

describe('the chat controller against the server contract', () => {
  const AGENT = { available: true, code: null, reason: null, models: ['opus', 'sonnet'], default_model: 'opus', running: null, sessions: [{ id: 's1', title: 'Build it out', updated_at: '2026-11-25T10:00:00Z' }] };
  const SESSION_BEFORE = { id: 's1', title: 'Build it out', created_at: '', updated_at: '', running_run: null, messages: [{ id: 'm1', role: 'user', text: 'Hello', at: '' }, { id: 'm2', role: 'agent', text: 'Hi there.', at: '' }] };
  const SESSION_AFTER = {
    ...SESSION_BEFORE,
    messages: [...SESSION_BEFORE.messages, { id: 'm3', role: 'user', text: 'Continue with Stage S3.', at: '' }, { id: 'm4', role: 'agent', text: 'Drafting now. Done.', at: '', cost: 0.42, tools: [{ id: 'w1', name: 'Write', summary: 'chapters/01/draft.md', ok: true, parent: null }] }],
  };

  function mockServer() {
    const calls = [];
    let eventsServed = 0;
    let sessionReads = 0;
    const respond = (status, json) => ({ ok: status >= 200 && status < 300, status, json: async () => json });
    const fetchMock = async (url, init = {}) => {
      const method = init.method ?? 'GET';
      calls.push({ method, url, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : null });
      if (url === `/api/books/${BOOK}/agent`) return respond(200, AGENT);
      if (url === `/api/books/${BOOK}/agent/sessions/s1` && method === 'GET') return respond(200, sessionReads++ === 0 ? SESSION_BEFORE : SESSION_AFTER);
      if (url === `/api/books/${BOOK}/agent/sessions/s1/messages`) return respond(202, { run_id: 'r1' });
      if (url.startsWith(`/api/books/${BOOK}/agent/runs/r1/events`)) {
        eventsServed += 1;
        if (eventsServed === 1) return respond(200, { events: [{ kind: 'session' }, { kind: 'thinking', delta: 'Planning', parent: null }, { kind: 'text', delta: 'Drafting ', parent: null }], next: 3, done: false });
        if (eventsServed === 2) return respond(200, { events: [{ kind: 'tool', id: 'w1', name: 'Write', summary: 'chapters/01/draft.md', parent: null }, { kind: 'text', delta: 'now.', parent: null }], next: 5, done: false });
        return respond(200, { events: [{ kind: 'tool_result', id: 'w1', ok: true }, { kind: 'done', ok: true, cost: 0.42, usage: {}, error: null }], next: 7, done: true });
      }
      return respond(404, null);
    };
    return { fetchMock, calls };
  }

  test('send -> poll the events -> streamed text shows -> done -> the session is fetched again', async () => {
    const real = globalThis.fetch;
    const server = mockServer();
    globalThis.fetch = server.fetchMock;
    const snapshots = [];
    let finished = 0;
    try {
      const c = m['agent-controller.js'].createAgentController({ bookId: BOOK, delay: async () => {}, onChange: (s) => snapshots.push(s), onRunFinished: () => (finished += 1) });
      await c.load();
      assert.equal(c.state.sessionId, 's1', 'the newest conversation opens');
      assert.equal(c.state.session.messages.length, 2);
      assert.equal(c.state.running, false);

      const accepted = await c.send('Continue with Stage S3.', 'opus');
      assert.equal(accepted, true);
      assert.equal(c.state.pendingUser.text, 'Continue with Stage S3.');
      await c.idle();

      const post = server.calls.find((x) => x.url.endsWith('/messages'));
      assert.deepEqual(post.body, { text: 'Continue with Stage S3.', model: 'opus' });
      assert.equal(post.headers['x-storyforge'], '1');
      const polled = server.calls.filter((x) => x.url.includes('/events')).map((x) => x.url.split('?')[1]);
      assert.deepEqual(polled, ['from=0', 'from=3', 'from=5'], 'each poll continues from `next`');

      const streamed = snapshots.map((s) => s.live?.text).filter((t) => t !== undefined && t !== null && t !== '');
      assert.deepEqual([...new Set(streamed)], ['Drafting ', 'Drafting now.'], 'the text grew as events arrived');
      assert.ok(snapshots.some((s) => s.running && s.live?.tools[0]?.ok === null), 'the tool showed as running first');

      const lastRead = server.calls.map((x, i) => [x, i]).filter(([x]) => x.method === 'GET' && x.url.endsWith('/sessions/s1')).map(([, i]) => i);
      assert.equal(lastRead.length, 2, 'the session was read once at load and once after done');
      assert.ok(lastRead[1] > server.calls.findIndex((x) => x.url.includes('from=5')), 'after the last poll');
      assert.equal(c.state.session.messages.length, 4);
      assert.equal(c.state.live, null);
      assert.equal(c.state.pendingUser, null);
      assert.equal(c.state.running, false);
      assert.equal(finished, 1, 'the caller is told to refresh the engine, docs and reader');
      c.dispose();
    } finally {
      globalThis.fetch = real;
    }
  });

  test('a message while the agent is busy is refused in words, and nothing is polled', async () => {
    const real = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      const json = url.endsWith('/messages') ? { ok: false, code: 'BUSY' } : url.endsWith('/agent') ? AGENT : SESSION_BEFORE;
      return { ok: !url.endsWith('/messages'), status: url.endsWith('/messages') ? 409 : 200, json: async () => json };
    };
    try {
      const c = m['agent-controller.js'].createAgentController({ bookId: BOOK, delay: async () => {} });
      await c.load();
      assert.equal(await c.send('Hi'), false);
      assert.match(c.state.error, /already working/);
      assert.equal(c.state.running, false);
      assert.ok(!calls.some((u) => u.includes('/events')));
      c.dispose();
    } finally {
      globalThis.fetch = real;
    }
  });

  test('a run that is already going when the page opens is followed from its first event', async () => {
    const real = globalThis.fetch;
    const server = mockServer();
    globalThis.fetch = async (url, init) => {
      if (url === `/api/books/${BOOK}/agent`) return { ok: true, status: 200, json: async () => ({ ...AGENT, running: { run_id: 'r1', session_id: 's1' } }) };
      return server.fetchMock(url, init);
    };
    try {
      const c = m['agent-controller.js'].createAgentController({ bookId: BOOK, delay: async () => {} });
      await c.load();
      assert.equal(c.state.running, false, 'followed to its end');
      assert.equal(c.state.finished, 1);
      assert.ok(server.calls.some((x) => x.url.endsWith('from=0')));
      c.dispose();
    } finally {
      globalThis.fetch = real;
    }
  });

  test('with no conversation open the first message makes one, titled from it', async () => {
    const real = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null });
      const respond = (status, json) => ({ ok: status < 300, status, json: async () => json });
      if (url === `/api/books/${BOOK}/agent`) return respond(200, { ...AGENT, sessions: [] });
      if (url === `/api/books/${BOOK}/agent/sessions`) return respond(201, { id: 'new1', title: 'Hello' });
      if (url.endsWith('/sessions/new1/messages')) return respond(202, { run_id: 'r9' });
      if (url.includes('/runs/r9/events')) return respond(200, { events: [{ kind: 'done', ok: true, cost: 0, error: null }], next: 1, done: true });
      if (url.endsWith('/sessions/new1')) return respond(200, { id: 'new1', title: 'Hello', messages: [] });
      return respond(404, null);
    };
    try {
      const c = m['agent-controller.js'].createAgentController({ bookId: BOOK, delay: async () => {} });
      await c.load();
      assert.equal(c.state.sessionId, null);
      assert.equal(await c.send('Hello\nsecond line'), true);
      await c.idle();
      assert.deepEqual(calls.find((x) => x.url.endsWith('/agent/sessions')).body, { title: 'Hello' });
      assert.equal(c.state.sessionId, 'new1');
      c.dispose();
    } finally {
      globalThis.fetch = real;
    }
  });

  test('Stop posts the cancel for the live run', async () => {
    const real = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init = {}) => {
      calls.push({ url, method: init.method ?? 'GET', headers: init.headers });
      const respond = (status, json) => ({ ok: status < 300, status, json: async () => json });
      if (url === `/api/books/${BOOK}/agent`) return respond(200, AGENT);
      if (url.endsWith('/sessions/s1') && !init.method) return respond(200, SESSION_BEFORE);
      if (url.endsWith('/messages')) return respond(202, { run_id: 'r1' });
      if (url.endsWith('/cancel')) return respond(200, { ok: true });
      if (url.includes('/events')) return respond(200, { events: [], next: 0, done: false });
      return respond(404, null);
    };
    try {
      const c = m['agent-controller.js'].createAgentController({ bookId: BOOK, pollMs: 1 });
      await c.load();
      await c.send('Go');
      await c.cancel();
      const cancel = calls.find((x) => x.url.endsWith('/cancel'));
      assert.equal(cancel.url, `/api/books/${BOOK}/agent/runs/r1/cancel`);
      assert.equal(cancel.method, 'POST');
      assert.equal(cancel.headers['x-storyforge'], '1');
      c.dispose();
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('render: the chat column', () => {
  const chat = (props) =>
    renderToStaticMarkup(
      h(m['AgentChat.jsx'].AgentChat, {
        agent: 'Verity', available: true, sessions: [{ id: 's1', title: 'Build it out' }, { id: 's2', title: 'Second' }], sessionId: 's1', messages: [], running: false, models: [{ id: 'opus', label: 'opus' }, { id: 'sonnet', label: 'sonnet' }], model: 'opus',
        quick: am().quickActions('Draft'), onSend: () => true, onStop: () => {}, onSelect: () => {}, onNew: () => {}, ...props,
      }),
    );

  test('unavailable: the reason is shown prominently and the tool-less workshop stays below it; there is no composer', () => {
    const workshop = h(m['WorkspaceShell.jsx'].WorkshopPane, { bookId: BOOK, aiOn: true, panel: null });
    const markup = chat({ available: false, reason: 'The Claude CLI is not installed on this server.', workshop });
    assert.match(markup, /<h2[^>]*>The agent is not available<\/h2>/);
    assert.match(markup, /<p role="alert">The Claude CLI is not installed on this server\.<\/p>/);
    assert.ok(markup.indexOf('The agent is not available') < markup.indexOf('AI workshop'), 'the reason comes first');
    assert.match(markup, /<section class="ws-chat" aria-label="AI workshop">/);
    assert.doesNotMatch(markup, /<textarea/);
  });

  test('a conversation: user bubble, agent label, thinking, tool cards (nested under Task), Markdown text, cost; the log is a live region', () => {
    const live = am().applyEvents(am().emptyLive(), [
      { kind: 'thinking', delta: 'x'.repeat(2136), parent: null },
      { kind: 'tool', id: 'task1', name: 'Task', summary: 'check continuity', parent: null },
      { kind: 'tool', id: 'rd1', name: 'Read', summary: 'chapters/01/draft.md', parent: 'task1' },
      { kind: 'tool_result', id: 'rd1', ok: true },
      { kind: 'tool', id: 'sv1', name: 'mcp__storyforge__codex_save_doc', summary: 'reports/ch01', parent: null },
      { kind: 'tool_result', id: 'sv1', ok: false },
      { kind: 'text', delta: 'Wrote **four** chapters.', parent: null },
      { kind: 'done', ok: true, cost: 0.42 },
    ]);
    const markup = chat({ messages: [{ id: 'u1', role: 'user', text: 'build this book out' }, { ...live, id: 'a1', live: false }] });
    assert.match(markup, /role="log"[^>]*aria-live="polite"|aria-live="polite"[^>]*role="log"/);
    assert.match(markup, /<div class="aw-msg aw-msg-user"><p>build this book out<\/p>/);
    assert.match(markup, /<p class="aw-who">[\s\S]*?Verity<\/p>/);
    assert.match(markup, /<details class="aw-thinking"><summary>Thinking <span class="aw-tok">~534 tokens<\/span>/);
    assert.match(markup, /data-state="done" data-tool="Read"[\s\S]*?<code class="aw-tool-detail">chapters\/01\/draft\.md<\/code>/);
    assert.match(markup, /data-tool="mcp__storyforge__codex_save_doc"[\s\S]*?<span class="aw-tool-name">save doc<\/span>[\s\S]*?failed/);
    const task = markup.slice(markup.indexOf('data-tool="Task"'));
    assert.ok(task.indexOf('aw-tools-nested') < task.indexOf('data-tool="Read"') && task.indexOf('data-tool="Read"') < task.indexOf('data-tool="mcp__storyforge'), 'the Read is inside the Task card, before the next root tool');
    assert.match(markup, /<strong>four<\/strong> chapters/);
    assert.match(markup, /<p class="aw-cost">\$0\.42<\/p>/);
  });

  test('a live message is marked busy and shows Working until something arrives; Stop replaces Send while running', () => {
    const markup = chat({ messages: [am().emptyLive()], running: true });
    assert.match(markup, /aria-busy="true"/);
    assert.match(markup, /Working…/);
    assert.deepEqual(buttons(markup).map((b) => b.text).filter((t) => /^(Stop|Send)$/.test(t)), ['Stop']);
  });

  test('the composer: labelled textarea, Send, model select, Quick actions closed by default; the conversation picker lists the sessions', () => {
    const markup = chat({});
    assert.match(markup, /<label for="[^"]+" class="sr-only">Message Verity<\/label>/);
    assert.match(markup, /placeholder="Message Verity…"/);
    assert.deepEqual(buttons(markup).map((b) => b.text).filter((t) => /^(Stop|Send)$/.test(t)), ['Send']);
    assert.match(markup, /<option value="opus" selected="">opus<\/option><option value="sonnet">sonnet<\/option>/);
    assert.match(markup, /aria-expanded="false"[^>]*>Quick actions ▾/);
    assert.match(markup, /<option value="s1" selected="">Build it out<\/option><option value="s2">Second<\/option>/);
    assert.ok(text(markup).includes('2 conversations'));
    assert.ok(buttons(markup).some((b) => b.text === 'New conversation'));
  });

  test('a viewer reads the conversation and gets no composer', () => {
    const markup = chat({ readOnly: true });
    assert.doesNotMatch(markup, /<textarea/);
    assert.match(text(markup), /only an owner or editor can send/);
  });

  test('the header has the stage, the agent, the file chips as links, and Continue', () => {
    const markup = renderToStaticMarkup(h(m['AgentChat.jsx'].AgentHeader, { bookId: BOOK, title: 'Stage S3', agent: 'Architect', chips: am().contextChips(ENGINE()) }));
    assert.match(markup, /<h1>Stage S3<\/h1>/);
    assert.ok(text(markup).includes('Architect'));
    assert.deepEqual(hrefs(markup), [`/books/${BOOK}/workspace?section=docs&doc=workspace%2Fpipeline-state`, `/books/${BOOK}/workspace?section=docs&doc=reports%2Fch02-voice`]);
    assert.ok(buttons(markup).some((b) => b.text === 'Continue'));
  });

  test('the status bar: agent, state, session cost and a link to AI activity', () => {
    const markup = renderToStaticMarkup(h(m['AgentChat.jsx'].AgentStatusBar, { bookId: BOOK, agent: 'Verity', status: 'running Write chapters/01/draft.md', cost: 0.42, running: true }));
    assert.ok(text(markup).includes('Verity · running Write chapters/01/draft.md'));
    assert.ok(text(markup).includes('This conversation $0.42'));
    assert.deepEqual(hrefs(markup), [`/books/${BOOK}/workspace?section=activity`]);
  });
});

describe('render: the pipeline column', () => {
  const pipe = (props) =>
    renderToStaticMarkup(
      h(m['AgentPipeline.jsx'].AgentPipeline, {
        bookId: BOOK, title: 'The Salt Road', levelLabel: 'Planner', words: 5164, engine: ENGINE(), section: 'chat',
        links: [{ key: 'chat', label: 'Agent chat' }, { key: 'docs', label: 'Workspace docs', chip: '2 docs' }, { key: 'state', label: 'Chapter state' }, { key: 'ledgers', label: 'Ledgers' }, { key: 'tasks', label: 'AI tasks' }, { key: 'suggestions', label: 'Suggestions' }, { key: 'activity', label: 'AI activity' }],
        ...props,
      }),
    );

  test('at S3: the book, "Stage 4 of 14", the groups with each stage\'s agent, Continue and Confirm on the current stage, Revert on the confirmed gates', () => {
    const markup = pipe({});
    assert.ok(text(markup).includes('The Salt Road'));
    assert.ok(text(markup).includes('Planner'));
    assert.ok(text(markup).includes('5,164 words'));
    assert.ok(text(markup).includes('Pipeline Stage 4 of 14'));
    assert.deepEqual([...markup.matchAll(/<p class="aw-group-label" aria-hidden="true">([^<]*)<\/p>/g)].map((x) => x[1]), ['Set up', 'Conceive', 'Draft', 'Revise', 'Finish']);
    assert.equal([...markup.matchAll(/<li class="aw-stage"/g)].length, 14);
    assert.match(markup, /<li class="aw-stage" data-status="current">[\s\S]*?Stage S3[\s\S]*?Architect/);
    assert.match(markup, /<li class="aw-stage" data-status="confirmed">[\s\S]*?Stage S0[\s\S]*?Voice Setup/);
    const names = buttons(markup).map((b) => b.text);
    assert.equal(names.filter((t) => t === 'Continue').length, 1);
    assert.ok(buttons(markup).some((b) => b.text === 'Confirm' && /aria-label="Confirm Stage S3"/.test(b.attrs)));
    assert.deepEqual(buttons(markup).filter((b) => b.text === 'Revert').map((b) => b.attrs.match(/aria-label="([^"]*)"/)[1]), ['Revert Stage S0', 'Revert Stage S1', 'Revert Stage S2']);
    assert.match(markup, /<li class="aw-stage" data-status="todo">/);
  });

  test('the workspace group links the sections, the open one marked', () => {
    const markup = pipe({ section: 'docs' });
    assert.match(markup, /<nav aria-label="AI Studio sections"[\s\S]*<\/nav>\s*<aside/);
    assert.deepEqual(hrefs(markup), [`/books/${BOOK}/workspace?section=chat`, `/books/${BOOK}/workspace?section=docs`, `/books/${BOOK}/workspace?section=state`, `/books/${BOOK}/workspace?section=ledgers`, `/books/${BOOK}/workspace?section=tasks`, `/books/${BOOK}/workspace?section=suggestions`, `/books/${BOOK}/workspace?section=activity`]);
    assert.match(markup, /aria-current="page"[^>]*data-state="[^"]*"><span>Workspace docs<\/span>|aria-current="page"[^>]*><span>Workspace docs<\/span>/);
    assert.equal([...markup.matchAll(/aria-current="page"/g)].length, 1);
  });

  test('a viewer gets the stages and no buttons; a running agent disables Continue', () => {
    const viewer = pipe({ readOnly: true });
    assert.ok(!buttons(viewer).some((b) => /^(Continue|Confirm|Revert)$/.test(b.text)));
    const running = pipe({ running: true });
    assert.match(running, /<button type="button" class="btn btn-primary aw-continue" disabled="">Continue<\/button>/);
  });

  test('not set up: the one action is Set up Story Engine docs', () => {
    const markup = pipe({ engine: { set_up: false, stages: STAGES, state: null, reports: [] } });
    assert.deepEqual(buttons(markup).map((b) => b.text).filter((t) => /Set up/.test(t)), ['Set up Story Engine docs']);
    assert.equal([...markup.matchAll(/<li class="aw-stage"/g)].length, 0);
  });

  test('the pipeline folds behind a button on a phone: the toggle is a real button with aria-expanded', () => {
    const markup = pipe({});
    assert.match(markup, /<button type="button" class="aw-pipeline-toggle btn btn-small" aria-expanded="false" aria-controls="[^"]+">Pipeline · Stage 4 of 14<\/button>/);
  });
});

describe('render: the reader', () => {
  const BOOK_TREE = {
    id: BOOK,
    acts: [{ act: 1, label: 'Act 1', chapters: [
      { chapter: 1, label: 'Chapter 1', title: 'The Routine', scenes: [{ id: 'sc1', title: 'Tuesday', word_count: 1100, status: 'drafting', pov: 'Dave', path: 'a' }] },
      { chapter: 2, label: 'Chapter 2', title: 'The Burger', scenes: [{ id: 'sc2', title: 'The bite', word_count: 900, status: 'outline', pov: null, path: 'b' }] },
    ] }],
  };
  const chapters = () => m['AgentReader.jsx'].chapterList(BOOK_TREE);
  const reader = (props) =>
    renderToStaticMarkup(
      h(m['AgentReader.jsx'].ReaderPane, {
        bookId: BOOK, tab: 'chapter', onTab: () => {}, chapters: chapters(), chapter: 2, onChapter: () => {}, scenes: { sc2: { body: 'The *burger* was transcendent.\n\nDave wept.' } }, book: BOOK_TREE,
        planning: { threads: [], scenes: [{ id: 'sc1', summary: 'Dave\'s fifteen-year Tuesday.' }] },
        entries: [{ id: 'e1', name: 'Dave Morrison', type: 'character', sections: [{ heading: 'Overview', text: '47, **claims** adjuster.' }] }, { id: 'e2', name: 'Old', type: 'lore', archived: true, sections: [] }],
        entryId: null, onEntry: () => {}, reports: ENGINE().reports, reportPath: null, onReport: () => {}, reportDoc: null, ...props,
      }),
    );

  test('four tabs as a tablist, the chapter one selected, each tab controlling the one panel', () => {
    const markup = reader({});
    assert.deepEqual([...markup.matchAll(/role="tab"[^>]*>([^<]*)</g)].map((x) => x[1]), ['Chapter', 'Plan', 'Codex', 'Reports']);
    assert.match(markup, /role="tab" id="aw-tab-chapter" aria-selected="true" aria-controls="aw-panel-chapter" tabindex="0"/);
    assert.match(markup, /role="tabpanel" id="aw-panel-chapter" aria-labelledby="aw-tab-chapter"/);
    assert.equal([...markup.matchAll(/aria-selected="true"/g)].length, 1);
  });

  test('Chapter: the chapter picker (latest chapter chosen) and its text in the serif reading layout', () => {
    const markup = reader({});
    assert.match(markup, /<option value="2" selected="">Chapter 2: The Burger<\/option>/);
    assert.match(markup, /<article class="aw-prose" aria-label="Chapter 2: The Burger">/);
    assert.match(markup, /<em>burger<\/em> was transcendent/);
    assert.ok(text(reader({ scenes: null })).includes('Loading'));
    assert.ok(text(reader({ chapters: [], chapter: null })).includes('No chapters yet'));
  });

  test('the chapter opens on the last one drafted, else the last', () => {
    const { defaultChapter } = m['AgentReader.jsx'];
    assert.equal(defaultChapter(chapters(), 1), 1);
    assert.equal(defaultChapter(chapters(), 9), 2);
    assert.equal(defaultChapter(chapters(), null), 2);
    assert.equal(defaultChapter(chapters(), 1, 2), 2, 'a picked chapter wins');
    assert.equal(defaultChapter([], 1), null);
  });

  test('Plan: the outline by chapter with the scene summaries from the planning data', () => {
    const markup = reader({ tab: 'plan' });
    assert.ok(text(markup).includes('Chapter 1: The Routine'));
    assert.ok(text(markup).includes('Tuesday'));
    assert.ok(text(markup).includes('Dave\'s fifteen-year Tuesday.'));
    assert.ok(text(markup).includes('drafting · POV Dave · 1100 words'));
  });

  test('Codex: the list (archived entries left out), then an entry with its sections as Markdown and a way back', () => {
    const list = reader({ tab: 'codex' });
    assert.ok(text(list).includes('Dave Morrison'));
    assert.ok(!text(list).includes('Old'));
    const entry = reader({ tab: 'codex', entryId: 'e1' });
    assert.match(entry, /<h3>Dave Morrison<\/h3>/);
    assert.match(entry, /<strong>claims<\/strong> adjuster/);
    assert.ok(buttons(entry).some((b) => b.text === 'All entries'));
  });

  test('Reports: the list with verdicts, then one report as a document with a link to Docs', () => {
    const list = reader({ tab: 'reports' });
    assert.ok(text(list).includes('Chapter 1 voice PASS'));
    assert.ok(text(list).includes('Chapter 2 voice FAIL'));
    const doc = reader({ tab: 'reports', reportPath: 'reports/ch02-voice', reportDoc: { path: 'reports/ch02-voice', body: 'The **voice** slips in scene 2.' } });
    assert.match(doc, /<strong>voice<\/strong> slips/);
    assert.deepEqual(hrefs(doc), [`/books/${BOOK}/workspace?section=docs&doc=reports%2Fch02-voice`]);
    assert.ok(text(reader({ tab: 'reports', reportPath: 'reports/ch02-voice', reportDoc: null })).includes('Loading'));
    assert.ok(text(reader({ tab: 'reports', reports: [] })).includes('No engine reports yet'));
  });

  test('the model options accept names or objects', () => {
    assert.deepEqual(m['model.js'].modelOptions(['opus', { id: 'sonnet', label: 'Sonnet' }, { name: 'haiku' }, {}]), [{ id: 'opus', label: 'opus' }, { id: 'sonnet', label: 'Sonnet' }, { id: 'haiku', label: 'haiku' }]);
    assert.deepEqual(m['model.js'].modelOptions(null), []);
  });
});

test('the chat follows new text only while the reader is at the bottom', () => {
  const near = am().isNearBottom;
  assert.equal(near({ scrollTop: 600, scrollHeight: 1000, clientHeight: 400 }), true, 'at the bottom');
  assert.equal(near({ scrollTop: 560, scrollHeight: 1000, clientHeight: 400 }), true, 'within the slack');
  assert.equal(near({ scrollTop: 200, scrollHeight: 1000, clientHeight: 400 }), false, 'scrolled up to read');
  const src = readFileSync(new URL('../src/workspace/AgentChat.jsx', import.meta.url), 'utf8');
  assert.ok(!src.includes('scrollIntoView'), 'no forced jump to the end on every refresh');
});
