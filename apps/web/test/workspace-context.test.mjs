// The client side of the per-user workspace: when a change is saved, how a load answer is read, what route tracking records, what a mode page shows.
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
  for (const p of ['/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/platform/track-location.js', '/src/platform/mode-view.js', '/src/platform/mode-registry.js', '/src/routes.js']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const BOOK = 'book_01S5000000000000000000000A';
const allOn = () => true;
const without = (...ids) => (id) => !ids.includes(id);

describe('nextSaveAction', () => {
  test('a changed state is saved when saving is allowed', () => {
    const a = m.emptyWorkspace();
    assert.equal(m.nextSaveAction(a, m.setDensity(a, 'advanced'), true), 'save');
  });
  test('nothing is saved when saving is off (a damaged or unreadable stored value stays as it is)', () => {
    const a = m.emptyWorkspace();
    assert.equal(m.nextSaveAction(a, m.setDensity(a, 'advanced'), false), 'skip');
  });
  test('nothing is saved when the updater returned the same object', () => {
    const a = m.emptyWorkspace();
    assert.equal(m.nextSaveAction(a, a, true), 'skip');
    assert.equal(m.setDensity(a, 'nonsense'), a);
  });
  test('nothing is saved when the document is over the size limit', () => {
    const a = m.emptyWorkspace();
    const big = { ...a, filler: 'x'.repeat(m.MAX_BYTES + 10) };
    assert.equal(m.nextSaveAction(a, big, true), 'skip');
  });
});

describe('interpretLoad', () => {
  test('no stored document: defaults, and the first change may be saved', () => {
    const r = m.interpretLoad(200, { workspace: null });
    assert.deepEqual(r.workspace, m.emptyWorkspace());
    assert.equal(r.canSave, true);
  });
  test('a clean stored document is used and may be saved over', () => {
    const stored = m.setDensity(m.emptyWorkspace(), 'advanced');
    const r = m.interpretLoad(200, { workspace: stored });
    assert.equal(r.workspace.density, 'advanced');
    assert.equal(r.canSave, true);
  });
  test('a share link (403), a damaged store (503) and a network error use defaults and never save', () => {
    for (const status of [403, 503, 500, null]) {
      const r = m.interpretLoad(status, null);
      assert.deepEqual(r.workspace, m.emptyWorkspace());
      assert.equal(r.canSave, false, `status ${status}`);
    }
  });
  test('a malformed stored value gives defaults and is not overwritten', () => {
    for (const bad of ['text', 7, [], { v: 99 }, { v: 1, shell: 'sideways' }]) {
      const r = m.interpretLoad(200, { workspace: bad });
      assert.equal(r.canSave, false, JSON.stringify(bad));
      assert.equal(r.workspace.v, 1);
    }
  });
});

describe('useWorkspace without a provider', () => {
  test('is a safe default: empty workspace, not loaded, cannot save, update does nothing', () => {
    let seen;
    const Probe = () => {
      seen = m.useWorkspace();
      return null;
    };
    renderToStaticMarkup(h(Probe));
    assert.equal(seen.loaded, false);
    assert.equal(seen.canSave, false);
    assert.deepEqual(seen.workspace, m.emptyWorkspace());
    assert.equal(seen.update(() => m.setDensity(seen.workspace, 'advanced')), undefined);
  });
});

describe('route labels and tracking', () => {
  test('labels are view labels (the mode label for a mode page), never a scene name', () => {
    assert.equal(m.routeLabel(m.parseRoute(`/books/${BOOK}`, '?scene=scene_1')), 'Manuscript');
    assert.equal(m.routeLabel(m.parseRoute(`/books/${BOOK}/codex`)), 'Codex');
    assert.equal(m.routeLabel(m.parseRoute(`/books/${BOOK}/places`)), 'Places');
    assert.equal(m.routeLabel(m.parseRoute(`/books/${BOOK}/interior`)), 'Book interior');
    assert.equal(m.routeLabel(m.parseRoute(`/books/${BOOK}/revise`)), 'Revise');
    assert.equal(m.routeLabel(m.parseRoute(`/books/${BOOK}/plan`)), 'Plan');
    assert.equal(m.routeLabel(m.parseRoute('/settings')), null);
    for (const [view, label] of [['board', 'Board'], ['outline', 'Outline'], ['threads', 'Threads']]) assert.equal(m.routeLabel(m.parseRoute(`/books/${BOOK}`, `?view=${view}`), `?view=${view}`), label, view);
    assert.equal(m.routeLabel(m.parseRoute(`/books/${BOOK}`, '?view=read'), '?view=read'), 'Manuscript');
  });
  test('arriving somewhere remembers it per mode, in the active tab and in Recent', () => {
    const url = `/books/${BOOK}/codex`;
    const next = m.trackLocation(m.emptyWorkspace(), { bookId: BOOK, mode: 'world', url, label: 'Codex' }, 1000);
    const book = next.books[BOOK];
    assert.equal(book.mode, 'world');
    assert.equal(book.lastByMode.world, url);
    assert.deepEqual(book.tabs, [{ url, label: 'Codex' }]);
    assert.equal(book.active, url);
    assert.deepEqual(next.recent, [{ url, label: 'Codex', bookId: BOOK, at: 1000 }]);
  });
  test('arriving at the place the workspace already records returns the same object (a reload saves nothing)', () => {
    const where = { bookId: BOOK, mode: 'world', url: `/books/${BOOK}/codex`, label: 'Codex' };
    const once = m.trackLocation(m.emptyWorkspace(), where, 1000);
    assert.equal(m.trackLocation(once, where, 2000), once);
  });
  test('moving on replaces the active tab; going to an open tab switches to it and keeps the others', () => {
    const at = (path, label, ws, t) => m.trackLocation(ws, { bookId: BOOK, mode: 'world', url: `/books/${BOOK}${path}`, label }, t);
    let ws = at('/codex', 'Codex', m.emptyWorkspace(), 1);
    ws = m.openTab(ws, BOOK, { url: `/books/${BOOK}/notes`, label: 'Notes' }); // a second tab, now active
    assert.equal(ws.books[BOOK].tabs.length, 2);
    ws = at('/codex', 'Codex', ws, 2); // back to the first tab
    assert.equal(ws.books[BOOK].tabs.length, 2);
    assert.equal(ws.books[BOOK].active, `/books/${BOOK}/codex`);
    ws = at('/places', 'Places', ws, 3); // moving on inside the active tab
    assert.deepEqual(ws.books[BOOK].tabs.map((t) => t.label), ['Places', 'Notes']);
  });
});

describe('viewKeyForRoute', () => {
  const mode = (id) => ({ name: 'mode', bookId: BOOK, mode: id });
  test('every mode shows the first visible view of that mode', () => {
    const expected = { home: 'overview', develop: 'studio', world: 'codex', plan: 'structure', write: 'manuscript', revise: 'queue', publish: 'preflight' };
    for (const [id, key] of Object.entries(expected)) assert.equal(m.viewKeyForRoute(mode(id), allOn), key, id);
  });
  test('with modules off the next visible view is shown, or none', () => {
    assert.equal(m.viewKeyForRoute(mode('develop'), without('research')), 'workspace');
    assert.equal(m.viewKeyForRoute(mode('develop'), without('research', 'workspace')), null);
    // the Review queue has no module of its own, so Revise and Project Home always have a first view (Phase 4)
    assert.equal(m.viewKeyForRoute(mode('revise'), without('continuity')), 'queue');
    assert.equal(m.viewKeyForRoute(mode('revise'), without('continuity', 'tasks')), 'queue');
    assert.equal(m.viewKeyForRoute(mode('home'), without('insights')), 'overview');
  });
  test('book, interior and tab routes show their own view; other routes none', () => {
    assert.equal(m.viewKeyForRoute({ name: 'book', bookId: BOOK }, allOn), 'manuscript');
    assert.equal(m.viewKeyForRoute({ name: 'interior', bookId: BOOK }, allOn), 'interior');
    assert.equal(m.viewKeyForRoute({ name: 'tab', bookId: BOOK, tab: 'places' }, allOn), 'places');
    assert.equal(m.viewKeyForRoute({ name: 'library' }, allOn), null);
    for (const v of ['board', 'outline', 'threads']) assert.equal(m.viewKeyForRoute({ name: 'book', bookId: BOOK }, allOn, `?view=${v}`), v, v);
    assert.equal(m.viewKeyForRoute({ name: 'book', bookId: BOOK }, allOn, '?view=read'), 'manuscript');
    // a mode route still shows a page, never a query-string view: Plan opens Structure while any plan module is on
    assert.equal(m.viewKeyForRoute(mode('plan'), (id) => id === 'threads'), 'structure');
    assert.equal(m.viewKeyForRoute(mode('plan'), () => false), null);
    assert.equal(m.viewKeyForRoute(null, allOn), null);
  });
});
