// V3 Phase 2: the Codex and Places entry details move into the studio inspector slot; the classic page is unchanged.
// Server-rendered; the studio markup is checked through StudioShell's `inlineRegions` test seam (see studio-regions.test.mjs).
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
  for (const p of ['/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/codex/CodexPage.jsx', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
  const root = await copyFixture('valid/salt-orchard');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  try {
    d.books = clone(await repo.listBooks());
    const { entries, chapters } = await repo.listCodexEntries(BOOK_ID);
    d.entries = clone(entries);
    d.chapters = clone(chapters);
    d.types = clone(await repo.getCodexTypes(BOOK_ID));
  } finally {
    await repo.close?.();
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
const hasClass = (n, c) => (n.attrs.class ?? '').split(/\s+/).includes(c);

function page(extra = {}) {
  const entries = extra.places ? d.entries.filter((e) => e.type === 'location') : d.entries;
  const first = entries.find((e) => !e.archived);
  return h(m.CodexPage, { bookId: BOOK_ID, types: d.types, entries, chapters: d.chapters, typeKey: extra.places ? 'location' : 'all', selectedId: first?.id ?? null, lockedType: extra.places ? 'location' : null });
}
const classic = (el) => renderToStaticMarkup(el);
function studio(el, path = `/books/${BOOK_ID}/codex`) {
  const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
  return renderToStaticMarkup(
    h(
      m.PrefsProvider,
      { initial: prefs() },
      h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: d.books, bookId: BOOK_ID, tab: 'world', location: { pathname: path, search: '', hash: '' }, inlineRegions: true }, el))),
    ),
  );
}

for (const [name, places] of [['Codex', false], ['Places', true]]) {
  describe(`${name}: entry details`, () => {
    test('classic: the codex-detail aside is in place with no studio wrapper and no is-studio class', () => {
      const markup = classic(page({ places }));
      const all = [...walk(parse(markup))];
      const asides = all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Entry details');
      assert.equal(asides.length, 1);
      assert.ok(hasClass(asides[0], 'codex-detail'));
      assert.ok(!markup.includes('studio-inspector-page'));
      assert.ok(!markup.includes('is-studio'));
      assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    });
    test('studio: one main, the details in the inspector wrapper with the entry inspector, no codex-detail aside, one-column body, clean audit', () => {
      const markup = studio(page({ places }));
      const all = [...walk(parse(markup))];
      assert.equal(all.filter((n) => n.tag === 'main').length, 1);
      const asides = all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Entry details');
      assert.equal(asides.length, 1);
      assert.ok(hasClass(asides[0], 'studio-inspector-page'));
      assert.ok(!all.some((n) => hasClass(n, 'codex-detail')));
      assert.ok([...walk(asides[0])].length > 3, 'the inspector content is inside the aside');
      const body = all.find((n) => n.tag === 'div' && n.attrs.role === 'tabpanel');
      assert.ok(hasClass(body, 'codex-body') && hasClass(body, 'is-studio'));
      assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
    });
  });
}
