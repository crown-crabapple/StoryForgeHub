// v3 Phase 7: per-user custom modes and the mode registry's extra modes (pure, plus server-rendered shell; no browser, no network).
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
  for (const p of [
    '/src/platform/mode-registry.js',
    '/src/platform/workspace-state.js',
    '/src/platform/core-commands.js',
    '/src/platform/command-registry.js',
    '/src/platform/track-location.js',
    '/src/platform/landing.js',
    '/src/platform/StudioShell.jsx',
    '/src/platform/WorkspaceContext.jsx',
    '/src/platform/CustomModesSettings.jsx',
    '/src/prefs/PrefsContext.jsx',
    '/src/shortcuts/ShortcutsContext.jsx',
    '/src/extensions/ExtensionsContext.jsx',
    '/src/shell/icons.jsx',
  ]) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
  m.settings = await vite.ssrLoadModule('/src/ai/SettingsView.jsx');
});
after(async () => {
  await vite?.close();
});

const BOOK = 'book_01S5000000000000000000000A';
const BOOKS = [{ id: BOOK, slug: 'salt-orchard', title: 'The Salt Orchard', path: '', status: 'drafting' }];
const on = () => true;
const off = (...ids) => (id) => !ids.includes(id);
const DESK = { id: 'my-desk', label: 'My revision desk', icon: 'check', views: ['manuscript', 'continuity', 'tasks'] };
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();
const ws = (over = {}) => ({ ...m.emptyWorkspace(), ...over });

/** The built-in view keys, in the order of packages/format BUILTIN_VIEW_KEYS (src/extensions.mjs). Hardcoded here so this test fails when either side changes alone. */
const EXPECTED_VIEW_KEYS = ['overview', 'insights', 'studio', 'notes', 'ideas', 'workspace', 'codex', 'shared', 'places', 'graph', 'structure', 'plan', 'board', 'outline', 'threads', 'timeline', 'series', 'manuscript', 'queue', 'continuity', 'style', 'tasks', 'preflight', 'interior'];

describe('the registry', () => {
  test('MODE_ICONS are the twelve icons of the contract, and every one is drawn', () => {
    assert.deepEqual([...m.MODE_ICONS], ['home', 'bulb', 'globe', 'layers', 'pen', 'check', 'upload', 'notes', 'search', 'tasks', 'timeline', 'spark']);
    for (const n of m.MODE_ICONS) assert.equal(typeof m.MODE_ICON_COMPONENTS[n], 'function', n);
    for (const mode of m.MODES) assert.ok(m.MODE_ICONS.includes(mode.icon), mode.id);
  });
  test('the built-in view keys equal the hardcoded list that matches packages/format BUILTIN_VIEW_KEYS', () => {
    assert.deepEqual([...m.BUILTIN_VIEW_KEYS].sort(), [...EXPECTED_VIEW_KEYS].sort());
    assert.ok(Object.isFrozen(m.BUILTIN_VIEW_KEYS));
  });
  test('allModes puts extra modes after the built-in ones and leaves MODES frozen and unchanged', () => {
    const extra = m.extraModes([DESK]);
    assert.deepEqual(m.allModes(extra).map((x) => x.id), [...m.MODES.map((x) => x.id), 'my-desk']);
    assert.deepEqual(m.allModes().map((x) => x.id), m.MODES.map((x) => x.id));
    assert.equal(m.MODES.length, 7);
    assert.ok(Object.isFrozen(m.MODES));
  });
  test('an extra mode is shaped like a built-in one; its pages carry the built-in labels', () => {
    const [d] = m.extraModes([DESK]);
    assert.deepEqual(d.views.map((v) => [v.key, v.label]), [['manuscript', 'Manuscript'], ['continuity', 'Continuity'], ['tasks', 'Tasks']]);
    assert.equal(d.icon, 'check');
    assert.equal(m.modeById('my-desk'), null, 'built-in lookups do not see it');
    assert.equal(m.modeById('my-desk', [d]), d);
    assert.equal(m.modeById('write', [d]).id, 'write', 'built-ins win');
  });
  test('existing callers are unchanged: visibleModes(moduleOn) and visibleViews(id, moduleOn) are the built-in answers', () => {
    assert.deepEqual(m.visibleModes(on).map((x) => x.id), ['home', 'develop', 'world', 'plan', 'write', 'revise', 'publish']);
    assert.deepEqual(m.visibleViews('revise', on).map((v) => v.key), ['queue', 'continuity', 'style', 'tasks']);
  });
  test('custom modes follow the built-in modes in the bar, in order', () => {
    const extra = m.extraModes([DESK, { id: 'my-other', label: 'Other', icon: 'pen', views: ['codex'] }], [{ id: 'ext:pack:desk', label: 'Pack desk', icon: 'spark', views: ['notes'] }]);
    assert.deepEqual(m.visibleModes(on, extra).map((x) => x.id).slice(7), ['my-desk', 'my-other', 'ext:pack:desk']);
  });
  test('a view in a custom mode still follows the module gates; a mode with every view hidden is hidden too', () => {
    const extra = m.extraModes([DESK, { id: 'my-world', label: 'Lore', icon: 'globe', views: ['timeline', 'tasks'] }]);
    const ids = (moduleOn, ctx) => m.visibleModes(moduleOn, extra, ctx).map((x) => x.id);
    assert.deepEqual(ids(on).slice(7), ['my-desk', 'my-world']);
    assert.deepEqual(m.visibleViews('my-desk', off('continuity'), {}, extra).map((v) => v.key), ['manuscript', 'tasks']);
    assert.ok(ids(off('timeline', 'tasks')).includes('my-desk'), 'Manuscript is always visible');
    assert.ok(!ids(off('timeline', 'tasks')).includes('my-world'), 'both pages hidden: the mode is hidden');
  });
  test('the Series page needs a series: a custom mode of only that page appears only inside one', () => {
    const extra = m.extraModes([{ id: 'my-series', label: 'Series desk', icon: 'layers', views: ['series'] }]);
    assert.ok(!m.visibleModes(on, extra, { inSeries: false }).some((x) => x.id === 'my-series'));
    assert.ok(m.visibleModes(on, extra, { inSeries: true }).some((x) => x.id === 'my-series'));
  });
  test('opening a custom mode goes to the same route as the built-in page', () => {
    const [d] = m.extraModes([DESK]);
    assert.equal(m.extraModeHref(BOOK, d, on), m.viewHref(BOOK, 'manuscript'));
    assert.equal(m.extraModeHref(BOOK, d, on), `/books/${BOOK}`);
    const [t] = m.extraModes([{ id: 'my-t', label: 'T', icon: 'tasks', views: ['continuity', 'tasks'] }]);
    assert.equal(m.extraModeHref(BOOK, t, off('continuity')), m.viewHref(BOOK, 'tasks'));
    assert.equal(m.extraModeHref(BOOK, t, off('continuity', 'tasks')), null);
  });
  test('resolveActiveMode: the saved mode wins only when it is loaded and owns the page; otherwise the default', () => {
    const extra = m.extraModes([DESK]);
    assert.equal(m.resolveActiveMode('write', 'my-desk', 'manuscript', extra), 'my-desk');
    assert.equal(m.resolveActiveMode('world', 'my-desk', 'codex', extra), 'world', 'a page the mode does not hold');
    assert.equal(m.resolveActiveMode('write', 'my-gone', 'manuscript', extra), 'write', 'not loaded: the default shows');
    assert.equal(m.resolveActiveMode('write', null, 'manuscript', extra), 'write');
    assert.equal(m.resolveActiveMode('write', 'ext:pack:desk', 'manuscript', []), 'write');
  });
});

describe('normalizing the workspace document', () => {
  const norm = (customModes) => m.normalizeWorkspace({ ...m.emptyWorkspace(), customModes });
  test('a valid mode is kept as it is; a workspace without the field has none', () => {
    const r = norm([DESK]);
    assert.deepEqual(r.value.customModes, [DESK]);
    assert.deepEqual(r.problems, []);
    assert.equal('customModes' in m.normalizeWorkspace(m.emptyWorkspace()).value, false);
    assert.deepEqual(m.customModesOf(m.emptyWorkspace()), []);
  });
  test('a bad id, label or icon drops the entry', () => {
    const bad = [
      { ...DESK, id: 'desk' },
      { ...DESK, id: 'my-Desk' },
      { ...DESK, id: 'my-' },
      { ...DESK, id: `my-${'a'.repeat(31)}` },
      { ...DESK, id: 'my-a', label: '' },
      { ...DESK, id: 'my-b', label: '   ' },
      { ...DESK, id: 'my-c', label: 'x'.repeat(41) },
      { ...DESK, id: 'my-d', label: 7 },
      { ...DESK, id: 'my-e', icon: 'rocket' },
      { ...DESK, id: 'my-f', icon: undefined },
      null,
      'my-g',
    ];
    const r = norm(bad);
    assert.deepEqual(r.value.customModes, []);
    assert.ok(r.problems.length >= bad.length);
    assert.equal(norm([{ ...DESK, id: `my-${'a'.repeat(30)}` }]).value.customModes.length, 1, '30 characters after my- is allowed');
    assert.equal(norm([{ ...DESK, label: 'x'.repeat(40) }]).value.customModes.length, 1);
  });
  test('unknown view keys are dropped, duplicates collapse, and an entry left with no view is dropped', () => {
    const r = norm([{ ...DESK, views: ['manuscript', 'nope', 'manuscript', 'tasks', 7] }, { ...DESK, id: 'my-empty', views: ['nope'] }, { ...DESK, id: 'my-none', views: [] }, { ...DESK, id: 'my-notlist', views: 'manuscript' }]);
    assert.deepEqual(r.value.customModes.map((x) => [x.id, x.views]), [['my-desk', ['manuscript', 'tasks']]]);
  });
  test('at most 8 views, at most 6 modes, and ids are unique', () => {
    const all = [...m.BUILTIN_VIEW_KEYS];
    assert.equal(norm([{ ...DESK, views: all }]).value.customModes[0].views.length, 8);
    const many = Array.from({ length: 9 }, (_, i) => ({ ...DESK, id: `my-m${i}` }));
    assert.equal(norm(many).value.customModes.length, 6);
    const dup = norm([DESK, { ...DESK, label: 'Again' }]);
    assert.deepEqual(dup.value.customModes.map((x) => x.label), ['My revision desk']);
  });
  test('a label is only text: markup is kept as the characters it is, and control characters drop the entry', () => {
    const r = norm([{ ...DESK, label: '<img src=x onerror=alert(1)>' }, { ...DESK, id: 'my-ctl', label: 'a\u0007b' }]);
    assert.equal(r.value.customModes.length, 1);
    const html = renderToStaticMarkup(h(m.ModeIcon, { name: 'check' })) + renderToStaticMarkup(h('span', null, r.value.customModes[0].label));
    assert.ok(!html.includes('<img'), 'drawn escaped');
    assert.ok(html.includes('&lt;img'));
  });
  test('the stored value is not mutated, and unrelated unknown fields are still kept', () => {
    const raw = { ...m.emptyWorkspace(), customModes: [{ ...DESK, views: ['manuscript', 'nope'] }], future: { a: 1 } };
    const copy = structuredClone(raw);
    const r = m.normalizeWorkspace(raw);
    assert.deepEqual(raw, copy);
    assert.deepEqual(r.value.future, { a: 1 });
  });
  test('setCustomModes normalizes, returns a new state, and the 64 KB fit still holds', () => {
    const s = m.emptyWorkspace();
    const next = m.setCustomModes(s, [DESK, { id: 'bad id' }]);
    assert.notEqual(next, s);
    assert.deepEqual(next.customModes, [DESK]);
    assert.equal('customModes' in s, false);
    assert.equal(m.setCustomModes(s, 'x'), s);
    assert.equal(m.fitsSize(next), true);
    const big = m.setCustomModes(s, Array.from({ length: 6 }, (_, i) => ({ ...DESK, id: `my-${i}`, label: 'L'.repeat(40) })));
    assert.equal(m.fitsSize(big), true);
    const pad = { ...big, books: Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`b${i}`, { mode: null, lastByMode: {}, tabs: [], active: null, pins: Array.from({ length: 20 }, (_, j) => ({ ref: `scene:s${j}`, label: 'x'.repeat(120) })) }])) };
    assert.equal(m.fitsSize(pad), false, 'the size check still sees the whole document');
  });
});

describe('a book remembers a custom or extension mode', () => {
  test('my-... and ext:... ids are kept syntactically, even when that mode is not loaded; an unknown plain id is dropped', () => {
    const raw = { ...m.emptyWorkspace(), books: { b1: { mode: 'my-gone', lastByMode: { 'my-gone': '/books/b1/tasks', 'ext:pack:desk': '/books/b1/notes', nope: '/books/b1' }, tabs: [], active: null }, b2: { mode: 'ext:pack:desk' }, b3: { mode: 'zzz' } } };
    const r = m.normalizeWorkspace(raw);
    assert.equal(r.value.books.b1.mode, 'my-gone');
    assert.deepEqual(r.value.books.b1.lastByMode, { 'my-gone': '/books/b1/tasks', 'ext:pack:desk': '/books/b1/notes' });
    assert.equal(r.value.books.b2.mode, 'ext:pack:desk');
    assert.equal(r.value.books.b3.mode, null);
    assert.ok(r.problems.some((p) => /book b3: unknown mode/.test(p)));
  });
  test('isExtraModeId', () => {
    for (const ok of ['my-desk', 'my-a1', 'ext:revision-pack:desk']) assert.equal(m.isExtraModeId(ok), true, ok);
    for (const no of ['write', 'my_desk', 'My-desk', 'ext:', 'ext: x', '', null, 3]) assert.equal(m.isExtraModeId(no), false, String(no));
  });
  test('setBookMode and rememberLocation accept them; trackLocation with keepMode leaves the saved mode alone', () => {
    let s = m.setBookMode(m.emptyWorkspace(), 'b1', 'my-desk');
    assert.equal(s.books.b1.mode, 'my-desk');
    assert.equal(m.setBookMode(s, 'b1', 'my-desk'), s, 'unchanged');
    assert.equal(m.setBookMode(s, 'b1', 'not a mode'), s);
    s = m.trackLocation(s, { bookId: 'b1', mode: 'write', url: '/books/b1', label: 'Manuscript', keepMode: true }, 1);
    assert.equal(s.books.b1.mode, 'my-desk', 'a saved mode that is not loaded is not rewritten');
    assert.equal(s.books.b1.lastByMode.write, '/books/b1');
    const again = m.trackLocation(s, { bookId: 'b1', mode: 'write', url: '/books/b1', label: 'Manuscript', keepMode: true }, 2);
    assert.equal(again, s, 'and a reload of the same place saves nothing');
    const flipped = m.trackLocation(s, { bookId: 'b1', mode: 'write', url: '/books/b1', label: 'Manuscript' }, 3);
    assert.equal(flipped.books.b1.mode, 'write');
  });
  test('the landing page opens the remembered place of the author\'s own mode, and the book page for one that is not known', () => {
    const w = (mode, extra = {}) => ({ ...m.emptyWorkspace(), ...extra, books: { b1: { mode, lastByMode: { [mode]: '/books/b1/tasks' }, tabs: [], active: null } } });
    assert.equal(m.landingHref(w('my-desk', { customModes: [DESK] }), 'b1'), '/books/b1/tasks');
    assert.equal(m.landingHref(w('my-desk'), 'b1'), '/books/b1');
    assert.equal(m.landingHref(w('ext:pack:desk'), 'b1'), '/books/b1');
    assert.equal(m.landingHref(w('revise'), 'b1'), '/books/b1/tasks');
  });
});

describe('the palette', () => {
  const env = (over = {}) => ({ navigate: () => {}, bookId: BOOK, moduleOn: on, focus: { active: false, toggle: () => {} }, workspace: m.emptyWorkspace(), update: () => {}, showCheatSheet: () => {}, currentUrl: '/', extraModes: m.extraModes([DESK], [{ id: 'ext:revision-pack:desk', label: 'Pack desk', icon: 'spark', views: ['notes'] }]), ...over });
  test('"Open My revision desk" is a command after the built-in "Go to" commands', () => {
    const cmds = m.coreCommands(env());
    const labels = cmds.filter((c) => c.id.startsWith('core.mode.')).map((c) => c.label);
    assert.deepEqual(labels.slice(0, 7), ['Go to Project Home', 'Go to Develop', 'Go to World', 'Go to Plan', 'Go to Write', 'Go to Revise', 'Go to Publish']);
    assert.deepEqual(labels.slice(7), ['Open My revision desk', 'Open Pack desk']);
  });
  test('every command id is valid and unique, even for an extension id with colons', () => {
    const r = m.createCommandRegistry();
    for (const c of m.coreCommands(env())) r.register(c);
    assert.ok(r.get('core.mode.my-desk'));
    assert.ok(r.get('core.mode.ext-revision-pack-desk'));
  });
  test('running it opens the first visible page of the mode and makes it the book\'s mode', () => {
    const calls = [];
    const updates = [];
    const e = env({ navigate: (to) => calls.push(to), update: (fn) => updates.push(fn(m.emptyWorkspace())), moduleOn: off('continuity') });
    const desk = m.coreCommands(e).find((c) => c.id === 'core.mode.my-desk');
    desk.run();
    assert.deepEqual(calls, [`/books/${BOOK}`]);
    assert.equal(updates[0].books[BOOK].mode, 'my-desk');
  });
  test('it is hidden when every page of the mode is hidden, and needs a book like the others', () => {
    const only = m.extraModes([{ id: 'my-t', label: 'Tasks desk', icon: 'tasks', views: ['tasks', 'continuity'] }]);
    const ids = (moduleOn) => m.coreCommands(env({ extraModes: only, moduleOn })).map((c) => c.id);
    assert.ok(ids(on).includes('core.mode.my-t'));
    assert.ok(!ids(off('tasks', 'continuity')).includes('core.mode.my-t'));
    const noBook = m.coreCommands(env({ bookId: null })).find((c) => c.id === 'core.mode.my-desk');
    assert.equal(noBook.isEnabled().ok, false);
  });
  test('without extra modes the commands are the same as before', () => {
    const base = m.coreCommands(env({ extraModes: undefined })).map((c) => c.id);
    assert.ok(!base.some((id) => id.includes('my-') || id.includes('ext')));
    assert.ok(base.includes('core.view.manuscript'));
  });
});

describe('the shell', () => {
  const ALL = ['ai', 'continuity', 'receipts', 'suggestions', 'timeline', 'board', 'threads', 'insights', 'tasks', 'research', 'planner', 'integrations', 'workspace'];
  const DEFAULTS = { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} };
  const prefs = (offIds = []) => ({
    profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
    layers: { library: null, book: null, profile: {} },
    effective: DEFAULTS,
    sources: {},
    order: null,
    modules: Object.fromEntries(ALL.map((id) => [id, { on: !offIds.includes(id), source: 'profile', locked: false }])),
    warnings: [],
  });
  const page = () => h('main', { id: 'main', tabIndex: -1, className: 'page' }, h('h1', null, 'The page'));
  const calls = [];
  function render({ path = `/books/${BOOK}/codex`, workspace = ws(), offIds = [], active = null } = {}) {
    const url = new URL(path, 'http://x');
    const ctx = { workspace, loaded: true, canSave: true, update: (fn) => calls.push(fn) };
    return renderToStaticMarkup(
      h(
        m.ExtensionsProvider,
        { initial: active ?? { safeMode: false, modes: [], themes: {}, layouts: {} } },
        h(m.PrefsProvider, { initial: prefs(offIds) }, h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: BOOKS, bookId: BOOK, location: { pathname: url.pathname, search: url.search, hash: url.hash } }, page())))),
      ),
    );
  }
  const modeLinks = (html) => {
    const nav = [...walk(parse(html))].find((n) => n.tag === 'nav' && n.attrs['aria-label'] === 'Modes');
    return [...walk(nav)].filter((n) => n.tag === 'a');
  };

  test('custom modes are links after the built-in modes, each to its first page, with the icon and the label as text', () => {
    const links = modeLinks(render({ workspace: ws({ customModes: [DESK] }) }));
    assert.deepEqual(links.map(text), ['Project Home', 'Develop', 'World', 'Plan', 'Write', 'Revise', 'Publish', 'My revision desk']);
    assert.equal(links[7].attrs.href, `/books/${BOOK}`);
    assert.ok(links[7].children.some((c) => c.tag === 'svg'));
  });
  test('an extension mode comes after the custom modes', () => {
    const active = { safeMode: false, modes: [{ id: 'ext:pack:desk', label: 'Pack desk', icon: 'spark', views: ['notes'] }], themes: {}, layouts: {} };
    const links = modeLinks(render({ workspace: ws({ customModes: [DESK] }), active }));
    assert.deepEqual(links.slice(7).map(text), ['My revision desk', 'Pack desk']);
    assert.equal(links[8].attrs.href, `/books/${BOOK}/notes`);
  });
  test('the mode bar hides a custom mode whose pages are all hidden by a module gate', () => {
    const only = { id: 'my-lore', label: 'Lore', icon: 'globe', views: ['timeline', 'continuity'] };
    assert.ok(modeLinks(render({ workspace: ws({ customModes: [only] }) })).map(text).includes('Lore'));
    assert.ok(!modeLinks(render({ workspace: ws({ customModes: [only] }), offIds: ['timeline', 'continuity'] })).map(text).includes('Lore'));
  });
  test('the saved custom mode is the current one on a page it holds, and the explorer lists its pages', () => {
    const html = render({ path: `/books/${BOOK}/tasks`, workspace: ws({ customModes: [DESK], books: { [BOOK]: { mode: 'my-desk', lastByMode: {}, tabs: [], active: null } } }) });
    assert.deepEqual(modeLinks(html).filter((a) => a.attrs['aria-current'] === 'page').map(text), ['My revision desk']);
    const explorer = [...walk(parse(html))].find((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Project explorer');
    const pages = [...walk(explorer)].filter((n) => n.tag === 'a' && n.attrs.class === 'explorer-link').map(text);
    assert.deepEqual(pages.slice(0, 3), ['Manuscript', 'Continuity', 'Tasks']);
  });
  test('a saved mode that is not there falls back to the default mode, and the stored value is not rewritten', () => {
    const before = ws({ books: { [BOOK]: { mode: 'my-gone', lastByMode: {}, tabs: [], active: null } } });
    const snapshot = structuredClone(before);
    calls.length = 0;
    const html = render({ workspace: before });
    assert.deepEqual(modeLinks(html).filter((a) => a.attrs['aria-current'] === 'page').map(text), ['World'], 'the page is in World mode');
    assert.deepEqual(before, snapshot);
    assert.equal(calls.length, 0, 'rendering saves nothing');
    const ext = render({ workspace: ws({ books: { [BOOK]: { mode: 'ext:pack:desk', lastByMode: {}, tabs: [], active: null } } }) });
    assert.deepEqual(modeLinks(ext).filter((a) => a.attrs['aria-current'] === 'page').map(text), ['World']);
  });
  test('the shell with custom modes passes the accessibility audit', () => {
    const html = render({ workspace: ws({ customModes: [DESK] }) });
    assert.deepEqual(audit(html, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
});

describe('Settings -> Workspace -> Custom modes', () => {
  const html = (el) => renderToStaticMarkup(el);
  const editor = (initial, extra = {}) => html(h(m.CustomModesEditor, { initial, onSave: () => ({ ok: true }), ...extra }));
  test('Settings has a Workspace tab that holds the editor', () => {
    const out = html(h(m.settings.SettingsView, { section: 'workspace' }));
    assert.match(out, /href="\/settings\/workspace"[^>]*aria-current="page"/);
    assert.match(out, /<h2[^>]*>Custom modes<\/h2>/);
  });
  test('an empty editor says so and offers Add; a mode has name, icon, its pages in order with Up, Down and Remove, and Delete', () => {
    const empty = editor([]);
    assert.match(empty, /You have no custom modes yet/);
    assert.match(empty, />Add a custom mode</);
    const out = editor([DESK]);
    assert.match(out, /<label[^>]*>Name<\/label>/);
    assert.match(out, /value="My revision desk"/);
    for (const n of m.MODE_ICONS) assert.ok(out.includes(`value="${n}"`), n);
    assert.match(out, /aria-label="Move Continuity up in My revision desk"/);
    assert.match(out, /aria-label="Move Manuscript down in My revision desk"/);
    assert.match(out, /aria-label="Remove Tasks from My revision desk"/);
    assert.match(out, /aria-label="Delete the mode My revision desk"/);
    assert.match(out, /<option value="codex">Codex<\/option>/, 'a page not in the mode can be added');
    assert.ok(!/<option value="manuscript">/.test(out), 'a page already in the mode is not offered again');
  });
  test('the first page cannot move up, the last cannot move down, and the only page cannot be removed', () => {
    const out = editor([{ ...DESK, views: ['manuscript'] }]);
    assert.match(out, /<button type="button" class="btn btn-small" disabled="" aria-label="Remove Manuscript from My revision desk"/);
    const two = editor([{ ...DESK, views: ['manuscript', 'tasks'] }]);
    assert.match(two, /disabled="" aria-label="Move Manuscript up/);
    assert.match(two, /disabled="" aria-label="Move Tasks down/);
  });
  test('at six modes Add is disabled and says why; at eight pages no more can be added', () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ ...DESK, id: `my-m${i}`, label: `M${i}` }));
    const out = editor(six);
    assert.match(out, /<button type="button" class="btn" disabled="">Add a custom mode<\/button>/);
    assert.match(out, /up to 6 custom modes/);
    const eight = editor([{ ...DESK, views: m.BUILTIN_VIEW_KEYS.slice(0, 8) }]);
    assert.match(eight, /A mode can have up to 8 pages/);
  });
  test('a label with markup is drawn as text', () => {
    const out = editor([{ ...DESK, label: '<b>x</b>' }]);
    assert.ok(!out.includes('<b>x</b>'));
    assert.ok(out.includes('&lt;b&gt;x&lt;/b&gt;'));
  });
  test('draftProblem holds back an empty or long name; newModeId is valid and unused', () => {
    assert.match(m.draftProblem([{ label: ' ' }]), /Give every mode a name/);
    assert.equal(m.draftProblem([{ label: 'ok' }]), null);
    assert.match(m.draftProblem([{ label: 'x'.repeat(41) }]), /up to 40/);
    assert.equal(m.newModeId([]), 'my-mode-1');
    assert.equal(m.newModeId([{ id: 'my-mode-1' }, { id: 'my-mode-2' }]), 'my-mode-3');
    assert.ok(m.CUSTOM_MODE_ID.test(m.newModeId([{ id: 'my-mode-1' }])));
  });
  test('the editor passes the accessibility audit', () => {
    assert.deepEqual(audit(editor([DESK, { ...DESK, id: 'my-two', label: 'Second' }])), []);
    assert.deepEqual(audit(editor([])), []);
  });
});
