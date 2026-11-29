// V3 studio: the Book interior page puts its settings in the shell inspector (classic markup unchanged). Server-rendered through the StudioShell `inlineRegions` seam.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const BOOK_ID = 'book_01S5000000000000000000000A';
let vite;
const m = {};
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/interior/InteriorView.jsx', '/src/interior/requests.js', '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const ALL = ['ai', 'continuity', 'receipts', 'suggestions', 'timeline', 'board', 'threads', 'insights', 'tasks', 'research', 'planner', 'integrations', 'workspace'];
const DEFAULTS = { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} };
const prefs = () => ({
  profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
  layers: { library: null, book: null, profile: {} },
  effective: DEFAULTS,
  sources: {},
  order: null,
  modules: Object.fromEntries(ALL.map((id) => [id, { on: true, source: 'profile', locked: false }])),
  warnings: [],
});
const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const hasClass = (n, c) => (n.attrs.class ?? '').split(/\s+/).includes(c);
const screen = () => h(m.InteriorScreen, { bookId: BOOK_ID, layout: m.layoutOf(null), phase: 'idle' });
const studio = () => {
  const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
  return html(
    h(m.PrefsProvider, { initial: prefs() }, h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: [{ id: BOOK_ID, title: 'The Salt Orchard' }], bookId: BOOK_ID, tab: 'publish', location: { pathname: `/books/${BOOK_ID}/interior`, search: '', hash: '' }, inlineRegions: true }, screen())))),
  );
};

describe('Book interior in the studio', () => {
  test('classic markup keeps the settings column and no studio class', () => {
    const all = nodes(html(screen()));
    assert.equal(all.filter((n) => hasClass(n, 'interior-side')).length, 1);
    assert.ok(!all.some((n) => hasClass(n, 'is-studio') || hasClass(n, 'studio-inspector-page')));
    const side = all.find((n) => hasClass(n, 'interior-side'));
    assert.ok([...walk(side)].some((n) => n.tag === 'form' && hasClass(n, 'interior-controls')));
  });
  test('in the studio the settings are the inspector aside; one main; no interior-side; audit is clean', () => {
    const markup = studio();
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.ok(!all.some((n) => hasClass(n, 'interior-side')));
    const asides = all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Interior settings');
    assert.equal(asides.length, 1);
    assert.ok(hasClass(asides[0], 'studio-inspector-page'));
    assert.ok([...walk(asides[0])].some((n) => n.tag === 'form' && hasClass(n, 'interior-controls')));
    assert.ok(all.some((n) => n.tag === 'main' && hasClass(n, 'is-studio')));
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
});
