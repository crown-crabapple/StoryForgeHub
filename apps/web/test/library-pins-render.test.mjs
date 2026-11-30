// Phase 9 M1: the library's pin button, Pinned list, Collections and the collection filter. Server-rendered; no browser, no network.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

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

const book = (slug, title) => ({
  id: `book_${slug}`, slug, title, status: 'drafting', series: null, series_number: null, series_title: null, scene_count: 2, word_count: 1000,
  error_count: 0, warning_count: 0, pen_name_display: null, genre: [], word_target: null, archived: false, cover_state: 'none', cover_url: null,
});
const BOOKS = [book('a', 'Alpha'), book('b', 'Bravo'), book('c', 'Charlie')];
const text = (html) => html.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
function page(workspace, initial) {
  const ctx = { workspace, loaded: true, canSave: true, update: () => {} };
  return text(renderToStaticMarkup(h(m.WorkspaceContext.Provider, { value: ctx }, h(m.LibraryPage, { books: BOOKS, library: { root: '/lib', series: [] }, initial, recent: {} }))));
}
const titles = (html) => [...html.matchAll(/<span id="card-title-book_[^"]*" class="card-title">([^<]*)<\/span>/g)].map((x) => x[1]);

test('every card has a pin button next to its link, not inside it', () => {
  const html = page(m.emptyWorkspace(), { view: 'all' });
  const items = [...html.matchAll(/<li class="card-item">(.*?)<\/li>/g)].map((x) => x[1]);
  assert.equal(items.length, 3);
  for (const li of items) {
    const link = li.match(/<a\b.*?<\/a>/)[0];
    assert.doesNotMatch(link, /<button/);
    assert.match(li, /<button[^>]*aria-pressed="false"[^>]*aria-label="Pin (Alpha|Bravo|Charlie)"/);
  }
});

test('a pinned book shows a pressed button and is listed under Pinned', () => {
  const ws = m.pinBook(m.emptyWorkspace(), 'book_b');
  const html = page(ws, { view: 'all' });
  assert.match(html, /aria-pressed="true"[^>]*aria-label="Pin Bravo"/);
  assert.match(html, /id="lp-pinned-h">Pinned<\/p><ul[^>]*><li><a href="\/books\/book_b" class="lp-nav-item"><span class="lp-nav-label">Bravo<\/span>/);
  assert.doesNotMatch(page(m.emptyWorkspace(), { view: 'all' }), /Pinned<\/p>/);
});

test('Collections lists the author\'s collections with counts, and choosing one filters the grid', () => {
  let ws = m.createCollection(m.emptyWorkspace(), 'Beach reads', 'c1');
  ws = m.addToCollection(ws, 'c1', 'book_a');
  ws = m.addToCollection(ws, 'c1', 'book_c');
  const all = page(ws, { view: 'all' });
  assert.match(all, /<span class="lp-nav-label">Beach reads<\/span><span class="sf-count">2<\/span>/);
  assert.deepEqual(titles(all), ['Alpha', 'Bravo', 'Charlie']);
  const filtered = page(ws, { view: 'all', collection: 'c1' });
  assert.deepEqual(titles(filtered), ['Alpha', 'Charlie']);
  assert.match(filtered, /aria-current="true"><span class="lp-nav-label">Beach reads/);
  assert.match(filtered, /<h1[^>]*>Beach reads<\/h1>/);
  assert.deepEqual(titles(page(ws, { view: 'all', collection: 'gone' })), ['Alpha', 'Bravo', 'Charlie']);
});

test('the card menu offers the collections and the existing filters stay', () => {
  const html = page(m.emptyWorkspace(), { view: 'all' });
  assert.match(html, /aria-label="New collection"/);
  assert.match(html, /<span class="lp-nav-label">Standalone<\/span>/);
  assert.match(html, /<span class="lp-nav-label">Archived<\/span>/);
});
