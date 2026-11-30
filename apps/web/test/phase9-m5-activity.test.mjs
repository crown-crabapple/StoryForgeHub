// v3 Phase 9 M5 in the web app (ADR 0013): the notifications bell and inbox, the activity feed in words, the Project Home Activity card and the library's Recent activity.
// Pure helpers plus server-rendered markup (no network, no DOM).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const B = 'salt-orchard';
let vite;
const m = {};

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of [
    '/src/notifications/model.js',
    '/src/notifications/NotificationBell.jsx',
    '/src/activity/feed-model.js',
    '/src/activity/ActivityCard.jsx',
    '/src/activity/LibraryActivity.jsx',
    '/src/home/ProjectHome.jsx',
    '/src/home/model.js',
    '/src/platform/WorkspaceContext.jsx',
    '/src/platform/workspace-state.js',
    '/src/prefs/PrefsContext.jsx',
    '/src/shortcuts/registry.js',
  ]) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const html = (el) => renderToStaticMarkup(el);
const plain = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const NOW = Date.parse('2026-11-30T12:00:00Z');
const at = (minutesAgo) => new Date(NOW - minutesAgo * 60000).toISOString();

const note = (over = {}) => ({ id: 'n1', at: at(5), kind: 'comment', book: B, book_title: 'The Salt Orchard', ref: 'c1', read: false, ...over });
const row = (over = {}) => ({ id: 'r1', at: at(10), last_at: at(10), count: 1, who: { id: 'u1', name: 'Ilse' }, actor: 'author', action: 'author.edit', workflow: 'write', target: { kind: 'scene', id: 's1', label: 'Chapter 1', path: 'scenes/s1.md' }, ...over });

describe('notification model', () => {
  test('a sentence for every kind, "a book" without a title', () => {
    assert.equal(m.notificationText(note()), 'New comment on The Salt Orchard');
    assert.equal(m.notificationText(note({ kind: 'suggestion' })), 'New suggestion on The Salt Orchard');
    assert.equal(m.notificationText(note({ kind: 'ai-run' })), 'Your AI run finished in The Salt Orchard');
    assert.equal(m.notificationText(note({ kind: 'share-opened' })), 'A share link to The Salt Orchard was opened');
    assert.equal(m.notificationText(note({ book_title: null })), 'New comment on a book');
    assert.equal(m.notificationText(note({ kind: 'ai-run', book_title: '' })), 'Your AI run finished in a book');
  });
  test('links', () => {
    assert.equal(m.notificationHref(note()), `/books/${B}/queue`);
    assert.equal(m.notificationHref(note({ kind: 'suggestion' })), `/books/${B}/queue`);
    assert.equal(m.notificationHref(note({ kind: 'ai-run' })), `/books/${B}`);
    assert.equal(m.notificationHref(note({ kind: 'share-opened' })), '/settings/members');
  });
  test('badge text and label', () => {
    assert.equal(m.badgeText(0), '');
    assert.equal(m.badgeText(1), '1');
    assert.equal(m.badgeText(9), '9');
    assert.equal(m.badgeText(10), '9+');
    assert.equal(m.badgeText(250), '9+');
    assert.equal(m.bellLabel(3), 'Notifications, 3 unread');
    assert.equal(m.bellLabel(0), 'Notifications, 0 unread');
  });
  test('relative time and when the bell hides', () => {
    assert.equal(m.notificationTime(at(5), NOW), '5 min ago');
    assert.equal(m.hideBell('personal', 0), true);
    assert.equal(m.hideBell('personal', 2), false);
    assert.equal(m.hideBell('shared', 0), false);
  });
});

describe('notification bell', () => {
  test('closed: a button with the unread count in its name and the badge', () => {
    const out = html(h(m.NotificationBellView, { items: [note()], unread: 12, status: 'ok' }));
    assert.match(out, /aria-label="Notifications, 12 unread"/);
    assert.match(out, /aria-expanded="false"/);
    assert.match(out, />9\+</);
    assert.ok(!out.includes('id="notif-panel"'));
  });
  test('no badge without unread', () => {
    assert.ok(!html(h(m.NotificationBellView, { items: [], unread: 0, status: 'ok' })).includes('notif-badge'));
  });
  test('open and empty: Nothing new', () => {
    const out = html(h(m.NotificationBellView, { items: [], unread: 0, status: 'ok', defaultOpen: true }));
    assert.ok(plain(out).includes('Nothing new'));
    assert.ok(!out.includes('Mark all read'));
  });
  test('open and unreadable: the 503 message', () => {
    const out = html(h(m.NotificationBellView, { items: [], unread: 0, status: 'unavailable', defaultOpen: true }));
    assert.ok(plain(out).includes('Notifications cannot be read'));
  });
  test('open with items: newest first as given, unread marked, links, Mark all read', () => {
    const items = [note({ id: 'n1', at: at(5) }), note({ id: 'n2', kind: 'ai-run', at: at(90), read: true }), note({ id: 'n3', kind: 'share-opened', book_title: null, at: at(2000) })];
    const out = html(h(m.NotificationBellView, { items, unread: 2, status: 'ok', defaultOpen: true, now: NOW }));
    const text = plain(out);
    assert.ok(text.includes('Mark all read'));
    assert.ok(text.indexOf('New comment on The Salt Orchard') < text.indexOf('Your AI run finished in The Salt Orchard'));
    assert.ok(text.includes('A share link to a book was opened'));
    assert.ok(text.includes('5 min ago') && text.includes('2 h ago'));
    assert.equal(out.split('is-unread').length - 1, 2);
    assert.equal(out.split('aria-label="Unread"').length - 1, 2);
    assert.ok(out.includes(`href="/books/${B}/queue"`) && out.includes(`href="/books/${B}"`) && out.includes('href="/settings/members"'));
  });
  test('the file that handles Escape is registered as a widget', () => {
    assert.ok(m.WIDGET_KEYS.some((w) => w.file === 'notifications/NotificationBell.jsx'));
  });
});

describe('activity feed model', () => {
  test('a sentence for every action', () => {
    const cases = [
      ['author.edit', 'Ilse edited Chapter 1'],
      ['suggestion.accept', 'Ilse accepted a suggestion on Chapter 1'],
      ['suggestion.decline', 'Ilse declined a suggestion on Chapter 1'],
      ['undo', 'Ilse undid a change to Chapter 1'],
      ['revision.restore', 'Ilse restored a revision of Chapter 1'],
      ['external.change', 'Ilse changed Chapter 1'],
      ['ai.generation', 'Ilse generated text in Chapter 1'],
      ['check.report', 'Ilse checked Chapter 1'],
      ['publish', 'Ilse published Chapter 1'],
      ['baseline', 'Ilse changed Chapter 1'],
      ['ai.chat', 'Ilse changed Chapter 1'],
    ];
    for (const [action, want] of cases) assert.equal(m.feedSentence(row({ action })), want, action);
  });
  test('who: the name, else a word for the actor', () => {
    const none = { id: null, name: null };
    assert.equal(m.whoText(row({ who: none, actor: 'ai' })), 'AI');
    assert.equal(m.whoText(row({ who: none, actor: 'external' })), 'Outside change');
    assert.equal(m.whoText(row({ who: none, actor: 'system' })), 'StoryForge');
    assert.equal(m.whoText(row({ who: none, actor: 'author' })), 'Someone');
    assert.equal(m.whoText(row({ who: { id: 'u', name: 'Bo' }, actor: 'ai' })), 'Bo');
  });
  test('x N when the row stands for several, and the time', () => {
    assert.equal(m.feedSentence(row({ count: 1 })), 'Ilse edited Chapter 1');
    assert.equal(m.feedSentence(row({ count: 4 })), 'Ilse edited Chapter 1 ×4');
    assert.equal(m.feedTime(row({ at: at(60), last_at: at(3) }), NOW), '3 min ago');
    assert.equal(m.feedTime(row({ at: at(60), last_at: undefined }), NOW), '1 h ago');
  });
  test('the model: off, empty, rows', () => {
    assert.equal(m.feedModel({ enabled: false, rows: [] }).state, 'off');
    assert.equal(m.feedModel({ enabled: true, rows: [] }).state, 'empty');
    assert.equal(m.feedModel({ enabled: true, rows: [row()] }).state, 'rows');
  });
  test('the feed read', () => {
    assert.equal(m.feedUrl('a b', 5), '/api/books/a%20b/activity/feed?limit=5');
    assert.equal(m.homeUrls(B).feed, `/api/books/${B}/activity/feed?limit=15`);
  });
  test('merge: newest first across books, titles added, off feeds and unreadable feeds skipped, limited', () => {
    const feeds = [
      { bookId: 'a', title: 'Alpha', data: { enabled: true, rows: [row({ id: 'a1', last_at: at(30) }), row({ id: 'a2', last_at: at(300) })] } },
      { bookId: 'b', title: 'Beta', data: { enabled: true, rows: [row({ id: 'b1', last_at: at(10) }), row({ id: 'b2', last_at: at(100) })] } },
      { bookId: 'c', title: 'Gamma', data: { enabled: false, rows: [row({ id: 'c1', last_at: at(1) })] } },
      { bookId: 'd', title: 'Delta', data: null },
    ];
    const rows = m.mergeFeeds(feeds, 3);
    assert.deepEqual(rows.map((r) => r.id), ['b1', 'a1', 'b2']);
    assert.deepEqual(rows.map((r) => r.bookTitle), ['Beta', 'Alpha', 'Beta']);
    assert.equal(m.mergeFeeds(feeds).length, 4);
  });
});

describe('activity rendering', () => {
  test('the card: rows, empty, disabled, unavailable', () => {
    const state = (data, extra = {}) => ({ data, error: null, loading: false, ...extra });
    const rows = plain(html(h(m.ActivityCard, { state: state({ enabled: true, rows: [row({ count: 2 }), row({ id: 'r2', actor: 'ai', who: { id: null, name: null }, action: 'ai.generation' })] }), now: NOW })));
    assert.ok(rows.includes('Activity') && rows.includes('Ilse edited Chapter 1 ×2') && rows.includes('AI generated text in Chapter 1') && rows.includes('10 min ago'));
    assert.ok(plain(html(h(m.ActivityCard, { state: state({ enabled: true, rows: [] }) }))).includes('No changes recorded yet'));
    const off = plain(html(h(m.ActivityCard, { state: state({ enabled: false, rows: [] }) })));
    assert.ok(off.includes('Activity comes from change receipts, which are turned off for this book.'));
    assert.ok(plain(html(h(m.ActivityCard, { state: state(null) }))).includes('Activity is not available'));
    assert.ok(plain(html(h(m.ActivityCard, { state: state(null, { error: 'Request failed (403)' }) }))).includes('Activity is not available'));
    assert.ok(plain(html(h(m.ActivityCard, { state: state(null, { loading: true }) }))).includes('Loading'));
  });
  test('Project Home shows the Activity card from the injected feed', () => {
    const prefs = {
      profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
      layers: { library: null, book: null, profile: {} },
      effective: { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} },
      sources: {},
      order: null,
      modules: Object.fromEntries(['ai', 'continuity', 'receipts', 'suggestions', 'insights', 'tasks', 'workspace'].map((id) => [id, { on: true, source: 'profile', locked: false }])),
      warnings: [],
    };
    const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
    const data = { book: { data: { id: B, title: 'The Salt Orchard' } }, feed: { data: { enabled: true, rows: [row()] } } };
    const out = plain(html(h(m.PrefsProvider, { initial: prefs }, h(m.WorkspaceContext.Provider, { value: ctx }, h(m.ProjectHome, { bookId: B, data })))));
    assert.ok(out.includes('Ilse edited Chapter 1'));
  });
  test('the library section: merged rows with book titles; nothing when there are no rows', () => {
    const feeds = [
      { bookId: 'a', title: 'Alpha', data: { enabled: true, rows: [row({ id: 'a1', last_at: at(30) })] } },
      { bookId: 'b', title: 'Beta', data: { enabled: true, rows: [row({ id: 'b1', last_at: at(10), action: 'publish' })] } },
    ];
    const out = html(h(m.LibraryActivity, { picks: [], feeds, now: NOW }));
    const text = plain(out);
    assert.ok(text.includes('Recent activity'));
    assert.ok(text.indexOf('Ilse published Chapter 1 · Beta') < text.indexOf('Ilse edited Chapter 1 · Alpha'));
    assert.equal(html(h(m.LibraryActivity, { picks: [], feeds: [] })), '');
  });
});
