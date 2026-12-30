// The Review queue in the editorial studio layout: derived id labels, the Resolved merge, tab counts, stat tiles, Apply & next ordering, the proposal panel, the inspector, empty states, and that the buttons call the existing writes.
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
const SCENE = 'scene_01J0000000000000000000000A';

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/revise/model.js', '/src/revise/actions.js', '/src/revise/ReviewQueue.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const finding = (over = {}) => ({
  fingerprint: 'cf1-bbb',
  rule: 'CF1',
  severity: 'error',
  title: 'Eyes differ',
  message: 'Grey versus green.',
  subject: { kind: 'entry', id: 'maren-hollis', name: 'Maren' },
  sources: [{ role: 'text', kind: 'scene', id: SCENE, file: 'manuscript/ch1/arrival.md', heading: 'Arrival', location: 'line 4', line: 7, range: { from: 4, to: 9 }, excerpt: 'green eyes' }],
  related: [],
  ...over,
});
const continuity = { findings: [finding(), finding({ fingerprint: 'tl1-aaa', rule: 'TL1', severity: 'warning', title: 'Zed is in two places', sources: [] })], suppressed: [{ finding: finding({ fingerprint: 'old-1', title: 'Old finding' }), exception: { slug: 'old' } }] };
const sug = (over = {}) => ({ id: 'sug_1', target: SCENE, target_kind: 'scene', target_title: 'Arrival', target_missing: false, pending: 1, rationale: 'Tighten it', status: 'pending', created: '2026-01-02T00:00:00Z', hunks: [], ...over });
const suggestions = { suggestions: [sug(), sug({ id: 'sug_2', rationale: 'Cut a clause', created: '2026-01-03T00:00:00Z' })] };
const decided = { suggestions: [sug({ id: 'sug_0', status: 'accepted', pending: 0, created: '2026-01-01T00:00:00Z' }), sug({ id: 'sug_9', status: 'declined', pending: 0, created: '2026-01-04T00:00:00Z' })] };
const open = { tasks: [{ id: 'tsk_1', title: 'Fix the ending', status: 'open', created: '2026-01-01', source: { kind: 'manual' }, labels: [], targets: [{ id: SCENE, line: 3, quote: 'the ending' }] }] };
const done = { tasks: [{ id: 'tsk_0', title: 'Old task', status: 'done', created: '2025-12-01', source: { kind: 'manual' }, labels: [], targets: [] }] };
const detail = { ...sug(), hunks: [{ id: 'h1', status: 'pending', line: 7, lines: 1, originalLines: ['She had green eyes.'], newLines: ['Her eyes were grey, quick and wary.'] }], new_file: false };

const src = (over = {}) => ({
  continuity: { on: true, loading: false, error: null, data: continuity },
  suggestion: { on: true, loading: false, error: null, data: suggestions },
  task: { on: true, loading: false, error: null, data: [open, { tasks: [] }] },
  suggestionDecided: { loading: false, data: decided },
  taskDone: { loading: false, data: done },
  ...over,
});
const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();
const view = (props = {}) => html(h(m.ReviewQueueView, { bookId: B, sources: src(), ...props }));
const buttons = (markup) => nodes(markup).filter((n) => n.tag === 'button').map(text);

describe('studio model', () => {
  const model = () => m.buildQueueModel(B, { continuity, suggestions, tasks: [open], decided, done });
  test('Studio previews a stable visible item, respecting filters, deep links and loading', () => {
    const queue = model();
    const filters = m.parseQueueSearch('');
    const first = m.previewKey(queue, filters, null, false);
    assert.equal(first, queue.open[0].key);
    assert.equal(m.previewKey(queue, filters, null, true), null);
    assert.equal(m.previewKey(queue, filters, queue.open[1].key, false), queue.open[1].key);
    assert.equal(m.previewKey(queue, { ...filters, item: 'task:deleted' }, first, true), 'task:deleted');
    assert.equal(m.previewKey(queue, { ...filters, source: ['task'] }, first, false), 'task:tsk_1');
    assert.equal(m.previewKey(queue, { ...filters, tab: 'resolved' }, first, false), queue.resolved[0].key);
    assert.equal(m.previewKey({ ...queue, open: [] }, filters, first, false), null);
  });
  test('id labels are derived per source, oldest first, and are the same for open and resolved items', () => {
    const all = model().all;
    const label = (key) => all.find((i) => i.key === key).label;
    assert.equal(label('suggestion:sug_0'), 'S-1');
    assert.equal(label('suggestion:sug_1'), 'S-2');
    assert.equal(label('suggestion:sug_2'), 'S-3');
    assert.equal(label('suggestion:sug_9'), 'S-4');
    assert.equal(label('task:tsk_0'), 'T-1');
    assert.equal(label('task:tsk_1'), 'T-2');
    assert.ok(all.filter((i) => i.source === 'continuity').every((i) => /^C-\d+$/.test(i.label)));
    assert.equal(new Set(all.map((i) => i.label)).size, all.length, 'no two items share a label');
  });
  test('resolved merges decided suggestions, dismissed findings and done tasks; open stays as before', () => {
    const { open: o, resolved } = model();
    assert.equal(o.length, 5);
    assert.deepEqual(resolved.map((i) => i.key).sort(), ['continuity:old-1', 'suggestion:sug_0', 'suggestion:sug_9', 'task:tsk_0']);
    assert.deepEqual(Object.fromEntries(resolved.map((i) => [i.key, i.outcome])), { 'continuity:old-1': 'Dismissed', 'suggestion:sug_0': 'Accepted', 'suggestion:sug_9': 'Declined', 'task:tsk_0': 'Done' });
    assert.ok(resolved.every((i) => i.resolved) && o.every((i) => !i.resolved));
  });
  test('a source that cannot list resolved items adds none', () => {
    const none = m.buildQueueModel(B, { continuity: { findings: continuity.findings }, suggestions, tasks: [open] });
    assert.equal(none.resolved.length, 0);
    assert.equal(m.buildQueueModel(B, { suggestions, decided }).resolved.length, 2);
  });
  test('tab counts follow the filters; tab items; tab from the URL', () => {
    const md = model();
    assert.deepEqual(m.tabCounts(md), { open: 5, deferred: 0, resolved: 4, all: 9 });
    assert.deepEqual(m.tabCounts(md, { source: ['suggestion'] }), { open: 2, deferred: 0, resolved: 2, all: 4 });
    assert.equal(m.tabItems(md, 'resolved').length, 4);
    assert.equal(m.tabItems(md, 'all').length, 9);
    assert.equal(m.normalizeTab('bogus'), 'open');
    assert.deepEqual(m.parseQueueSearch('?item=suggestion%3Asug_1&tab=resolved'), { source: [], severity: [], item: 'suggestion:sug_1', tab: 'resolved', pass: null, inPass: true });
    assert.equal(m.parseQueueSearch('?item=bogus:x').item, null);
    assert.equal(m.queueSearch({ item: 'task:tsk_1', tab: 'all' }), '?item=task%3Atsk_1&tab=all');
    assert.equal(m.queueSearch({ tab: 'open' }), '');
  });
  test('stat tiles are real counts', () => {
    const t = Object.fromEntries(m.statTiles(model()).map((x) => [x.key, x]));
    assert.equal(t.open.value, 5);
    assert.equal(t.suggestion.value, 2);
    assert.equal(t.continuity.value, 2);
    assert.equal(t.continuity.meta, '1 error, 1 warning');
    assert.equal(t.task.value, 1);
    assert.equal(t.resolved.value, 4);
    assert.ok(!m.statTiles(model(), ['suggestion']).some((x) => x.key === 'task'), 'a source that is off has no tile');
  });
  test('next item after Apply: next open one in list order, else the one before, else none', () => {
    const list = model().open.filter((i) => i.source === 'suggestion');
    assert.equal(m.nextItemKey(list, 'suggestion:sug_2'), 'suggestion:sug_1', 'last item falls back to the one before');
    assert.equal(m.nextItemKey(list, 'suggestion:sug_1'), 'suggestion:sug_2');
    assert.equal(m.nextItemKey([list[0]], list[0].key), null);
    assert.equal(m.nextItemKey(list, 'gone'), list[0].key);
  });
  test('word counts, proposal sides and the pager', () => {
    assert.equal(m.wordCount('  one two\nthree '), 3);
    assert.equal(m.wordCount(''), 0);
    assert.equal(m.wordsLabel(1), '1 word');
    const sides = m.proposalSides(detail);
    assert.deepEqual([sides.originalWords, sides.suggestedWords, sides.hunks], [4, 7, 1]);
    assert.equal(m.proposalSides(null).originalWords, 0);
    const list = model().open.filter((i) => i.source === 'suggestion');
    assert.deepEqual(m.suggestionPager(list, 'suggestion:sug_1'), { n: 1, total: 2, prev: null, next: 'suggestion:sug_2' });
    assert.deepEqual(m.suggestionPager(list, 'suggestion:sug_2'), { n: 2, total: 2, prev: 'suggestion:sug_1', next: null });
    assert.equal(m.suggestionPager(list, 'suggestion:sug_0').n, 0);
  });
  test('a finding carries its explanation, evidence and linked context; an unknown rule has no explanation', () => {
    const f = model().all.find((i) => i.key === 'continuity:cf1-bbb');
    assert.match(f.explanation, /codex field/);
    assert.equal(f.evidence[0].text, 'green eyes');
    assert.equal(f.sceneHref, `/books/${B}?scene=${SCENE}`);
    assert.ok(f.links.length >= 2);
    assert.equal(m.contextSource(f).line, 7);
    const odd = m.continuityItems(B, { findings: [finding({ rule: 'ZZ9' })] })[0];
    assert.equal(odd.explanation, '');
  });
});

describe('studio page', () => {
  test('header, stat tiles, tabs with counts and rows with id labels', () => {
    const markup = view();
    const all = nodes(markup);
    assert.match(markup, /Editorial studio/);
    assert.equal(text(all.find((n) => n.tag === 'h1')), 'Review queue');
    assert.match(markup, /Continuity findings, suggested changes and tasks in one place\./);
    assert.deepEqual(
      all.filter((n) => n.tag === 'li' && n.attrs['data-tile']).map((n) => n.attrs['data-tile']),
      ['open', 'suggestion', 'continuity', 'task', 'deferred', 'resolved'],
    );
    assert.deepEqual(
      all.filter((n) => n.tag === 'a' && n.attrs.class?.includes('rq-tab')).map(text),
      ['Open (5)', 'Deferred (0)', 'Resolved (4)', 'All (9)'],
    );
    assert.match(markup, /Batch actions:/);
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('nothing selected: empty detail state and no inspector', () => {
    const markup = view();
    assert.match(markup, /Select an item from the list/);
    assert.ok(!markup.includes('Editorial inspector'));
    assert.ok(!buttons(markup).includes('Dismiss'));
  });
  test('the Resolved tab lists resolved items with their outcome; its empty state', () => {
    const markup = view({ search: '?tab=resolved' });
    const items = nodes(markup).filter((n) => n.tag === 'li' && n.attrs['data-key']);
    assert.equal(items.length, 4);
    assert.match(markup, /Dismissed/);
    assert.match(markup, /Accepted/);
    const empty = view({ search: '?tab=resolved', sources: src({ suggestionDecided: { loading: false, data: { suggestions: [] } }, taskDone: { loading: false, data: { tasks: [] } }, continuity: { on: true, loading: false, error: null, data: { findings: [] } } }) });
    assert.match(empty, /Nothing resolved yet/);
    assert.match(empty, /Resolved \(0\)/);
  });
  test('a selected suggestion: proposal panel with word counts and pager, and the inspector with Apply & next', () => {
    const markup = view({ search: '?item=suggestion%3Asug_1', suggestion: { data: detail, loading: false, error: null } });
    const all = nodes(markup);
    assert.match(markup, /Proposed revision/);
    assert.match(markup, /Original \(4 words\)/);
    assert.match(markup, /Suggested \(7 words\)/);
    assert.match(markup, /1 of 2/);
    assert.match(markup, /<mark>She had green eyes\.<\/mark>/);
    assert.deepEqual(
      buttons(markup).filter((b) => ['Accept', 'Decline', 'Compare', 'Apply & next'].includes(b)),
      ['Accept', 'Decline', 'Compare', 'Accept', 'Decline', 'Apply & next'],
    );
    assert.ok(all.some((n) => n.tag === 'a' && text(n) === 'Open in scene' && n.attrs.href === `/books/${B}?scene=${SCENE}`));
    assert.ok(all.some((n) => n.tag === 'a' && text(n) === 'Next'));
    assert.ok(!all.some((n) => n.tag === 'a' && text(n) === 'Previous'), 'no Previous on the first one');
    for (const w of ['Summary', 'Evidence', 'Linked context', 'Review actions']) assert.ok(all.some((n) => n.tag === 'h3' && text(n) === w), w);
    assert.ok(!all.some((n) => n.tag === 'h3' && text(n) === 'Why it matters'), 'a suggestion has no rule explanation');
    assert.ok(all.some((n) => n.tag === 'blockquote' && text(n) === 'She had green eyes.'));
    assert.ok(all.some((n) => n.tag === 'li' && n.attrs.class?.includes('rq-selected')));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('Compare shows a line diff of the two sides', () => {
    const markup = view({ search: '?item=suggestion%3Asug_1', suggestion: { data: detail, loading: false, error: null }, compare: true });
    const table = nodes(markup).find((n) => n.tag === 'table');
    assert.ok(table);
    assert.match(text(table), /She had green eyes\./);
    assert.match(text(table), /Her eyes were grey, quick and wary\./);
    assert.ok(!view({ search: '?item=suggestion%3Asug_1', suggestion: { data: detail, loading: false, error: null } }).includes('Line comparison'));
  });
  test('a selected finding: evidence on the paper, Dismiss, Why it matters, no Apply & next', () => {
    const markup = view({ search: '?item=continuity%3Acf1-bbb' });
    const all = nodes(markup);
    assert.ok(all.some((n) => n.tag === 'mark' && text(n) === 'green eyes'));
    assert.ok(buttons(markup).includes('Dismiss'));
    assert.ok(!buttons(markup).includes('Apply & next'));
    assert.ok(all.some((n) => n.tag === 'h3' && text(n) === 'Why it matters'));
    assert.match(markup, /High/);
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('the finding excerpt marks the evidence range inside the loaded context line', () => {
    const context = { lines: [{ n: 6, text: 'Before.' }, { n: 7, text: 'Her green eyes met his.' }] };
    const markup = view({ search: '?item=continuity%3Acf1-bbb', context });
    assert.match(markup, /Her <mark>green<\/mark> eyes met his\./);
  });
  test('a selected task: details, Mark done, link to the scene', () => {
    const markup = view({ search: '?item=task%3Atsk_1' });
    assert.ok(buttons(markup).includes('Mark done'));
    assert.ok(nodes(markup).some((n) => n.tag === 'mark' && text(n) === 'the ending'));
    assert.match(markup, /Open in scene/);
  });
  test('a resolved item is shown with its outcome and no write buttons', () => {
    const markup = view({ search: '?tab=resolved&item=suggestion%3Asug_0', suggestion: { data: detail, loading: false, error: null } });
    assert.ok(!buttons(markup).some((b) => ['Accept', 'Decline', 'Dismiss', 'Mark done', 'Apply & next'].includes(b)));
    assert.match(markup, /Accepted/);
  });
  test('the batch actions are accept, decline and defer', () => {
    const markup = view({ selected: ['sug_1'] });
    assert.deepEqual(buttons(markup).filter((b) => b.endsWith('selected')), ['Accept selected', 'Decline selected', 'Defer selected']);
  });
});

describe('studio actions call the existing writes', () => {
  const calls = [];
  const make = (over = {}) => {
    calls.length = 0;
    const list = m.buildQueueModel(B, { suggestions, continuity, tasks: [open] }).open.filter((i) => i.source === 'suggestion');
    return m.createActions({
      bookId: B,
      decide: async (id, decision) => {
        calls.push(['decide', id, decision]);
        return true;
      },
      acknowledge: (f) => calls.push(['acknowledge', f.fingerprint]),
      send: async (r) => {
        calls.push(['send', r]);
        return { status: 200, json: {} };
      },
      list: () => list,
      select: (k) => calls.push(['select', k]),
      onChanged: () => calls.push(['changed']),
      copy: (t) => calls.push(['copy', t]),
      ...over,
    });
  };
  const item = (key) => m.buildQueueModel(B, { suggestions, continuity, tasks: [open] }).open.find((i) => i.key === key);

  test('accept and decline are the suggestion decisions', async () => {
    const a = make();
    await a.accept(item('suggestion:sug_1'));
    await a.decline(item('suggestion:sug_2'));
    assert.deepEqual(calls, [['decide', 'sug_1', 'accept'], ['decide', 'sug_2', 'decline']]);
  });
  test('Apply & next accepts, then selects the next open item', async () => {
    const a = make();
    assert.equal(await a.applyNext(item('suggestion:sug_1')), true);
    assert.deepEqual(calls, [['decide', 'sug_1', 'accept'], ['select', 'suggestion:sug_2']]);
  });
  test('Apply & next selects nothing when the accept failed, and clears the selection after the last one', async () => {
    const failing = make({ decide: async () => false });
    assert.equal(await failing.applyNext(item('suggestion:sug_1')), false);
    assert.deepEqual(calls, []);
    const last = make({ list: () => [item('suggestion:sug_1')] });
    await last.applyNext(item('suggestion:sug_1'));
    assert.deepEqual(calls, [['decide', 'sug_1', 'accept'], ['select', null]]);
  });
  test('Dismiss opens the acknowledge flow with the finding; Mark done sends the tasks status request; copy copies', async () => {
    const a = make();
    a.dismiss(item('continuity:cf1-bbb'));
    const r = await a.done(item('task:tsk_1'));
    a.copy('green eyes');
    assert.deepEqual(r, { ok: true, error: null });
    assert.deepEqual(calls, [
      ['acknowledge', 'cf1-bbb'],
      ['send', { method: 'POST', url: `/api/books/${B}/tasks/tsk_1/status`, body: { status: 'done' } }],
      ['changed'],
      ['copy', 'green eyes'],
    ]);
  });
  test('a refused Mark done says why and does not reload', async () => {
    const a = make({ send: async () => ({ status: 404, json: null }) });
    const r = await a.done(item('task:tsk_1'));
    assert.equal(r.ok, false);
    assert.match(r.error, /not there any more/);
    assert.ok(!calls.some((c) => c[0] === 'changed'));
  });
});
