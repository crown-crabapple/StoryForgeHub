// V3 Phase 4: the Review queue. The model is pure (fixture responses of the three sources); the page is server-rendered in the classic shell and inside StudioShell (inline seam).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
const B = 'salt-orchard';

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of [
    '/src/revise/model.js', '/src/revise/ReviewQueue.jsx', '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/platform/regions.jsx',
    '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx',
  ]) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const continuity = {
  findings: [
    { fingerprint: 'tl1-aaa', rule: 'TL1', severity: 'warning', title: 'Zed is in two places', message: 'Both at once.', subject: { kind: 'entry', id: 'zed-shaw', name: 'Zed' }, sources: [], related: [] },
    { fingerprint: 'cf1-bbb', rule: 'CF1', severity: 'error', title: 'Eyes differ', message: 'Grey versus green.', subject: { kind: 'entry', id: 'maren-hollis', name: 'Maren' }, sources: [], related: [] },
    { fingerprint: 'pl3-ccc', rule: 'PL3', severity: 'info', title: 'Beat with no scenes', message: '', subject: { kind: 'structure', id: 'beat-1' }, sources: [], related: [] },
  ],
  suppressed: [],
};
const suggestions = {
  suggestions: [
    { id: 'sug_1', target: 'scene_01J0000000000000000000000A', target_kind: 'scene', target_title: 'Arrival', target_missing: false, pending: 2, rationale: '' },
    { id: 'sug_2', target: 'gone', target_kind: null, target_title: null, target_path: 'draft/x.md', target_missing: true, pending: 1, rationale: 'Tighten it' },
  ],
};
const open = { tasks: [{ id: 'tsk_1', title: 'Fix the ending', status: 'open', source: { kind: 'continuity', fingerprint: 'cf1-bbb' } }] };
const doing = { tasks: [{ id: 'tsk_2', title: 'Another', status: 'doing', source: { kind: 'manual' } }, { id: 'tsk_1', title: 'Fix the ending', status: 'open', source: { kind: 'manual' } }] };

const src = (over = {}) => ({
  continuity: { on: true, loading: false, error: null, data: continuity },
  suggestion: { on: true, loading: false, error: null, data: suggestions },
  task: { on: true, loading: false, error: null, data: [open, doing] },
  ...over,
});
const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();
const rows = (markup) => {
  const ul = nodes(markup).find((n) => n.tag === 'ul' && n.attrs['aria-label'] === 'Items to review');
  return ul ? [...walk(ul)].filter((n) => n.tag === 'li' && n.attrs['data-key']) : [];
};

describe('queue model', () => {
  const items = () => m.buildQueue(B, { continuity, suggestions, tasks: [open, doing] });
  test('normalises all three sources and sorts by severity, source, then title', () => {
    const all = items();
    assert.deepEqual(
      all.map((i) => i.key),
      ['continuity:cf1-bbb', 'continuity:tl1-aaa', 'continuity:pl3-ccc', 'suggestion:sug_1', 'suggestion:sug_2', 'task:tsk_2', 'task:tsk_1'],
    );
    const f = all[0];
    assert.equal(f.severity, 'error');
    assert.equal(f.href, `/books/${B}/continuity?finding=cf1-bbb`);
    assert.deepEqual(f.target, { kind: 'entry', bookId: B, id: 'maren-hollis' });
    assert.equal(all[2].target, null, 'a structure subject has no page');
    const s = all.find((i) => i.key === 'suggestion:sug_1');
    assert.equal(s.severity, null);
    assert.equal(s.title, 'Suggestion for Arrival');
    assert.equal(s.href, `/books/${B}/continuity?suggestion=sug_1`);
    assert.equal(s.target.kind, 'scene');
    assert.equal(all.find((i) => i.key === 'suggestion:sug_2').target, null, 'a missing target has no link');
    const t = all.find((i) => i.key === 'task:tsk_1');
    assert.equal(t.href, `/books/${B}/tasks?task=tsk_1`);
    assert.equal(t.status, 'open');
    assert.equal(all.filter((i) => i.key === 'task:tsk_1').length, 1, 'a task listed twice is kept once');
  });
  test('filters by source and severity; items with no severity pass the severity filter', () => {
    const all = items();
    assert.equal(m.filterItems(all, { source: ['task'] }).length, 2);
    assert.deepEqual(m.filterItems(all, { source: ['continuity'], severity: ['error'] }).map((i) => i.key), ['continuity:cf1-bbb']);
    assert.equal(m.filterItems(all, { severity: ['error'] }).length, 5);
    assert.equal(m.filterItems(all, {}).length, 7);
  });
  test('counts and summary', () => {
    const c = m.countItems(items());
    assert.deepEqual(c, { total: 7, bySource: { continuity: 3, suggestion: 2, task: 2 }, bySeverity: { error: 1, warning: 1, info: 1 } });
    assert.equal(m.summaryText(items()), '7 items: 1 error, 1 warning, 1 note, 2 suggestions, 2 tasks');
    assert.equal(m.summaryText([]), '0 items');
  });
  test('a source that is not given (module off) adds nothing', () => {
    assert.deepEqual(m.buildQueue(B, { suggestions }).map((i) => i.source), ['suggestion', 'suggestion']);
    assert.deepEqual(m.buildQueue(B, {}), []);
  });
  test('filter state round-trips through the query string', () => {
    assert.deepEqual(m.parseQueueSearch('?source=task&source=continuity&severity=error&severity=bogus'), { source: ['continuity', 'task'], severity: ['error'], item: null, tab: 'open', pass: null, inPass: true });
    assert.equal(m.queueSearch({ source: ['task'], severity: [] }), '?source=task');
    assert.equal(m.queueSearch({ source: m.SOURCES, severity: m.SEVERITIES }), '');
    assert.deepEqual(m.toggleValue([], m.SOURCES, 'task', false), ['continuity', 'suggestion']);
    assert.deepEqual(m.toggleValue(['task'], m.SOURCES, 'task', false), []);
  });
});

describe('Review queue page', () => {
  test('classic: one main, the list, links, summary and the style row', () => {
    const markup = html(h(m.ReviewQueueView, { bookId: B, sources: src() }));
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.equal(text(all.find((n) => n.tag === 'h1')), 'Review queue');
    assert.equal(rows(markup).length, 7);
    assert.match(markup, /7 items: 1 error, 1 warning/);
    assert.match(markup, /href="\/books\/salt-orchard\/style"/);
    assert.match(markup, /href="\/books\/salt-orchard\/queue\?item=continuity%3Acf1-bbb"/);
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('filter state in the URL narrows the list', () => {
    const markup = html(h(m.ReviewQueueView, { bookId: B, search: '?source=task', sources: src() }));
    assert.equal(rows(markup).length, 2);
    assert.match(markup, /2 of 7 items/);
  });
  test('one source failing shows one line and the others still list; module off omits with no error', () => {
    const markup = html(h(m.ReviewQueueView, { bookId: B, sources: src({ continuity: { on: true, loading: false, error: 'boom', data: null }, task: { on: false, loading: false, error: null, data: null } }) }));
    assert.match(markup, /Continuity could not be loaded/);
    assert.ok(!markup.includes('Tasks could not be loaded'));
    assert.equal(rows(markup).length, 2);
    assert.ok(!markup.includes('Revision tasks'));
  });
  test('empty says Nothing to review', () => {
    const empty = { continuity: { on: true, loading: false, error: null, data: { findings: [] } }, suggestion: { on: true, loading: false, error: null, data: { suggestions: [] } }, task: { on: true, loading: false, error: null, data: [{ tasks: [] }, { tasks: [] }] } };
    assert.match(html(h(m.ReviewQueueView, { bookId: B, sources: empty })), /Nothing to review/);
  });
  test('inside StudioShell: one main, filters section labelled Queue filters, audit clean', () => {
    const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
    const location = { pathname: `/books/${B}/queue`, search: '', hash: '' };
    const page = h(m.ReviewQueueView, { bookId: B, sources: src() });
    const markup = html(
      h(m.PrefsProvider, null, h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: null, bookId: B, tab: 'queue', location, inlineRegions: true }, page)))),
    );
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    const section = all.find((n) => n.tag === 'section' && n.attrs['aria-label'] === 'Queue filters');
    assert.ok(section, 'filters section');
    assert.equal([...walk(section)].filter((n) => n.tag === 'input' && n.attrs.type === 'checkbox').length, 6);
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
});
