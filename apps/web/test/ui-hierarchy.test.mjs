// The 2026-11 UI hierarchy pass: the rail's default-closed chapters and "near this chapter" window, compact counts, the library's
// recently-edited memory and sort, the writing strip and the Scene tab's continuity alert line.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { chaptersInView, collapse, compactWords, expand, isCollapsed, NEAR_MIN_CHAPTERS, NEAR_SPAN } from '../src/structure/collapse.js';
import { filterBooks } from '../src/library/filter.js';
import { ago, continueBook, lastTouched } from '../src/library/recent.js';

// the .jsx components load through Vite (as in the other render tests)
let vite;
let WritingStrip;
let SaveStatusView;
let BookActions;
before(async () => {
  vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  ({ WritingStrip } = await vite.ssrLoadModule('/src/writing/WritingStrip.jsx'));
  ({ SaveStatusView } = await vite.ssrLoadModule('/src/shell/SaveStatus.jsx'));
  ({ BookActions } = await vite.ssrLoadModule('/src/export/BookActions.jsx'));
});
after(async () => {
  await vite?.close();
});

test('collapse: acts open unless closed; chapters closed unless opened or holding the current scene; a closed current chapter stays closed', () => {
  const keys = new Set();
  assert.equal(isCollapsed(keys, 'act:1'), false);
  assert.equal(isCollapsed(keys, 'ch:3'), true);
  assert.equal(isCollapsed(keys, 'ch:3', true), false);
  expand(keys, 'ch:3');
  assert.equal(isCollapsed(keys, 'ch:3'), false);
  assert.deepEqual([...keys], ['open:ch:3']);
  collapse(keys, 'ch:3');
  assert.equal(isCollapsed(keys, 'ch:3', true), true, 'closing it by hand wins over holding the current scene');
  assert.deepEqual([...keys], ['ch:3']);
  collapse(keys, 'act:1');
  assert.equal(isCollapsed(keys, 'act:1'), true);
  expand(keys, 'act:1');
  assert.equal(keys.has('open:act:1'), false, 'acts need no "open" key');
});

test('chaptersInView: a short book, no current chapter or scope "all" shows everything; a long book shows the current chapter and its neighbours', () => {
  const short = Array.from({ length: NEAR_MIN_CHAPTERS }, (_, i) => i + 1);
  assert.deepEqual(chaptersInView(short, 5, 'near'), { shown: new Set(short), before: 0, after: 0 });
  const long = Array.from({ length: 33 }, (_, i) => i + 1);
  assert.equal(chaptersInView(long, null, 'near').shown.size, 33);
  assert.equal(chaptersInView(long, 17, 'all').shown.size, 33);
  const mid = chaptersInView(long, 17, 'near');
  assert.deepEqual([...mid.shown], [15, 16, 17, 18, 19]);
  assert.equal(mid.before, 14);
  assert.equal(mid.after, 14);
  const start = chaptersInView(long, 1, 'near');
  assert.deepEqual([...start.shown], [1, 2, 3]);
  assert.equal(start.before, 0);
  assert.equal(start.after, 30);
  assert.equal(chaptersInView(long, 99, 'near').shown.size, 33, 'an unknown chapter shows everything');
  assert.equal(NEAR_SPAN, 2);
});

test('compactWords: whole numbers under 1,000, one decimal under 10k, then whole thousands', () => {
  assert.deepEqual([0, 950, 1000, 1234, 9999, 12345, 98765].map(compactWords), ['0', '950', '1k', '1.2k', '9.9k', '12k', '99k']);
});

test('library: "Recently edited" sorts by the later of edited and opened here; books never touched follow in series order', () => {
  const books = [
    { id: 'a', title: 'Alpha' },
    { id: 'b', title: 'Beta' },
    { id: 'c', title: 'Gamma' },
  ];
  const recent = { a: { opened: '2026-11-01T10:00:00Z' }, c: { opened: '2026-11-01T09:00:00Z', edited: '2026-11-02T09:00:00Z' } };
  assert.deepEqual(filterBooks(books, { sort: 'recent', recent }).map((b) => b.id), ['c', 'a', 'b']);
  assert.equal(lastTouched(recent.c), '2026-11-02T09:00:00Z');
  assert.equal(lastTouched(undefined), '');
});

test('library: the book to continue is the one touched last here, never an archived one', () => {
  const books = [{ id: 'a' }, { id: 'b', archived: true }, { id: 'c' }];
  const recent = { a: { opened: '2026-11-01T10:00:00Z' }, b: { edited: '2026-11-05T10:00:00Z' }, c: { edited: '2026-11-03T10:00:00Z' } };
  assert.equal(continueBook(books, recent).book.id, 'c');
  assert.equal(continueBook(books, {}), null);
  assert.equal(continueBook(null, recent), null);
});

test('ago: minutes, hours, yesterday, days, then a date', () => {
  const now = Date.parse('2026-11-28T12:00:00Z');
  assert.equal(ago('2026-11-28T11:59:50Z', now), 'just now');
  assert.equal(ago('2026-11-28T11:55:00Z', now), '5 min ago');
  assert.equal(ago('2026-11-28T09:00:00Z', now), '3 h ago');
  assert.equal(ago('2026-11-27T10:00:00Z', now), 'yesterday');
  assert.equal(ago('2026-11-24T12:00:00Z', now), '4 days ago');
  assert.equal(ago('not a date', now), '');
});

test('writing strip: save state, scene words, session and today, in a labelled group with no second live region', () => {
  const html = renderToStaticMarkup(h(WritingStrip, { bookId: 'b1', sceneWords: 1234, sceneTitle: 'The Key' }));
  assert.match(html, /role="group" aria-label="Writing status"/);
  assert.match(html, /Scene<\/span> 1,234 words/);
  assert.match(html, /Session<\/span> \+0/);
  assert.match(html, /Today<\/span> 0 words/);
  assert.doesNotMatch(html, /role="status"/, 'the top bar indicator is the live one');
});

test('save indicator: still a live region by default, and the state is in words as well as colour', () => {
  const html = renderToStaticMarkup(h(SaveStatusView, { view: { kind: 'dirty', at: null } }));
  assert.match(html, /role="status" class="save-status" data-state="dirty"/);
  assert.match(html, /Unsaved changes/);
});

test('book bar: the book actions are one labelled menu button (closed); the plain group keeps its four buttons', () => {
  const menu = renderToStaticMarkup(h(BookActions, { bookId: 'b1', slug: 's', title: 'T', menu: true }));
  assert.match(menu, /<button[^>]*class="row-menu-button row-menu-labelled"[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*>Book actions/);
  assert.doesNotMatch(menu, /aria-label="More actions/, 'the visible label is the name');
  const plain = renderToStaticMarkup(h(BookActions, { bookId: 'b1', slug: 's', title: 'T' }));
  assert.equal((plain.match(/<button/g) ?? []).length, 4);
});
