// The v3 StudioShell, server-rendered (no browser, no network): landmarks, skip link, modes and tools, focus mode, the explorer, the classic shell.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/platform/shell-regions.js', '/src/platform/ModeBar.jsx', '/src/platform/DocumentTabs.jsx', '/src/platform/Explorer.jsx', '/src/platform/ContributionBoundary.jsx', '/src/platform/panel-registry.js', '/src/shell/AppShell.jsx', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const BOOK = 'book_01S5000000000000000000000A';
const BOOKS = [{ id: BOOK, slug: 'salt-orchard', title: 'The Salt Orchard', path: '', status: 'drafting' }];
const PAGE_HTML = '<main id="main" tabindex="-1" class="page"><h1>The page</h1><p>Page body</p></main>';
const page = () => h('main', { id: 'main', tabIndex: -1, className: 'page' }, h('h1', null, 'The page'), h('p', null, 'Page body'));

const ALL = ['ai', 'continuity', 'receipts', 'suggestions', 'timeline', 'board', 'threads', 'insights', 'tasks', 'research', 'planner', 'integrations', 'workspace'];
const DEFAULTS = { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} };
const prefs = (off = []) => ({
  profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
  layers: { library: null, book: null, profile: {} },
  effective: DEFAULTS,
  sources: {},
  order: null,
  modules: Object.fromEntries(ALL.map((id) => [id, { on: !off.includes(id), source: 'profile', locked: false }])),
  warnings: [],
});

/** The shell on `path`, with a workspace made by `tweak` and the modules in `off` switched off. */
function render({ path = `/books/${BOOK}/codex`, tweak = (w) => w, off = [], shell = 'studio', tab = 'codex', children = page(), bookId = BOOK } = {}) {
  const url = new URL(path, 'http://x');
  const workspace = tweak(m.emptyWorkspace());
  const ws = { workspace, loaded: true, canSave: true, update: () => {} };
  const Shell = shell === 'studio' ? m.StudioShell : m.AppShell;
  const props = { books: BOOKS, bookId, tab, location: { pathname: url.pathname, search: url.search, hash: url.hash } };
  return renderToStaticMarkup(
    h(m.PrefsProvider, { initial: prefs(off) }, h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ws }, h(Shell, props, children)))),
  );
}
const nodes = (html) => [...walk(parse(html))];
const navNamed = (html, name) => nodes(html).filter((n) => n.tag === 'nav' && n.attrs['aria-label'] === name);
const linksIn = (n) => [...walk(n)].filter((x) => x.tag === 'a');
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();

describe('landmarks', () => {
  test('one main (the page), and navs Modes, Tools, Open tabs (when tabs exist) and the explorer aside', () => {
    const html = render({ tweak: (w) => m.openTab(w, BOOK, { url: `/books/${BOOK}/codex`, label: 'Codex' }) });
    const all = nodes(html);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.equal(navNamed(html, 'Modes').length, 1);
    assert.equal(navNamed(html, 'Tools').length, 1);
    assert.equal(navNamed(html, 'Open tabs').length, 1);
    assert.equal(all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Project explorer').length, 1);
  });
  test('the skip link is the first focusable element', () => {
    const first = nodes(render()).find((n) => n.tag === 'a' || n.tag === 'button');
    assert.equal(first.attrs.class, 'skip-link');
    assert.equal(first.attrs.href, '#main');
  });
  test('a book page in the studio shell passes the accessibility audit', () => {
    const html = render({ tweak: (w) => m.openTab(w, BOOK, { url: `/books/${BOOK}/codex`, label: 'Codex' }) });
    assert.deepEqual(audit(html, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
});

describe('modes and tools', () => {
  test('Project Home first, then the six modes, as real links with default addresses', () => {
    const links = linksIn(navNamed(render(), 'Modes')[0]);
    assert.deepEqual(links.map(text), ['Project Home', 'Develop', 'World', 'Plan', 'Write', 'Revise', 'Publish']);
    assert.equal(links[0].attrs.href, `/books/${BOOK}/home`);
    assert.equal(links[3].attrs.href, `/books/${BOOK}/structure`);
    assert.equal(links[5].attrs.href, `/books/${BOOK}/revise`);
  });
  test('a mode link goes to the remembered place of that mode', () => {
    const html = render({ tweak: (w) => m.rememberLocation(w, BOOK, 'revise', `/books/${BOOK}/tasks`) });
    const revise = linksIn(navNamed(html, 'Modes')[0]).find((a) => text(a) === 'Revise');
    assert.equal(revise.attrs.href, `/books/${BOOK}/tasks`);
  });
  test('the active mode has aria-current="page" and only that one', () => {
    const current = linksIn(navNamed(render(), 'Modes')[0]).filter((a) => a.attrs['aria-current'] === 'page');
    assert.deepEqual(current.map(text), ['World']);
    const home = linksIn(navNamed(render({ path: `/books/${BOOK}/home`, tab: 'insights' }), 'Modes')[0]).filter((a) => a.attrs['aria-current'] === 'page');
    assert.deepEqual(home.map(text), ['Project Home']);
  });
  test('modes and tools of a module that is off are not drawn', () => {
    const html = render({ off: ['research', 'workspace', 'continuity', 'tasks'] });
    const modes = linksIn(navNamed(html, 'Modes')[0]).map(text);
    assert.ok(modes.includes('Revise'), 'Style checks keeps Revise');
    const tools = linksIn(navNamed(html, 'Tools')[0]).map(text);
    for (const gone of ['Notes', 'AI', 'Tasks']) assert.ok(!tools.includes(gone), gone);
    for (const kept of ['Home', 'Codex', 'Exports', 'Settings']) assert.ok(tools.includes(kept), kept);
    const none = render({ off: ['research', 'workspace'] });
    assert.ok(linksIn(navNamed(none, 'Modes')[0]).map(text).includes('Develop') === false, 'Develop has no view left');
  });
  test('the tool rail has Home, Search (a button), the book tools and Settings, each with a visible label', () => {
    const rail = navNamed(render(), 'Tools')[0];
    const items = [...walk(rail)].filter((n) => n.tag === 'a' || n.tag === 'button').map(text);
    assert.deepEqual(items, ['Home', 'Search', 'Notes', 'Codex', 'Timeline', 'Tasks', 'AI', 'Exports', 'Settings']);
  });
  test('writing leads with the manuscript slot and the phone picker exposes all enabled modes', () => {
    const markup = render({ path: `/books/${BOOK}?scene=x`, tweak: (w) => m.pushRecent(w, { bookId: BOOK, url: `/books/${BOOK}/notes`, label: 'Notes' }, 1) });
    assert.doesNotMatch(markup, /class="project-card"/);
    assert.ok(markup.indexOf('class="explorer-slot"') < markup.indexOf('>Recent<'));
    const picker = nodes(markup).find((n) => n.attrs.class === 'studio-mode-picker');
    assert.deepEqual([...walk(picker)].filter((n) => n.tag === 'option').map(text), linksIn(navNamed(markup, 'Modes')[0]).map(text));
  });
  test('the layout switch is a group of buttons with aria-pressed', () => {
    const html = render({ tweak: (w) => m.setDensity(w, 'advanced') });
    const group = nodes(html).find((n) => n.attrs.role === 'group' && n.attrs['aria-label'] === 'Layout');
    const buttons = [...walk(group)].filter((n) => n.tag === 'button');
    assert.deepEqual(buttons.map((b) => [text(b), b.attrs['aria-pressed']]), [['Focus', 'false'], ['Standard', 'false'], ['Advanced', 'true']]);
  });
  test('the mode bar has no Commands button; the top bar has the palette hint button instead', () => {
    const html = render();
    const bar = nodes(html).find((n) => n.attrs.class === 'modebar');
    assert.ok(![...walk(bar)].some((n) => n.tag === 'button' && text(n).startsWith('Commands')));
    const hint = nodes(html).find((n) => n.tag === 'button' && n.attrs['aria-label'] === 'Open command palette');
    assert.ok(hint);
    assert.match(hint.attrs['aria-keyshortcuts'] ?? '', /K/);
    assert.match(text(hint), /K/);
  });
  test('every mode link has an 18px icon before its label', () => {
    const links = linksIn(navNamed(render(), 'Modes')[0]);
    for (const a of links) {
      const svg = [...walk(a)].find((n) => n.tag === 'svg');
      assert.ok(svg, text(a));
      assert.equal(svg.attrs.width, '18');
    }
  });
});

describe('regions', () => {
  test('focus mode hides the top bar, mode bar, tool rail, explorer and tabs; the page stays', () => {
    assert.deepEqual(m.shellRegions({ known: true, focusActive: true, explorerOpen: true }), { topBar: false, modeBar: false, toolRail: false, explorer: false, tabs: false });
    assert.deepEqual(m.shellRegions({ known: true, focusActive: false, explorerOpen: true }), { topBar: true, modeBar: true, toolRail: true, explorer: true, tabs: true });
    assert.deepEqual(m.shellRegions({ known: false, focusActive: false, explorerOpen: true }), { topBar: true, modeBar: false, toolRail: true, explorer: false, tabs: false });
    assert.deepEqual(m.shellRegions({ known: false, focusActive: true, explorerOpen: true }), { topBar: false, modeBar: false, toolRail: false, explorer: false, tabs: false });
  });
  test('a collapsed explorer stays in the page but hidden (pages portal into it, so it must not unmount); the page markup is identical', () => {
    const open = render();
    const closed = render({ tweak: (w) => m.setExplorerShown(w, false) });
    const asides = (html) => nodes(html).filter((n) => n.tag === 'aside');
    assert.equal(asides(closed).length, 1);
    assert.equal(asides(closed)[0].attrs.hidden !== undefined, true);
    assert.equal(asides(open).length, 1);
    assert.equal(asides(open)[0].attrs.hidden, undefined);
    assert.ok(open.includes(PAGE_HTML));
    assert.ok(closed.includes(PAGE_HTML));
    const toggle = (html) => nodes(html).find((n) => n.tag === 'button' && n.attrs['aria-controls'] === 'project-explorer');
    assert.equal(toggle(open).attrs['aria-expanded'], 'true');
    assert.equal(toggle(closed).attrs['aria-expanded'], 'false');
  });
  test('density does not change the page markup either', () => {
    assert.ok(render({ tweak: (w) => m.setDensity(w, 'advanced') }).includes(PAGE_HTML));
  });
  test('the explorer lists the views of the current mode (aria-current on the active one) and Recent, newest first, at most 5', () => {
    let ws = m.emptyWorkspace();
    for (let i = 0; i < 10; i += 1) ws = m.pushRecent(ws, { url: `/books/${BOOK}/notes?n=${i}`, label: `Note ${i}`, bookId: BOOK }, i);
    const html = render({ tweak: () => ws });
    const aside = nodes(html).find((n) => n.tag === 'aside');
    const links = [...walk(aside)].filter((n) => n.tag === 'a' && n.attrs.class !== 'project-card-title'); // the project card's title link is not a view
    const labels = links.map(text);
    assert.deepEqual(labels.slice(0, 3), ['Codex', 'Places', 'Graph']);
    assert.deepEqual(labels.slice(3), ['Note 9', 'Note 8', 'Note 7', 'Note 6', 'Note 5']);
    assert.deepEqual(links.filter((a) => a.attrs['aria-current'] === 'page').map(text), ['Codex']);
  });
  test('tabs: links with aria-current on the active one, each with a Close button', () => {
    const html = render({
      tweak: (w) => m.openTab(m.openTab(w, BOOK, { url: `/books/${BOOK}/notes`, label: 'Notes' }), BOOK, { url: `/books/${BOOK}/codex`, label: 'Codex' }),
    });
    const tabs = navNamed(html, 'Open tabs')[0];
    const all = [...walk(tabs)];
    assert.deepEqual(all.filter((n) => n.tag === 'a').map((a) => [text(a), a.attrs['aria-current']]), [['Notes', undefined], ['Codex', 'page']]);
    assert.deepEqual(all.filter((n) => n.tag === 'button').map((b) => b.attrs['aria-label']), ['Close Notes', 'Close Codex', 'Keep this page in a new tab']);
  });
  test('a closed tab of the active tab goes to the neighbour that took over, else the mode page', () => {
    const w = m.openTab(m.openTab(m.emptyWorkspace(), BOOK, { url: '/a', label: 'A' }), BOOK, { url: '/b', label: 'B' });
    assert.equal(m.afterCloseHref(m.closeTab(w, BOOK, '/b'), BOOK, 'world'), '/a');
    assert.equal(m.afterCloseHref(m.closeTab(m.closeTab(w, BOOK, '/b'), BOOK, '/a'), BOOK, 'world'), `/books/${BOOK}/world`);
  });
  test('the book actions and settings link are in the top bar', () => {
    const html = render();
    const header = nodes(html).find((n) => n.tag === 'header');
    assert.ok([...walk(header)].some((n) => n.tag === 'a' && n.attrs['aria-label'] === 'Book settings'));
  });
});

describe('contribution boundary and panels', () => {
  test('an explorer contribution is rendered in its own section', () => {
    const registry = m.createPanelRegistry();
    registry.register({ id: 'x.panel', region: 'explorer', title: 'Bookmarks', render: () => h('p', null, 'Bookmark list') });
    const html = renderToStaticMarkup(h(m.Explorer, { bookId: BOOK, title: 'T', modeId: 'world', activeKey: 'codex', workspace: m.emptyWorkspace(), moduleOn: () => true, registry }));
    assert.match(html, /aria-label="Bookmarks"/);
    assert.match(html, /Bookmark list/);
  });
  test('the boundary fallback is a status with a Try again button', () => {
    const warn = console.warn;
    console.warn = () => {};
    try {
      // server rendering rethrows (error boundaries only catch in the browser); the fallback markup is checked directly
      const boundary = new m.ContributionBoundary({ children: null });
      boundary.state = { failed: true };
      const html = renderToStaticMarkup(boundary.render());
      assert.match(html, /role="status"/);
      assert.match(html, /This panel is unavailable\./);
      assert.match(html, /Try again/);
    } finally {
      console.warn = warn;
    }
  });
});

describe('classic shell', () => {
  test('AppShell still draws the old Project nav, with the way back to the new workspace', () => {
    const html = render({ shell: 'classic', tab: 'codex' });
    assert.ok(navNamed(html, 'Project').length === 1);
    assert.equal(navNamed(html, 'Modes').length, 0);
    assert.match(html, /Try the new workspace/);
  });
  test('without a workspace provider the classic shell has no such button (existing renders are unchanged)', () => {
    const html = renderToStaticMarkup(h(m.AppShell, { books: BOOKS, bookId: BOOK, tab: 'codex' }, page()));
    assert.doesNotMatch(html, /Try the new workspace/);
  });
});
