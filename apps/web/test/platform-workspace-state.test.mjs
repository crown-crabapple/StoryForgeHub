// Workspace shell: the workspace-state document model (pure; no browser).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LIMITS,
  MAX_BYTES,
  WORKSPACE_VERSION,
  activateTab,
  closeTab,
  PANEL_RANGES,
  emptyWorkspace,
  fitsSize,
  isBookKey,
  isSafeUrl,
  normalizeWorkspace,
  openTab,
  pushRecent,
  rememberLocation,
  serialize,
  setDensity,
  setExplorerShown,
  setExplorerWidth,
  setInspectorShown,
  setInspectorWidth,
  setShell,
  updateActiveTab,
} from '../src/platform/workspace-state.js';

const deepFreeze = (o) => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
};
const frozen = (o) => deepFreeze(structuredClone(o));
const tab = (n) => ({ url: `/books/b/t${n}`, label: `T${n}` });
const urls = (s, b = 'b') => s.books[b].tabs.map((t) => t.url);

test('constants and emptyWorkspace', () => {
  assert.equal(WORKSPACE_VERSION, 1);
  assert.deepEqual({ ...LIMITS }, { tabsPerBook: 12, recent: 50, books: 200, url: 2000, label: 120, pins: 20, basket: 50 });
  assert.equal(MAX_BYTES, 65536);
  assert.deepEqual(emptyWorkspace(), { v: 1, shell: 'studio', density: 'standard', explorer: { shown: true, width: 280 }, inspector: { shown: true, width: 340 }, books: {}, recent: [] });
  assert.notEqual(emptyWorkspace(), emptyWorkspace());
});

test('isSafeUrl', () => {
  for (const ok of ['/', '/books/b', '/books/b/plan?x=1#h', '/a%20b']) assert.equal(isSafeUrl(ok), true, ok);
  for (const bad of ['', '//evil', '//evil.com/x', 'javascript:x', 'https://x.test', 'books/b', '/a\\b', '/a\nb', '/a\u0000b', '/a\tb', '/a\u007fb', null, 5, {}, undefined]) {
    assert.equal(isSafeUrl(bad), false, String(bad));
  }
  assert.equal(isSafeUrl('/' + 'x'.repeat(1999)), true);
  assert.equal(isSafeUrl('/' + 'x'.repeat(2000)), false);
});

test('isBookKey', () => {
  for (const ok of ['a', 'Book_1-x', 'x'.repeat(80)]) assert.equal(isBookKey(ok), true, ok);
  for (const bad of ['', 'x'.repeat(81), 'a b', 'a/b', 'a.b', '__proto__', 'constructor', 'prototype', null, 3, undefined]) {
    assert.equal(isBookKey(bad), false, String(bad));
  }
});

test('normalize: garbage and wrong version give defaults with a problem', () => {
  for (const raw of [null, undefined, 5, 'x', [], [1], true, () => {}, {}, { v: 2 }, { v: '1' }]) {
    const { value, problems } = normalizeWorkspace(raw);
    assert.deepEqual(value, emptyWorkspace());
    assert.ok(problems.length > 0);
  }
});

test('normalize: a clean document passes through with no problems', () => {
  const ws = {
    v: 1,
    shell: 'classic',
    density: 'advanced',
    explorer: { shown: false, width: 300 },
    inspector: { shown: false, width: 400 },
    books: { b1: { mode: 'write', lastByMode: { write: '/books/b1', plan: '/books/b1/plan' }, tabs: [{ url: '/books/b1', label: 'M' }], active: '/books/b1' } },
    recent: [{ url: '/books/b1', label: 'M', bookId: 'b1', at: 5 }],
  };
  const { value, problems } = normalizeWorkspace(structuredClone(ws));
  assert.deepEqual(problems, []);
  assert.deepEqual(value, ws);
});

test('normalize: drops invalid fields, bad keys, unknown modes, unsafe urls; truncates labels', () => {
  const raw = JSON.parse(`{
    "v": 1, "shell": "weird", "density": 3, "explorer": { "shown": "yes" },
    "books": {
      "__proto__": { "mode": "write" },
      "constructor": {},
      "bad key": {},
      "good": {
        "mode": "nonsense",
        "lastByMode": { "write": "//evil", "plan": "javascript:x", "revise": "/a\\\\b", "nonsense": "/ok", "world": "/books/good/codex" },
        "tabs": [
          { "url": "//evil", "label": "x" },
          { "url": "/ok", "label": 5 },
          { "url": "/ok1", "label": "${'L'.repeat(500)}" },
          { "url": "/ok1", "label": "dup" },
          "str"
        ],
        "active": "/not-open"
      },
      "notobj": 5
    },
    "recent": [ 1, { "url": "//evil", "label": "x", "bookId": "good", "at": 1 }, { "url": "/r", "label": "ok", "bookId": "bad key", "at": 1 }, { "url": "/r", "label": "ok", "bookId": "good", "at": "now" }, { "url": "/r", "label": "ok", "bookId": "good", "at": 7 } ]
  }`);
  const { value, problems } = normalizeWorkspace(raw);
  assert.ok(problems.length > 0);
  assert.equal(value.shell, 'studio');
  assert.equal(value.density, 'standard');
  assert.deepEqual(value.explorer, { shown: true, width: 280 });
  assert.deepEqual(value.inspector, { shown: true, width: 340 });
  assert.deepEqual(Object.keys(value.books), ['good']);
  const g = value.books.good;
  assert.equal(g.mode, null);
  assert.deepEqual(g.lastByMode, { world: '/books/good/codex' });
  assert.deepEqual(g.tabs, [{ url: '/ok1', label: 'L'.repeat(LIMITS.label) }]);
  assert.equal(g.active, null);
  assert.deepEqual(value.recent, [{ url: '/r', label: 'ok', bookId: 'good', at: 7 }]);
  assert.equal(Object.getPrototypeOf(value.books), Object.prototype);
  assert.equal({}.mode, undefined); // nothing leaked onto Object.prototype
});

test('normalize: active stays when among tabs; non-array/non-object containers are dropped', () => {
  const { value } = normalizeWorkspace({ v: 1, books: { b: { tabs: [{ url: '/a', label: 'A' }, { url: '/b', label: 'B' }], active: '/b' } } });
  assert.equal(value.books.b.active, '/b');
  const r = normalizeWorkspace({ v: 1, books: [1], recent: 'x', explorer: [] });
  assert.deepEqual(r.value, emptyWorkspace());
  assert.ok(r.problems.length >= 3);
  const r2 = normalizeWorkspace({ v: 1, books: { b: { tabs: 'x', lastByMode: [] } } });
  assert.deepEqual(r2.value.books.b, { mode: null, lastByMode: {}, tabs: [], active: null });
});

test('normalize: limits are enforced', () => {
  const tabs = Array.from({ length: 30 }, (_, i) => tab(i));
  const recent = Array.from({ length: 80 }, (_, i) => ({ url: `/r${i}`, label: 'r', bookId: 'b', at: 1000 - i }));
  const books = {};
  for (let i = 0; i < 250; i += 1) books[`b${i}`] = { mode: null, lastByMode: {}, tabs: [], active: null };
  const { value, problems } = normalizeWorkspace({ v: 1, books: { ...books, b: { tabs, active: '/books/b/t20' } }, recent });
  assert.equal(Object.keys(value.books).length, LIMITS.books);
  assert.equal(value.recent.length, LIMITS.recent);
  assert.equal(value.recent[0].url, '/r0'); // newest kept
  assert.equal(value.recent.at(-1).url, `/r${LIMITS.recent - 1}`);
  assert.ok(problems.length > 0);
  const t = normalizeWorkspace({ v: 1, books: { b: { tabs, active: '/books/b/t20' } } }).value.books.b;
  assert.equal(t.tabs.length, LIMITS.tabsPerBook);
  assert.equal(t.tabs[0].url, '/books/b/t0'); // first N kept
  assert.equal(t.active, null); // active was cut off
});

test('normalize: unknown top-level and per-book keys are kept when JSON-plain', () => {
  const raw = {
    v: 1,
    future: { a: [1, 'x', null, true], b: { c: 2 } },
    fn: () => {},
    big: Infinity,
    books: { b: { mode: 'plan', pinned: true, extra: { n: [1, 2] }, bad: () => {} } },
  };
  const { value, problems } = normalizeWorkspace(raw);
  assert.deepEqual(value.future, { a: [1, 'x', null, true], b: { c: 2 } });
  assert.equal('fn' in value, false);
  assert.equal('big' in value, false);
  assert.ok(problems.length > 0);
  assert.equal(value.books.b.pinned, true);
  assert.deepEqual(value.books.b.extra, { n: [1, 2] });
  assert.equal('bad' in value.books.b, false);
  assert.notEqual(value.future, raw.future); // copied
});

test('normalize: forbidden keys are never copied, even nested in unknown fields', () => {
  const raw = JSON.parse('{"v":1,"__proto__":{"x":1},"constructor":{"y":1},"future":{"__proto__":{"polluted":true},"ok":1,"prototype":2},"books":{"b":{"__proto__":{"z":1},"keep":1}}}');
  const { value } = normalizeWorkspace(raw);
  assert.equal(Object.hasOwn(value, '__proto__'), false);
  assert.equal(Object.hasOwn(value, 'constructor'), false);
  assert.deepEqual(Object.keys(value.future), ['ok']);
  assert.equal(Object.hasOwn(value.books.b, '__proto__'), false);
  assert.equal(value.books.b.keep, 1);
  assert.equal({}.polluted, undefined);
  assert.equal({}.z, undefined);
  // survives a JSON round trip too
  assert.deepEqual(normalizeWorkspace(JSON.parse(serialize(value))).value, value);
});

test('normalize never throws on hostile input', () => {
  const evil = { v: 1, get shell() { throw new Error('getter'); } };
  const { value, problems } = normalizeWorkspace(evil);
  assert.deepEqual(value, emptyWorkspace());
  assert.ok(problems.length > 0);
  const cyclic = { v: 1 };
  cyclic.self = cyclic;
  assert.doesNotThrow(() => normalizeWorkspace(cyclic));
});

test('rememberLocation', () => {
  const s0 = frozen(emptyWorkspace());
  const s1 = rememberLocation(s0, 'b', 'plan', '/books/b/plan');
  assert.deepEqual(s0, emptyWorkspace());
  assert.equal(s1.books.b.mode, 'plan');
  assert.deepEqual(s1.books.b.lastByMode, { plan: '/books/b/plan' });
  const s2 = rememberLocation(s1, 'b', 'write', '/books/b');
  assert.equal(s2.books.b.mode, 'write');
  assert.deepEqual(s2.books.b.lastByMode, { plan: '/books/b/plan', write: '/books/b' });
  for (const args of [['__proto__', 'plan', '/x'], ['b', 'nope', '/x'], ['b', 'plan', '//evil'], ['b', 'plan', 5], ['a b', 'plan', '/x']]) {
    assert.equal(rememberLocation(s0, ...args), s0);
  }
});

test('openTab: append and activate, reactivate existing, limit drops oldest non-active', () => {
  const s0 = frozen(emptyWorkspace());
  const s1 = openTab(s0, 'b', tab(1));
  assert.deepEqual(s0, emptyWorkspace());
  assert.deepEqual(urls(s1), ['/books/b/t1']);
  assert.equal(s1.books.b.active, '/books/b/t1');
  const s2 = openTab(freezeAll(s1), 'b', tab(2));
  assert.equal(s2.books.b.active, '/books/b/t2');
  const s3 = openTab(freezeAll(s2), 'b', { url: '/books/b/t1', label: 'ignored' });
  assert.deepEqual(urls(s3), ['/books/b/t1', '/books/b/t2']);
  assert.equal(s3.books.b.active, '/books/b/t1');
  assert.equal(s3.books.b.tabs[0].label, 'T1');

  let s = emptyWorkspace();
  for (let i = 0; i < LIMITS.tabsPerBook; i += 1) s = openTab(s, 'b', tab(i));
  assert.equal(s.books.b.tabs.length, 12);
  s = activateTab(s, 'b', '/books/b/t0');
  const over = openTab(freezeAll(s), 'b', tab(99));
  assert.equal(over.books.b.tabs.length, 12);
  assert.equal(over.books.b.active, '/books/b/t99');
  assert.equal(urls(over).includes('/books/b/t0'), false); // oldest (and previously active) went since new is active
  assert.equal(urls(over).includes('/books/b/t1'), true);

  assert.equal(openTab(s0, 'b', { url: '//evil', label: 'x' }), s0);
  assert.equal(openTab(s0, 'b', { url: '/x', label: 5 }), s0);
  assert.equal(openTab(s0, '__proto__', tab(1)), s0);
  assert.equal(openTab(s0, 'b', null), s0);
});

function freezeAll(s) {
  return frozen(s);
}

test('openTab truncates long labels', () => {
  const s = openTab(emptyWorkspace(), 'b', { url: '/x', label: 'L'.repeat(500) });
  assert.equal(s.books.b.tabs[0].label.length, LIMITS.label);
});

test('closeTab: neighbour on the right, else left, else null; non-active keeps active', () => {
  let s = emptyWorkspace();
  for (const n of [1, 2, 3]) s = openTab(s, 'b', tab(n));
  s = frozen(activateTab(s, 'b', '/books/b/t2'));
  const c1 = closeTab(s, 'b', '/books/b/t2');
  assert.deepEqual(urls(s), ['/books/b/t1', '/books/b/t2', '/books/b/t3']); // input untouched
  assert.deepEqual(urls(c1), ['/books/b/t1', '/books/b/t3']);
  assert.equal(c1.books.b.active, '/books/b/t3');
  const c2 = closeTab(frozen(c1), 'b', '/books/b/t3');
  assert.equal(c2.books.b.active, '/books/b/t1');
  const c3 = closeTab(frozen(c2), 'b', '/books/b/t1');
  assert.equal(c3.books.b.active, null);
  assert.deepEqual(urls(c3), []);
  const c4 = closeTab(s, 'b', '/books/b/t1'); // not active
  assert.equal(c4.books.b.active, '/books/b/t2');
  assert.equal(closeTab(s, 'b', '/nope'), s);
  assert.equal(closeTab(s, 'other', '/books/b/t1'), s);
  assert.equal(closeTab(s, '__proto__', '/books/b/t1'), s);
});

test('activateTab', () => {
  let s = emptyWorkspace();
  for (const n of [1, 2]) s = openTab(s, 'b', tab(n));
  s = frozen(s);
  const a = activateTab(s, 'b', '/books/b/t1');
  assert.equal(a.books.b.active, '/books/b/t1');
  assert.equal(s.books.b.active, '/books/b/t2');
  assert.equal(activateTab(s, 'b', '/nope'), s);
  assert.equal(activateTab(s, 'zz', '/books/b/t1'), s);
});

test('updateActiveTab: replaces the active tab, opens when none, merges duplicates', () => {
  let s = emptyWorkspace();
  for (const n of [1, 2]) s = openTab(s, 'b', tab(n));
  s = frozen(s);
  const u = updateActiveTab(s, 'b', { url: '/books/b/new', label: 'New' });
  assert.deepEqual(urls(u), ['/books/b/t1', '/books/b/new']);
  assert.equal(u.books.b.active, '/books/b/new');
  assert.equal(u.books.b.tabs[1].label, 'New');
  assert.deepEqual(urls(s), ['/books/b/t1', '/books/b/t2']);
  // navigating the active tab onto a url another tab already shows leaves one tab for it
  const m = updateActiveTab(s, 'b', { url: '/books/b/t1', label: 'T1' });
  assert.deepEqual(urls(m), ['/books/b/t1']);
  assert.equal(m.books.b.active, '/books/b/t1');
  // no active tab: open
  const none = updateActiveTab(frozen(emptyWorkspace()), 'b', tab(7));
  assert.deepEqual(urls(none), ['/books/b/t7']);
  assert.equal(none.books.b.active, '/books/b/t7');
  assert.equal(updateActiveTab(s, 'b', { url: '//evil', label: 'x' }), s);
});

test('pushRecent: newest first, dedupe by url, capped, validated', () => {
  const s0 = frozen(emptyWorkspace());
  const s1 = pushRecent(s0, { url: '/a', label: 'A', bookId: 'b' }, 1);
  const s2 = pushRecent(frozen(s1), { url: '/b', label: 'B', bookId: 'b' }, 2);
  const s3 = pushRecent(frozen(s2), { url: '/a', label: 'A2', bookId: 'b' }, 3);
  assert.deepEqual(s0.recent, []);
  assert.deepEqual(s3.recent, [{ url: '/a', label: 'A2', bookId: 'b', at: 3 }, { url: '/b', label: 'B', bookId: 'b', at: 2 }]);
  let s = emptyWorkspace();
  for (let i = 0; i < 70; i += 1) s = pushRecent(s, { url: `/r${i}`, label: 'r', bookId: 'b' }, i);
  assert.equal(s.recent.length, LIMITS.recent);
  assert.equal(s.recent[0].url, '/r69');
  assert.equal(s.recent.at(-1).url, '/r20');
  assert.equal(pushRecent(s0, { url: '//evil', label: 'A', bookId: 'b' }, 1), s0);
  assert.equal(pushRecent(s0, { url: '/a', label: 'A', bookId: '__proto__' }, 1), s0);
  assert.equal(pushRecent(s0, { url: '/a', label: 5, bookId: 'b' }, 1), s0);
  assert.equal(pushRecent(s0, { url: '/a', label: 'A', bookId: 'b' }, NaN), s0);
  assert.equal(pushRecent(s0, null, 1), s0);
});

test('setShell, setDensity, setExplorerShown', () => {
  const s0 = frozen(emptyWorkspace());
  assert.equal(setShell(s0, 'classic').shell, 'classic');
  assert.equal(setDensity(s0, 'advanced').density, 'advanced');
  assert.equal(setExplorerShown(s0, false).explorer.shown, false);
  assert.equal(s0.shell, 'studio');
  assert.equal(setShell(s0, 'x'), s0);
  assert.equal(setDensity(s0, 'x'), s0);
  assert.equal(setExplorerShown(s0, 'no'), s0);
});

test('books limit: a new book beyond the limit drops the first other key', () => {
  let s = emptyWorkspace();
  for (let i = 0; i < LIMITS.books; i += 1) s = rememberLocation(s, `k${i}`, 'write', '/x');
  assert.equal(Object.keys(s.books).length, LIMITS.books);
  const first = Object.keys(s.books)[0];
  const n = rememberLocation(frozen(s), 'newbook', 'write', '/x');
  assert.equal(Object.keys(n.books).length, LIMITS.books);
  assert.equal(Object.hasOwn(n.books, first), false);
  assert.equal(Object.hasOwn(n.books, 'newbook'), true);
  // updating an existing book drops nothing
  const e = rememberLocation(frozen(s), 'k5', 'plan', '/y');
  assert.equal(Object.keys(e.books).length, LIMITS.books);
  assert.equal(Object.hasOwn(e.books, first), true);
});

test('serialize and fitsSize', () => {
  const s = rememberLocation(emptyWorkspace(), 'b', 'write', '/x');
  assert.deepEqual(JSON.parse(serialize(s)), s);
  assert.equal(fitsSize(s), true);
  const big = { ...s, filler: 'x'.repeat(MAX_BYTES) };
  assert.equal(fitsSize(big), false);
  // counts UTF-8 bytes, not characters: 3-byte chars
  const wide = { filler: '€'.repeat(Math.ceil(MAX_BYTES / 3)) };
  assert.ok(serialize(wide).length < MAX_BYTES);
  assert.equal(fitsSize(wide), false);
});

test('panel widths: ranges, defaults, old documents, clamping and bad values', () => {
  assert.deepEqual({ ...PANEL_RANGES.explorer }, { min: 200, max: 480, step: 16, def: 280 });
  assert.deepEqual({ ...PANEL_RANGES.inspector }, { min: 260, max: 560, step: 16, def: 340 });
  // a document written before the widths existed normalises to the defaults, with no problem (so it is still saved over)
  const old = normalizeWorkspace({ v: 1, explorer: { shown: false }, books: {}, recent: [] });
  assert.deepEqual(old.problems, []);
  assert.deepEqual(old.value.explorer, { shown: false, width: 280 });
  assert.deepEqual(old.value.inspector, { shown: true, width: 340 });
  const clamped = normalizeWorkspace({ v: 1, explorer: { shown: true, width: 9999 }, inspector: { shown: false, width: 10 } }).value;
  assert.deepEqual(clamped.explorer, { shown: true, width: 480 });
  assert.deepEqual(clamped.inspector, { shown: false, width: 260 });
  for (const bad of ['wide', NaN, null, {}, [], undefined]) {
    assert.equal(normalizeWorkspace({ v: 1, explorer: { shown: true, width: bad } }).value.explorer.width, 280, String(bad));
    assert.equal(normalizeWorkspace({ v: 1, inspector: { shown: true, width: bad } }).value.inspector.width, 340, String(bad));
  }
  const broken = normalizeWorkspace({ v: 1, inspector: 'x' });
  assert.ok(broken.problems.includes('invalid inspector'));
  assert.deepEqual(broken.value.inspector, { shown: true, width: 340 });
});

test('setExplorerWidth, setInspectorShown, setInspectorWidth: pure, clamped, bad input is a no-op', () => {
  const s0 = frozen(emptyWorkspace());
  assert.equal(setExplorerWidth(s0, 320).explorer.width, 320);
  assert.equal(setExplorerWidth(s0, 320).explorer.shown, true);
  assert.equal(setExplorerWidth(s0, 5).explorer.width, 200);
  assert.equal(setExplorerWidth(s0, 5000).explorer.width, 480);
  assert.equal(setExplorerWidth(s0, 300.4).explorer.width, 300);
  assert.equal(setInspectorWidth(s0, 400).inspector.width, 400);
  assert.equal(setInspectorWidth(s0, 5).inspector.width, 260);
  assert.equal(setInspectorWidth(s0, 5000).inspector.width, 560);
  assert.equal(setInspectorShown(s0, false).inspector.shown, false);
  assert.equal(setInspectorShown(s0, false).inspector.width, 340);
  assert.equal(setExplorerWidth(s0, 'x'), s0);
  assert.equal(setExplorerWidth(s0, NaN), s0);
  assert.equal(setInspectorWidth(s0, Infinity), s0);
  assert.equal(setInspectorShown(s0, 'no'), s0);
  assert.equal(s0.explorer.width, 280);
});
