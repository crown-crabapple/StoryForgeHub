// V3 Phase 2: the Plan-mode pages in the studio slots. The Canvas list goes to the shell explorer and its Inspector to the shell inspector; the Timeline event details
// go to the shell inspector. Classic output stays as it was. Server-rendered through the `inlineRegions` seam of StudioShell (no DOM, so no portal); the page's own
// `is-studio` class on CanvasView's main is not reachable here (CanvasView fetches), so only the parts CanvasPage and TimelinePage draw are checked.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { copyFixture } from '../../server/test/helpers.mjs';
import { BOOK as BOOK_ID } from '../../server/test/suggest-helpers.mjs';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
const d = {};
const clone = (o) => JSON.parse(JSON.stringify(o));

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of [
    '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx',
    '/src/canvas/CanvasView.jsx', '/src/canvas/plan/Inspector.jsx', '/src/timeline/TimelinePage.jsx', '/src/timeline/model.js',
  ]) Object.assign(m, await vite.ssrLoadModule(p));
  const root = await copyFixture('valid/salt-orchard');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  try {
    await repo.createCanvas(BOOK_ID, { title: 'Neon Shadows' });
    d.books = clone(await repo.listBooks());
    d.list = clone(await repo.listCanvases(BOOK_ID));
    d.open = clone(await repo.getCanvas(BOOK_ID, 'neon-shadows'));
    d.timeline = clone(await repo.getTimeline(BOOK_ID));
  } finally {
    await repo.close?.();
  }
});
after(async () => {
  await vite?.close();
});

const ALL = ['ai', 'continuity', 'receipts', 'suggestions', 'timeline', 'board', 'threads', 'insights', 'tasks', 'research', 'planner', 'integrations', 'workspace'];
const DEFAULTS = { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} };
const prefs = () => ({
  profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
  layers: { library: null, book: null, profile: {} },
  effective: DEFAULTS,
  sources: {},
  order: null,
  modules: Object.fromEntries(ALL.map((id) => [id, { on: true, source: 'profile', locked: false }])),
  warnings: [],
});
const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const hasClass = (n, c) => (n.attrs.class ?? '').split(/\s+/).includes(c);
const inside = (outer, inner) => [...walk(outer)].includes(inner);
const asides = (all, label) => all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === label);
const noop = () => {};

/** The page in StudioShell with the inline seam; `studio: false` renders it bare, as the classic shell does. */
function render(page, { studio = true, tab = 'timeline' } = {}) {
  const withPrefs = (el) => h(m.PrefsProvider, { initial: prefs() }, el);
  if (!studio) return html(withPrefs(page));
  const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
  const shell = h(m.StudioShell, { books: d.books, bookId: BOOK_ID, tab, location: { pathname: `/books/${BOOK_ID}/${tab}`, search: '', hash: '' }, inlineRegions: true }, page);
  return html(withPrefs(h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ctx }, shell))));
}

const canvasPage = (props = {}) =>
  h(m.CanvasPage, { bookId: BOOK_ID, list: d.list, slug: 'neon-shadows', onNew: noop, onArchive: noop, onRestore: noop, initial: d.open, ...props });
const canvasMain = (cls) => h('main', { id: 'main', tabIndex: -1, className: cls }, canvasPage());
const timelinePage = () => h(m.TimelinePage, { bookId: BOOK_ID, data: d.timeline, model: m.buildTimeline(d.timeline) });
const missingCard = () => h(m.Inspector, { bookId: BOOK_ID, plan: {}, refInfo: { id: 'x', kind: 'scene', state: 'missing' }, node: null, onEdit: noop });

describe('Canvas in the classic layout', () => {
  test('the list is a labelled aside with its class, and no studio wrappers are drawn', () => {
    const markup = render(canvasMain('cv-page'), { studio: false });
    const list = asides(nodes(markup), 'Canvases');
    assert.equal(list.length, 1);
    assert.ok(hasClass(list[0], 'cv-list'));
    assert.ok(!markup.includes('studio-explorer-page') && !markup.includes('studio-inspector-page') && !markup.includes('is-studio'));
  });
  test('the Inspector and its hint keep their exact markup', () => {
    assert.equal(html(h(m.InspectorHint)), '<aside class="cv-insp-hint" aria-label="Inspector"><p class="muted">Pick a card to see its plan</p></aside>');
    assert.match(html(missingCard()), /^<aside class="cv-inspector" aria-label="Inspector"><h2>Inspector<\/h2><p class="muted">[^<]+<\/p><\/aside>$/);
  });
});

describe('Canvas in the studio', () => {
  const studio = () => {
    const markup = render(canvasMain('cv-page is-studio'));
    return { markup, all: nodes(markup) };
  };
  test('the canvas list is in the explorer section, labelled Canvases, and there is no cv-list aside', () => {
    const { markup, all } = studio();
    const section = all.find((n) => n.tag === 'section' && hasClass(n, 'studio-explorer-page'));
    assert.equal(section.attrs['aria-label'], 'Canvases');
    const list = [...walk(section)].find((n) => hasClass(n, 'cv-list'));
    assert.ok(list && list.tag === 'div');
    assert.match(markup, /Neon Shadows/);
    // the page h1 stays in main: the explorer list carries an h2 instead
    assert.ok([...walk(list)].some((n) => n.tag === 'h2'));
    assert.ok(![...walk(list)].some((n) => n.tag === 'h1'));
    assert.ok(all.some((n) => n.tag === 'h1' && hasClass(n, 'sr-only')));
    assert.ok(!all.some((n) => n.tag === 'aside' && hasClass(n, 'cv-list')));
    assert.equal(asides(all, 'Canvases').length, 0);
  });
  test('exactly one main, and the board section stays in the page', () => {
    const { all } = studio();
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    const main = all.find((n) => n.tag === 'main');
    assert.ok([...walk(main)].some((n) => n.tag === 'section' && hasClass(n, 'cv-main')));
  });
  test('the Inspector (here its hint) is one aside in the inspector wrapper, with no nested aside', () => {
    const { all } = studio();
    const inspectors = asides(all, 'Inspector');
    assert.equal(inspectors.length, 1);
    assert.ok(hasClass(inspectors[0], 'studio-inspector-page'));
    assert.ok(![...walk(inspectors[0])].some((n) => n !== inspectors[0] && n.tag === 'aside'));
    assert.ok([...walk(inspectors[0])].some((n) => hasClass(n, 'cv-insp-hint') && n.tag === 'div'));
    assert.ok(!all.some((n) => n.tag === 'aside' && (hasClass(n, 'cv-inspector') || hasClass(n, 'cv-insp-hint'))));
  });
  test('the Inspector for a card goes to the same wrapper', () => {
    const wrapped = asides(nodes(render(h('main', { id: 'main' }, missingCard()), { tab: 'board' })), 'Inspector');
    assert.equal(wrapped.length, 1);
    assert.ok(hasClass(wrapped[0], 'studio-inspector-page'));
    assert.ok([...walk(wrapped[0])].some((n) => n.tag === 'div' && hasClass(n, 'cv-inspector')));
  });
  test('the audit is clean', () => {
    const { markup } = studio();
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
});

describe('Timeline', () => {
  test('classic: tl-aside with the Event details label, no studio class', () => {
    const markup = render(timelinePage(), { studio: false });
    const aside = asides(nodes(markup), 'Event details');
    assert.equal(aside.length, 1);
    assert.ok(hasClass(aside[0], 'tl-aside'));
    assert.ok(!markup.includes('is-studio') && !markup.includes('studio-inspector-page'));
    assert.match(markup, /<div class="tl"><main id="main"/);
  });
  test('studio: one main, the details in the inspector wrapper, no tl-aside, the single-column class, audit clean', () => {
    const markup = render(timelinePage());
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.match(markup, /<div class="tl is-studio"><main id="main"/);
    const details = asides(all, 'Event details');
    assert.equal(details.length, 1);
    assert.ok(hasClass(details[0], 'studio-inspector-page'));
    assert.ok(!all.some((n) => hasClass(n, 'tl-aside')));
    assert.ok(inside(all.find((n) => hasClass(n, 'tl')), details[0]));
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
});
