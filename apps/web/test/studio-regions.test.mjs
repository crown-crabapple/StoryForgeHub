// V3 Phase 2: the studio's explorer and inspector slots (regions.jsx), the resize handle, the Plan-mode views, the "+" tab and where Library opens a book.
// Server-rendered (no browser, no network); the portal itself needs a DOM, so the studio markup is checked through the `inlineRegions` test seam of StudioShell
// (the page's explorer and inspector content is drawn in place instead of being portalled) and the pure helpers are checked directly.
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
  for (const p of [
    '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/platform/regions.jsx', '/src/platform/ResizeHandle.jsx',
    '/src/platform/DocumentTabs.jsx', '/src/platform/landing.js', '/src/shell/Workspace.jsx', '/src/shell/Inspector.jsx', '/src/BookView.jsx', '/src/editor/SceneEditorPage.jsx',
    '/src/library/CoverCard.jsx', '/src/library/LibraryPage.jsx', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx',
  ]) Object.assign(m, await vite.ssrLoadModule(p));
  const root = await copyFixture('valid/salt-orchard');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  try {
    d.book = clone(await repo.getBook(BOOK_ID));
    d.books = clone(await repo.listBooks());
    d.objects = clone(await repo.getObjects(BOOK_ID, ['entry', 'thread', 'event']));
    d.diagnostics = clone(await repo.getDiagnostics(BOOK_ID));
    const scenes = d.book.acts.flatMap((a) => a.chapters.flatMap((c) => c.scenes));
    d.scene = clone(await repo.getScene(BOOK_ID, scenes[1].id));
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
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();
const hasClass = (n, c) => (n.attrs.class ?? '').split(/\s+/).includes(c);

const regionsValue = (over = {}) => ({ inStudio: true, explorerEl: null, inspectorEl: null, registerInspector: () => () => {}, ...over });
const inRegions = (value, el) => h(m.ShellRegionsContext.Provider, { value }, el);

describe('ShellExplorer and ShellInspector', () => {
  test('without the provider (classic shell, plain tests) they render their children exactly in place', () => {
    assert.equal(html(h(m.ShellExplorer, { label: 'Outline' }, h('p', null, 'x'))), '<p>x</p>');
    assert.equal(html(h(m.ShellInspector, { label: 'Details' }, h('p', null, 'y'))), '<p>y</p>');
    assert.equal(html(h('div', null, h(m.ShellExplorer, { label: 'Outline' }, 'a', h('b', null, 'c')))), '<div>a<b>c</b></div>');
    assert.equal(html(h(m.ShellExplorer, { label: 'Outline' })), '');
  });
  test('inside the studio with no slot element yet (server render, first client render) they draw nothing', () => {
    assert.equal(html(inRegions(regionsValue(), h(m.ShellExplorer, { label: 'Outline' }, h('p', null, 'x')))), '');
    assert.equal(html(inRegions(regionsValue(), h(m.ShellInspector, { label: 'Details' }, h('p', null, 'y')))), '');
  });
  test('the inline seam wraps the content in a labelled section (explorer) and a labelled aside (inspector)', () => {
    const ex = html(inRegions(regionsValue({ inline: true }), h(m.ShellExplorer, { label: 'Outline' }, h('p', null, 'x'))));
    assert.equal(ex, '<section class="studio-explorer-page" aria-label="Outline"><p>x</p></section>');
    const ins = html(inRegions(regionsValue({ inline: true }), h(m.ShellInspector, { label: 'Details' }, h('p', null, 'y'))));
    assert.equal(ins, '<aside class="studio-inspector-page" aria-label="Details"><p>y</p></aside>');
  });
  test('useInStudio follows the provider', () => {
    const Probe = () => h('i', null, String(m.useInStudio()));
    assert.equal(html(h(Probe)), '<i>false</i>');
    assert.equal(html(inRegions(regionsValue(), h(Probe))), '<i>true</i>');
    assert.equal(html(inRegions(null, h(Probe))), '<i>false</i>');
  });
});

describe('Workspace in the studio', () => {
  const BASELINE =
    '<div class="workspace" data-focus="off" data-drawer="none"><div class="workspace-bar" role="group" aria-label="Panels"><button type="button" class="rail-toggle btn" aria-expanded="false" aria-controls="_R_0_">Chapters</button><button type="button" class="inspector-toggle btn" aria-expanded="false" aria-controls="_R_0H1_">Details</button></div><nav id="_R_0_" tabindex="-1" aria-label="Manuscript" class="rail" data-open="false"><p>rail</p></nav><main id="main" tabindex="-1" class="workspace-main"><p>page</p></main><aside id="_R_0H1_" tabindex="-1" aria-label="Inspector" class="inspector" data-open="false"><p>inspector</p></aside><div role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize the chapters panel" aria-valuemin="180" aria-valuemax="480" aria-valuenow="260" aria-valuetext="260 pixels wide" class="panel-separator" data-panel="rail"></div><div role="separator" tabindex="0" aria-orientation="vertical" aria-label="Resize the right panel" aria-valuemin="240" aria-valuemax="560" aria-valuenow="340" aria-valuetext="340 pixels wide" class="panel-separator" data-panel="inspector"></div><p class="sr-only drawer-live" role="status" aria-live="polite" aria-atomic="true" data-testid="drawer-live"></p></div>';
  const ws = () => h(m.Workspace, { rail: h('p', null, 'rail'), inspector: h('p', null, 'inspector') }, h('p', null, 'page'));
  test('classic output is exactly what it was before the studio (taken from the previous version of Workspace.jsx)', () => {
    assert.equal(html(ws()), BASELINE);
  });
  test('in the studio only the main column is drawn in place; the rail and the inspector go to the regions, with no bar, scrim, drawers or separators of their own', () => {
    const none = html(inRegions(regionsValue(), ws()));
    assert.equal(none, '<main id="main" tabindex="-1" class="workspace-main"><p>page</p></main>');
    const inline = html(inRegions(regionsValue({ inline: true }), ws()));
    assert.match(inline, /<section class="studio-explorer-page" aria-label="Manuscript"><nav aria-label="Manuscript" class="rail"><p>rail<\/p><\/nav><\/section>/);
    assert.match(inline, /<aside class="studio-inspector-page" aria-label="Inspector"><p>inspector<\/p><\/aside>/);
    for (const gone of ['workspace-bar', 'drawer-scrim', 'panel-separator', 'inspector-toggle', 'rail-toggle']) assert.ok(!inline.includes(gone), gone);
  });
});

describe('BookLayout inside StudioShell (inline seam)', () => {
  function studio({ tweak = (w) => w, path = `/books/${BOOK_ID}`, search = '' } = {}) {
    const workspace = tweak(m.emptyWorkspace());
    const ctx = { workspace, loaded: true, canSave: true, update: () => {} };
    const inspector = h(m.SceneInspector, { book: d.book, scene: d.scene, diagnostics: { items: d.diagnostics, error: null, loading: false }, objects: d.objects });
    const layout = h(m.BookLayout, { book: d.book, activeId: d.scene.id, inspector }, h('h1', null, 'Arrival'));
    return html(
      h(
        m.PrefsProvider,
        { initial: prefs() },
        h(
          m.ShortcutsProvider,
          null,
          h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: d.books, bookId: BOOK_ID, tab: 'manuscript', location: { pathname: path, search, hash: '' }, inlineRegions: true }, layout)),
        ),
      ),
    );
  }
  test('exactly one main, the Manuscript nav in an explorer section, one Inspector aside in an inspector wrapper, and the audit is clean', () => {
    const markup = studio();
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    const manuscript = all.filter((n) => n.tag === 'nav' && n.attrs['aria-label'] === 'Manuscript');
    assert.equal(manuscript.length, 1);
    const section = all.find((n) => n.tag === 'section' && hasClass(n, 'studio-explorer-page'));
    assert.ok(section && [...walk(section)].includes(manuscript[0]), 'the Manuscript nav is inside the explorer section');
    const inspectors = all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Inspector');
    assert.equal(inspectors.length, 1);
    assert.ok(hasClass(inspectors[0], 'studio-inspector-page'));
    assert.equal(all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Project explorer').length, 1);
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
  test('the explorer has its stable slot and the inspector region exists with its slot; the Details toggle controls the region', () => {
    const all = nodes(studio());
    const explorer = all.find((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Project explorer');
    assert.ok([...walk(explorer)].some((n) => hasClass(n, 'explorer-slot')), 'a slot in the explorer');
    const region = all.find((n) => n.tag === 'div' && hasClass(n, 'studio-inspector'));
    assert.equal(region.attrs.id, 'studio-inspector');
    assert.equal(region.attrs.role, undefined, 'the region itself is not a landmark (the portalled aside is)');
    assert.equal(region.attrs['aria-label'], undefined);
    assert.ok([...walk(region)].some((n) => hasClass(n, 'studio-inspector-slot')));
    const toggle = all.find((n) => n.tag === 'button' && n.attrs['aria-controls'] === 'studio-inspector');
    assert.equal(text(toggle), 'Details');
    assert.equal(toggle.attrs['aria-expanded'], 'true');
  });
  test('hiding the inspector in the workspace document keeps the region in the page (hidden) and flips the toggle', () => {
    const all = nodes(studio({ tweak: (w) => m.setInspectorShown(w, false) }));
    const region = all.find((n) => n.tag === 'div' && hasClass(n, 'studio-inspector'));
    assert.notEqual(region.attrs.hidden, undefined);
    assert.equal(all.find((n) => n.tag === 'button' && n.attrs['aria-controls'] === 'studio-inspector').attrs['aria-expanded'], 'false');
  });
  test('widths come from the workspace document, as CSS variables on the shell, and the handles show them', () => {
    const markup = studio({ tweak: (w) => m.setInspectorWidth(m.setExplorerWidth(w, 300), 420) });
    assert.match(markup, /--studio-explorer:300px/);
    assert.match(markup, /--studio-inspector:420px/);
    const handles = nodes(markup).filter((n) => n.attrs.role === 'separator');
    assert.deepEqual(
      handles.map((n) => [n.attrs['aria-label'], n.attrs['aria-valuenow'], n.attrs['aria-valuemin'], n.attrs['aria-valuemax']]),
      [
        ['Resize the explorer', '300', '200', '480'],
        ['Resize the inspector', '420', '260', '560'],
      ],
    );
  });
  test('a planning view in the address is Plan mode: the Plan link is current and the explorer lists Board, Outline and Threads', () => {
    const all = nodes(studio({ search: '?view=board' }));
    const modes = all.find((n) => n.tag === 'nav' && n.attrs['aria-label'] === 'Modes');
    assert.deepEqual([...walk(modes)].filter((n) => n.tag === 'a' && n.attrs['aria-current'] === 'page').map(text), ['Plan']);
    const explorer = all.find((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Project explorer');
    const links = [...walk(explorer)].filter((n) => n.tag === 'a' && n.attrs.class !== 'project-card-title');
    assert.deepEqual(links.slice(0, 5).map(text), ['Structure', 'Plan', 'Board', 'Outline', 'Threads']);
    assert.deepEqual(links.filter((n) => n.attrs['aria-current'] === 'page').map(text), ['Board']);
    assert.equal(links[2].attrs.href, `/books/${BOOK_ID}?view=board`);
  });
  test('a plain manuscript address is Write', () => {
    const all = nodes(studio({ search: '?scene=x' }));
    const modes = all.find((n) => n.tag === 'nav' && n.attrs['aria-label'] === 'Modes');
    assert.deepEqual([...walk(modes)].filter((n) => n.tag === 'a' && n.attrs['aria-current'] === 'page').map(text), ['Write']);
  });
});

describe('ResizeHandle key and drag maths', () => {
  const left = { value: 280, min: 200, max: 480, step: 16, side: 'left' };
  const right = { value: 340, min: 260, max: 560, step: 16, side: 'right' };
  test('a left panel grows with ArrowRight and shrinks with ArrowLeft; a right panel the other way', () => {
    assert.equal(m.resizeKeyWidth({ key: 'ArrowRight' }, left), 296);
    assert.equal(m.resizeKeyWidth({ key: 'ArrowLeft' }, left), 264);
    assert.equal(m.resizeKeyWidth({ key: 'ArrowLeft' }, right), 356);
    assert.equal(m.resizeKeyWidth({ key: 'ArrowRight' }, right), 324);
    assert.equal(m.resizeKeyWidth({ key: 'ArrowRight' }, { ...left, side: undefined }), 296, 'the default side is left');
  });
  test('Shift takes four steps; Home and End go to the limits; results stay inside the range', () => {
    assert.equal(m.resizeKeyWidth({ key: 'ArrowRight', shiftKey: true }, left), 344);
    assert.equal(m.resizeKeyWidth({ key: 'Home' }, left), 200);
    assert.equal(m.resizeKeyWidth({ key: 'End' }, left), 480);
    assert.equal(m.resizeKeyWidth({ key: 'Home' }, right), 260);
    assert.equal(m.resizeKeyWidth({ key: 'End' }, right), 560);
    assert.equal(m.resizeKeyWidth({ key: 'ArrowRight', shiftKey: true }, { ...left, value: 470 }), 480);
    assert.equal(m.resizeKeyWidth({ key: 'ArrowLeft', shiftKey: true }, { ...left, value: 210 }), 200);
  });
  test('other keys and Alt, Ctrl or Meta chords are left alone', () => {
    for (const e of [{ key: 'a' }, { key: 'Enter' }, { key: 'ArrowUp' }, { key: 'ArrowRight', altKey: true }, { key: 'ArrowRight', ctrlKey: true }, { key: 'Home', metaKey: true }]) {
      assert.equal(m.resizeKeyWidth(e, left), null, JSON.stringify(e));
    }
  });
  test('dragging moves a left panel with the pointer and a right panel against it, clamped', () => {
    assert.equal(m.dragWidth({ startX: 300, startValue: 280, x: 340, min: 200, max: 480, side: 'left' }), 320);
    assert.equal(m.dragWidth({ startX: 300, startValue: 280, x: 100, min: 200, max: 480, side: 'left' }), 200);
    assert.equal(m.dragWidth({ startX: 900, startValue: 340, x: 860, min: 260, max: 560, side: 'right' }), 380);
    assert.equal(m.dragWidth({ startX: 900, startValue: 340, x: 1500, min: 260, max: 560, side: 'right' }), 260);
    assert.equal(m.dragWidth({ startX: 900, startValue: 340, x: 0, min: 260, max: 560, side: 'right' }), 560);
  });
  test('the handle is a vertical separator with its value, range and name', () => {
    const el = nodes(html(h(m.ResizeHandle, { label: 'Resize the explorer', value: 280, min: 200, max: 480, step: 16, onChange: () => {} })))[0];
    assert.equal(el.attrs.role, 'separator');
    assert.equal(el.attrs['aria-orientation'], 'vertical');
    assert.equal(el.attrs['aria-label'], 'Resize the explorer');
    assert.deepEqual([el.attrs['aria-valuenow'], el.attrs['aria-valuemin'], el.attrs['aria-valuemax']], ['280', '200', '480']);
    assert.equal(el.attrs.tabindex, '0');
  });
});

describe('document tabs: "+" and close names', () => {
  const BOOK = 'book_x';
  const renderTabs = (ws, props = {}) => {
    const ctx = { workspace: ws, loaded: true, canSave: true, update: () => {} };
    return html(h(m.WorkspaceContext.Provider, { value: ctx }, h(m.DocumentTabs, { bookId: BOOK, modeId: 'write', currentUrl: `/books/${BOOK}`, currentLabel: 'Manuscript', ...props })));
  };
  const withTabs = (n) => {
    let ws = m.emptyWorkspace();
    for (let i = 0; i < n; i += 1) ws = m.openTab(ws, BOOK, { url: `/books/${BOOK}?scene=s${i}`, label: 'Manuscript' });
    return ws;
  };
  const addButton = (markup) => nodes(markup).find((n) => n.tag === 'button' && n.attrs['aria-label'] === 'Keep this page in a new tab');
  test('the "+" button is named and enabled with room for another tab', () => {
    const add = addButton(renderTabs(withTabs(1)));
    assert.ok(add);
    assert.equal(add.attrs.disabled, undefined);
  });
  test('it is disabled at the limit of tabs per book', () => {
    assert.notEqual(addButton(renderTabs(withTabs(m.LIMITS.tabsPerBook))).attrs.disabled, undefined);
  });
  test('close buttons get unique names when tabs share a label', () => {
    const names = nodes(renderTabs(withTabs(3)))
      .filter((n) => n.tag === 'button' && n.attrs.class === 'doctab-close')
      .map((n) => n.attrs['aria-label']);
    assert.deepEqual(names, ['Close Manuscript', 'Close Manuscript (2)', 'Close Manuscript (3)']);
    assert.deepEqual(m.closeLabels([{ label: 'A' }, { label: 'B' }, { label: 'A' }, { label: 'B' }, { label: 'C' }]), ['Close A', 'Close B', 'Close A (2)', 'Close B (2)', 'Close C']);
  });
  test('a copy of the current address is a new, safe, distinct tab address; the original tab keeps its address', () => {
    const url = `/books/${BOOK}?scene=s0`;
    const copy = m.copyTabUrl([{ url }], url);
    assert.equal(copy, `${url}#tab-2`);
    assert.ok(m.isSafeUrl(copy));
    assert.equal(m.copyTabUrl([{ url }, { url: copy }], copy), `${url}#tab-3`, 'a copy of a copy takes the next free number, never stacking fragments');
    assert.equal(m.copyTabUrl([{ url }, { url: `${url}#tab-2` }], url), `${url}#tab-3`);
    // what the "+" button does to the workspace: the previous tab keeps its last address, the copy is appended and active
    let ws = m.openTab(m.emptyWorkspace(), BOOK, { url, label: 'Manuscript' });
    ws = m.openTab(ws, BOOK, { url: copy, label: 'Manuscript' });
    assert.deepEqual(ws.books[BOOK].tabs.map((t) => t.url), [url, copy]);
    assert.equal(ws.books[BOOK].active, copy);
    // moving on afterwards changes only the active (new) tab
    ws = m.updateActiveTab(ws, BOOK, { url: `/books/${BOOK}/codex`, label: 'Codex' });
    assert.deepEqual(ws.books[BOOK].tabs.map((t) => t.url), [url, `/books/${BOOK}/codex`]);
    assert.equal(m.copyTabUrl([], 5), null);
    assert.equal(m.copyTabUrl([], '//evil.test/x'), null);
  });
});

describe('Library opens a book where the author left it', () => {
  const b = 'book_01S5000000000000000000000A';
  const wsAt = (mode, url) => m.rememberLocation(m.emptyWorkspace(), b, mode, url);
  test("the remembered place of the book's last mode", () => {
    assert.equal(m.landingHref(wsAt('plan', `/books/${b}?view=board`), b), `/books/${b}?view=board`);
    const workspace = wsAt('world', `/books/${b}/codex`);
    workspace.books[b].lastByMode.write = `/books/${b}?scene=arrival`;
    assert.equal(m.landingHref(workspace, b, 'write'), `/books/${b}?scene=arrival`);
    assert.equal(m.landingHref(wsAt('write', `/books/${b}?scene=s1&view=read`), b, 'write'), `/books/${b}?scene=s1`);
    assert.equal(m.landingHref(wsAt('write', `/books/${b}?file=notes`), b, 'write'), `/books/${b}`);
    assert.equal(m.landingHref(workspace, b), `/books/${b}/codex`);
    assert.equal(m.landingHref(wsAt('world', `/books/${b}/codex`), b), `/books/${b}/codex`);
    assert.equal(m.landingHref(wsAt('write', `/books/${b}?scene=s1#x`), b), `/books/${b}?scene=s1#x`);
  });
  test('a book with no record, an empty or damaged workspace, an unknown mode or a missing place opens the book page', () => {
    const base = `/books/${b}`;
    assert.equal(m.landingHref(m.emptyWorkspace(), b), base);
    assert.equal(m.landingHref(null, b), base);
    assert.equal(m.landingHref({}, b), base);
    assert.equal(m.landingHref({ books: { [b]: { mode: 'nope', lastByMode: { nope: `/books/${b}/codex` } } } }, b), base);
    assert.equal(m.landingHref({ books: { [b]: { mode: 'world', lastByMode: {} } } }, b), base);
    assert.equal(m.landingHref({ books: { [b]: { mode: null, lastByMode: { world: `/books/${b}/codex` } } } }, b), base);
    assert.equal(m.landingHref(wsAt('plan', `/books/${b}?view=board`), 'other-book'), '/books/other-book');
  });
  test("an unsafe address, or one that is not this book's, is never followed", () => {
    const base = `/books/${b}`;
    for (const bad of ['//evil.test/x', 'https://evil.test', 'javascript:alert(1)', '/books/other/codex', `${base}x/codex`, '/settings', '/books/b\\x', `${base}/co\u0000dex`]) {
      assert.equal(m.landingHref({ books: { [b]: { mode: 'world', lastByMode: { world: bad } } } }, b), base, bad);
    }
    assert.equal(m.landingHref({ books: { [b]: { mode: 'world', lastByMode: { world: 5 } } } }, b), base);
  });
  test('book ids are encoded', () => {
    assert.equal(m.landingHref(m.emptyWorkspace(), 'a b'), '/books/a%20b');
  });
  test('CoverCard links to the landing address (and to the book page without a workspace)', () => {
    const ctx = (ws) => ({ workspace: ws, loaded: true, canSave: true, update: () => {} });
    const book = { id: b, title: 'The Salt Orchard', status: 'drafting', word_count: 10 };
    const card = (ws) => html(h(m.WorkspaceContext.Provider, { value: ctx(ws) }, h('ul', null, h(m.CoverCard, { book }))));
    assert.match(card(m.emptyWorkspace()), new RegExp(`href="/books/${b}"`));
    assert.match(card(wsAt('plan', `/books/${b}?view=outline`)), new RegExp(`href="/books/${b}\\?view=outline"`));
    assert.match(html(h('ul', null, h(m.CoverCard, { book }))), new RegExp(`href="/books/${b}"`));
  });
});
