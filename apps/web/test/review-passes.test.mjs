// The Review queue's Defer and Editorial passes: the pure helpers, the request builders, and the rendered Deferred tab, pass header, objectives and chapter list.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
const B = 'salt-orchard';

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/revise/model.js', '/src/revise/actions.js', '/src/revise/ReviewQueue.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const finding = (over = {}) => ({ fingerprint: 'cf1-bbb', rule: 'CF1', severity: 'error', title: 'Eyes differ', message: 'Grey versus green.', subject: { kind: 'entry', id: 'maren-hollis', name: 'Maren' }, sources: [], related: [], ...over });
const continuity = { findings: [finding(), finding({ fingerprint: 'tl1-aaa', rule: 'TL1', severity: 'warning', title: 'Zed is in two places' })], suppressed: [{ finding: finding({ fingerprint: 'old-1', title: 'Old finding' }), exception: { slug: 'old' } }] };
const open = { tasks: [{ id: 'tsk_1', title: 'Fix the ending', status: 'open', created: '2026-01-01', source: { kind: 'manual' }, labels: [], targets: [] }] };
const src = (over = {}) => ({
  continuity: { on: true, loading: false, error: null, data: continuity },
  suggestion: { on: true, loading: false, error: null, data: { suggestions: [] } },
  task: { on: true, loading: false, error: null, data: [open, { tasks: [] }] },
  suggestionDecided: { loading: false, data: { suggestions: [] } },
  taskDone: { loading: false, data: { tasks: [] } },
  deferred: { loading: false, data: { deferred: [{ ref: 'continuity:tl1-aaa', at: '2026-02-01T00:00:00Z' }, { ref: 'task:gone', at: '2026-02-01T00:00:00Z' }] } },
  ...over,
});
const chapters = [
  { id: 'chap_1', label: 'Chapter 1', title: 'Arrival' },
  { id: 'chap_2', label: 'Chapter 2', title: 'Storm' },
  { id: 'chap_3', label: 'Chapter 3', title: '' },
  { id: 'chap_4', label: 'Chapter 4', title: 'End' },
];
const pass = (over = {}) => ({ id: 'pass_1', slug: 'first-read', title: 'First read', status: 'active', created: '2026-02-01', goals: [{ text: 'Check eye colour', done: true }, { text: 'Trim chapter 2', done: false }], chapters_reviewed: ['chap_1', 'chap_2', 'chap_gone'], items: ['continuity:cf1-bbb', 'continuity:old-1', 'task:nothing'], sha256: 'abc', ...over });
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();
const nodes = (markup) => [...walk(parse(markup))];
const view = (props = {}) => renderToStaticMarkup(h(m.ReviewQueueView, { bookId: B, sources: src(), ...props }));
const model = () => m.buildQueueModel(B, { continuity, tasks: [open], deferred: { deferred: [{ ref: 'continuity:tl1-aaa' }, { ref: 'task:gone' }] } });

describe('deferred split', () => {
  test('deferred items leave Open and fill the Deferred tab; refs with no item are ignored', () => {
    const mod = model();
    assert.deepEqual(mod.open.map((i) => i.key).sort(), ['continuity:cf1-bbb', 'task:tsk_1']);
    assert.deepEqual(mod.deferred.map((i) => i.key), ['continuity:tl1-aaa']);
    assert.equal(mod.deferred[0].deferred, true);
    assert.equal(mod.all.length, 4);
    assert.deepEqual(m.tabCounts(mod), { open: 2, deferred: 1, resolved: 1, all: 4 });
    assert.deepEqual(m.tabItems(mod, 'deferred').map((i) => i.key), ['continuity:tl1-aaa']);
    assert.equal(m.statTiles(mod).find((t) => t.key === 'deferred').value, 1);
    assert.equal(m.statTiles(mod).find((t) => t.key === 'open').value, 2);
  });
  test('splitDeferred accepts the API answer or a plain list of refs', () => {
    const items = [{ key: 'a:1' }, { key: 'a:2' }];
    assert.deepEqual(m.splitDeferred(items, { deferred: [{ ref: 'a:2' }] }).deferred.map((i) => i.key), ['a:2']);
    assert.deepEqual(m.splitDeferred(items, ['a:1']).open.map((i) => i.key), ['a:2']);
    assert.equal(m.splitDeferred(items, null).deferred.length, 0);
  });
  test('the tab is read from and written to the URL, between Open and Resolved', () => {
    assert.deepEqual(m.TABS, ['open', 'deferred', 'resolved', 'all']);
    assert.equal(m.parseQueueSearch('?tab=deferred').tab, 'deferred');
    assert.equal(m.queueSearch({ tab: 'deferred' }), '?tab=deferred');
  });
  test('Defer selects the next item and Reopen too, after the write went through', async () => {
    const sent = [];
    const picked = [];
    const mod = model();
    const a = m.createActions({
      bookId: B,
      decide: async () => true,
      acknowledge: () => {},
      send: async (r) => (sent.push(r), { status: 200, json: { ok: true } }),
      list: () => mod.open,
      select: (k) => picked.push(k),
      onChanged: () => picked.push('changed'),
    });
    const r = await a.defer(mod.open[0]);
    assert.equal(r.ok, true);
    assert.deepEqual(sent[0], { method: 'POST', url: `/api/books/${B}/review/defer`, body: { ref: mod.open[0].key } });
    assert.deepEqual(picked, ['changed', mod.open[1].key]);
    const bad = m.createActions({ bookId: B, decide: async () => true, acknowledge: () => {}, send: async () => ({ status: 500, json: { code: 'X', message: 'Nope' } }), list: () => mod.open, select: (k) => picked.push(k) });
    assert.deepEqual(await bad.reopen(mod.open[0]), { ok: false, error: 'Nope' });
  });
});

describe('request builders', () => {
  test('defer, reopen and the pass routes', () => {
    assert.equal(m.deferredUrl(B), `/api/books/${B}/review/deferred`);
    assert.deepEqual(m.reopenRequest(B, 'task:t1'), { method: 'POST', url: `/api/books/${B}/review/reopen`, body: { ref: 'task:t1' } });
    assert.deepEqual(m.createPassRequest(B, 'Read', ['a']), { method: 'POST', url: `/api/books/${B}/passes`, body: { title: 'Read', goals: ['a'] } });
    assert.deepEqual(m.createPassRequest(B, 'Read'), { method: 'POST', url: `/api/books/${B}/passes`, body: { title: 'Read' } });
    assert.deepEqual(m.updatePassRequest(B, 'first read', { status: 'done' }, 'abc'), { method: 'POST', url: `/api/books/${B}/passes/first%20read`, body: { status: 'done', base_sha256: 'abc' } });
    assert.deepEqual(m.archivePassRequest(B, 'p'), { method: 'POST', url: `/api/books/${B}/passes/p/archive`, body: {} });
  });
  test('a pass update is sent with the sha, and a 409 reloads and says so', async () => {
    const sent = [];
    let changed = 0;
    const acts = m.createPassActions({ bookId: B, send: async (r) => (sent.push(r), { status: 409, json: { code: 'CONFLICT' } }), onChanged: () => (changed += 1) });
    const r = await acts.update(pass(), { goals: [] });
    assert.equal(sent[0].body.base_sha256, 'abc');
    assert.equal(r.ok, false);
    assert.equal(r.conflict, true);
    assert.match(r.error, /changed somewhere else/);
    assert.equal(changed, 1);
    const ok = m.createPassActions({ bookId: B, send: async (r2) => (sent.push(r2), { status: 200, json: { ok: true, sha256: 'z' } }) });
    await ok.addItem(pass(), { key: 'task:t1' });
    assert.deepEqual(sent.at(-1).body.items, ['continuity:cf1-bbb', 'continuity:old-1', 'task:nothing', 'task:t1']);
    await ok.removeItem(pass(), { key: 'continuity:old-1' });
    assert.deepEqual(sent.at(-1).body.items, ['continuity:cf1-bbb', 'task:nothing']);
  });
  test('creating a pass returns its slug', async () => {
    const acts = m.createPassActions({ bookId: B, send: async () => ({ status: 201, json: { id: 'pass_2', slug: 'second' } }) });
    assert.deepEqual(await acts.create(' Second '), { ok: true, slug: 'second', error: null });
  });
});

describe('pass helpers', () => {
  test('progress counts only reviewed chapters that exist in the outline', () => {
    assert.deepEqual(m.passProgress(pass(), chapters), { done: 2, total: 4, percent: 50 });
    assert.deepEqual(m.passProgress(pass(), []), { done: 0, total: 0, percent: 0 });
  });
  test('the outline chapters are those with an id', () => {
    const book = { acts: [{ act: 1, chapters: [{ chapter: 1, label: 'Chapter 1', title: 'A', id: 'chap_1' }, { chapter: 2, label: 'Chapter 2' }] }] };
    assert.deepEqual(m.outlineChapters(book), [{ id: 'chap_1', label: 'Chapter 1', title: 'A' }]);
  });
  test('the pass filter keeps items whose key is in the pass, and tiles count open and resolved ones', () => {
    const mod = model();
    assert.deepEqual(m.passItemFilter(mod.open, pass()).map((i) => i.key), ['continuity:cf1-bbb']);
    assert.equal(m.scopeModel(mod, pass(), false), mod);
    assert.equal(m.scopeModel(mod, null, true), mod);
    assert.deepEqual(m.scopeModel(mod, pass(), true).resolved.map((i) => i.key), ['continuity:old-1']);
    const tiles = m.passTiles(mod, pass(), chapters);
    assert.deepEqual(tiles.map((t) => [t.key, t.value]), [['pass-progress', '50%'], ['pass-findings', 1], ['pass-resolved', 1], ['pass-chapters', '2 / 4']]);
    assert.equal(tiles[0].meta, 'Chapters reviewed 2 / 4 (50%)');
  });
  test('goal edits are immutable and ignore empty text', () => {
    const g = pass().goals;
    assert.deepEqual(m.toggleGoal(g, 1).map((x) => x.done), [true, true]);
    assert.equal(g[1].done, false);
    assert.deepEqual(m.addGoal(g, '  Polish ').at(-1), { text: 'Polish', done: false });
    assert.equal(m.addGoal(g, '  '), g);
    assert.equal(m.editGoal(g, 0, 'New text')[0].text, 'New text');
    assert.equal(m.editGoal(g, 0, ' ')[0].text, 'Check eye colour');
    assert.equal(m.removeGoal(g, 0).length, 1);
    assert.deepEqual(m.withChapter(['a'], 'b', true), ['a', 'b']);
    assert.deepEqual(m.withChapter(['a', 'b'], 'a', false), ['b']);
    assert.deepEqual(m.withItem(['a'], 'a', true), ['a']);
  });
  test('?pass= and ?inpass=0 round-trip', () => {
    assert.equal(m.parseQueueSearch('?pass=first-read').pass, 'first-read');
    assert.equal(m.parseQueueSearch('?pass=first-read').inPass, true);
    assert.equal(m.parseQueueSearch('?pass=first-read&inpass=0').inPass, false);
    assert.equal(m.parseQueueSearch('?pass=../x').pass, null);
    assert.equal(m.queueSearch({ pass: 'first-read' }), '?pass=first-read');
    assert.equal(m.queueSearch({ pass: 'first-read', inPass: false }), '?pass=first-read&inpass=0');
    assert.equal(m.queueSearch({ inPass: false }), '');
  });
});

describe('rendering', () => {
  test('the Deferred tab and its count; the deferred item is listed there with Reopen', () => {
    const tabs = nodes(view()).filter((n) => n.tag === 'a' && /\((\d+)\)$/.test(text(n))).map(text);
    assert.deepEqual(tabs, ['Open (2)', 'Deferred (1)', 'Resolved (1)', 'All (4)']);
    const markup = view({ search: '?tab=deferred&item=continuity:tl1-aaa' });
    assert.match(markup, /Zed is in two places/);
    assert.doesNotMatch(markup, /Eyes differ/);
    const buttons = nodes(markup).filter((n) => n.tag === 'button').map(text);
    assert.ok(buttons.includes('Reopen'));
    assert.ok(!buttons.some((b) => b.includes('Defer')));
  });
  test('open items offer Defer in the detail panel and the inspector', () => {
    const markup = view({ search: '?item=continuity:cf1-bbb' });
    const defers = nodes(markup).filter((n) => n.tag === 'button' && text(n).includes('Defer'));
    assert.equal(defers.length, 2);
    assert.match(markup, /data-tile="deferred"/);
  });
  test('Defer selected is in the batch footer of suggestions', () => {
    const sug = { id: 'sug_1', target: 'scene_01J0000000000000000000000A', target_kind: 'scene', target_title: 'Arrival', pending: 1, rationale: 'Tighten', status: 'pending', created: '2026-01-02', hunks: [] };
    const markup = view({ sources: src({ suggestion: { on: true, loading: false, error: null, data: { suggestions: [sug] } } }) });
    assert.ok(nodes(markup).some((n) => n.tag === 'button' && text(n) === 'Defer selected'));
  });
  test('the explorer lists passes with progress, done ones collapsed, and + New pass', () => {
    const passes = [pass(), pass({ id: 'pass_2', slug: 'old', title: 'Old pass', status: 'done', chapters_reviewed: [], goals: [], items: [] })];
    const markup = view({ passes, chapters });
    assert.match(markup, /First read/);
    assert.match(markup, /50%/);
    assert.match(markup, /<details[^>]*class="rq-pass-done"/);
    assert.match(markup, /Done \(1\)/);
    assert.match(markup, /href="\/books\/salt-orchard\/queue\?pass=first-read"/);
    assert.ok(nodes(markup).some((n) => n.tag === 'button' && text(n) === '+ New pass'));
    assert.doesNotMatch(markup, /Pass objectives/);
  });
  test('a selected pass: the pass header, tiles, objectives, chapters, and the In pass filter', () => {
    const markup = view({ passes: [pass()], chapters, search: '?pass=first-read' });
    const ns = nodes(markup);
    const h1 = ns.find((n) => n.tag === 'h1');
    assert.equal(text(h1), 'First read');
    assert.match(markup, /Editorial studio/);
    const status = ns.find((n) => n.tag === 'button' && text(n) === 'In progress');
    assert.ok(status);
    assert.ok(ns.some((n) => n.tag === 'button' && (n.attrs?.['aria-label'] ?? '') === 'Pass menu'));
    assert.match(markup, /Chapters reviewed 2 \/ 4 \(50%\)/);
    assert.match(markup, /data-tile="pass-findings"/);
    assert.match(markup, /Pass objectives/);
    assert.match(markup, /Check eye colour/);
    assert.match(markup, /Trim chapter 2/);
    const boxes = ns.filter((n) => n.tag === 'input' && n.attrs?.type === 'checkbox');
    assert.ok(boxes.length >= 6);
    assert.match(markup, /Chapter 3/);
    assert.match(markup, /In pass/);
    // In pass is on: only the item in the pass shows in the list
    const list = ns.find((n) => n.tag === 'ul' && n.attrs?.['aria-label'] === 'Items to review');
    assert.ok(list);
    assert.match(text(list), /Eyes differ/);
    assert.doesNotMatch(text(list), /Fix the ending/);
  });
  test('the In pass filter off lists every open item, and Add to pass / Remove from pass follow membership', () => {
    const off = view({ passes: [pass()], chapters, search: '?pass=first-read&inpass=0&item=task:tsk_1' });
    assert.match(off, /Fix the ending/);
    assert.ok(nodes(off).some((n) => n.tag === 'button' && text(n) === 'Add to pass'));
    const on = view({ passes: [pass()], chapters, search: '?pass=first-read&item=continuity:cf1-bbb' });
    assert.ok(nodes(on).some((n) => n.tag === 'button' && text(n) === 'Remove from pass'));
  });
  test('without a pass selected an Add to pass… menu lists the passes in progress', () => {
    const markup = view({ passes: [pass(), pass({ slug: 'old', title: 'Old pass', status: 'done' })], chapters, search: '?item=continuity:cf1-bbb' });
    const sel = nodes(markup).filter((n) => n.tag === 'select');
    assert.ok(sel.length >= 1);
    assert.match(text(sel[0]), /Add to pass…/);
    assert.match(text(sel[0]), /First read/);
    assert.doesNotMatch(text(sel[0]), /Old pass/);
  });
  test('a pass that is done shows the Done chip', () => {
    const markup = view({ passes: [pass({ status: 'done' })], chapters, search: '?pass=first-read' });
    assert.ok(nodes(markup).some((n) => n.tag === 'button' && text(n) === 'Done'));
  });
  test('a pass refusal is shown', () => {
    const markup = view({ passes: [pass()], chapters, search: '?pass=first-read', passMessage: 'This pass was changed somewhere else.' });
    assert.match(markup, /changed somewhere else/);
  });
});
