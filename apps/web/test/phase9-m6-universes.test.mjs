// v3 Phase 9 M6 (ADR 0014) in the web app: the Library's Universes tab (list, empty state, admin controls, add-series options with the move note),
// the Codex tag of a universe entry, the "Used across the universe" grouping and the "Universe: <title>" create location. Pure helpers plus
// server-rendered markup (no network, no DOM).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of [
    '/src/library/universes-model.js',
    '/src/library/templates-model.js',
    '/src/library/UniversesTab.jsx',
    '/src/library/NewUniverseDialog.jsx',
    '/src/library/LibraryPage.jsx',
    '/src/series/model.js',
    '/src/series/SeriesUsage.jsx',
    '/src/codex/CodexCard.jsx',
    '/src/codex/dialogs.jsx',
    '/src/codex/requests.js',
    '/src/world/model.js',
    '/src/editor/LinkPicker.jsx',
  ]) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const html = (el) => renderToStaticMarkup(el);
const plain = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

const SERIES = [
  { slug: 'tidewater', title: 'The Tidewater Books', status: 'active', book_ids: [] },
  { slug: 'saltmarsh', title: 'Saltmarsh', status: 'active', book_ids: [] },
  { slug: 'lone', title: 'Lone Series', status: 'active', book_ids: [] },
];
const UNIVERSES = [
  { id: 'universe_1', slug: 'coast', title: 'The Coast', path: '_universes/coast/universe.md', sha256: 'abc', series: ['tidewater', 'gone-series'], labels: [{ name: 'Canon', color: '#2E7D32' }], entries: 3 },
  { id: 'universe_2', slug: 'deep', title: 'The Deep', path: '_universes/deep/universe.md', sha256: 'def', series: ['saltmarsh'], labels: [], entries: 1 },
];

describe('universes model', () => {
  test('the Library tabs are Books, Universes, Templates', () => {
    assert.deepEqual(m.LIBRARY_TABS.map((t) => t.label), ['Books', 'Universes', 'Templates']);
    assert.deepEqual(m.LIBRARY_TABS.map((t) => t.key), ['books', 'universes', 'templates']);
  });
  test('rows: counts, member series by title, an unknown slug is shown as the slug and not found', () => {
    const rows = m.universeRows(UNIVERSES, SERIES);
    assert.equal(rows[0].summary, '2 series · 3 universe entries');
    assert.equal(rows[1].summary, '1 series · 1 universe entry');
    assert.deepEqual(rows[0].members, [
      { slug: 'tidewater', title: 'The Tidewater Books', found: true, bookId: null },
      { slug: 'gone-series', title: 'gone-series', found: false, bookId: null },
    ]);
    assert.equal(rows[0].sha256, 'abc');
    assert.deepEqual(rows[0].labels, [{ name: 'Canon', color: '#2E7D32' }]);
  });
  test('rows: no data gives no rows', () => {
    assert.deepEqual(m.universeRows(null, null), []);
    assert.equal(m.universeRows([{ slug: 'x' }], []).at(0).summary, '0 series · 0 universe entries');
  });
  test('add-series options: not already here; a series of another universe says it moves', () => {
    const opts = m.addSeriesOptions('coast', UNIVERSES, SERIES);
    assert.deepEqual(opts.map((o) => o.label), ['Lone Series', 'Saltmarsh (moves from The Deep)']);
    assert.deepEqual(opts.map((o) => o.movesFrom), [null, 'deep']);
    assert.deepEqual(m.addSeriesOptions('deep', UNIVERSES, SERIES).map((o) => o.label), ['Lone Series', 'The Tidewater Books (moves from The Coast)']);
  });
  test('request bodies: create sends the slug only when typed; rename carries the hash the list showed', () => {
    assert.deepEqual(m.createBody('The Coast', ''), { title: 'The Coast' });
    assert.deepEqual(m.createBody('The Coast', 'coast'), { title: 'The Coast', slug: 'coast' });
    assert.deepEqual(m.renameBody({ sha256: 'abc' }, ' New '), { title: 'New', base_sha256: 'abc' });
    assert.equal(m.universeUrl('co ast'), '/api/universes/co%20ast');
    assert.equal(m.universeSeriesUrl('coast'), '/api/universes/coast/series');
  });
  test('moved note names the universe the series came from', () => {
    assert.equal(m.movedNote({ moved_from: 'deep' }, 'Saltmarsh', UNIVERSES), 'Saltmarsh moved here from The Deep.');
    assert.equal(m.movedNote({ moved_from: null }, 'Saltmarsh', UNIVERSES), '');
  });
  test('failure text: a stale hash asks for a reload; slug and folder clashes; 403; the server message otherwise', () => {
    assert.match(m.explainUniverseFailure(409, { code: 'CONFLICT' }, 'x'), /Reload the page/);
    assert.match(m.explainUniverseFailure(409, { code: 'SLUG_TAKEN' }, 'x'), /already exists/);
    assert.match(m.explainUniverseFailure(409, { code: 'FOLDER_EXISTS' }, 'x'), /folder/);
    assert.equal(m.explainUniverseFailure(403, { ok: false }, 'x'), 'Only the owner can do this.');
    assert.equal(m.explainUniverseFailure(400, { code: 'BAD_TITLE', message: 'Title is required.' }, 'x'), 'Title is required.');
    assert.equal(m.explainUniverseFailure(500, null, 'It failed.'), 'It failed.');
    assert.equal(m.explainUniverseFailure(0, null, 'x'), 'The server could not be reached.');
  });
});

describe('the Universes tab', () => {
  const view = (over = {}) => h(m.UniversesView, { universes: UNIVERSES, series: SERIES, admin: true, ...over });
  test('lists each universe with title, label chips, counts and its series', () => {
    const text = plain(html(view()));
    assert.ok(text.includes('The Coast') && text.includes('Canon') && text.includes('2 series · 3 universe entries'));
    assert.ok(text.includes('The Tidewater Books') && text.includes('gone-series not found'));
    assert.ok(text.includes('The Deep') && text.includes('1 series · 1 universe entry') && text.includes('Saltmarsh'));
  });
  test('an admin gets New universe, Rename, Add series and Remove', () => {
    const out = html(view());
    assert.ok(out.includes('New universe…'));
    assert.ok(out.includes('aria-label="Rename The Coast"'));
    assert.ok(out.includes('aria-label="Remove The Tidewater Books from The Coast"'));
    assert.ok(out.includes('aria-label="Add a series to The Coast"'));
    assert.equal(out.split('>Add series</button>').length - 1, 2);
  });
  test('the add select lists the move note', () => {
    const out = html(view());
    assert.ok(out.includes('>Saltmarsh (moves from The Deep)</option>'));
    assert.ok(out.includes('>Lone Series</option>'));
  });
  test('a non-admin sees the list without any control', () => {
    const out = html(view({ admin: false }));
    assert.ok(plain(out).includes('The Coast') && plain(out).includes('The Tidewater Books'));
    assert.ok(!out.includes('New universe') && !out.includes('Rename') && !out.includes('Remove') && !out.includes('Add series') && !out.includes('<select'));
  });
  test('empty state says what a universe is and how to start one', () => {
    const text = plain(html(view({ universes: [] })));
    assert.ok(text.includes('A universe holds Codex entries shared by several series. Create one, then add series to it. Each series also has a shared world of its own: open a series to see it.'));
    assert.ok(text.includes('New universe…'));
    assert.ok(!plain(html(view({ universes: [], admin: false }))).includes('New universe…'));
  });
  test('loading, error and notice', () => {
    assert.ok(plain(html(view({ universes: null, loading: true }))).includes('Loading'));
    assert.ok(plain(html(view({ universes: null, error: 'Request failed (500)' }))).includes('Request failed (500)'));
    assert.ok(plain(html(view({ notice: 'Saltmarsh moved here from The Deep.' }))).includes('Saltmarsh moved here from The Deep.'));
  });
  test('the New universe dialog has a title and a folder name', () => {
    const out = html(h(m.NewUniverseDialog, { onClose: () => {}, error: { code: 'BAD_SLUG', field: 'slug', message: 'Bad folder name.' } }));
    assert.ok(out.includes('New universe') && out.includes('Create universe') && out.includes('Folder name'));
    assert.ok(plain(out).includes('Bad folder name.'));
  });
});

describe('the Library page', () => {
  const books = [{ id: 'book_a', slug: 'a', title: 'Alpha', status: 'drafting', series: null, series_number: null, series_title: null, scene_count: 2, word_count: 10, error_count: 0, warning_count: 0, pen_name_display: null, genre: [], word_target: null, archived: false, cover_state: 'none', cover_url: null }];
  test('Books, Universes and Templates buttons; the Universes tab replaces the book list', () => {
    const lib = { root: '/lib', series: SERIES };
    const out = html(h(m.LibraryPage, { books, library: lib }));
    assert.match(out, /aria-pressed="true">Books</);
    assert.match(out, /aria-pressed="false">Universes</);
    assert.match(out, /aria-pressed="false">Templates</);
    const tab = html(h(m.LibraryPage, { books, library: lib, initial: { tab: 'universes' } }));
    assert.match(tab, /aria-pressed="true">Universes</);
    assert.ok(tab.includes('universes-heading') && !tab.includes('My Library') && !tab.includes('templates-heading'));
  });
});

describe('Codex: universe entries', () => {
  const entry = (over = {}) => ({ id: 'entry_1', name: 'The Drowned Bell', type: 'object', status: 'seed', sections: [], shared: true, scope: 'universe', universe: { slug: 'coast', title: 'The Coast' }, ...over });
  test('badge: Universe with the universe title in the tooltip; a series entry keeps its Shared badge', () => {
    assert.equal(m.sharedBadge(entry()), 'Universe');
    assert.match(m.sharedTitle(entry()), /universe The Coast/);
    const series = entry({ scope: 'series', universe: undefined, series: { slug: 'tidewater', title: 'The Tidewater Books' } });
    assert.equal(m.sharedBadge(series), 'Shared · The Tidewater Books');
    assert.match(m.sharedTitle(series), /series The Tidewater Books/);
    assert.equal(m.sharedNotice(entry()), 'Changes apply to every book in this universe.');
    assert.equal(m.sharedNotice(series), 'Changes apply to every book in this series.');
  });
  test('the card shows the Universe tag', () => {
    const out = html(h(m.CodexCard, { entry: entry() }));
    assert.match(out, /<span class="shared-badge" title="[^"]*The Coast[^"]*">Universe<\/span>/);
  });
  test('create location: Universe: <title> is offered only when the book has a universe', () => {
    const base = { bookId: 'book_a', types: [{ type: 'object', name: 'Object' }], takenSlugs: new Set(), onClose: () => {}, onPreview: () => {} };
    const both = plain(html(h(m.NewEntryDialog, { ...base, series: { slug: 'tidewater', title: 'The Tidewater Books' }, universe: { slug: 'coast', title: 'The Coast' } })));
    assert.ok(both.includes('This book') && both.includes('Series (shared): The Tidewater Books') && both.includes('Universe: The Coast'));
    const none = plain(html(h(m.NewEntryDialog, { ...base, series: { slug: 'tidewater', title: 'The Tidewater Books' } })));
    assert.ok(!none.includes('Universe:'));
    assert.ok(!plain(html(h(m.NewEntryDialog, base))).includes('Where'));
  });
  test('create request: where universe is sent; a series or book entry is unchanged', () => {
    const f = { type: 'object', name: 'Bell', slug: 'bell' };
    assert.equal(m.newEntryRequests('b1', { ...f, where: 'universe' })[0].body.where, 'universe');
    assert.equal(m.newEntryRequests('b1', { ...f, where: 'series' })[0].body.where, 'series');
    assert.equal('where' in m.newEntryRequests('b1', f)[0].body, false);
  });
  test('link picker lists the universe group', () => {
    const item = { id: 'entry_1', kind: 'entry', slug: 'bell', title: 'The Drowned Bell', type: 'object', link: '[[coast:bell]]' };
    const groups = m.pickerGroups({ book: [], universe: { slug: 'coast', title: 'The Coast', items: [item] } }, null, '');
    assert.deepEqual(groups.map((g) => g.title), ['Universe: The Coast (shared)']);
  });
});

describe('Codex: used across the universe', () => {
  const book = (id, title, n, series, over = {}) => ({ id, slug: id, title, series_number: n, links: 1, mentions: 0, scenes: [], shadowed: false, series, ...over });
  const universeUsage = {
    hidden: 0,
    shared: true,
    scope: 'universe',
    universe: { id: 'universe_1', slug: 'coast', title: 'The Coast' },
    series: { slug: 'tidewater', title: 'The Tidewater Books' },
    books: [book('b3', 'Saltmarsh One', 1, 'saltmarsh'), book('b2', 'Low Tide', 2, 'tidewater'), book('b1', 'Salt Orchard', 1, 'tidewater', { shadowed: true })],
  };
  const seriesUsage = { hidden: 0, shared: true, series: { slug: 'tidewater', title: 'The Tidewater Books' }, books: [book('b2', 'Low Tide', 2, 'tidewater')] };
  test('heading follows the scope', () => {
    assert.equal(m.usageHeading(universeUsage), 'Used across the universe');
    assert.equal(m.usageHeading(seriesUsage), 'Used across the series');
  });
  test("groups: the book's own series first, the others by slug; a series entry is one untitled group", () => {
    const groups = m.usageGroups(universeUsage);
    assert.deepEqual(groups.map((g) => g.title), ['The Tidewater Books', 'saltmarsh']);
    assert.deepEqual(groups[0].rows.map((r) => r.title), ['Salt Orchard', 'Low Tide']);
    assert.deepEqual(m.usageGroups(seriesUsage).map((g) => g.title), [null]);
    assert.deepEqual(m.usageGroups({ shared: true, scope: 'universe', books: [] }), []);
  });
  test('impact still counts the books that do not have their own version', () => {
    const r = m.impactOf(universeUsage);
    assert.equal(r.count, 2);
    assert.equal(r.text, 'This changes 2 books: Saltmarsh One, Low Tide.');
  });
  test('the section renders the universe heading and a title per series', () => {
    const out = html(h(m.SeriesUsageView, { usage: universeUsage }));
    const text = plain(out);
    assert.ok(text.includes('Used across the universe') && !text.includes('Used across the series'));
    assert.ok(text.includes('The Tidewater Books') && text.includes('saltmarsh'));
    assert.ok(text.indexOf('The Tidewater Books') < text.indexOf('Saltmarsh One'));
    assert.ok(text.includes('A change to this entry reaches 2 books.'));
  });
  test('the series section keeps its heading and has no group titles', () => {
    const out = html(h(m.SeriesUsageView, { usage: seriesUsage }));
    assert.ok(plain(out).includes('Used across the series'));
    assert.ok(!out.includes('ss-usage-series'));
  });
});
