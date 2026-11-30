// V3 Phase 4: the Ideas inbox. Pure helpers (filters, state detection, request bodies) and server-rendered markup in the classic shell and in StudioShell (`inlineRegions`).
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
  for (const p of ['/src/notes/ideas-model.js', '/src/notes/ideas-page.jsx', '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx'])
    Object.assign(m, await vite.ssrLoadModule(p));
  const root = await copyFixture('valid/salt-orchard');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  try {
    d.books = clone(await repo.listBooks());
  } finally {
    await repo.close?.();
  }
});
after(async () => {
  await vite?.close();
});

const link = (ref, kind = 'entry') => ({ ref, id: kind ? `entry_${ref}` : null, kind, slug: ref, name: ref, state: kind ? 'ok' : 'broken' });
const note = (id, over = {}) => ({ id, kind: 'research', title: `Idea ${id}`, tags: ['idea'], links: [], excerpt: `About ${id}`, archived: false, sha256: `sha-${id}`, updated_at: '2026-11-01T00:00:00Z', ...over });
const NOTES = [
  note('a', { updated_at: '2026-11-01T00:00:00Z', tags: ['idea', 'plot'] }),
  note('b', { updated_at: '2026-11-03T00:00:00Z', tags: ['idea', 'parked'] }),
  note('c', { updated_at: '2026-11-02T00:00:00Z', tags: ['idea'], links: [link('mara')] }),
  note('d', { updated_at: '2026-11-04T00:00:00Z', tags: ['idea', 'promoted'] }),
  note('e', { archived: true }),
  note('f', { tags: ['plot'] }),
  note('g', { kind: 'doc', tags: ['idea'] }),
];

describe('ideas model', () => {
  test('the inbox is live research notes tagged idea, newest first', () => {
    const ids = m.inboxIdeas(NOTES).map((n) => n.id);
    assert.deepEqual(ids, ['d', 'b', 'c', 'a']);
  });

  test('parked, promoted (tag or entry link) and the four filters', () => {
    const inbox = m.inboxIdeas(NOTES);
    assert.equal(m.isParked(NOTES[1]), true);
    assert.equal(m.isPromoted(NOTES[2]), true, 'linked to an entry');
    assert.equal(m.isPromoted(NOTES[3]), true, 'tagged promoted');
    assert.equal(m.isPromoted({ tags: ['idea'], links: [link('t', 'thread')] }), false, 'a thread link is not a promotion');
    const keys = (show) => m.filterIdeas(inbox, show).map((n) => n.id);
    assert.deepEqual(keys('all'), ['d', 'b', 'c', 'a']);
    assert.deepEqual(keys('open'), ['a']);
    assert.deepEqual(keys('parked'), ['b']);
    assert.deepEqual(keys('promoted'), ['d', 'c']);
    assert.deepEqual(m.ideaCounts(inbox), { all: 4, open: 1, parked: 1, promoted: 2 });
  });

  test('?show= parses and builds', () => {
    assert.deepEqual(m.parseIdeasSearch('?show=parked'), { show: 'parked' });
    assert.deepEqual(m.parseIdeasSearch('?show=nonsense'), { show: 'all' });
    assert.equal(m.ideasHref('b 1', { show: 'open' }), '/books/b%201/ideas?show=open');
    assert.equal(m.ideasHref('b1'), '/books/b1/ideas');
  });

  test('capture: a research note tagged idea; the text goes to the body route with the hash', () => {
    const req = m.newIdeaRequest('b1', { title: '  A lighthouse that moves  ' });
    assert.deepEqual(req, { method: 'POST', url: '/api/books/b1/notes', body: { kind: 'research', title: 'A lighthouse that moves', tags: ['idea'] } });
    const body = m.noteBodyRequest('b1', 'note_X', 'abc', ' It walks at night. ');
    assert.deepEqual(body, { method: 'PUT', url: '/api/books/b1/notes/note_X/body', body: { body: 'It walks at night.\n', base_sha256: 'abc' } });
  });

  test('park and unpark change only the parked tag and send the base hash', () => {
    const n = note('a', { tags: ['idea', 'plot'] });
    assert.deepEqual(m.parkRequest('b1', n, true).body, { tags: ['idea', 'plot', 'parked'], base_sha256: 'sha-a' });
    assert.equal(m.parkRequest('b1', n, true).url, '/api/books/b1/notes/a/fields');
    const p = note('b', { tags: ['idea', 'parked', 'plot'] });
    assert.deepEqual(m.parkRequest('b1', p, false).body, { tags: ['idea', 'plot'], base_sha256: 'sha-b' });
  });

  test('archive uses the note-archive route with the hash', () => {
    assert.deepEqual(m.archiveIdeaRequest('b1', note('a')), { method: 'POST', url: '/api/books/b1/notes/a/archive', body: { base_sha256: 'sha-a' } });
  });

  test('promote: a seed entry whose text starts with a wiki link to the idea; then links and tag are merged, never dropped', () => {
    const n = note('note_01', { tags: ['idea', 'plot'], links: [link('old-place'), link('some-thread', 'thread')] });
    const make = m.promoteEntryRequest('b1', n, { name: '  Mara  ', type: 'character' });
    assert.equal(make.url, '/api/books/b1/entries');
    assert.deepEqual(make.body, { type: 'character', name: 'Mara', status: 'seed', body: 'From idea: [[note_01]]\n' });
    assert.ok(make.body.body.startsWith('From idea: [['));
    const patch = m.promoteLinkRequest('b1', n, 'entry_NEW');
    assert.equal(patch.url, '/api/books/b1/notes/note_01/fields');
    assert.deepEqual(patch.body, { tags: ['idea', 'plot', 'promoted'], links: ['old-place', 'some-thread', 'entry_NEW'], base_sha256: 'sha-note_01' });
    // twice is the same
    const again = m.promoteLinkRequest('b1', { ...n, tags: patch.body.tags, links: patch.body.links }, 'entry_NEW');
    assert.deepEqual(again.body.tags, patch.body.tags);
    assert.deepEqual(again.body.links, patch.body.links);
  });

  test('the default type is character, else the first type', () => {
    assert.equal(m.defaultType([{ type: 'location' }, { type: 'character' }]), 'character');
    assert.equal(m.defaultType([{ type: 'location' }]), 'location');
    assert.equal(m.defaultType([]), 'character');
  });
});

const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const hasClass = (n, c) => (n.attrs.class ?? '').split(/\s+/).includes(c);
const DEFAULTS = { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} };
const prefs = () => ({
  profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
  layers: { library: null, book: null, profile: {} },
  effective: DEFAULTS,
  sources: {},
  order: null,
  modules: {},
  warnings: [],
});

function studio(page) {
  const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
  return html(
    h(
      m.PrefsProvider,
      { initial: prefs() },
      h(
        m.ShortcutsProvider,
        null,
        h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: d.books, bookId: BOOK_ID, tab: 'ideas', location: { pathname: `/books/${BOOK_ID}/ideas`, search: '', hash: '' }, inlineRegions: true }, page)),
      ),
    ),
  );
}

const handlers = { onCapture: async () => true, onPark: () => {}, onPromote: () => {}, onArchive: () => {} };
const page = (over = {}, dialog = null) => h(m.IdeasPage, { bookId: BOOK_ID, ideas: m.inboxIdeas(NOTES), show: 'all', busy: false, error: null, flash: null, captureError: null, handlers, dialog, ...over });
const dialogEl = (over = {}) =>
  h(m.PromoteDialog, { bookId: BOOK_ID, note: NOTES[0], types: [{ type: 'location', name: 'Location' }, { type: 'character', name: 'Character' }], phase: 'form', busy: false, error: null, entry: null, onSubmit: () => {}, onClose: () => {}, ...over });

describe('ideas page markup', () => {
  test('classic: one main with the h1, the filters nav, the capture form and a card per idea with its actions', () => {
    const markup = html(page());
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.equal(all.filter((n) => n.tag === 'h1').length, 1);
    assert.equal(all.filter((n) => n.tag === 'nav' && n.attrs['aria-label'] === 'Idea filters').length, 1);
    assert.equal(all.filter((n) => n.tag === 'form' && n.attrs['aria-label'] === 'New idea').length, 1);
    assert.equal(all.filter((n) => n.tag === 'li' && hasClass(n, 'ideas-card')).length, 4);
    assert.ok(!markup.includes('studio-explorer-page'));
    for (const text of ['Open', 'Park', 'Unpark', 'Promote to Codex', 'Archive']) assert.ok(markup.includes(`>${text}<`), text);
    assert.ok(markup.includes('href="/books/' + BOOK_ID + '/notes?section=research&amp;note=a"'), 'Open goes to the note in Notes');
    assert.ok(markup.includes('class="tag">plot<'), 'other tags show, the idea tag does not');
    assert.ok(!markup.includes('class="tag">idea<'));
    assert.deepEqual(audit(markup, { landmarks: ['main', 'navigation'] }), []);
  });

  test('filter shows only its ideas and says so when there are none', () => {
    const open = html(page({ show: 'open' }));
    assert.equal(nodes(open).filter((n) => n.tag === 'li' && hasClass(n, 'ideas-card')).length, 1);
    assert.ok(html(page({ ideas: [], show: 'all' })).includes('No ideas yet'));
    assert.ok(html(page({ show: 'open', ideas: m.inboxIdeas(NOTES).filter(m.isParked) })).includes('No ideas match this filter.'));
  });

  test('errors are shown plainly', () => {
    const markup = html(page({ error: 'A file changed on disk since it was read; nothing was written.', captureError: 'Title is empty.' }));
    assert.ok(markup.includes('A file changed on disk'));
    assert.ok(markup.includes('Title is empty.'));
    assert.ok(nodes(markup).filter((n) => n.attrs.role === 'alert').length === 2);
  });

  test('studio: the filters are in a labelled explorer section, no filters nav, one main, audit clean', () => {
    const markup = studio(page());
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.equal(all.filter((n) => n.tag === 'nav' && n.attrs['aria-label'] === 'Idea filters').length, 0);
    const sections = all.filter((n) => n.tag === 'section' && hasClass(n, 'studio-explorer-page') && n.attrs['aria-label'] === 'Idea filters');
    assert.equal(sections.length, 1);
    assert.ok([...walk(sections[0])].filter((n) => n.tag === 'a').length === 4, 'four filter links');
    const main = all.find((n) => n.tag === 'main');
    assert.ok(![...walk(main)].includes(sections[0]), 'the section is outside the main');
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
});

describe('promote dialog markup', () => {
  test('the form: name defaults to the idea title, type defaults to character, labelled controls', () => {
    const markup = html(page({}, dialogEl()));
    const all = nodes(markup);
    const dlg = all.find((n) => n.tag === 'section' && n.attrs.role === 'dialog');
    assert.equal(dlg.attrs['aria-label'], 'Promote to Codex');
    assert.ok(markup.includes('value="Idea a"'));
    assert.ok(/<option value="character" selected="">/.test(markup));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });

  test('a refusal stays in the form; the done phase links to the new entry and reports a failed second write', () => {
    assert.ok(html(dialogEl({ error: 'Another entry already uses that name.' })).includes('Another entry already uses that name.'));
    const ok = html(dialogEl({ phase: 'done', entry: { id: 'entry_NEW', name: 'Mara' } }));
    assert.ok(ok.includes(`href="/books/${BOOK_ID}/codex?entry=entry_NEW"`));
    const partial = html(dialogEl({ phase: 'done', entry: { id: 'entry_NEW', name: 'Mara' }, error: 'The entry was created, but the idea could not be linked to it: conflict.' }));
    assert.ok(partial.includes('could not be linked'));
    assert.ok(partial.includes('entry=entry_NEW'));
  });

  test('studio: the dialog renders and the audit is clean', () => {
    const markup = studio(page({}, dialogEl()));
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
});
