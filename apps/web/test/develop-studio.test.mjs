// The Studio view (Develop mode's landing page): route, mode landing, the pure model, the rendered page (empty cards left out) and the tint contrast.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { BUILTIN_VIEW_KEYS as FORMAT_KEYS } from '../../../packages/format/src/index.mjs';
import { contrast, over, parseTokens, rgb } from './color.mjs';
import { parseRoute, tabHref, tabVisible } from '../src/routes.js';
import { BUILTIN_VIEW_KEYS, modeById, modeHref, modeOfRoute, viewHref, visibleViews } from '../src/platform/mode-registry.js';
import { viewKeyForRoute } from '../src/platform/mode-view.js';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/develop/model.js', '/src/develop/StudioView.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const B = 'book_01S5000000000000000000000A';
const note = (id, extra = {}) => ({ id, kind: 'research', title: `Note ${id}`, tags: [], archived: false, updated_at: '2026-11-01T10:00:00Z', ...extra });
const NOTES = [
  note('i1', { tags: ['idea'], updated_at: '2026-11-03T10:00:00Z', title: 'The lighthouse lies' }),
  note('i2', { tags: ['idea', 'parked'], updated_at: '2026-11-05T10:00:00Z' }),
  note('i3', { tags: ['idea', 'promoted'] }),
  note('i4', { tags: ['idea'], updated_at: '2026-11-04T10:00:00Z' }),
  note('i5', { tags: ['idea'], archived: true }),
  note('r1', { updated_at: '2026-11-02T10:00:00Z', title: 'Tide tables' }),
  note('d1', { kind: 'doc', updated_at: '2026-11-06T10:00:00Z', title: 'Season plan' }),
  note('s1', { kind: 'source', updated_at: '2026-11-07T10:00:00Z' }),
];
const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const view = (data, search = '') => renderToStaticMarkup(h(m.StudioView, { bookId: B, search, data: { book: { title: 'The Salt Orchard' }, ...data } }));

describe('route and mode', () => {
  test('/books/:id/studio parses as a tab and has an address; Develop lands on it', () => {
    assert.deepEqual(parseRoute('/books/b/studio'), { name: 'tab', bookId: 'b', tab: 'studio' });
    assert.equal(tabHref('a b', 'studio'), '/books/a%20b/studio');
    assert.equal(viewHref('b', 'studio'), '/books/b/studio');
    assert.equal(m.studioHref('b', { idea: 'x y' }), '/books/b/studio?idea=x%20y');
    assert.equal(m.studioHref('b'), '/books/b/studio');
    assert.deepEqual([m.parseStudioSearch('?idea=n1').idea, m.parseStudioSearch('').idea], ['n1', null]);
    assert.equal(modeById('develop').views[0].key, 'studio');
    assert.equal(modeHref('b', 'develop'), '/books/b/studio');
    assert.equal(modeOfRoute(parseRoute('/books/b/studio')), 'develop');
    assert.equal(viewKeyForRoute({ name: 'mode', bookId: 'b', mode: 'develop' }, () => true), 'studio');
    assert.deepEqual(visibleViews('develop', () => true).map((v) => v.key), ['studio', 'notes', 'ideas', 'workspace']);
    assert.equal(tabHref('b', 'notes'), '/books/b/notes');
    assert.equal(tabHref('b', 'ideas'), '/books/b/ideas');
    assert.deepEqual(parseRoute('/books/b/workspace'), { name: 'tab', bookId: 'b', tab: 'workspace' });
  });
  test('Studio is hidden only when the research module (Notes and Ideas) is off; the format key list matches', () => {
    assert.equal(tabVisible('studio', (id) => id !== 'research'), false);
    assert.equal(tabVisible('studio', () => true), true);
    assert.deepEqual(visibleViews('develop', (id) => id !== 'research').map((v) => v.key), ['workspace']);
    assert.deepEqual([...FORMAT_KEYS].sort(), [...BUILTIN_VIEW_KEYS].sort());
  });
});

describe('model', () => {
  test('openIdeas: open only, newest first', () => {
    assert.deepEqual(m.openIdeas(NOTES).map((n) => n.id), ['i4', 'i1']);
    assert.deepEqual(m.openIdeas([]), []);
  });
  test('selectedIdea finds any live idea by id, else null', () => {
    assert.equal(m.selectedIdea(NOTES, 'i2').id, 'i2');
    assert.equal(m.selectedIdea(NOTES, 'r1'), null);
    assert.equal(m.selectedIdea(NOTES, 'nope'), null);
    assert.equal(m.selectedIdea(NOTES, null), null);
  });
  test('latestNote skips ideas, sources and archived notes', () => {
    assert.equal(m.latestNote(NOTES).id, 'd1');
    assert.equal(m.latestNote(NOTES.filter((n) => n.id.startsWith('i'))), null);
  });
  test('researchNotes: research notes that are not ideas', () => {
    assert.deepEqual(m.researchNotes(NOTES).map((n) => n.id), ['r1']);
  });
  test('tintFor is stable and picks from the fixed set; canvasRows tolerates a bad file', () => {
    assert.equal(m.tintFor('abc'), m.tintFor('abc'));
    assert.ok(m.TINTS.includes(m.tintFor('xyz')));
    assert.ok(new Set(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => m.tintFor(id).key)).size > 1);
    assert.deepEqual(m.canvasRows({ canvases: [{ slug: 'a', title: 'Plan', nodes: 3 }, { slug: 'b', title: 'Bad', problem: 'x' }] }), [{ slug: 'a', title: 'Plan', nodes: 3 }, { slug: 'b', title: 'Bad', nodes: null }]);
    assert.deepEqual(m.canvasRows(null), []);
  });
});

describe('tints', () => {
  test('text keeps 4.5:1 on every tint over the dark surface', () => {
    const { root } = parseTokens();
    const col = (name) => {
      assert.match(root[name], /^#[0-9A-Fa-f]{6}$/, name);
      return rgb(root[name]);
    };
    for (const t of m.TINTS) {
      assert.equal(t.background, `color-mix(in srgb, var(${t.token}) ${t.percent}%, var(--surface))`);
      const bg = over(col(t.token), t.percent / 100, col('--surface'));
      for (const fg of ['--text', '--text-2', '--text-3', '--muted']) assert.ok(contrast(col(fg), bg) >= 4.5, `${fg} on the ${t.key} tint: ${contrast(col(fg), bg).toFixed(2)}`);
    }
  });
});

describe('page', () => {
  const full = {
    notes: { notes: NOTES },
    canvases: { canvases: [{ slug: 'story-plan', title: 'Story plan', nodes: 12 }] },
    ledger: { questions: [{ id: 'q1', title: 'Who has the key?', open: true }, { id: 'q2', title: 'Closed', open: false }], promises: [] },
    note: { id: 'd1', title: 'Season plan', body: 'Autumn comes early.', path: 'notes/season-plan.md' },
  };
  test('a full book shows every card with real counts', () => {
    const html = view(full);
    const t = text(html);
    for (const s of ['Creative Studio', 'Develop, connect, and evolve ideas for The Salt Orchard.', 'Idea inbox', '2 open', 'View all 4 ideas', 'Canvases', 'Story plan', '12 cards', 'Open questions', 'Who has the key?', 'Notebook', 'Season plan', 'Autumn comes early.', 'Open in Notes', 'Research', 'Tide tables', 'Canvas', 'Board', 'Studio']) assert.ok(t.includes(s), s);
    assert.ok(!t.includes('Closed'));
    assert.match(html, /href="\/books\/[^"]+\/plan"[^>]*>Canvas</);
  });
  test('an empty book omits Open questions and Research, and says so for canvases and notes', () => {
    const t = text(view({ notes: { notes: [] }, canvases: { canvases: [] }, ledger: { questions: [], promises: [] }, note: null }));
    assert.ok(t.includes('No canvases yet'));
    assert.ok(t.includes('No notes yet'));
    assert.ok(t.includes('New note'));
    assert.ok(t.includes('Idea inbox'));
    assert.ok(!t.includes('Open questions'));
    assert.ok(!t.includes('Research'));
  });
  test('without the ledger read there is no Open questions card', () => {
    assert.ok(!text(view({ ...full, ledger: null })).includes('Open questions'));
  });
  test('the inspector shows actions only for a selected idea', () => {
    const none = text(view(full));
    assert.ok(!none.includes('Promote to Codex'));
    assert.ok(!none.includes('Archive'));
    const sel = text(view(full, '?idea=i1'));
    for (const s of ['The lighthouse lies', 'Park', 'Archive', 'Promote to Codex', 'open']) assert.ok(sel.includes(s), s);
    assert.ok(text(view(full, '?idea=i2')).includes('Unpark'));
    assert.ok(!text(view(full, '?idea=r1')).includes('Promote to Codex'));
  });
});
