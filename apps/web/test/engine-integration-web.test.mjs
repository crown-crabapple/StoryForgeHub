// ADR 0017 on the web: the run log under the agent's reply, the faster status poll while a run is going, the AI badge and Mark as mine, and Undo this run.
// Pure helpers, the controller against a mocked fetch, and server-side renders. No browser, no network.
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
  const load = async (key, path) => Object.assign(m, { [key]: await vite.ssrLoadModule(path) });
  await load('agent-model', '/src/workspace/agent-model.js');
  await load('agent-controller', '/src/workspace/agent-controller.js');
  await load('agent-activity', '/src/workspace/agent-activity.js');
  await load('AgentChat', '/src/workspace/AgentChat.jsx');
  await load('studio-model', '/src/workspace/studio-model.js');
  await load('StudioToday', '/src/workspace/StudioToday.jsx');
  await load('UndoRun', '/src/workspace/UndoRun.jsx');
  await load('ai-owned', '/src/shared/ai-owned.js');
  await load('AiBadge', '/src/shared/AiBadge.jsx');
  await load('CodexCard', '/src/codex/CodexCard.jsx');
  await load('TimelinePage', '/src/timeline/TimelinePage.jsx');
});
after(async () => {
  await vite?.close();
});

const made = (op, kind, id, title, href = `/books/${BOOK}/codex?entry=${id}`) => ({ type: 'made', kind, id, title, slug: id, href, op });
const QUEUE = `/books/${BOOK}/queue`;

describe('run log', () => {
  const EVENTS = [
    made('created', 'entry', 'entry_1', 'Pell'),
    made('updated', 'thread', 'thread_1', 'The brass key', `/books/${BOOK}?view=threads&thread=thread_1`),
    made('refused', 'entry', 'entry_2', 'Maren Hollis', QUEUE),
    made('proposed', 'entry', 'entry_2', 'Maren Hollis', QUEUE),
    made('refused', 'event', 'event_1', 'The flood', QUEUE),
  ];
  const live = () => m['agent-model'].applyEvents(m['agent-model'].emptyLive(), [{ kind: 'text', delta: 'Done.' }, ...EVENTS]);

  test('made events are collected on the live message, in order, with their link', () => {
    const l = live();
    assert.equal(l.text, 'Done.');
    assert.deepEqual(l.made.map((x) => [x.op, x.kind, x.title]), [['created', 'entry', 'Pell'], ['updated', 'thread', 'The brass key'], ['refused', 'entry', 'Maren Hollis'], ['proposed', 'entry', 'Maren Hollis'], ['refused', 'event', 'The flood']]);
    assert.equal(l.made[1].href, `/books/${BOOK}?view=threads&thread=thread_1`);
  });

  test('a row per op: Made, Updated, Suggested, Kept yours; a refusal names the suggestion only when a later proposed row has the same id', () => {
    const rows = m['agent-model'].runLogRows(live().made);
    assert.deepEqual(rows.map((r) => r.verb), ['Made', 'Updated', 'Kept yours', 'Suggested', 'Kept yours']);
    assert.deepEqual(rows.map((r) => r.note), ['', '', ' — sent a suggestion instead', '', '']);
    assert.deepEqual(m['agent-model'].runLogRows(null), []);
    assert.deepEqual(m['agent-model'].runLogRows([{ kind: 'entry', id: 'x', title: 'X', href: '/x', op: 'surprise' }]), [], 'an op it does not know is left out');
  });

  test('the log renders as a list of links under the reply; refused and proposed rows link to Review', () => {
    const markup = renderToStaticMarkup(h(m.AgentChat.AgentMessage, { message: { ...live(), live: false, done: true }, agent: 'Story Engine' }));
    const t = text(markup);
    assert.ok(t.includes('Made entry Pell'));
    assert.ok(t.includes('Updated thread The brass key'));
    assert.ok(t.includes('Kept yours : Maren Hollis — sent a suggestion instead') || t.includes('Kept yours: Maren Hollis — sent a suggestion instead'));
    assert.ok(t.includes('Suggested entry Maren Hollis'));
    assert.ok(/Kept yours\s?:\s?The flood(?! —)/.test(t), 'no later proposal: no suggestion sentence');
    assert.deepEqual(hrefs(markup), [`/books/${BOOK}/codex?entry=entry_1`, `/books/${BOOK}?view=threads&thread=thread_1`, QUEUE, QUEUE, QUEUE]);
    assert.match(markup, /aria-label="What the Story Engine made in this run"/);
  });

  test('a run that made nothing shows no log', () => {
    const markup = renderToStaticMarkup(h(m.AgentChat.AgentMessage, { message: { ...m['agent-model'].emptyLive(), text: 'Hi', live: false }, agent: 'Story Engine' }));
    assert.ok(!markup.includes('aw-runlog'));
  });

  test('after the run, the log of the run that just ended goes under the last agent message; while a run is live it is not repeated', () => {
    const session = { messages: [{ id: 'm1', role: 'user', text: 'Go' }, { id: 'm2', role: 'agent', text: 'Done.' }] };
    const msgs = m['agent-model'].visibleMessages({ session, pendingUser: null, live: null, lastMade: live().made });
    assert.equal(msgs[1].made.length, 5);
    assert.equal(msgs[0].made, undefined);
    assert.equal(session.messages[1].made, undefined, 'the stored message is not changed');
    const during = m['agent-model'].visibleMessages({ session, pendingUser: null, live: live(), lastMade: [] });
    assert.equal(during[1].made, undefined);
    assert.equal(during[2].made.length, 5);
  });
});

describe('status poll interval', () => {
  test('1000 ms while a run is going, 3000 ms otherwise', () => {
    const a = m['agent-activity'];
    assert.equal(a.statusPollMs(true), 1000);
    assert.equal(a.statusPollMs(false), 3000);
  });

  test('the store says a run is going from the first poll to the end, and only then', async () => {
    const a = m['agent-activity'];
    assert.equal(a.anyAgentRunning(), false);
    const seen = [];
    const off = a.subscribeAgentRunning(() => seen.push(a.anyAgentRunning()));
    const real = globalThis.fetch;
    const respond = (json) => ({ ok: true, status: 200, json: async () => json });
    let polls = 0;
    const during = [];
    globalThis.fetch = async (url) => {
      if (url.endsWith('/agent')) return respond({ available: true, running: { run_id: 'r1', session_id: 's1' }, sessions: [{ id: 's1', title: 'T' }] });
      if (url.includes('/sessions/s1')) return respond({ id: 's1', title: 'T', messages: [] });
      if (url.includes('/runs/r1/events')) {
        polls += 1;
        during.push(a.anyAgentRunning());
        return polls === 1 ? respond({ events: [made('created', 'entry', 'entry_1', 'Pell')], next: 1, done: false }) : respond({ events: [{ kind: 'done', ok: true }], next: 2, done: true });
      }
      return { ok: false, status: 404, json: async () => null };
    };
    try {
      const c = m['agent-controller'].createAgentController({ bookId: BOOK, delay: async () => {} });
      await c.load();
      assert.deepEqual(during, [true, true], 'going while the events are being polled');
      assert.equal(a.anyAgentRunning(), false, 'over once the run is done');
      assert.deepEqual(c.state.lastMade.map((x) => x.title), ['Pell'], 'the run log of the finished run is kept');
      assert.deepEqual(seen, [true, false]);
      c.dispose();
    } finally {
      globalThis.fetch = real;
      off();
    }
  });
});

describe('AI badge and Mark as mine', () => {
  const owned = { id: 'entry_1', name: 'Pell', ai_owned: true, ai_made: { run: 'run-1', at: '2026-12-01T09:30:00Z', sha256: 'a'.repeat(64) }, path: 'codex/characters/pell.md', sections: [], fields: {}, appears_in: [] };
  const mine = { ...owned, ai_owned: false, ai_made: null };

  test('the badge shows only on an AI-owned item, with the tooltip and the date', () => {
    const on = renderToStaticMarkup(h(m.AiBadge.AiBadge, { item: owned }));
    assert.match(on, /class="badge badge-compact ai-owned-badge"/);
    assert.ok(decode(on).includes('title="Made by the Story Engine on 2026-12-01. Edit it, or choose Mark as mine, to make it yours."'));
    assert.equal(renderToStaticMarkup(h(m.AiBadge.AiBadge, { item: mine })), '');
    assert.equal(renderToStaticMarkup(h(m.AiBadge.AiBadge, { item: {} })), '');
    assert.equal(renderToStaticMarkup(h(m.AiBadge.AiBadge, { item: null })), '');
  });

  test('a Codex card and a timeline event carry the badge only when owned', () => {
    const card = (entry) => renderToStaticMarkup(h(m.CodexCard.CodexCard, { entry: { ...entry, role: null, type: 'character', status: 'canon', aliases: [] }, chapters: [] }));
    assert.ok(card(owned).includes('ai-owned-badge'));
    assert.ok(!card(mine).includes('ai-owned-badge'));
    const ev = { id: 'event_1', title: 'The flood', slug: 'the-flood', order: 1, when: null, date: '', characters: [], locations: [], scenes: [], path: 'planning/timeline/the-flood.md', position: null, rank: 1 };
    const detail = (event, handlers) => renderToStaticMarkup(h(m.TimelinePage.EventDetail, { bookId: BOOK, event, entries: [], handlers }));
    assert.ok(detail({ ...ev, ...owned, id: 'event_1', title: 'The flood' }, {}).includes('ai-owned-badge'));
    assert.ok(!detail(ev, {}).includes('ai-owned-badge'));
  });

  test('Mark as mine is offered only for an owned item the author can change', () => {
    const btn = (props) => buttons(renderToStaticMarkup(h(m.AiBadge.MarkAsMine, { bookId: BOOK, ...props }))).map((b) => b.text);
    assert.deepEqual(btn({ item: owned }), ['Mark as mine']);
    assert.deepEqual(btn({ item: mine }), []);
    assert.deepEqual(btn({ item: owned, readOnly: true }), []);
  });

  test('Mark as mine posts the item\'s path to /items/mine; a canvas sends its library path', async () => {
    const real = globalThis.fetch;
    const calls = [];
    globalThis.fetch = async (url, init) => {
      calls.push({ url, method: init.method, body: JSON.parse(init.body), headers: init.headers });
      return { ok: true, status: 200, json: async () => ({ ok: true, changed: true, path: 'x', sha256: 'b'.repeat(64) }) };
    };
    try {
      assert.deepEqual(await m['ai-owned'].markAsMine(BOOK, owned), { ok: true });
      assert.deepEqual(await m['ai-owned'].markAsMine(BOOK, { slug: 'world-map', ai_owned: true, path: 'planning/canvases/world-map.canvas', file: 'salt/planning/canvases/world-map.canvas' }), { ok: true });
    } finally {
      globalThis.fetch = real;
    }
    assert.deepEqual(calls.map((c) => [c.method, c.url, c.body]), [
      ['POST', `/api/books/${BOOK}/items/mine`, { path: 'codex/characters/pell.md' }],
      ['POST', `/api/books/${BOOK}/items/mine`, { path: 'salt/planning/canvases/world-map.canvas' }],
    ]);
    assert.equal(calls[0].headers['x-storyforge'], '1');
  });

  test('a refused Mark as mine is explained', async () => {
    const real = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, status: 409, json: async () => ({ code: 'CONFLICT' }) });
    try {
      const r = await m['ai-owned'].markAsMine(BOOK, owned);
      assert.equal(r.ok, false);
      assert.match(r.error, /changed while you were marking it/);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('Undo this run', () => {
  const NOW = Date.now();
  const RUN = (n, extra = {}) => ({ id: `r${n}`, session_id: 's1', model: 'opus', started_at: new Date(NOW - n * 3600 * 1000).toISOString(), ended_at: null, status: 'completed', stage: null, turns: 3, duration_ms: 1000, cost_usd: 0.1, limits: {}, error: null, ...extra });
  const ENGINE = { set_up: true, state: { stage: 'S3', confirmed: [], cycle: 1, draft: {}, history: [] }, stages: [{ id: 'S3', label: 'Stage S3', gate: false }], reports: [] };
  const today = (runs, props = {}) => renderToStaticMarkup(h(m.StudioToday.StudioToday, { bookId: BOOK, title: 'T', engine: ENGINE, agentAvailable: true, runs: { runs }, onUndoRun: async () => ({ status: 200, json: {} }), ...props }));

  test('only a finished run that has a grant gets "Undo this run"', () => {
    const rows = m['studio-model'].recentRuns({ runs: [RUN(1, { grant_id: 'eph_1' }), RUN(2), RUN(3, { grant_id: 'eph_3', status: 'running' }), RUN(4, { grant_id: 'eph_4', status: 'stopped' })] }, ENGINE, NOW);
    assert.deepEqual(rows.map((r) => [r.id, r.canUndo]), [['r1', true], ['r2', false], ['r3', false], ['r4', true]]);
    const markup = today([RUN(1, { grant_id: 'eph_1' }), RUN(2), RUN(3, { grant_id: 'eph_3', status: 'running' })]);
    assert.equal(buttons(markup).filter((b) => b.text === 'Undo this run').length, 1);
    assert.equal(buttons(today([RUN(1, { grant_id: 'eph_1' })], { onUndoRun: null })).filter((b) => b.text === 'Undo this run').length, 0);
    assert.equal(buttons(today([RUN(1, { grant_id: 'eph_1' })], { readOnly: true })).filter((b) => b.text === 'Undo this run').length, 0, 'a reader cannot undo');
  });

  test('the confirm dialog says what it undoes, in what order, where it stops and what it leaves', () => {
    const markup = renderToStaticMarkup(h(m.UndoRun.UndoRunDialog, { run: { id: 'r1', stage: 'Stage S3', when: '1 h ago' }, onUndo: async () => ({ status: 200, json: {} }), onClose: () => {} }));
    const t = text(markup);
    assert.ok(t.includes('Undo this run?'));
    assert.ok(t.includes('undoes what the Story Engine made or changed in this run (Stage S3, 1 h ago), newest first'));
    assert.ok(t.includes('stops at anything you have edited since'));
    assert.ok(t.includes('Chapters and scenes it made are left for you to archive'));
    assert.deepEqual(buttons(markup).map((b) => b.text), ['Cancel', 'Undo this run']);
  });

  test('the request goes to the run\'s undo route', () => {
    assert.deepEqual(m['studio-model'].undoRunRequest(BOOK, 'r 1'), { method: 'POST', url: `/api/books/${BOOK}/agent/runs/r%201/undo`, body: {} });
  });

  test('result messages: Undid N changes; where it stopped; how many chapters or scenes were left', async () => {
    const send = (json, status = 200) => async () => ({ status, json });
    const run = (json, status) => m['studio-model'].undoRun(send(json, status), 'r1');
    assert.deepEqual(await run({ ok: true, undone: 3, opIds: [], skipped: [], stopped_at: null }), { ok: true, lines: ['Undid 3 changes.'] });
    assert.deepEqual((await run({ ok: true, undone: 1, skipped: [], stopped_at: null })).lines, ['Undid 1 change.']);
    assert.deepEqual((await run({ ok: true, undone: 2, skipped: [], stopped_at: { opId: 'op1', reason: 'EDITED' } })).lines, ['Undid 2 changes.', 'Stopped at a change you edited since; that and older changes were kept.']);
    assert.deepEqual((await run({ ok: true, undone: 2, skipped: [{ opId: 'a', reason: 'x' }, { opId: 'b', reason: 'x' }], stopped_at: null })).lines, ['Undid 2 changes.', '2 chapters or scenes were left; archive them if you do not want them.']);
    assert.deepEqual((await run({ ok: true, undone: 0, skipped: [{ opId: 'a', reason: 'x' }], stopped_at: { opId: 'o', reason: 'EDITED' } })).lines, [
      'Undid 0 changes.',
      'Stopped at a change you edited since; that and older changes were kept.',
      '1 chapter or scene was left; archive it if you do not want it.',
    ]);
  });

  test('a refused undo is explained: the run is still going; nothing was recorded', async () => {
    const run = (json, status) => m['studio-model'].undoRun(async () => ({ status, json }), 'r1');
    assert.match((await run({ code: 'RUN_ACTIVE' }, 409)).error, /still going/);
    assert.match((await run({ code: 'NO_WRITES_RECORDED' }, 409)).error, /nothing to undo/);
    assert.match((await run(null, 0)).error, /could not be reached/);
  });
});

describe('AI badge on planner items and scenes', () => {
  test('the outline shows the badge on an AI-owned scene only', async () => {
    const { Outline } = await vite.ssrLoadModule('/src/Outline.jsx');
    const scene = (id, over = {}) => ({ id, title: id, act: 1, chapter: 1, sequence: 10, status: 'drafting', pov: null, word_count: 5, path: `manuscript/${id}.md`, ...over });
    const book = { id: 'book_1', slug: 'b', title: 'B', path: '', status: 'drafting', scene_count: 2, word_count: 10, acts: [{ act: 1, label: 'Act 1', title: 'A', chapters: [{ chapter: 1, label: 'Chapter 1', title: 'C', scenes: [scene('s1', { ai_owned: true, ai_made: { at: '2026-12-01T09:30:00Z' } }), scene('s2')] }] }] };
    const html = renderToStaticMarkup(h(Outline, { book, activeId: null, onChanged: () => {} }));
    const row = (id) => html.match(new RegExp(`<li\\b[^>]*data-scene-id="${id}"[\\s\\S]*?</li>`))?.[0] ?? '';
    assert.ok(row('s1').includes('ai-owned-badge'));
    assert.ok(!row('s2').includes('ai-owned-badge'));
  });

  test('the clue and synopsis lists badge an owned item', async () => {
    const { ClueView } = await vite.ssrLoadModule('/src/planner/ClueView.jsx');
    const clue = (slug, over = {}) => ({ slug, fact: slug, kind: 'clue', planted: [], revealed: null, knowers: [], red_herring: false, problems: [], ...over });
    const html = renderToStaticMarkup(h(ClueView, { bookId: BOOK, list: { clues: [clue('a', { ai_owned: true, ai_made: { at: '2026-12-01T09:30:00Z' } }), clue('b')], archived: [] }, detail: null, selected: null, scenes: [], characters: [], structure: { showToast() {}, apply() {} }, refresh() {}, onSelect() {} }));
    assert.equal(html.split('ai-owned-badge').length - 1, 1);
  });
});
