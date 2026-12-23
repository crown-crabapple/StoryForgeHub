// Settings in tabs, and a book's own settings page: the addresses, who sees which tab, what each tab holds, and that what belongs to one book
// (title and series, grammar and style checks, AI provider and level) is on that book's page, not on Settings.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { BOOK_SETTINGS_SECTIONS, SETTINGS_SECTIONS, bookSettingsHref, parseRoute, settingsHref } from '../src/routes.js';

let vite;
let S;
let B;
let Shell;
before(async () => {
  vite = await createServer({ root: fileURLToPath(new URL('..', import.meta.url)), logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  S = await vite.ssrLoadModule('/src/ai/SettingsView.jsx');
  B = await vite.ssrLoadModule('/src/prefs/BookSettingsView.jsx');
  Shell = await vite.ssrLoadModule('/src/shell/AppShell.jsx');
});
after(async () => {
  await vite?.close();
});

const html = (el) => renderToStaticMarkup(el);
const text = (out) => out.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const h2s = (out) => [...out.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((x) => text(x[1]));
const current = (out) => [...out.matchAll(/<a [^>]*aria-current="page"[^>]*>(.*?)<\/a>/g)].map((x) => text(x[1]));
const BOOKS = [{ id: 'book_1', title: 'The Salt Orchard', slug: 'salt-orchard', series: null }];

test('addresses: /settings is General, each other section has its own; a book\'s settings live under the book', () => {
  assert.deepEqual(parseRoute('/settings'), { name: 'settings' });
  for (const s of SETTINGS_SECTIONS.filter((x) => x.key !== 'general' && x.key !== 'members')) assert.deepEqual(parseRoute(settingsHref(s.key)), { name: 'settings', section: s.key });
  assert.deepEqual(parseRoute('/settings/members'), { name: 'members' });
  assert.equal(parseRoute('/settings/general').name, 'notfound', 'General is /settings itself, one address per page');
  assert.equal(parseRoute('/settings/nope').name, 'notfound');
  assert.equal(settingsHref(), '/settings');
  for (const s of BOOK_SETTINGS_SECTIONS) assert.deepEqual(parseRoute(bookSettingsHref('book 1', s.key)), { name: 'bookSettings', bookId: 'book 1', section: s.key });
  assert.equal(bookSettingsHref('b'), '/books/b/settings');
  assert.equal(parseRoute('/books/b/settings/general').name, 'notfound');
  assert.equal(parseRoute('/books/b/settings/nope').name, 'notfound');
  assert.deepEqual(parseRoute('/books/b/settings/'), { name: 'bookSettings', bookId: 'b', section: 'general' });
});

test('who sees which tab: personal mode has all but Members and Sync keys; in shared mode a member has no admin tabs, everyone signed in has Sync keys, and Sync with a server is personal only', () => {
  const keys = (user, mode) => S.settingsSections(user, mode).map((s) => s.key);
  assert.deepEqual(keys(null, 'personal'), ['general', 'appearance', 'workspace', 'ai', 'integrations', 'export', 'books', 'extensions', 'sync']);
  assert.deepEqual(keys({ role: 'editor' }, 'shared'), ['general', 'appearance', 'workspace', 'ai', 'books', 'extensions', 'sync-keys']);
  assert.deepEqual(keys({ role: 'owner' }, 'shared'), SETTINGS_SECTIONS.map((s) => s.key).filter((k) => k !== 'sync'));
});

test('each Settings tab: real links with the open one marked, and only its own sections', () => {
  const at = (section) => html(h(S.SettingsView, section ? { section } : {}));
  const general = at(null);
  assert.deepEqual(current(general), ['General']);
  assert.match(general, /<nav aria-label="Settings sections"/);
  assert.match(general, /href="\/settings\/appearance"/);
  assert.ok(h2s(general).includes('Profile') && h2s(general).includes('Features'));
  assert.ok(!h2s(general).includes('Theme'));
  const look = at('appearance');
  assert.deepEqual(current(look), ['Appearance']);
  assert.deepEqual(h2s(look).slice(0, 3), ['Theme', 'Typography', 'Layout']);
  assert.ok(h2s(at('ai')).includes('Set up AI (optional)'));
  assert.deepEqual(h2s(at('integrations')).filter((x) => x === 'Plugins' || x === 'Webhooks'), ['Plugins', 'Webhooks']);
  assert.ok(h2s(at('export')).includes('EPUB validation (optional)'));
  assert.ok(h2s(at('books')).includes('Book settings'));
});

test('nothing that belongs to one book is on Settings any more', () => {
  for (const section of [undefined, 'appearance', 'ai', 'integrations', 'export', 'books']) {
    const t = h2s(html(h(S.SettingsView, section ? { section } : {})));
    for (const gone of ['Grammar checks', 'Style checks', 'Books', 'Title and series']) assert.ok(!t.includes(gone), `${section}: ${gone}`);
  }
  const src = readFileSync(new URL('../src/ai/SettingsView.jsx', import.meta.url), 'utf8');
  for (const gone of ['<GrammarSettings', '<StyleSettings', '<BookAdminSettings', '<BookAiRow']) assert.ok(!src.includes(gone), gone);
});

test('a book\'s settings: three tabs under the book, each with the book\'s own sections; the book is named', () => {
  const at = (section) => html(h(B.BookSettingsView, { bookId: 'book_1', section, books: BOOKS }));
  const general = at('general');
  assert.match(general, /<h1>Book settings<\/h1>/);
  assert.match(text(general), /For The Salt Orchard only/);
  assert.match(general, /<nav aria-label="Book settings sections"/);
  assert.deepEqual(current(general), ['Title and series']);
  assert.match(general, /href="\/books\/book_1\/settings\/checks"/);
  assert.match(general, /href="\/books\/book_1\/settings\/ai"/);
  assert.deepEqual(h2s(general), ['Cover', 'Title and series']);
  assert.deepEqual(h2s(at('checks')), ['Grammar checks', 'Style checks']);
  assert.deepEqual(h2s(at('ai')), ['AI provider', 'AI level', 'AI approval']);
  assert.match(at('ai'), /href="\/settings\/ai"/, 'the providers themselves are set up in Settings, AI');
  assert.match(text(html(h(B.BookSettingsView, { bookId: 'book_x', books: BOOKS }))), /Book not found/);
});

test('the book bar links to the book\'s settings, marked while it is open', () => {
  const bar = (tab) => html(h(Shell.AppShell, { books: BOOKS, bookId: 'book_1', tab }, h('main', null, 'x')));
  const link = (out) => out.match(/<a [^>]*href="\/books\/book_1\/settings"[^>]*>/)?.[0] ?? '';
  assert.match(link(bar('manuscript')), /aria-label="Book settings"/);
  assert.doesNotMatch(link(bar('manuscript')), /aria-current/);
  assert.match(link(bar('settings')), /aria-current="page"/);
});
