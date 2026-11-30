// The Structure view (Plan mode's landing page): route, mode landing, the pure model (acts, chapter stats, lanes, coverage ...) and the rendered page.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { parseRoute, tabHref } from '../src/routes.js';
import { modeById, modeHref, modeOfRoute, viewHref, viewVisible, visibleViews } from '../src/platform/mode-registry.js';
import { viewKeyForRoute } from '../src/platform/mode-view.js';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/planning/structure/model.js', '/src/planning/structure/StructureView.jsx', '/src/planning/model.js', '/src/prefs/PrefsContext.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const B = 'book_01S5000000000000000000000A';
const scene = (id, chapter, extra = {}) => ({ id, title: `Scene ${id}`, status: 'draft', pov: null, word_count: 100, path: `${id}.md`, act: 1, chapter, ...extra });
const BOOK = {
  id: B,
  title: 'The Salt Orchard',
  acts: [
    { act: 1, label: 'Act 1', title: 'Low Water', chapters: [
      { chapter: 1, label: 'Chapter 1', title: 'The Key', scenes: [scene('S1', 1, { pov: 'maren', word_count: 1200 }), scene('S2', 1, { status: 'revised' })] },
      { chapter: 2, label: 'Chapter 2', title: null, scenes: [scene('S3', 2)] },
    ] },
    { act: 2, label: 'Act 2', title: 'High Tide', chapters: [{ chapter: 3, label: 'Chapter 3', title: 'The Ferry', scenes: [scene('S4', 3)] }] },
  ],
};
const PLANNING = {
  threads: [{ id: 'T1', slug: 'map', title: 'The torn map', status: 'planted', setup: ['S1'], develop: [], payoff: ['S4'], characters: [] }],
  scenes: [{ id: 'S1', summary: 'Maren finds the key.', plot_threads: ['T1'] }, { id: 'S2', summary: '', plot_threads: [] }],
};
const BADGES = { scenes: { S1: { goal: 'Find the key', purpose: null, beats: [{ beat_name: 'Setup' }], milestones: [{ arc_slug: 'maren', name: 'Maren' }] } }, arcs: [], structures: [] };
const ARCS = [{ slug: 'maren', character: { id: 'e_maren', slug: 'maren', name: 'Maren' }, milestones: [{ scene: 'S1' }, { scene: 'S4' }, { scene: 'GONE' }] }, { slug: 'pell', character: { id: 'e_pell', slug: 'pell', name: 'Pell' }, milestones: [] }];
const CLUES = [{ slug: 'torn-map', fact: 'The map is torn', planted: [{ id: 'S1' }], revealed: { id: 'S4' } }, { slug: 'other', fact: 'Elsewhere', planted: [{ id: 'S4' }], revealed: null }];
const TIMELINE = { events: [
  { id: 'E1', title: 'The storm', when: 'Spring', order: 30, scenes: [{ id: 'S1', state: 'live' }] },
  { id: 'E2', title: 'The wedding', when: null, order: 10, scenes: [{ id: 'S4', state: 'live' }] },
  { id: 'E3', title: 'Unplaced', when: null, order: null, scenes: [{ id: 'S3', state: 'live' }] },
] };
const ENTRIES = [{ kind: 'entry', type: 'character', id: 'e_maren', slug: 'maren', title: 'Maren', image: null }];

const model = () => m.buildModel(BOOK, PLANNING);
const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('route and mode', () => {
  test('/books/:id/structure parses as a tab and has an address', () => {
    assert.deepEqual(parseRoute('/books/b/structure'), { name: 'tab', bookId: 'b', tab: 'structure' });
    assert.deepEqual(parseRoute('/books/b/structure', '?ch=2'), { name: 'tab', bookId: 'b', tab: 'structure' });
    assert.equal(tabHref('a b', 'structure'), '/books/a%20b/structure');
    assert.equal(viewHref('b', 'structure'), '/books/b/structure');
    assert.equal(m.structureHref('b'), '/books/b/structure');
    assert.equal(m.structureHref('b', { ch: 3 }), '/books/b/structure?ch=3');
    assert.deepEqual([m.parseStructureSearch('?ch=3').ch, m.parseStructureSearch('?ch=x').ch, m.parseStructureSearch('').ch], [3, null, null]);
  });
  test('Plan mode lands on Structure; every other Plan view and URL still exists', () => {
    assert.equal(modeById('plan').views[0].key, 'structure');
    assert.equal(visibleViews('plan', () => true)[0].key, 'structure');
    assert.equal(modeHref('b', 'plan'), '/books/b/structure');
    assert.equal(modeOfRoute(parseRoute('/books/b/structure')), 'plan');
    assert.equal(viewKeyForRoute({ name: 'mode', bookId: 'b', mode: 'plan' }, () => true), 'structure');
    assert.deepEqual(parseRoute('/books/b/plan'), { name: 'tab', bookId: 'b', tab: 'plan' });
    assert.deepEqual(parseRoute('/books/b/timeline'), { name: 'tab', bookId: 'b', tab: 'timeline' });
    assert.equal(viewHref('b', 'board'), '/books/b?view=board');
  });
  test('Structure follows the plan modules: hidden only when every one is off', () => {
    assert.equal(viewVisible('structure', () => false), false);
    for (const id of ['planner', 'board', 'threads', 'timeline']) assert.equal(viewVisible('structure', (x) => x === id), true, id);
  });
});

describe('model', () => {
  test('acts strip: one band per part, with the chapter range', () => {
    const parts = m.actsStrip(model());
    assert.deepEqual(parts.map((p) => [p.name, p.range, p.whole]), [['Act 1: Low Water', 'Ch 1 – 2', false], ['Act 2: High Tide', 'Ch 3', false]]);
  });
  test('acts strip: a book without parts is one Manuscript band; no chapters gives none', () => {
    const flat = { acts: [{ act: 1, label: 'Act 1', title: null, chapters: BOOK.acts[0].chapters.concat(BOOK.acts[1].chapters.map((c) => ({ ...c }))) }] };
    const parts = m.actsStrip(m.buildModel(flat, null));
    assert.equal(parts.length, 1);
    assert.deepEqual([parts[0].name, parts[0].range, parts[0].whole, parts[0].chapters.length], ['Manuscript', 'Ch 1 – 3', true, 3]);
    assert.deepEqual(m.actsStrip(m.buildModel({ acts: [] }, null)), []);
    assert.equal(m.chapterRange([{ chapter: 0 }, { chapter: 4 }]), 'Prologue – 4');
  });
  test('selected chapter falls back to the first; its part is found', () => {
    const md = model();
    const parts = m.actsStrip(md);
    assert.equal(m.selectedChapter(md, 3).chapter, 3);
    assert.equal(m.selectedChapter(md, 99).chapter, 1);
    assert.equal(m.selectedChapter(md, null).chapter, 1);
    assert.equal(m.partOf(parts, m.selectedChapter(md, 3)).key, 'act-2');
    assert.equal(m.selectedChapter(m.buildModel({ acts: [] }, null), 1), null);
  });
  test('chapter stats and text', () => {
    const c = model().chapters[0];
    const s = m.chapterStats(c);
    assert.deepEqual([s.scenes, s.words], [2, 1300]);
    assert.deepEqual(s.statuses, [{ status: 'draft', count: 1 }, { status: 'revised', count: 1 }]);
    assert.equal(m.statsText(s), '2 scenes · 1,300 words');
    assert.equal(m.statsText({ scenes: 1, words: 1 }), '1 scene · 1 word');
  });
  test('chapter badges come from plan badges, arcs and thread tags only', () => {
    const [c1, c2] = model().chapters;
    assert.deepEqual(m.chapterBadges(c1, { badges: BADGES, arcs: ARCS }), { beats: ['Setup'], arcs: ['Maren'], threads: ['The torn map'] });
    assert.deepEqual(m.chapterBadges(c2, { badges: BADGES, arcs: ARCS }), { beats: [], arcs: [], threads: [] });
    assert.deepEqual(m.chapterBadges(c2, {}), { beats: [], arcs: [], threads: [] });
  });
  test('arc tracks: dots only where a milestone is in a chapter of the book', () => {
    const t = m.arcTracks(ARCS, model());
    assert.deepEqual(t.columns.map((c) => c.chapter), [1, 2, 3]);
    assert.deepEqual(t.rows.map((r) => [r.name, r.points.map((p) => p.chapter)]), [['Maren', [1, 3]], ['Pell', []]]);
    assert.equal(t.hasChart, true);
    assert.equal(m.arcTracks([ARCS[1]], model()).hasChart, false);
  });
  test('timeline lanes: reading order and story order, missing story times left out', () => {
    const md = model();
    const parts = m.actsStrip(md);
    const sel = m.selectedChapter(md, 1);
    const lanes = m.timelineLanes(md, parts, parts[0], sel, TIMELINE);
    assert.deepEqual(lanes.reading.map((c) => c.chapter), [1, 2, 3], 'part 1 plus the first chapter of the next part');
    assert.deepEqual(lanes.reading.map((c) => c.inPart), [true, true, false]);
    assert.deepEqual(lanes.story.map((c) => c.chapter), [3, 1], 'chapter 3 happens first (order 10), chapter 2 has no story time');
    assert.equal(lanes.untimed, 1);
    assert.deepEqual(lanes.events.map((e) => [e.id, e.chapter]), [['E1', 1], ['E2', 3], ['E3', 2]]);
    const none = m.timelineLanes(md, parts, parts[0], sel, { events: [] });
    assert.equal(none.story, null);
    assert.equal(m.timelineLanes(md, parts, parts[0], sel, null).story, null);
    // a lone middle part shows its neighbours on both sides
    const three = { acts: [1, 2, 3].map((n) => ({ act: n, label: `Act ${n}`, title: `P${n}`, chapters: [{ chapter: n, label: `C${n}`, title: null, scenes: [scene(`X${n}`, n, { act: n })] }] })) };
    const m3 = m.buildModel(three, null);
    const p3 = m.actsStrip(m3);
    assert.deepEqual(m.timelineLanes(m3, p3, p3[1], m3.chapters[1], null).reading.map((c) => c.chapter), [1, 2, 3]);
  });
  test('thread coverage is the share of the chapter scenes on each thread', () => {
    const [c1, c2] = model().chapters;
    assert.deepEqual(m.threadCoverage(c1), [{ id: 'T1', title: 'The torn map', scenes: 1, total: 2, percent: 50 }]);
    assert.deepEqual(m.threadCoverage(c2), []);
  });
  test('purpose: plan goal, else the first summary, else nothing', () => {
    const [c1, c2] = model().chapters;
    assert.deepEqual(m.chapterPurpose(c1, BADGES), { text: 'Find the key', kind: 'goal', scene: 'Scene S1' });
    assert.deepEqual(m.chapterPurpose(c1, null), { text: 'Maren finds the key.', kind: 'summary', scene: 'Scene S1' });
    assert.equal(m.chapterPurpose(c2, BADGES), null);
  });
  test('clues touching a chapter get S and P tags', () => {
    const [c1, , c3] = model().chapters;
    assert.deepEqual(m.chapterClues(c1, CLUES), [{ slug: 'torn-map', fact: 'The map is torn', tags: ['S'] }]);
    assert.deepEqual(m.chapterClues(c3, CLUES).map((c) => [c.slug, c.tags]), [['torn-map', ['P']], ['other', ['S']]]);
    assert.deepEqual(m.chapterClues(c1, null), []);
  });
  test('related characters: POV and arc characters, matched to Codex entries', () => {
    const [c1] = model().chapters;
    const list = m.relatedCharacters(c1, ARCS, ENTRIES);
    assert.deepEqual(list.map((c) => [c.name, c.roles]), [['Maren', ['POV', 'Arc']]]);
    assert.deepEqual(m.relatedCharacters(model().chapters[1], ARCS, ENTRIES), []);
  });
  test('story time of a chapter is its earliest ordered event', () => {
    const t = m.chapterStoryTimes(TIMELINE, model());
    assert.deepEqual(t.get('1:1'), { order: 30, when: 'Spring' });
    assert.deepEqual(t.get('2:3'), { order: 10, when: null });
    assert.equal(t.has('1:2'), false, 'an event without an order places nothing');
  });
});

describe('page', () => {
  const ALL = ['timeline', 'board', 'threads', 'planner'];
  function render(data, { search = '', off = [] } = {}) {
    const prefs = {
      profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
      layers: { library: null, book: null, profile: {} },
      effective: { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} },
      sources: {},
      order: null,
      modules: Object.fromEntries(ALL.map((id) => [id, { on: !off.includes(id), source: 'profile', locked: false }])),
      warnings: [],
    };
    return renderToStaticMarkup(h(m.PrefsProvider, { initial: prefs }, h(m.StructureView, { bookId: B, search, data })));
  }
  const FULL = { book: BOOK, planning: PLANNING, badges: BADGES, arcs: { arcs: ARCS }, clues: { clues: CLUES }, timeline: TIMELINE, objects: ENTRIES };

  test('with all the data: header, acts, chapter cards, arc tracks, timeline lanes and the inspector', () => {
    const html = render(FULL);
    const t = text(html);
    assert.match(t, /Narrative Planning Studio — The Salt Orchard/);
    assert.match(t, /Outline · scenes · arcs · timeline · threads/);
    for (const label of ['Board', 'Outline', 'Threads', 'Timeline', 'Plan canvas']) assert.ok(t.includes(label), label);
    assert.ok(!t.includes('Series'), 'Series only for a book in a series');
    assert.match(html, /aria-current="page"[^>]*>Structure/);
    assert.match(t, /Act 1: Low Water Ch 1 – 2/);
    assert.match(t, /Ch 1 The Key 2 scenes · 1,300 words/);
    assert.match(t, /Beat: Setup/);
    assert.match(t, /Thread: The torn map/);
    assert.match(html, /aria-hidden="true">→/);
    assert.match(html, /href="\/books\/[^"]*\/structure\?ch=2"/);
    assert.match(t, /Arc tracks/);
    assert.match(html, /<svg[^>]*class="st-track"/);
    assert.match(t, /Manuscript order vs\. story chronology/);
    assert.match(html, /aria-label="Chapters in story time order"/);
    assert.match(t, /Narrative purpose Find the key/);
    assert.match(t, /Related characters/);
    assert.match(t, /Setup \/ payoff links S The map is torn/);
    assert.match(t, /Timeline placement Spring/);
    assert.match(t, /Threads The torn map 1 of 2 scenes/);
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(html.replace(/&#x27;/g, '')), 'no hex colours');
  });
  test('the selected chapter comes from ?ch= and its part is active', () => {
    const html = render(FULL, { search: '?ch=3' });
    assert.match(html, /st-chapter-on[^>]*aria-current="true"/);
    assert.match(text(html), /Ch 3: The Ferry/);
    assert.match(html, /sf-active[^>]*aria-current="true"[^>]*>\s*<span class="st-act-name">Act 2: High Tide/);
    assert.match(text(html), /Timeline placement Story order 10/);
  });
  test('a book with no extra data shows only the cards its data supports', () => {
    const t = text(render({ book: BOOK }));
    assert.match(t, /Act 1: Low Water/);
    assert.match(t, /Ch 1 The Key/);
    assert.ok(!t.includes('Arc tracks'), 'no arcs, no arc card');
    assert.match(t, /No story times yet/);
    assert.ok(!t.includes('Narrative purpose'));
    assert.ok(!t.includes('Related characters') || /POV/.test(t));
    assert.ok(!t.includes('Setup / payoff links'));
    assert.ok(!t.includes('Timeline placement'));
  });
  test('arcs without milestones show the list without a chart; timeline module off drops the timeline card', () => {
    const html = render({ book: BOOK, arcs: { arcs: [ARCS[1]] } }, { off: ['timeline'] });
    assert.match(text(html), /Arc tracks/);
    assert.match(text(html), /Pell/);
    assert.ok(!/<svg[^>]*st-track/.test(html));
    assert.ok(!text(html).includes('Manuscript order vs. story chronology'));
  });
  test('a book without parts shows one Manuscript band; a book without chapters says so', () => {
    const flat = { ...BOOK, acts: [{ act: 1, label: 'Act 1', title: null, chapters: BOOK.acts[0].chapters }] };
    assert.match(text(render({ book: flat })), /Manuscript · Ch 1 – 2/);
    assert.match(text(render({ book: { ...BOOK, acts: [] } })), /no chapters yet/);
  });
  test('while the book loads it says so', () => {
    assert.match(text(render(undefined)), /Loading/);
  });
});
