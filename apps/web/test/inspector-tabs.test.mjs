// The scene inspector groups its sections into tabs: Scene, Characters, World, Timeline, Review, History.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
let m;
let nav;
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  m = await vite.ssrLoadModule('/src/shell/Inspector.jsx');
  nav = await vite.ssrLoadModule('/src/codex/model.js');
});
after(async () => {
  await vite?.close();
});

const BOOK = { id: 'book_1', slug: 'salt-orchard', title: 'The Salt Orchard', path: '' };
const SCENE = {
  id: 'scene_2',
  title: 'The Key',
  path: 'manuscript/act-01/ch-001/0020-the-key.md',
  pov: 'maren-hollis',
  front_matter: { pov: 'maren-hollis', characters: ['maren-hollis'], locations: [], plot_threads: [] },
  body: 'The key was colder.\n',
  sha256: 'abc',
};
const NO_DIAGS = { items: [], error: null, loading: false };
const DIAGS = {
  items: [
    { code: 'SF101', severity: 'error', file: SCENE.path, location: 'line 1', message: 'one' },
    { code: 'SF102', severity: 'warning', file: SCENE.path, location: 'line 2', message: 'two' },
    { code: 'SF103', severity: 'warning', file: 'other.md', location: '', message: 'elsewhere' },
  ],
  error: null,
  loading: false,
};
const render = (props) => renderToStaticMarkup(h(m.SceneInspector, { book: BOOK, scene: SCENE, diagnostics: NO_DIAGS, timeline: null, notes: null, ...props }));
const tablist = (html) => /<div[^>]*role="tablist"[^>]*>[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
const tabNames = (html) => [...tablist(html).matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].map((x) => x[1].replace(/<[^>]*>/g, ''));
const keys = (tabs) => tabs.map((t) => t.key);
const ALL = { goal: true, scene: true, plan: true, linked: true, notes: true, events: true, research: true, continuity: true, comments: true, suggestions: true, problems: true, revisions: true, receipts: true, grammar: true };
const SIX = ['Scene', 'Characters', 'World', 'Timeline', 'Review', 'History'];
/** The markup of one tab's panel. */
const panelOf = (html, key) => {
  const panels = html.split(/(?=<div[^>]*role="tabpanel")/).slice(1);
  return panels.find((p) => new RegExp(`id="[^"]*-panel-${key}"`).test(p.slice(0, 300))) ?? '';
};

test('a readable scene with every module on has the six tabs, Scene selected, in order', () => {
  const html = render({});
  assert.deepEqual(tabNames(html), SIX);
  assert.match(html, /aria-label="Scene panel sections"/);
  assert.match(html, /Narrative Inspector/);
  const selected = [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)].map((x) => /aria-selected="true"/.test(x[0]));
  assert.deepEqual(selected, [true, false, false, false, false, false]);
  assert.equal([...html.matchAll(/role="tabpanel"/g)].length, 6);
});

test('the Review tab shows the number of problems of this scene; there is no Problems tab', () => {
  assert.deepEqual(tabNames(render({ diagnostics: DIAGS })), ['Scene', 'Characters', 'World', 'Timeline', 'Review2', 'History']);
  assert.deepEqual(tabNames(render({})), SIX);
});

test('every section is still in the markup; only the inactive panels are hidden; Problems live on the Review tab', () => {
  const html = render({ diagnostics: DIAGS });
  for (const title of ['Problems', 'Book problems', 'Revisions']) assert.match(html, new RegExp(`<h2[^>]*>${title}</h2>`), title);
  const panels = [...html.matchAll(/<div\b[^>]*role="tabpanel"[^>]*>/g)].map((x) => x[0]);
  assert.equal(panels.length, 6);
  assert.deepEqual(panels.map((p) => /\shidden=""/.test(p)), [false, true, true, true, true, true]);
  assert.ok(html.includes('elsewhere'), 'book problems are in the markup');
  const review = panelOf(html, 'review');
  assert.match(review, /<h2[^>]*>Problems<\/h2>/);
  assert.match(review, /<h2[^>]*>Book problems<\/h2>/);
});

test('the Scene tab leads with the daily goal, then the scene facts', () => {
  const scene = panelOf(render({}), 'scene');
  assert.ok(scene.indexOf('aria-label="Daily goal"') >= 0 && scene.indexOf('aria-label="Daily goal"') < scene.indexOf('>Scene<'));
});

const OBJECTS = [
  { id: 'ent_maren', kind: 'entry', slug: 'maren-hollis', title: 'Maren Hollis', type: 'character' },
  { id: 'ent_orchard', kind: 'entry', slug: 'salt-orchard', title: 'Salt Orchard', type: 'location' },
  { id: 'ent_odd', kind: 'entry', slug: 'odd-thing', title: 'Odd Thing', type: 'gizmo' },
  { id: 'ent_untyped', kind: 'entry', slug: 'untyped', title: 'Untyped' },
];
const SPLIT_SCENE = { ...SCENE, front_matter: { pov: 'maren-hollis', characters: ['maren-hollis'], locations: ['salt-orchard'], plot_threads: [] }, body: 'See [[odd-thing]] and [[untyped]] and [[not-in-the-codex]].\n' };

test('the linked entries split by type: characters become portrait cards on Characters, everything else (unknown types too) is under World', () => {
  const html = render({ scene: SPLIT_SCENE, objects: OBJECTS });
  const characters = panelOf(html, 'characters');
  const world = panelOf(html, 'world');
  assert.match(characters, /character-card/);
  assert.match(characters, /entry-portrait/);
  assert.ok(characters.includes('Maren Hollis') && characters.includes('>POV<') && characters.includes('Open in Codex'));
  for (const name of ['Salt Orchard', 'Odd Thing', 'Untyped', 'not-in-the-codex']) {
    assert.ok(!characters.includes(name), `${name} is not on Characters`);
    assert.ok(world.includes(name), `${name} is on World`);
  }
  assert.ok(!world.includes('Maren Hollis'));
  assert.match(world, />Locations</);
  assert.match(world, />Other links</);
});

test('a character who is not the scene POV carries no POV badge', () => {
  const html = render({ scene: { ...SPLIT_SCENE, front_matter: { ...SPLIT_SCENE.front_matter, pov: 'someone-else' } }, objects: OBJECTS });
  assert.ok(!panelOf(html, 'characters').includes('>POV<'));
});

test('a tab with nothing to show is hidden: no characters means no Characters tab, no other entries and no research means no World tab', () => {
  const onlyPlace = render({ scene: { ...SPLIT_SCENE, front_matter: { locations: ['salt-orchard'] } }, objects: OBJECTS, timeline: undefined, notes: undefined });
  assert.ok(!tabNames(onlyPlace).includes('Characters'));
  assert.ok(tabNames(onlyPlace).includes('World'));
  const onlyChars = render({ scene: { ...SCENE, body: 'x\n' }, objects: OBJECTS, timeline: undefined, notes: undefined });
  assert.ok(tabNames(onlyChars).includes('Characters'));
  assert.ok(!tabNames(onlyChars).includes('World'));
  assert.ok(!tabNames(onlyChars).includes('Timeline'));
});

test('with nothing linked at all, the Characters tab carries the "nothing linked yet" prompt', () => {
  const html = render({ scene: { ...SCENE, front_matter: {}, body: 'x\n' }, objects: OBJECTS, timeline: undefined, notes: undefined });
  assert.ok(tabNames(html).includes('Characters'));
  assert.match(panelOf(html, 'characters'), /Nothing is linked to this scene yet/);
});

test('without timeline data there is no Timeline tab; Events and Research are not drawn', () => {
  const html = render({ timeline: undefined, notes: undefined });
  assert.ok(!tabNames(html).includes('Timeline'));
  assert.ok(!/<h2[^>]*>Events<\/h2>/.test(html) && !/<h2[^>]*>Research<\/h2>/.test(html));
});

test('the tab remembered by an older version maps onto its new place: links to World, problems to Review', () => {
  const store = new Map();
  const saved = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, v) };
  try {
    const selectedOf = (html) => [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>/g)].map((x) => /aria-selected="true"/.test(x[0])).indexOf(true);
    store.set('storyforge.inspector.tab', 'links');
    assert.equal(selectedOf(render({})), 2, 'World');
    store.set('storyforge.inspector.tab', 'problems');
    assert.equal(selectedOf(render({})), 4, 'Review');
    store.set('storyforge.inspector.tab', 'history');
    assert.equal(selectedOf(render({})), 5, 'History stays History');
  } finally {
    if (saved === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = saved;
  }
});

test('an unreadable scene has no History tab', () => {
  const html = render({ scene: { ...SCENE, problem: 'bad front matter' } });
  assert.ok(!tabNames(html).includes('History'));
  assert.ok(tabNames(html).includes('Review'), 'continuity keeps Review');
});

test('without a scene (Read view) only book problems are drawn, with no tablist', () => {
  const html = render({ scene: null, diagnostics: DIAGS });
  assert.ok(!html.includes('role="tablist"') && !html.includes('role="tabpanel"'));
  assert.match(html, /<h2[^>]*>Book problems<\/h2>/);
});

test('inspectorTabs: a tab needs a section that is given, whose module is on and which the layout shows', () => {
  const on = () => true;
  assert.deepEqual(keys(m.inspectorTabs({ has: ALL, moduleOn: on, pinned: null })), ['scene', 'characters', 'world', 'timeline', 'review', 'history']);
  // timeline and research off: no Timeline tab, and World keeps only the linked places and things
  const off = (id) => id !== 'timeline' && id !== 'research';
  assert.deepEqual(keys(m.inspectorTabs({ has: ALL, moduleOn: off, pinned: null })), ['scene', 'characters', 'world', 'review', 'history']);
  assert.deepEqual(keys(m.inspectorTabs({ has: ALL, moduleOn: off, pinned: null, linkedParts: { characters: true, world: false } })), ['scene', 'characters', 'review', 'history']);
  assert.deepEqual(keys(m.inspectorTabs({ has: ALL, moduleOn: on, pinned: null, linkedParts: { characters: false, world: false } })), ['scene', 'world', 'timeline', 'review', 'history']);
  const noLinked = m.inspectorTabs({ has: ALL, moduleOn: off, pinned: ['goal', 'events', 'research', 'problems'] });
  assert.deepEqual(keys(noLinked), ['scene', 'review']);
  // continuity, suggestions off; comments and grammar not given: Review keeps the problems
  assert.deepEqual(keys(m.inspectorTabs({ has: { ...ALL, comments: false, grammar: false }, moduleOn: (id) => id !== 'continuity' && id !== 'suggestions', pinned: null })), ['scene', 'characters', 'world', 'timeline', 'review', 'history']);
  // not readable: no scene facts, comments, suggestions, revisions, receipts
  const unreadable = { ...ALL, scene: false, comments: false, suggestions: false, revisions: false, receipts: false };
  assert.deepEqual(keys(m.inspectorTabs({ has: unreadable, moduleOn: on, pinned: null })), ['scene', 'characters', 'world', 'timeline', 'review']);
  assert.equal(m.inspectorTabs({ has: ALL, moduleOn: on, pinned: null, problemCount: 3 }).find((t) => t.key === 'review').count, 3);
  assert.equal(m.inspectorTabs({ has: ALL, moduleOn: on, pinned: null, problemCount: 0 }).find((t) => t.key === 'review').count, undefined);
});

test('defaultInspectorTab follows the layout order: Writing opens Scene, Review opens Review', () => {
  const on = () => true;
  const review = ['continuity', 'comments', 'suggestions', 'receipts', 'revisions', 'problems', 'book-problems', 'goal'];
  const writing = m.inspectorTabs({ has: ALL, moduleOn: on, pinned: null });
  assert.equal(m.defaultInspectorTab(writing, null), 'scene');
  const rv = m.inspectorTabs({ has: ALL, moduleOn: on, pinned: review });
  assert.equal(m.defaultInspectorTab(rv, review), 'review');
  assert.equal(m.defaultInspectorTab([], null), null);
});

test('keyboard: the tab order wraps and Home/End jump to the ends', () => {
  assert.equal(nav.nextTabIndex(0, 'ArrowRight', 6), 1);
  assert.equal(nav.nextTabIndex(5, 'ArrowRight', 6), 0);
  assert.equal(nav.nextTabIndex(0, 'ArrowLeft', 6), 5);
  assert.equal(nav.nextTabIndex(2, 'Home', 6), 0);
  assert.equal(nav.nextTabIndex(2, 'End', 6), 5);
});
