// The command palette: the built-in commands, the pure palette model, and the server-rendered markup.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));

let vite;
let m;
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  const load = (p) => vite.ssrLoadModule(p);
  m = {
    ...(await load('/src/platform/core-commands.js')),
    ...(await load('/src/platform/palette-model.js')),
    ...(await load('/src/platform/CommandPalette.jsx')),
    ...(await load('/src/platform/command-registry.js')),
    ...(await load('/src/platform/workspace-state.js')),
  };
});
after(async () => {
  await vite?.close();
});

const BOOK = 'book_1';
const allOn = () => true;
const noneOn = () => false;

function makeEnv(over = {}) {
  const calls = { navigate: [], updates: [], focus: 0, sheet: 0 };
  const workspace = over.workspace ?? m.emptyWorkspace();
  const env = {
    navigate: (to) => calls.navigate.push(to),
    bookId: BOOK,
    moduleOn: allOn,
    focus: { active: false, toggle: () => (calls.focus += 1) },
    workspace,
    update: (fn) => calls.updates.push(fn(workspace)),
    showCheatSheet: () => (calls.sheet += 1),
    currentUrl: `/books/${BOOK}`,
    ...over,
  };
  return { env, calls };
}
const byId = (cmds, id) => cmds.find((c) => c.id === id);
const enabled = (cmd) => {
  const r = cmd.isEnabled ? cmd.isEnabled({}) : true;
  return r === true ? { ok: true } : r;
};

describe('coreCommands', () => {
  test('ids are unique, namespaced core., and register cleanly', () => {
    const { env } = makeEnv();
    const cmds = m.coreCommands(env);
    assert.equal(new Set(cmds.map((c) => c.id)).size, cmds.length);
    assert.ok(cmds.every((c) => c.id.startsWith('core.')));
    const reg = m.createCommandRegistry();
    for (const c of cmds) reg.register(c);
  });

  test('modes are listed only when visible', () => {
    const { env } = makeEnv({ moduleOn: noneOn });
    const cmds = m.coreCommands(env);
    assert.ok(byId(cmds, 'core.mode.home'));
    assert.ok(byId(cmds, 'core.mode.write'));
    assert.equal(byId(cmds, 'core.mode.home').label, 'Go to Project Home');
    assert.equal(byId(cmds, 'core.mode.plan'), undefined);
    assert.ok(byId(m.coreCommands(makeEnv().env), 'core.mode.plan'));
    assert.equal(byId(cmds, 'core.view.codex') !== undefined, true, 'Codex has no module gate');
    assert.equal(byId(cmds, 'core.view.timeline'), undefined);
  });

  test('a mode goes to lastByMode when stored, else the mode route; develop goes to /studio, plan to /structure', () => {
    const workspace = m.emptyWorkspace();
    workspace.books[BOOK] = { mode: null, lastByMode: { write: `/books/${BOOK}?scene=s1` }, tabs: [], active: null };
    const { env, calls } = makeEnv({ workspace });
    const cmds = m.coreCommands(env);
    byId(cmds, 'core.mode.write').run({});
    byId(cmds, 'core.mode.develop').run({});
    byId(cmds, 'core.mode.plan').run({});
    assert.deepEqual(calls.navigate, [`/books/${BOOK}?scene=s1`, `/books/${BOOK}/studio`, `/books/${BOOK}/structure`]);
  });

  test('without a book the mode commands are disabled with a reason and views are absent', () => {
    const { env } = makeEnv({ bookId: null });
    const cmds = m.coreCommands(env);
    assert.deepEqual(enabled(byId(cmds, 'core.mode.write')), { ok: false, reason: 'Open a book first' });
    assert.equal(cmds.filter((c) => c.id.startsWith('core.view.')).length, 0);
    assert.equal(byId(cmds, 'core.tab.close'), undefined);
    const reg = m.createCommandRegistry();
    for (const c of cmds) reg.register(c);
    assert.deepEqual(reg.run('core.mode.write', {}), { ok: false, reason: 'Open a book first' });
  });

  test('view commands navigate to the view href and carry the mode as a keyword', () => {
    const { env, calls } = makeEnv();
    const cmds = m.coreCommands(env);
    const v = byId(cmds, 'core.view.codex');
    assert.equal(v.label, 'Open Codex');
    assert.deepEqual(v.keywords, ['World']);
    v.run({});
    byId(cmds, 'core.view.manuscript').run({});
    assert.deepEqual(calls.navigate, [`/books/${BOOK}/codex`, `/books/${BOOK}`]);
  });

  test('library, settings, focus and shortcuts', () => {
    const { env, calls } = makeEnv();
    const cmds = m.coreCommands(env);
    byId(cmds, 'core.library').run({});
    byId(cmds, 'core.settings').run({});
    byId(cmds, 'core.focus.toggle').run({});
    byId(cmds, 'core.shortcuts').run({});
    assert.deepEqual(calls.navigate, ['/', '/settings']);
    assert.equal(calls.focus, 1);
    assert.equal(calls.sheet, 1);
    assert.equal(byId(cmds, 'core.focus.toggle').shortcut, 'focus.toggle');
    assert.equal(byId(cmds, 'core.shortcuts').shortcut, 'help.shortcuts');
  });

  test('density: the current one is disabled with "Already on"; the other applies setDensity', () => {
    const { env, calls } = makeEnv();
    const cmds = m.coreCommands(env);
    assert.deepEqual(enabled(byId(cmds, 'core.density.standard')), { ok: false, reason: 'Already on' });
    assert.equal(enabled(byId(cmds, 'core.density.advanced')).ok, true);
    byId(cmds, 'core.density.advanced').run({});
    assert.equal(calls.updates[0].density, 'advanced');
    assert.equal(env.workspace.density, 'standard', 'input not mutated');
  });

  test('explorer toggle label and result follow the state', () => {
    const shown = makeEnv();
    const c1 = byId(m.coreCommands(shown.env), 'core.explorer.toggle');
    assert.equal(c1.label, 'Hide explorer');
    c1.run({});
    assert.equal(shown.calls.updates[0].explorer.shown, false);
    const hidden = makeEnv({ workspace: m.setExplorerShown(m.emptyWorkspace(), false) });
    const c2 = byId(m.coreCommands(hidden.env), 'core.explorer.toggle');
    assert.equal(c2.label, 'Show explorer');
    c2.run({});
    assert.equal(hidden.calls.updates[0].explorer.shown, true);
  });

  test('close tab appears only with an active tab and closes it', () => {
    const workspace = m.emptyWorkspace();
    workspace.books[BOOK] = { mode: null, lastByMode: {}, tabs: [{ url: `/books/${BOOK}/codex`, label: 'Codex' }], active: `/books/${BOOK}/codex` };
    const { env, calls } = makeEnv({ workspace });
    const cmd = byId(m.coreCommands(env), 'core.tab.close');
    assert.ok(cmd);
    cmd.run({});
    assert.deepEqual(calls.updates[0].books[BOOK].tabs, []);
    assert.equal(byId(m.coreCommands(makeEnv().env), 'core.tab.close'), undefined);
  });

  test('shell switch offers whichever is not current', () => {
    const studio = makeEnv();
    const a = m.coreCommands(studio.env);
    assert.equal(byId(a, 'core.shell.studio'), undefined);
    assert.equal(byId(a, 'core.shell.classic').label, 'Switch to the classic layout');
    byId(a, 'core.shell.classic').run({});
    assert.equal(studio.calls.updates[0].shell, 'classic');
    const classic = makeEnv({ workspace: m.setShell(m.emptyWorkspace(), 'classic') });
    const b = m.coreCommands(classic.env);
    assert.equal(byId(b, 'core.shell.classic'), undefined);
    assert.equal(byId(b, 'core.shell.studio').label, 'Switch to the new workspace');
    byId(b, 'core.shell.studio').run({});
    assert.equal(classic.calls.updates[0].shell, 'studio');
  });

  test('reset layout sets standard density and a shown explorer and leaves tabs and recent alone', () => {
    let ws = m.setExplorerShown(m.setDensity(m.emptyWorkspace(), 'advanced'), false);
    ws.books[BOOK] = { mode: 'write', lastByMode: { write: `/books/${BOOK}` }, tabs: [{ url: `/books/${BOOK}`, label: 'Manuscript' }], active: `/books/${BOOK}` };
    ws.recent = [{ url: `/books/${BOOK}`, label: 'Manuscript', bookId: BOOK, at: 1 }];
    const { env, calls } = makeEnv({ workspace: ws });
    byId(m.coreCommands(env), 'core.layout.reset').run({});
    const next = calls.updates[0];
    assert.equal(next.density, 'standard');
    assert.equal(next.explorer.shown, true);
    assert.deepEqual(next.books, ws.books);
    assert.deepEqual(next.recent, ws.recent);
  });

  test('no command navigates to a url that is not "/" or an absolute in-app path', () => {
    const workspace = m.emptyWorkspace();
    const { env, calls } = makeEnv({ workspace });
    for (const c of m.coreCommands(env)) c.run({});
    for (const to of calls.navigate) assert.ok(to === '/' || (to.startsWith('/') && !to.startsWith('//')), to);
    // and with no book, the only navigations are the library and settings
    const none = makeEnv({ bookId: null });
    for (const c of m.coreCommands(none.env)) c.run({});
    assert.deepEqual(none.calls.navigate, ['/', '/settings']);
  });
});

describe('palette model', () => {
  const registry = () => {
    const r = m.createCommandRegistry();
    for (const c of m.coreCommands(makeEnv().env)) r.register(c);
    return r;
  };

  test('rows are grouped consecutively, option ids unique and stable', () => {
    const r = registry();
    const rows = m.paletteRows(r, '', {});
    assert.ok(rows.length > 10);
    assert.equal(new Set(rows.map((x) => x.optionId)).size, rows.length);
    assert.deepEqual(rows.map((x) => x.optionId), m.paletteRows(r, '', {}).map((x) => x.optionId));
    const groups = m.groupRows(rows);
    assert.equal(new Set(groups.map((g) => g.group)).size, groups.length, 'a group appears once');
    assert.equal(groups.flatMap((g) => g.rows).length, rows.length);
    assert.ok(rows.every((x) => /^cmdk-opt-[A-Za-z0-9_-]+$/.test(x.optionId)));
  });

  test('a query filters, and disabled rows carry their reason and shortcut when set', () => {
    const rows = m.paletteRows(registry(), 'standard', {});
    const std = rows.find((x) => x.id === 'core.density.standard');
    assert.equal(std.enabled, false);
    assert.equal(std.reason, 'Already on');
    assert.ok(rows.every((x) => x.label.toLowerCase().includes('standard') || x.id === 'core.layout.reset'));
    const focus = m.paletteRows(registry(), 'focus', {}).find((x) => x.id === 'core.focus.toggle');
    assert.equal(focus.shortcut, 'focus.toggle');
    assert.deepEqual(m.paletteRows(registry(), 'zzzzqqq', {}), []);
  });

  test('moveActive wraps, honours Home and End, and copes with no rows', () => {
    const rows = [{}, {}, {}];
    assert.equal(m.moveActive(rows, 0, 'ArrowDown'), 1);
    assert.equal(m.moveActive(rows, 2, 'ArrowDown'), 0);
    assert.equal(m.moveActive(rows, 0, 'ArrowUp'), 2);
    assert.equal(m.moveActive(rows, 2, 'ArrowUp'), 1);
    assert.equal(m.moveActive(rows, 1, 'Home'), 0);
    assert.equal(m.moveActive(rows, 1, 'End'), 2);
    assert.equal(m.moveActive(rows, 1, 'a'), 1);
    assert.equal(m.moveActive(rows, 99, 'ArrowDown'), 1);
    assert.equal(m.moveActive([], 0, 'ArrowDown'), -1);
  });
});

describe('CommandPalette markup', () => {
  const sample = () => {
    const r = m.createCommandRegistry();
    r.register({ id: 'test.go', label: 'Go somewhere', group: 'Navigate', run() {} });
    r.register({ id: 'test.focus', label: 'Toggle focus mode', group: 'View', shortcut: 'focus.toggle', run() {} });
    r.register({ id: 'test.locked', label: 'Do the locked thing', group: 'View', isEnabled: () => ({ ok: false, reason: 'Open a book first' }), run() {} });
    return r;
  };
  const render = (props = {}) => renderToStaticMarkup(h(m.CommandPalette, { open: true, onClose() {}, registry: sample(), ctx: {}, displayShortcut: (id) => (id === 'focus.toggle' ? 'Ctrl+Shift+F' : id), ...props }));
  const find = (html, pred) => [...walk(parse(html))].filter((n) => n.attrs && pred(n));

  test('renders nothing when closed', () => {
    assert.equal(render({ open: false }), '');
  });

  test('dialog has a name; combobox is wired to the listbox and the active option', () => {
    const html = render();
    const dialog = find(html, (n) => n.attrs.role === 'dialog')[0];
    assert.equal(dialog.attrs['aria-label'], 'Command palette');
    const combo = find(html, (n) => n.attrs.role === 'combobox')[0];
    assert.equal(combo.tag, 'input');
    assert.equal(combo.attrs['aria-expanded'], 'true');
    assert.equal(combo.attrs['aria-autocomplete'], 'list');
    const list = find(html, (n) => n.attrs.role === 'listbox')[0];
    assert.equal(combo.attrs['aria-controls'], list.attrs.id);
    const options = find(html, (n) => n.attrs.role === 'option');
    assert.equal(options.length, 3);
    const selected = options.filter((o) => o.attrs['aria-selected'] === 'true');
    assert.equal(selected.length, 1);
    assert.equal(combo.attrs['aria-activedescendant'], selected[0].attrs.id);
    assert.match(html, /<label[^>]*for="cmdk-input"[^>]*>Type a command or search<\/label>/);
    assert.deepEqual(find(html, (n) => n.attrs.role === 'group').map((g) => g.attrs['aria-label']), ['Navigate', 'View']);
  });

  test('a disabled option shows its reason and a shortcut shows in a kbd', () => {
    const html = render();
    const locked = find(html, (n) => n.attrs.role === 'option' && n.attrs['aria-disabled'] === 'true');
    assert.equal(locked.length, 1);
    assert.match(html, /Do the locked thing<\/span><span class="cmdk-reason">Open a book first<\/span>/);
    assert.match(html, /<kbd class="cmdk-kbd">Ctrl\+Shift\+F<\/kbd>/);
  });

  test('empty registry shows the empty message', () => {
    const html = render({ registry: m.createCommandRegistry() });
    assert.match(html, /No matches/);
    assert.equal(find(html, (n) => n.attrs.role === 'option').length, 0);
    assert.equal(find(html, (n) => n.attrs.role === 'combobox')[0].attrs['aria-activedescendant'], undefined);
  });

  test('the open palette passes the accessibility audit, with the real core commands too', () => {
    assert.deepEqual(audit(render()), []);
    const r = m.createCommandRegistry();
    for (const c of m.coreCommands(makeEnv().env)) r.register(c);
    assert.deepEqual(audit(render({ registry: r })), []);
  });
});
