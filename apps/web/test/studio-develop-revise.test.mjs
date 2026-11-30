// V3 Phase 3 (Develop and Revise): the left sidebars of Notes, AI Workspace (the pipeline rail), Continuity and Tasks move into the studio explorer slot.
// Server-rendered; the portal needs a DOM, so the studio markup is checked through the `inlineRegions` seam of StudioShell (the explorer content is drawn in place
// inside `<section class="studio-explorer-page">`). The classic markup is checked to be what it was: the sidebar is still its own <aside>.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { copyFixture } from '../../server/test/helpers.mjs';
import { BOOK as BOOK_ID } from '../../server/test/suggest-helpers.mjs';
import { attentionCount, pipelineSteps, setupProgress } from '../src/workspace/pipeline.js';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
const d = {};
const clone = (o) => JSON.parse(JSON.stringify(o));

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of [
    '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx',
    '/src/notes/NotesPage.jsx', '/src/continuity/ContinuityPage.jsx', '/src/tasks/TasksPage.jsx', '/src/workspace/WorkspaceShell.jsx',
  ]) Object.assign(m, await vite.ssrLoadModule(p));
  const root = await copyFixture('valid/salt-orchard');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  try {
    d.books = clone(await repo.listBooks());
    d.notes = clone(await repo.listNotes(BOOK_ID));
    d.sceneNotes = clone(await repo.getSceneNotes(BOOK_ID));
    d.continuity = clone(await repo.getContinuity(BOOK_ID));
    d.tasks = clone(await repo.listTasks(BOOK_ID));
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
const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const hasClass = (n, c) => (n.attrs.class ?? '').split(/\s+/).includes(c);

function studio(page, tab) {
  const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
  return html(
    h(
      m.PrefsProvider,
      { initial: prefs() },
      h(
        m.ShortcutsProvider,
        null,
        h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: d.books, bookId: BOOK_ID, tab, location: { pathname: `/books/${BOOK_ID}/${tab}`, search: '', hash: '' }, inlineRegions: true }, page)),
      ),
    ),
  );
}

const rail = () => {
  const steps = pipelineSteps({ level: 'planner', levelLabel: (id) => id, docs: [{ path: 'workspace/book' }], missingStarters: 0, stateChapters: 1, overdue: 0, tasksOpen: 1, waiting: 0, changes: 1 });
  return h(m.PipelineRail, { bookId: BOOK_ID, title: 'The Salt Orchard', levelLabel: 'Planner', steps, active: 'overview', progress: setupProgress(steps), waiting: attentionCount(steps) });
};

const PAGES = [
  { name: 'Notes', label: 'Notes sections', tab: 'notes', wrapper: 'nt', sidebarClass: 'codex-sidebar', page: () => h(m.NotesPage, { bookId: BOOK_ID, data: d.notes, sceneNotes: d.sceneNotes }) },
  { name: 'Continuity', label: 'Continuity filters', tab: 'continuity', wrapper: 'nt cf', sidebarClass: 'codex-sidebar', page: () => h(m.ContinuityPage, { bookId: BOOK_ID, result: d.continuity }) },
  { name: 'Tasks', label: 'Task filters', tab: 'tasks', wrapper: 'nt cf', sidebarClass: 'codex-sidebar', page: () => h(m.TasksPage, { bookId: BOOK_ID, data: d.tasks }) },
  {
    name: 'AI Workspace',
    label: 'AI pipeline',
    tab: 'workspace',
    wrapper: null,
    sidebarClass: 'ws-pipeline',
    page: () => h('main', { id: 'main', tabIndex: -1, className: 'workspace-page ws-shell' }, rail(), h('h1', null, 'AI Workspace')),
  },
];

for (const p of PAGES) {
  describe(p.name, () => {
    test('classic: the sidebar is still its own aside, with no studio wrapper or class', () => {
      const markup = html(p.page());
      const asides = nodes(markup).filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === p.label);
      assert.equal(asides.length, 1);
      assert.ok(hasClass(asides[0], p.sidebarClass));
      assert.ok(!markup.includes('studio-explorer-page'));
      assert.ok(!markup.includes('is-studio'));
      if (p.wrapper) assert.ok(markup.startsWith(`<div class="${p.wrapper}">`));
    });

    test('studio: one main, the sidebar content in a labelled explorer section, no sidebar aside left, and the audit is clean', () => {
      const markup = studio(p.page(), p.tab);
      const all = nodes(markup);
      assert.equal(all.filter((n) => n.tag === 'main').length, 1);
      assert.equal(all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === p.label).length, 0);
      const sections = all.filter((n) => n.tag === 'section' && hasClass(n, 'studio-explorer-page') && n.attrs['aria-label'] === p.label);
      assert.equal(sections.length, 1);
      const inside = [...walk(sections[0])];
      assert.ok(inside.some((n) => n.tag === 'a' || n.tag === 'button'), 'the sidebar links or buttons are inside the section');
      const main = all.find((n) => n.tag === 'main');
      // the AI Workspace rail is drawn inside its page's main by the inline seam (the real portal puts it in the shell slot), so only the other pages are checked here
      if (p.wrapper) assert.ok(![...walk(main)].includes(sections[0]), 'the section is outside the main');
      if (p.wrapper) assert.ok(all.some((n) => n.tag === 'div' && hasClass(n, 'is-studio') && hasClass(n, 'nt')), 'the page wrapper carries is-studio');
      assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
    });
  });
}
