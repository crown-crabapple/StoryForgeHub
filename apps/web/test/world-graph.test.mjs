// V3 Phase 4: World > Graph (model, connections view, page in classic and studio) and the entry inspector's "In the story" section.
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
const BOOK = 'book_1';
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/world/graph-model.js', '/src/world/story-model.js', '/src/world/WorldGraph.jsx', '/src/world/EntryStory.jsx', '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const node = (id, kind, name) => ({ id, kind, type: kind === 'entry' ? 'character' : null, name });
function bigGraph(n) {
  const nodes = [node('c', 'entry', 'Mara')];
  const edges = [];
  for (let i = 0; i < n; i += 1) {
    const id = `s${String(i).padStart(3, '0')}`;
    nodes.push(node(id, 'scene', `Scene ${String(i).padStart(3, '0')}`));
    edges.push({ from: id, to: 'c', kind: 'inferred', rel: 'mention', source: { path: 'x', location: '' }, count: 2 });
  }
  return { nodes, edges };
}
const small = {
  nodes: [node('c', 'entry', 'Mara'), node('e1', 'entry', 'Tobin'), node('s1', 'scene', 'Harbour'), node('t1', 'thread', 'The key')],
  edges: [
    { from: 'c', to: 'e1', kind: 'explicit', rel: 'related', label: 'childhood friend', source: { path: 'a', location: 'related[0]' } },
    { from: 's1', to: 'c', kind: 'inferred', rel: 'mention', source: { path: 'b', location: '' }, count: 3 },
    { from: 's1', to: 'e1', kind: 'inferred', rel: 'mention', source: { path: 'b', location: '' }, count: 1 },
    { from: 'c', to: 't1', kind: 'explicit', rel: 'thread', source: { path: 'a', location: 'threads[0]' } },
  ],
};
const prefsWith = (modules) => ({
  profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
  layers: { library: null, book: null, profile: {} },
  effective: { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} },
  sources: {},
  order: null,
  modules,
  warnings: [],
});

describe('graph model', () => {
  test('parse and href', () => {
    assert.deepEqual(m.parseGraphSearch('?view=connections&node=ent_1'), { view: 'connections', node: 'ent_1' });
    assert.deepEqual(m.parseGraphSearch('?view=nope'), { view: 'relationships', node: null });
    assert.equal(m.graphHref(BOOK), `/books/${BOOK}/graph`);
    assert.equal(m.graphHref(BOOK, { view: 'connections', node: 'a b' }), `/books/${BOOK}/graph?view=connections&node=a%20b`);
  });
  test('neighbourhood caps at 40, keeps the total, and is sorted', () => {
    const hood = m.neighbourhood(bigGraph(63), 'c');
    assert.equal(hood.neighbours.length, 40);
    assert.equal(hood.total, 63);
    assert.equal(m.capNote(hood), 'Showing 40 of 63 connections.');
    assert.equal(hood.neighbours[0].node.id, 's000');
    assert.equal(m.capNote(m.neighbourhood(small, 'c')), null);
    assert.equal(m.neighbourhood(small, 'nope'), null);
  });
  test('layout is deterministic, centre in the middle, first neighbour at the top', () => {
    const a = m.radialLayout(m.neighbourhood(small, 'c'));
    const b = m.radialLayout(m.neighbourhood(small, 'c'));
    assert.deepEqual(a, b);
    assert.equal(a.nodes[0].x, a.width / 2);
    assert.equal(a.nodes[0].y, a.height / 2);
    assert.equal(a.nodes[1].x, a.width / 2);
    assert.ok(a.nodes[1].y < a.height / 2);
    assert.equal(a.lines.length, 3);
  });
  test('explicit lines are solid, inferred dashed; the legend says both', () => {
    const l = m.radialLayout(m.neighbourhood(small, 'c')).lines;
    const byTo = Object.fromEntries(l.map((x) => [x.to, x]));
    assert.equal(byTo.e1.kind, 'explicit'); // a written link wins over the mention
    assert.equal(byTo.e1.dash, '');
    assert.equal(byTo.e1.label, 'childhood friend');
    assert.equal(byTo.s1.kind, 'inferred');
    assert.ok(byTo.s1.dash !== '');
    assert.deepEqual(m.GRAPH_LEGEND.map((x) => x.kind), ['explicit', 'inferred']);
  });
  test('groups by kind, entries first', () => {
    assert.deepEqual(m.groupConnections(m.neighbourhood(small, 'c')).map((g) => g.kind), ['entry', 'scene', 'thread']);
  });
});

describe('connections view', () => {
  test('svg nodes are links with names, edges labelled, legend and list present', () => {
    const html = renderToStaticMarkup(h(m.ConnectionsView, { bookId: BOOK, graph: small, centreId: 'c' }));
    assert.ok(html.includes('aria-label="Entry Tobin"'));
    assert.ok(html.includes('aria-label="Entry Mara (centre)"'));
    assert.ok(html.includes('childhood friend'));
    assert.ok(html.includes('stroke-dasharray="6 4"'));
    assert.ok(html.includes('Written link') && html.includes('Mentioned'));
    assert.ok(html.includes('Connected to Mara'));
    const links = [...walk(parse(html))].filter((n) => n.tag === 'a' && n.attrs.href?.startsWith(`/books/${BOOK}`));
    assert.equal(links.length, 7, 'four svg links plus three list links');
  });
  test('capped list says so', () => {
    const big = renderToStaticMarkup(h(m.ConnectionsView, { bookId: BOOK, graph: bigGraph(50), centreId: 'c' }));
    assert.ok(big.includes('Showing 40 of 50 connections.'));
  });
  test('empty and missing', () => {
    assert.ok(renderToStaticMarkup(h(m.ConnectionsView, { bookId: BOOK, graph: { nodes: [node('c', 'entry', 'Mara')], edges: [] }, centreId: 'c' })).includes('not connected to anything'));
    assert.ok(renderToStaticMarkup(h(m.ConnectionsView, { bookId: BOOK, graph: small, centreId: 'zz' })).includes('not in the story index'));
  });
});

describe('World graph page', () => {
  test('classic: main, h1 Graph, two view buttons with aria-pressed, options in place', () => {
    const markup = renderToStaticMarkup(h(m.WorldGraph, { bookId: BOOK, search: '' }));
    const all = [...walk(parse(markup))];
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.ok(markup.includes('<h1>Graph</h1>'));
    const btns = all.filter((n) => n.tag === 'button' && n.attrs['aria-pressed'] !== undefined);
    assert.deepEqual(btns.map((b) => b.attrs['aria-pressed']), ['true', 'false']);
    assert.ok(!markup.includes('studio-explorer-page'));
  });
  test('connections without a node asks to pick one', () => {
    const markup = renderToStaticMarkup(h(m.WorldGraph, { bookId: BOOK, search: '?view=connections' }));
    assert.ok(markup.includes('Pick a character'));
    assert.ok(markup.includes('Show connections of'));
  });
  test('studio: options are in the "Graph options" explorer section; clean audit', () => {
    const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
    const markup = renderToStaticMarkup(
      h(m.PrefsProvider, { initial: prefsWith({}) }, h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: null, bookId: BOOK, tab: 'world', location: { pathname: `/books/${BOOK}/graph`, search: '', hash: '' }, inlineRegions: true }, h(m.WorldGraph, { bookId: BOOK, search: '' }))))),
    );
    const all = [...walk(parse(markup))];
    const sec = all.find((n) => n.tag === 'section' && n.attrs['aria-label'] === 'Graph options');
    assert.ok(sec, 'Graph options section');
    assert.ok([...walk(sec)].some((n) => n.tag === 'button' && n.attrs['aria-pressed'] === 'true'));
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main'], page: true }), []);
  });
});

describe('entry story', () => {
  const entry = { id: 'e_mara', name: 'Mara', type: 'character' };
  const events = [
    { event: 'Ch 3', event_id: 'x', chapter: 3, subject: { id: 'e_mara', name: 'Mara' }, kind: 'lost', value: 'the key' },
    { event: 'Ch 1', event_id: 'y', chapter: 1, subject: { id: 'e_mara', name: 'Mara' }, kind: 'location', value: 'harbour' },
    { event: 'Ch 2', event_id: 'z', chapter: 2, subject: { id: 'other' }, kind: 'died' },
  ];
  test('state changes filtered to the entry and ordered by chapter', () => {
    assert.deepEqual(m.entryStateChanges(events, 'e_mara'), [
      { chapter: 1, kind: 'location', value: 'harbour' },
      { chapter: 3, kind: 'lost', value: 'the key' },
    ]);
    assert.deepEqual(m.chapterList([{ chapter: 2 }, { chapter: 1 }, { chapter: 2 }]), [1, 2]);
    assert.equal(m.latestChapter([1, 2]), 2);
    assert.equal(m.latestChapter([]), null);
  });
  test('renders facts, state changes, selector and the ledger link', () => {
    const knowledge = { facts: [{ fact: 'the-vault', text: 'The vault is empty', how: 'learns', chapter: 2 }] };
    const markup = renderToStaticMarkup(h(m.EntryStoryView, { bookId: BOOK, entry, chapters: [1, 2, 3], at: 3, onAt: () => {}, knowledge, events }));
    assert.ok(markup.includes('In the story') && markup.includes('Knows by chapter') && markup.includes('State changes'));
    assert.ok(markup.includes('The vault is empty') && markup.includes('chapter 2'));
    assert.ok(markup.includes('Chapter 1: location') && markup.includes('Chapter 3: lost'));
    assert.ok(markup.includes('Record knowledge in the AI Workspace ledger'));
    assert.ok(!markup.includes('Chapter 2: died'));
    assert.deepEqual(audit(`<main id="main">${markup}</main>`, { landmarks: ['main'] }), []);
  });
  test('hidden for a non-character entry', () => {
    assert.equal(renderToStaticMarkup(h(m.EntryStory, { bookId: BOOK, entry: { ...entry, type: 'location' }, chapters: [] })), '');
  });
  test('shown for a character', () => {
    assert.ok(renderToStaticMarkup(h(m.EntryStory, { bookId: BOOK, entry, chapters: [{ chapter: 1 }] })).includes('In the story'));
  });
  test('hidden when the workspace module is off', () => {
    const prefs = prefsWith({ workspace: { on: false, source: 'profile', locked: false } });
    assert.ok(!renderToStaticMarkup(h(m.PrefsProvider, { initial: prefs }, h(m.EntryStory, { bookId: BOOK, entry, chapters: [] }))).includes('In the story'));
  });
});
