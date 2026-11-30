// v3 design: project card in the explorer, BookCover, EntryPortrait, InspectorTabs.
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
  for (const p of ['/src/platform/BookCover.jsx', '/src/platform/EntryPortrait.jsx', '/src/platform/ProjectCard.jsx', '/src/platform/InspectorTabs.jsx', '/src/platform/Explorer.jsx', '/src/platform/workspace-state.js']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const BOOK = {
  id: 'book_1',
  slug: 'salt-orchard',
  title: 'The Salt Orchard',
  status: 'drafting',
  genre: ['Fantasy'],
  word_count: 82430,
  word_target: 110000,
  scene_count: 41,
  pen_name_display: 'A. Writer',
  cover_state: 'none',
  cover_url: null,
};

describe('BookCover', () => {
  test('shows the image when the cover is an image', () => {
    const html = renderToStaticMarkup(h(m.BookCover, { book: { ...BOOK, cover_state: 'image', cover_url: '/api/books/book_1/cover?v=abcd1234' } }));
    assert.match(html, /<img[^>]+src="\/api\/books\/book_1\/cover\?v=abcd1234"/);
    assert.match(html, /alt="Cover of The Salt Orchard"/);
  });
  test('generates a cover otherwise, at the given size', () => {
    const html = renderToStaticMarkup(h(m.BookCover, { book: BOOK, width: 92, height: 118 }));
    assert.ok(!/<img/.test(html));
    assert.match(html, /role="img"/);
    assert.match(html, /aria-label="Generated cover for The Salt Orchard"/);
    assert.match(html, /width:92px;height:118px/);
    assert.match(html, /A\. Writer/);
  });
});

describe('EntryPortrait', () => {
  test('an entry with an image gets an img named for the entry', () => {
    const html = renderToStaticMarkup(h(m.EntryPortrait, { bookId: 'book_1', entry: { id: 'entry_1', name: 'Mara Venn', image: 'assets/mara.png', image_url: '/api/books/book_1/entries/entry_1/image?v=12345678' }, size: 48 }));
    assert.match(html, /<img[^>]+src="\/api\/books\/book_1\/entries\/entry_1\/image\?v=12345678"/);
    assert.match(html, /alt="Mara Venn"/);
  });
  test('without an image it shows initials, labelled with the name', () => {
    const html = renderToStaticMarkup(h(m.EntryPortrait, { bookId: 'book_1', entry: { id: 'entry_2', name: 'Mara Venn' }, shape: 'rounded' }));
    assert.ok(!/<img/.test(html));
    assert.match(html, /role="img"/);
    assert.match(html, /aria-label="Mara Venn"/);
    assert.match(html, />MV</);
    assert.match(html, /entry-portrait-rounded/);
  });
  test('initialsOf', () => {
    assert.equal(m.initialsOf('mara'), 'M');
    assert.equal(m.initialsOf('  '), '?');
    assert.equal(m.initialsOf('Anna Marie Cole'), 'AC');
  });
});

describe('ProjectCard', () => {
  test('renders the title as a link to Project Home, with words and stats', () => {
    const html = renderToStaticMarkup(h(m.ProjectCard, { book: BOOK }));
    assert.match(html, /Project: The Salt Orchard/);
    assert.match(html, /<a href="\/books\/book_1\/home"[^>]*>The Salt Orchard<\/a>/);
    assert.match(html, /Novel · Fantasy/);
    assert.match(html, /Drafting/);
    assert.match(html, /82,430 \/ 110,000 words/);
    assert.match(html, />41</);
    assert.match(html, />75%</);
    assert.match(html, /role="progressbar"/);
  });
  test('hides the tiles and lines whose data is missing', () => {
    const html = renderToStaticMarkup(h(m.ProjectCard, { book: { id: 'book_2', title: 'Bare', genre: [], word_count: 120, word_target: null } }));
    assert.ok(!/Novel/.test(html));
    assert.ok(!/Draft</.test(html));
    assert.ok(!/Scenes/.test(html));
    assert.ok(!/Chapters/.test(html));
    assert.ok(!/role="progressbar"/.test(html));
    assert.match(html, /120 words/);
  });
});

describe('Explorer project card', () => {
  const render = (extra) => renderToStaticMarkup(h(m.Explorer, { bookId: 'book_1', title: 'The Salt Orchard', modeId: null, activeKey: null, workspace: m.emptyWorkspace(), moduleOn: () => true, ...extra }));
  test('shows the card when a book is given', () => {
    const html = render({ book: BOOK });
    assert.match(html, /class="project-card"/);
    assert.ok(!/explorer-book/.test(html));
  });
  test('falls back to the plain title without a book', () => {
    const html = render({ book: null });
    assert.match(html, /<p class="explorer-book">The Salt Orchard<\/p>/);
    assert.ok(!/project-card/.test(html));
  });
});

describe('InspectorTabs', () => {
  const tabs = [
    { id: 'a', label: 'Alpha', render: () => h('p', null, 'panel A') },
    { id: 'b', label: 'Beta', render: () => h('p', null, 'panel B') },
    { id: 'c', label: 'Gamma', render: () => h('p', null, 'panel C') },
  ];
  test('keyboard: arrows wrap, Home and End jump, other keys are ignored', () => {
    assert.equal(m.nextTabIndex('ArrowRight', 0, 3), 1);
    assert.equal(m.nextTabIndex('ArrowRight', 2, 3), 0);
    assert.equal(m.nextTabIndex('ArrowLeft', 0, 3), 2);
    assert.equal(m.nextTabIndex('Home', 2, 3), 0);
    assert.equal(m.nextTabIndex('End', 0, 3), 2);
    assert.equal(m.nextTabIndex('a', 0, 3), -1);
  });
  test('uncontrolled starts on the first tab with only it in the tab order', () => {
    const html = renderToStaticMarkup(h(m.InspectorTabs, { label: 'Entry', tabs }));
    assert.match(html, /role="tablist" aria-label="Entry"/);
    assert.equal((html.match(/role="tab"/g) ?? []).length, 3);
    assert.match(html, /panel A/);
    assert.ok(!/panel B/.test(html));
    assert.equal((html.match(/aria-selected="true"/g) ?? []).length, 1);
    assert.match(html, /role="tabpanel"/);
  });
  test('controlled value selects that tab', () => {
    const html = renderToStaticMarkup(h(m.InspectorTabs, { label: 'Entry', tabs, value: 'c', onChange: () => {} }));
    assert.match(html, /panel C/);
    assert.ok(!/panel A/.test(html));
  });
});
