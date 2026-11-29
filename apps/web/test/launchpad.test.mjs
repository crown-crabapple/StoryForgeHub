// The Creative Launchpad: the library's nav, filters, resume row, overview column and the tool rail outside a book. Server-rendered; no browser, no network.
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
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/library/LibraryPage.jsx', '/src/library/filter.js', '/src/library/recent.js', '/src/library/overview.js', '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const book = (slug, title, extra = {}) => ({
  id: `book_${slug}`, slug, title, status: 'drafting', series: null, series_number: null, series_title: null, scene_count: 2, word_count: 1000,
  error_count: 0, warning_count: 0, pen_name_display: null, genre: [], word_target: null, archived: false, cover_state: 'none', cover_url: null, ...extra,
});
const A = book('a', 'Alpha', { series: 'tides', series_title: 'Tides', series_number: 1, genre: ['Fantasy'], word_count: 5000 });
const B = book('b', 'Bravo', { series: 'tides', series_title: 'Tides', series_number: 2, genre: ['Fantasy', 'Mystery'], status: 'planning', word_count: 2500 });
const C = book('c', 'Charlie', { series: 'reefs', series_title: 'Reefs', genre: ['Mystery'] });
const D = book('d', 'Delta', { genre: [] });
const E = book('e', 'Echo', { archived: true, status: 'archived', word_count: 999 });
const BOOKS = [A, B, C, D, E];
const LIBRARY = { root: '/lib', series: [{ slug: 'tides', title: 'Tides', status: null }, { slug: 'reefs', title: 'Reefs', status: null }] };

const text = (html) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const page = (books, extra = {}) => text(renderToStaticMarkup(h(m.LibraryPage, { books, library: LIBRARY, ...extra })));
const cardTitles = (html) => [...html.matchAll(/<span id="card-title-book_[^"]*" class="card-title">([^<]*)<\/span>/g)].map((x) => x[1]);
const nav = (html, label) => html.match(new RegExp(`<span class="lp-nav-label">${label}</span><span class="sf-count">(\\d+)</span>`))?.[1];

describe('nav counts and filtering', () => {
  test('stats: books, standalone, archived, series with their counts, words (archived excluded)', () => {
    const s = m.libraryStats(BOOKS, LIBRARY.series);
    assert.equal(s.books, 4);
    assert.equal(s.standalone, 1);
    assert.equal(s.archived, 1);
    assert.equal(s.words, 5000 + 2500 + 1000 + 1000);
    assert.deepEqual(s.series, [{ slug: 'reefs', title: 'Reefs', count: 1 }, { slug: 'tides', title: 'Tides', count: 2 }]);
  });
  test('the nav shows All books, Standalone, Series, each series and Archived with their counts', () => {
    const html = page(BOOKS);
    assert.equal(nav(html, 'All books'), '4');
    assert.equal(nav(html, 'Standalone'), '1');
    assert.equal(nav(html, 'Series'), '2');
    assert.equal(nav(html, 'Tides'), '2');
    assert.equal(nav(html, 'Reefs'), '1');
    assert.equal(nav(html, 'Archived'), '1');
  });
  test('the Launchpad item is the active one by default; a series filter activates that series instead', () => {
    const def = page(BOOKS);
    assert.match(def, /class="lp-nav-item sf-active" aria-current="true"><span class="lp-nav-label">Launchpad/);
    const tides = page(BOOKS, { initial: { series: 'tides', view: 'all' } });
    assert.match(tides, /class="lp-nav-item sf-active" aria-current="true"><span class="lp-nav-label">Tides/);
    assert.doesNotMatch(tides, /sf-active" aria-current="true"><span class="lp-nav-label">Launchpad/);
  });
  test('a series filter keeps only that series; Standalone keeps only books without one; Archived adds archived books', () => {
    assert.deepEqual(cardTitles(page(BOOKS, { initial: { series: 'tides', view: 'all' } })), ['Alpha', 'Bravo']);
    assert.deepEqual(cardTitles(page(BOOKS, { initial: { series: m.STANDALONE, view: 'all' } })), ['Delta']);
    assert.deepEqual(cardTitles(page(BOOKS, { initial: { showArchived: true, series: m.STANDALONE, view: 'all' } })), ['Delta', 'Echo']);
    assert.deepEqual(cardTitles(page(BOOKS)), ['Charlie', 'Alpha', 'Bravo', 'Delta'], 'series order: by series slug, then standalone');
  });
  test('a series view is titled with the series name', () => {
    assert.match(page(BOOKS, { initial: { series: 'reefs', view: 'all' } }), /<h1 class="lp-h1">Reefs<\/h1>/);
  });
});

describe('genre and series selects', () => {
  test('genre options come from the books, sorted and distinct', () => {
    assert.deepEqual(m.genreOptions(BOOKS), ['Fantasy', 'Mystery']);
    const html = page(BOOKS);
    assert.match(html, /<option value="Fantasy">Fantasy<\/option><option value="Mystery">Mystery<\/option>/);
  });
  test('filterBooks: genre matches any of a book\'s genres; series matches the slug or standalone', () => {
    const slugs = (list) => list.map((b) => b.slug);
    assert.deepEqual(slugs(m.filterBooks(BOOKS, { genre: 'Mystery' })), ['c', 'b']);
    assert.deepEqual(slugs(m.filterBooks(BOOKS, { genre: 'Fantasy', series: 'tides' })), ['a', 'b']);
    assert.deepEqual(slugs(m.filterBooks(BOOKS, { series: 'reefs', genre: 'Fantasy' })), []);
    assert.deepEqual(slugs(m.filterBooks(BOOKS, { series: m.STANDALONE })), ['d']);
  });
  test('the page applies the genre select', () => {
    assert.deepEqual(cardTitles(page(BOOKS, { initial: { genre: 'Mystery' } })), ['Charlie', 'Bravo']);
  });
  test('the series select lists All series, Standalone and each series', () => {
    const html = page(BOOKS);
    assert.match(html, /<option value="all"[^>]*>All series<\/option><option value="__standalone">Standalone<\/option><option value="reefs">Reefs<\/option><option value="tides">Tides<\/option>/);
  });
});

describe('resume row', () => {
  const iso = (n) => new Date(Date.UTC(2026, 10, n)).toISOString();
  const many = ['a', 'b', 'c', 'd', 'f', 'g'].map((s) => book(s, s.toUpperCase() + s, {}));
  const recent = { book_a: { opened: iso(1) }, book_b: { opened: iso(6) }, book_c: { edited: iso(3) }, book_d: { opened: iso(5) }, book_f: { opened: iso(2) }, book_g: { opened: iso(4) } };
  test('recentBooks caps at 4 and orders by most recent touch, ignoring archived and unknown books', () => {
    const picks = m.recentBooks([...many, { ...book('z', 'Zed'), archived: true }], { ...recent, book_z: { opened: iso(9) }, book_gone: { opened: iso(10) } });
    assert.deepEqual(picks.map((p) => p.book.slug), ['b', 'd', 'g', 'c']);
    assert.equal(m.recentBooks(many, recent, 2).length, 2);
    assert.deepEqual(m.recentBooks(many, {}), []);
  });
  test('the page shows at most 4 cards in the Resume row, newest first; none without history', () => {
    const html = page(many, { recent });
    const row = html.match(/<section class="lp-resume"[\s\S]*?<\/section>/)[0];
    const titles = [...row.matchAll(/<span class="lp-resume-title">([^<]*)<\/span>/g)].map((x) => x[1]);
    assert.deepEqual(titles, ['Bb', 'Dd', 'Gg', 'Cc']);
    assert.match(row, /Resume where you left off/);
    assert.doesNotMatch(page(many, { recent: {} }), /Resume where you left off/);
  });
  test('a resume card links to the book and shows genre, status and a progress bar', () => {
    const b = book('p', 'Pine', { genre: ['Horror'], word_count: 50, word_target: 100, status: 'revising' });
    const row = page([b], { recent: { book_p: { opened: iso(2) } } }).match(/<section class="lp-resume"[\s\S]*?<\/section>/)[0];
    assert.match(row, /href="\/books\/book_p"/);
    assert.match(row, /Novel · Horror/);
    assert.match(row, /class="sf-chip">revising</);
    assert.match(row, /role="progressbar"[^>]*aria-valuenow="50"/);
  });
  test('the hero shows the latest book\'s image cover decoratively, and nothing when it has none', () => {
    const img = book('i', 'Pic', { cover_state: 'image', cover_url: '/api/books/book_i/cover?v=1' });
    const html = page([img, D], { recent: { book_i: { opened: iso(8) }, book_d: { opened: iso(2) } } });
    assert.match(html, /<img class="lp-hero-art" src="\/api\/books\/book_i\/cover\?v=1" alt=""/);
    assert.doesNotMatch(page([img, D], { recent: { book_d: { opened: iso(8) } } }), /lp-hero-art/);
  });
  test('searching hides the Resume row', () => {
    assert.doesNotMatch(page(many, { recent, search: { query: 'x', hits: null } }), /Resume where you left off/);
  });
});

describe('overview column', () => {
  test('tiles show the books, series and words totals; the Series card lists each series with its count', () => {
    const html = page(BOOKS);
    assert.match(html, /<dt class="sf-card-meta">Books<\/dt><dd>4<\/dd>/);
    assert.match(html, /<dt class="sf-card-meta">Series<\/dt><dd>2<\/dd>/);
    assert.match(html, /<dt class="sf-card-meta">Words<\/dt><dd>9,500<\/dd>/);
    assert.match(html, /<span>Tides<\/span><span class="sf-card-meta">2 books<\/span>/);
    assert.match(html, /<span>Reefs<\/span><span class="sf-card-meta">1 book<\/span>/);
  });
  test('cards with nothing to show are omitted: no Series card without series, no Recently opened without history', () => {
    const html = page([D]);
    assert.match(html, /id="overview-heading"/);
    assert.doesNotMatch(html, /id="series-heading"/);
    assert.doesNotMatch(html, /id="recently-heading"/);
    assert.match(page([D], { recent: { book_d: { edited: new Date().toISOString() } } }), /id="recently-heading"/);
  });
  test('no overview column in an empty library', () => {
    assert.doesNotMatch(page([]), /Library overview/);
  });
});

describe('tool rail outside a book', () => {
  const ALL = ['ai', 'continuity', 'receipts', 'suggestions', 'timeline', 'board', 'threads', 'insights', 'tasks', 'research', 'planner', 'integrations', 'workspace'];
  const prefs = {
    profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
    layers: { library: null, book: null, profile: {} },
    effective: { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} },
    sources: {},
    order: null,
    modules: Object.fromEntries(ALL.map((id) => [id, { on: true, source: 'profile', locked: false }])),
    warnings: [],
  };
  const shell = () => {
    const ws = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
    const props = { books: [], bookId: null, location: { pathname: '/', search: '', hash: '' } };
    const child = h('main', { id: 'main', tabIndex: -1 }, h('h1', null, 'x'));
    return renderToStaticMarkup(h(m.PrefsProvider, { initial: prefs }, h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ws }, h(m.StudioShell, props, child)))));
  };
  const label = (n) => [...walk(n)].filter((x) => x.tag === 'span' && (x.attrs.class ?? '').includes('tool-label')).map((x) => x.children.map((c) => c.text ?? '').join('').trim());
  test('the rail shows only Home, Search and Settings, with Home the current page; there is no mode bar', () => {
    const html = shell();
    const rail = [...walk(parse(html))].find((n) => n.tag === 'nav' && n.attrs['aria-label'] === 'Tools');
    assert.ok(rail, 'the Tools rail is drawn on the library');
    assert.deepEqual(label(rail), ['Home', 'Search', 'Settings']);
    const home = [...walk(rail)].find((n) => n.tag === 'a' && n.attrs.href === '/');
    assert.equal(home.attrs['aria-current'], 'page');
    assert.ok(![...walk(parse(html))].some((n) => n.tag === 'nav' && n.attrs['aria-label'] === 'Modes'));
  });
});
