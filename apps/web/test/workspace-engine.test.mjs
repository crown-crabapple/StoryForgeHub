// The Story Engine section of the AI Workspace: the stage board worked out from the API answer, the gate and setup requests, and the section rendered from fixtures
// (not set up, mid-pipeline, a state problem, reports with a FAIL and a malformed one). Render tests, no browser and no network.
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
const SHA = 'b'.repeat(64);
const decode = (s) => s.replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&#x27;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
const text = (markup) => decode(markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')).trim();
const hrefs = (markup) => [...markup.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((x) => decode(x[1]));
const buttons = (markup) => [...markup.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map((x) => ({ attrs: x[1], text: text(x[2]) }));
const headings = (markup, level) => [...markup.matchAll(new RegExp(`<h${level}\\b[^>]*>([\\s\\S]*?)</h${level}>`, 'g'))].map((x) => text(x[1]));

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/workspace/EngineSection.jsx', '/src/workspace/model.js', '/src/continuity/requests.js']) {
    Object.assign(m, { [p]: await vite.ssrLoadModule(p) });
  }
});
after(async () => {
  await vite?.close();
});
const model = () => m['/src/workspace/model.js'];
const render = (props) => renderToStaticMarkup(h(m['/src/workspace/EngineSection.jsx'].EngineSection, { bookId: BOOK, ...props }));

const STAGES = [
  { id: 'S0', label: 'Premise', gate: true },
  { id: 'S1', label: 'Outline', gate: true },
  { id: 'S2', label: 'Characters', gate: true },
  { id: 'S3', label: 'Draft', gate: false },
  { id: 'S4', label: 'Revise', gate: true },
];
const STATE = {
  book: BOOK,
  stage: 'S3',
  confirmed: ['S0', 'S1', 'S2'],
  cycle: 2,
  draft: { last_chapter: 7, acts_read: [1] },
  world: {},
  history: [
    { stage: 'S1', action: 'confirmed', date: '2026-11-10', by: 'stephen', note: 'looks right' },
    { stage: 'S2', action: 'confirmed', date: '2026-11-12', by: 'stephen' },
  ],
};
const header = (extra = {}) => ({ report: 'continuity', book: BOOK, chapter: 3, verdict: 'PASS', blocking: 0, warnings: 2, questions: 1, iteration: 1, ...extra });
const REPORTS = [
  { path: 'reports/ch03-continuity', title: 'Chapter 3 continuity', updated_at: '2026-11-20T10:00:00.000Z', header: header(), problem: null },
  { path: 'reports/ch04-voice', title: 'Chapter 4 voice', updated_at: '2026-11-21T10:00:00.000Z', header: header({ report: 'voice', chapter: 4, verdict: 'FAIL', blocking: 3, iteration: 2 }), problem: null },
  { path: 'reports/broken', title: 'Broken', updated_at: '2026-11-22T10:00:00.000Z', header: null, problem: 'The report header is missing.' },
];
const SET_UP = { set_up: true, state: STATE, state_sha256: SHA, state_problem: null, stages: STAGES, reports: [] };

describe('engineBoard', () => {
  test('confirmed, current and todo, with what can be confirmed or reverted', () => {
    const rows = model().engineBoard(SET_UP);
    assert.deepEqual(rows.map((r) => [r.id, r.status]), [['S0', 'confirmed'], ['S1', 'confirmed'], ['S2', 'confirmed'], ['S3', 'current'], ['S4', 'todo']]);
    assert.deepEqual(rows.map((r) => r.canRevert), [true, true, true, false, false]);
    assert.deepEqual(rows.map((r) => r.canConfirm), [false, false, false, false, true], 'S3 is current but not a gate');
    assert.equal(rows[0].gate, true);
    assert.equal(rows[3].gate, false);
  });

  test('a current gate can be confirmed; no state or no stages gives no confirm and no rows', () => {
    const rows = model().engineBoard({ ...SET_UP, state: { ...STATE, stage: 'S4' } });
    assert.deepEqual(rows[4], { id: 'S4', label: 'Revise', gate: true, status: 'current', canConfirm: true, canRevert: false });
    assert.deepEqual(model().engineBoard(null), []);
    assert.ok(model().engineBoard({ stages: STAGES, state: null }).every((r) => r.status === 'todo' && !r.canRevert));
  });

  test('verdict badges', () => {
    const { reportBadge } = model();
    assert.deepEqual(reportBadge({ verdict: 'FAIL' }), { text: 'FAIL', className: 'badge badge-error' });
    assert.equal(reportBadge({ verdict: 'PASS' }).text, 'PASS');
    assert.equal(reportBadge({ verdict: 'N/A' }).text, 'N/A');
    assert.equal(reportBadge(null).text, 'unknown');
  });
});

describe('requests', () => {
  test('the gate request: method, url and body (the note only when given)', () => {
    const { gateRequest, engineUrl } = model();
    assert.equal(engineUrl(BOOK), `/api/books/${BOOK}/engine`);
    assert.deepEqual(gateRequest(BOOK, { stage: 'S4', action: 'confirm', base_sha256: SHA, note: 'ok' }), { method: 'POST', url: `/api/books/${BOOK}/engine/gate`, body: { stage: 'S4', action: 'confirm', base_sha256: SHA, note: 'ok' } });
    assert.deepEqual(gateRequest(BOOK, { stage: 'S1', action: 'revert', base_sha256: SHA }).body, { stage: 'S1', action: 'revert', base_sha256: SHA });
  });

  test('setup: the default call is unchanged, the engine profile is added when asked', () => {
    const { setupRequest } = model();
    assert.deepEqual(setupRequest(BOOK), { method: 'POST', url: `/api/books/${BOOK}/workspace/setup`, body: {} });
    assert.deepEqual(setupRequest(BOOK, { profile: 'engine' }).body, { profile: 'engine' });
  });

  test('sent through sendRequest the gate is a JSON POST with the x-storyforge header', async () => {
    const real = globalThis.fetch;
    const calls = [];
    try {
      globalThis.fetch = async (url, init) => {
        calls.push({ url, init });
        return { status: 200, json: async () => ({ ok: true }) };
      };
      await m['/src/continuity/requests.js'].sendRequest(model().gateRequest(BOOK, { stage: 'S4', action: 'confirm', base_sha256: SHA }));
      assert.equal(calls[0].url, `/api/books/${BOOK}/engine/gate`);
      assert.equal(calls[0].init.method, 'POST');
      assert.equal(calls[0].init.headers['x-storyforge'], '1');
      assert.deepEqual(JSON.parse(calls[0].init.body), { stage: 'S4', action: 'confirm', base_sha256: SHA });
    } finally {
      globalThis.fetch = real;
    }
  });

  test('refusals: a conflict and a lock are explained, a bad gate shows the server message', () => {
    const { explainWorkspaceFailure } = model();
    assert.match(explainWorkspaceFailure(409, { code: 'CONFLICT' }), /changed since/);
    assert.match(explainWorkspaceFailure(409, { code: 'LOCKED' }), /locked/);
    assert.match(explainWorkspaceFailure(400, { code: 'BAD_STAGE', message: 'S9 is not a stage.' }), /S9 is not a stage\./);
  });
});

describe('EngineSection', () => {
  test('not set up: a short explanation and the setup button', () => {
    const markup = render({ engine: { set_up: false, state: null, state_sha256: null, state_problem: null, stages: STAGES, reports: [] } });
    assert.deepEqual(headings(markup, 2), ['Story Engine']);
    assert.match(text(markup), /engine\/.*docs\/story-engine\.md/);
    assert.deepEqual(buttons(markup).map((b) => b.text), ['Set up Story Engine docs']);
    assert.deepEqual(headings(markup, 3), []);
  });

  test('not set up and read-only: no button; loading says so', () => {
    assert.deepEqual(buttons(render({ engine: { set_up: false, stages: [], reports: [] }, readOnly: true })), []);
    assert.match(text(render({ engine: null })), /Loading/);
  });

  test('set up at S3: the stages with gate marks and status, the buttons that apply, the summary and the history newest first', () => {
    const markup = render({ engine: SET_UP });
    assert.deepEqual(headings(markup, 3), ['Stages', 'History', 'Reports']);
    const items = [...markup.matchAll(/<li data-status="(\w+)">([\s\S]*?)<\/li>/g)].map((x) => [x[1], text(x[2])]);
    assert.equal(items.length, 5);
    assert.match(items[0][1], /^◆ Premise Confirmed/);
    assert.equal(items[3][0], 'current');
    assert.match(items[3][1], /^Draft Current/);
    assert.ok(!items[3][1].includes('◆'), 'S3 is not a gate');
    assert.equal(items[4][0], 'todo');
    assert.deepEqual(buttons(markup).map((b) => b.text), ['Revert', 'Revert', 'Revert', 'Confirm']);
    assert.match(markup, /aria-label="Confirm Revise"/);
    assert.match(markup, /aria-label="Note for Revise \(optional\)"/);
    const t = text(markup);
    assert.match(t, /Current stage: Draft ?\. Revision cycle 2\. Last chapter drafted: 7\. Acts read: 1\./);
    assert.ok(t.indexOf('2026-11-12 · Characters · confirmed · stephen') < t.indexOf('2026-11-10 · Outline · confirmed · stephen · looks right'), 'newest first');
    assert.match(t, /No engine reports yet\./);
  });

  test('a viewer sees the board without controls', () => {
    const markup = render({ engine: SET_UP, readOnly: true });
    assert.deepEqual(buttons(markup), []);
    assert.doesNotMatch(markup, /<input/);
  });

  test('a state problem is shown plainly with a link to workspace/pipeline-state in Docs', () => {
    const markup = render({ engine: { ...SET_UP, state: null, state_sha256: null, state_problem: 'pipeline-state is not valid YAML.' } });
    assert.match(markup, /role="alert"/);
    assert.match(text(markup), /pipeline-state is not valid YAML\./);
    assert.ok(hrefs(markup).includes(`/books/${BOOK}/workspace?section=docs&doc=workspace%2Fpipeline-state`));
    assert.deepEqual(buttons(markup), [], 'with no readable state nothing can be confirmed or reverted');
  });

  test('reports: linked to Docs, with verdict badges, counts and iteration; a malformed one shows its problem', () => {
    const markup = render({ engine: { ...SET_UP, reports: REPORTS } });
    assert.ok(hrefs(markup).includes(`/books/${BOOK}/workspace?section=docs&doc=reports%2Fch03-continuity`));
    const rows = [...markup.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map((x) => [...x[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/g)].map((c) => text(c[1])));
    assert.deepEqual(rows[0], ['Report', 'Type', 'Chapter', 'Verdict', 'Blocking', 'Warnings', 'Questions', 'Iteration', 'Updated']);
    assert.deepEqual(rows[1], ['Chapter 3 continuity reports/ch03-continuity', 'continuity', '3', 'PASS', '0', '2', '1', '1', '2026-11-20']);
    assert.deepEqual(rows[2], ['Chapter 4 voice reports/ch04-voice', 'voice', '4', 'FAIL', '3', '2', '1', '2', '2026-11-21']);
    assert.match(markup, /<span class="badge badge-error">FAIL<\/span>/);
    assert.deepEqual(rows[3], ['Broken reports/broken The report header is missing.', '', '', '', '', '', '', '', '2026-11-22']);
  });
});
