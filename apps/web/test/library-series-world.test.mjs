// The Library's way into a series' world: with a series picked, a Books / Series world & notes switch; the Series card's World button. Server-rendered.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/library/LibraryPage.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const book = (slug, title, series = null, n = null, archived = false) => ({
  id: `book_${slug}`, slug, title, status: 'drafting', series, series_number: n, series_title: series ? 'The Remnant Worlds' : null, scene_count: 2, word_count: 1000,
  error_count: 0, warning_count: 0, pen_name_display: null, genre: [], word_target: null, archived, cover_state: 'none', cover_url: null,
});
const BOOKS = [book('quarantine', 'Quarantine', 'remnant', 2), book('kethra', 'Kethra', 'remnant', 1), book('old', 'Old draft', 'remnant', 0, true), book('alone', 'Alone')];
const SERIES = [{ slug: 'remnant', title: 'The Remnant Worlds', status: null, book_ids: ['book_quarantine', 'book_kethra'] }];
const text = (html) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
function page(initial) {
  const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
  return text(renderToStaticMarkup(h(m.WorkspaceContext.Provider, { value: ctx }, h(m.LibraryPage, { books: BOOKS, library: { root: '/lib', series: SERIES }, initial, recent: {} }))));
}

test('the first live book in series order opens the world', () => {
  assert.equal(m.firstBookOf(BOOKS, 'remnant'), 'book_kethra');
  assert.equal(m.firstBookOf(BOOKS, 'none'), null);
  assert.equal(m.firstBookOf(null, 'remnant'), null);
});

test('with a series picked there is a Books / Series world switch; Books shows the books', () => {
  const html = page({ view: 'all', series: 'remnant' });
  assert.match(html, /aria-label="Series view"/);
  assert.match(html, /aria-pressed="true">Books<\/button>/);
  assert.match(html, /My Library/);
  assert.doesNotMatch(page({ view: 'all' }), /aria-label="Series view"/, 'no switch for all books');
});

test('Series world shows the world inside the Library (a section, not a second main) instead of the books', () => {
  const raw = renderToStaticMarkup(
    h(m.WorkspaceContext.Provider, { value: { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} } }, h(m.LibraryPage, { books: BOOKS, library: { root: '/lib', series: SERIES }, initial: { view: 'all', series: 'remnant', seriesView: 'world' }, recent: {} })),
  );
  const html = text(raw);
  assert.match(html, /aria-pressed="true">Series world & notes<\/button>/);
  assert.match(html, /<section aria-label="Series world" class="series-world sw-embedded"><h2>Series world<\/h2>/);
  assert.equal((html.match(/<main/g) ?? []).length, 1);
  assert.doesNotMatch(html, /My Library/);
  assert.deepEqual(audit(raw, { landmarks: ['main'] }), []);
});

test('the Series card has a World button for each series', () => {
  assert.match(page({ view: 'all' }), /aria-label="Open the world and notes of The Remnant Worlds">World<\/button>/);
});
