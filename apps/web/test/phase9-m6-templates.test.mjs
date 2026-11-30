// v3 Phase 9 M6 in the web app: the Library's Templates tab (built-in and library templates, "New book from template") and the New book
// dialog opening with a template preselected. Pure helpers plus server-rendered markup (no network, no DOM).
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
  for (const p of ['/src/library/templates-model.js', '/src/library/TemplatesTab.jsx', '/src/library/NewBookDialog.jsx', '/src/library/LibraryPage.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const html = (el) => renderToStaticMarkup(el);
const plain = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const tpl = (over = {}) => ({ name: 'blank', title: 'Blank', description: 'An empty book.', beats: [], acts: 0, chapters: 0, scenes: 0, source: 'builtin', ...over });
const BUILTIN = [tpl(), tpl({ name: 'story-circle', title: 'Story Circle', description: 'Eight beats.', beats: ['You', 'Need'], acts: 3, chapters: 1, scenes: 8 })];
const MINE = tpl({ name: 'mystery-arc', title: 'Mystery arc', description: 'My arc.', acts: 1, chapters: 2, scenes: 1, source: 'library', shadows_builtin: false });
const SHADOW = tpl({ name: 'blank', title: 'My blank', description: 'Mine.', source: 'library', shadows_builtin: true });

describe('templates model', () => {
  test('the tabs are Books, Universes, then Templates', () => {
    assert.deepEqual(m.LIBRARY_TABS.map((t) => t.label), ['Books', 'Universes', 'Templates']);
  });
  test('keeps text: counts, singular forms, Structure only for an empty template', () => {
    assert.equal(m.keepsText(tpl()), 'Structure only');
    assert.equal(m.keepsText(tpl({ acts: 1, chapters: 1, scenes: 1 })), '1 act · 1 chapter · 1 scene');
    assert.equal(m.keepsText(BUILTIN[1]), '3 acts · 1 chapter · 8 scenes · 2 beats');
  });
  test('rows: built-in first then library, tags, Replaces built-in, keys match the New book dialog', () => {
    const rows = m.templateRows([MINE, ...BUILTIN, SHADOW]);
    assert.deepEqual(rows.map((r) => r.key), ['blank', 'story-circle', 'library:mystery-arc', 'library:blank']);
    assert.deepEqual(rows.map((r) => r.tag), ['Built-in', 'Built-in', 'Library', 'Library']);
    assert.deepEqual(rows.map((r) => r.replacesBuiltin), [false, false, false, true]);
    for (const t of [...BUILTIN, MINE, SHADOW]) assert.equal(m.templateKey(t), m.templateValue(t));
    assert.equal(rows[2].keeps, '1 act · 2 chapters · 1 scene');
  });
  test('rows: no list, a source-less template is built-in, a missing title falls back to the name', () => {
    assert.deepEqual(m.templateRows(null), []);
    const [r] = m.templateRows([{ name: 'x' }]);
    assert.equal(r.source, 'builtin');
    assert.equal(r.title, 'x');
  });
});

describe('the Templates tab', () => {
  test('lists both groups with tags, what each keeps and a New book from template button per row', () => {
    const out = html(h(m.TemplatesView, { templates: [...BUILTIN, MINE, SHADOW], onNewBook: () => {} }));
    const text = plain(out);
    assert.ok(text.includes('Templates') && text.includes('Built-in') && text.includes('Library'));
    assert.ok(text.includes('Story Circle') && text.includes('Eight beats.') && text.includes('Keeps 3 acts · 1 chapter · 8 scenes · 2 beats'));
    assert.ok(text.includes('Mystery arc Library'));
    assert.ok(text.includes('My blank Library Replaces built-in'));
    assert.equal(out.split('New book from template</button>').length - 1, 4);
    assert.ok(!text.includes('Save a book as a template'));
  });
  test('no library templates: the empty note says how to save one', () => {
    const text = plain(html(h(m.TemplatesView, { templates: BUILTIN, onNewBook: () => {} })));
    assert.ok(text.includes('Save a book as a template from its book actions.'));
  });
  test('loading and error', () => {
    assert.ok(plain(html(h(m.TemplatesView, { templates: null, loading: true, onNewBook: () => {} }))).includes('Loading'));
    assert.ok(plain(html(h(m.TemplatesView, { templates: null, error: 'Request failed (500)', onNewBook: () => {} }))).includes('Request failed (500)'));
  });
});

describe('the Library page', () => {
  const books = [{ id: 'book_a', slug: 'a', title: 'Alpha', status: 'drafting', series: null, series_number: null, series_title: null, scene_count: 2, word_count: 10, error_count: 0, warning_count: 0, pen_name_display: null, genre: [], word_target: null, archived: false, cover_state: 'none', cover_url: null }];
  test('has Books and Templates buttons; Books is pressed by default and shows the books', () => {
    const out = html(h(m.LibraryPage, { books, library: { root: '/lib', series: [] } }));
    assert.match(out, /aria-label="Library view"/);
    assert.match(out, /aria-pressed="true">Books</);
    assert.match(out, /aria-pressed="false">Templates</);
    assert.ok(out.includes('My Library') && !out.includes('templates-heading'));
  });
  test('the Templates tab replaces the book list', () => {
    const out = html(h(m.LibraryPage, { books, library: { root: '/lib', series: [] }, initial: { tab: 'templates' } }));
    assert.match(out, /aria-pressed="true">Templates</);
    assert.ok(out.includes('templates-heading') && !out.includes('My Library'));
  });
});

describe('the New book dialog', () => {
  const templates = [...BUILTIN, MINE];
  const checked = (out) => [...out.matchAll(/<input[^>]*type="radio"[^>]*>/g)].map((x) => x[0]).filter((s) => /checked/.test(s)).map((s) => /value="([^"]*)"/.exec(s)[1]);
  test('the first template is selected by default', () => {
    assert.deepEqual(checked(html(h(m.NewBookDialog, { templates, onClose: () => {} }))), ['blank']);
  });
  test('initialTemplate preselects a built-in or a library template', () => {
    assert.deepEqual(checked(html(h(m.NewBookDialog, { templates, initialTemplate: 'story-circle', onClose: () => {} }))), ['story-circle']);
    assert.deepEqual(checked(html(h(m.NewBookDialog, { templates, initialTemplate: 'library:mystery-arc', onClose: () => {} }))), ['library:mystery-arc']);
  });
  test('an unknown initialTemplate falls back to the first', () => {
    assert.deepEqual(checked(html(h(m.NewBookDialog, { templates, initialTemplate: 'library:gone', onClose: () => {} }))), ['blank']);
  });
});
