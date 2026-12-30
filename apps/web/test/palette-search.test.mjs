// Palette object search: rows for hits, ordering with command rows, the stale-safe reducer and debounce, and the rendered markup.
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
    ...(await load('/src/platform/use-object-search.js')),
    ...(await load('/src/platform/palette-model.js')),
    ...(await load('/src/platform/CommandPalette.jsx')),
    ...(await load('/src/platform/command-registry.js')),
  };
});
after(async () => {
  await vite?.close();
});

const B = 'book_1';
const hit = (kind, id, over = {}) => ({ book_id: B, id, kind, title: `T ${id}`, path: `${kind}s/${id}.md`, snippet: 'some body text', ...over });
const ALL = [hit('scene', 'scene_01ARZ3NDEKTSV4RRFFQ69G5FAV'), hit('entry', 'entry_01ARZ3NDEKTSV4RRFFQ69G5FB3'), hit('thread', 'thread_01ARZ3NDEKTSV4RRFFQ69G5FB4'), hit('event', 'event_01ARZ3NDEKTSV4RRFFQ69G5FB5'), hit('doc', 'note_01ARZ3NDEKTSV4RRFFQ69G5FB1'), hit('research', 'note_01ARZ3NDEKTSV4RRFFQ69G5FB2')];
const tick = () => new Promise((r) => setImmediate(r));

describe('objectRows', () => {
  test('library results can open different books and skip duplicate and archived matches', () => {
    const rows = m.libraryRows([ALL[0], ALL[0], { ...ALL[1], book_id: 'book_2' }, { ...ALL[3], path: 'archive/event.md' }]);
    assert.equal(rows.length, 2);
    assert.ok(rows.every((r) => r.group === 'Library results'));
    assert.match(rows[1].href, /^\/books\/book_2/);
    assert.notEqual(rows[0].optionId, rows[1].optionId);
  });
  test('maps every kind to a row with an href and a kind label', () => {
    const rows = m.objectRows(ALL, B);
    assert.equal(rows.length, 6);
    assert.ok(rows.every((r) => r.group === 'In this book' && r.enabled && r.href.startsWith(`/books/${B}`)));
    assert.deepEqual(rows.map((r) => r.detail.split(' · ')[0]), ['Scene', 'Codex entry', 'Thread', 'Event', 'Note', 'Note']);
    assert.match(rows[0].href, /scene_01ARZ3NDEKTSV4RRFFQ69G5FAV/);
    assert.match(rows[1].href, /entry=entry_01ARZ3NDEKTSV4RRFFQ69G5FB3/);
    assert.match(rows[2].href, /thread=thread_01ARZ3NDEKTSV4RRFFQ69G5FB4/);
    assert.match(rows[3].href, /event=event_01ARZ3NDEKTSV4RRFFQ69G5FB5/);
    assert.match(rows[4].href, /note=note_01ARZ3NDEKTSV4RRFFQ69G5FB1/);
  });

  test('skips archived, other-book, unmappable and bad-id hits; falls back to Untitled', () => {
    const rows = m.objectRows(
      [hit('scene', 'scene_01ARZ3NDEKTSV4RRFFQ69G5FAV', { path: 'archive/scenes/scene_01ARZ3NDEKTSV4RRFFQ69G5FAV.md' }), hit('scene', 'scene_01ARZ3NDEKTSV4RRFFQ69G5FAW', { book_id: 'other' }), hit('task', 'task_1'), hit('scene', '../bad'), hit('scene', 'scene_01ARZ3NDEKTSV4RRFFQ69G5FAX', { title: '  ' }), null],
      B,
    );
    assert.equal(rows.length, 1);
    assert.equal(rows[0].label, 'Untitled');
    assert.deepEqual(m.objectRows(undefined, B), []);
  });

  test('option ids are stable, unique and distinct from command ids', () => {
    const rows = m.objectRows([...ALL, hit('scene', 'scene_01ARZ3NDEKTSV4RRFFQ69G5FAV')], B);
    assert.equal(new Set(rows.map((r) => r.optionId)).size, rows.length);
    assert.ok(rows.every((r) => /^cmdk-obj-[a-z]+-[A-Za-z0-9_-]+$/.test(r.optionId)));
    assert.equal(rows[0].optionId, 'cmdk-obj-scene-scene_01ARZ3NDEKTSV4RRFFQ69G5FAV');
  });

  test('cleanSnippet strips markers and whitespace and caps at 120', () => {
    assert.equal(m.cleanSnippet('a <mark>hit</mark>\n  here'), 'a hit here');
    assert.equal(m.cleanSnippet(undefined), '');
    const long = m.cleanSnippet('word '.repeat(60));
    assert.ok(long.length <= 120 && long.endsWith('…'));
    assert.equal(m.objectRows([hit('scene', 'scene_01ARZ3NDEKTSV4RRFFQ69G5FAV', { snippet: '' })], B)[0].detail, 'Scene');
  });
});

describe('ordering', () => {
  const registry = () => {
    const r = m.createCommandRegistry();
    r.register({ id: 'test.go', label: 'Go to the harbour', group: 'Navigate', run() {} });
    return r;
  };
  const objs = () => m.objectRows(ALL, B);

  test('after command groups when commands match, first when none do', () => {
    const withCmd = m.paletteRows(registry(), 'harbour', {}, objs());
    assert.equal(withCmd[0].id, 'test.go');
    assert.equal(withCmd.length, 1 + objs().length);
    assert.equal(withCmd[1].group, 'In this book');
    const none = m.paletteRows(registry(), 'zzzqq', {}, objs());
    assert.deepEqual(none.map((r) => r.optionId), objs().map((r) => r.optionId));
    assert.equal(new Set(withCmd.map((r) => r.optionId)).size, withCmd.length);
  });

  test('moveActive crosses both kinds of rows', () => {
    const rows = m.paletteRows(registry(), 'harbour', {}, objs());
    assert.equal(m.moveActive(rows, 0, 'ArrowDown'), 1);
    assert.equal(m.moveActive(rows, 0, 'ArrowUp'), rows.length - 1);
  });
});

describe('search state', () => {
  test('searchUrl needs a book and two characters', () => {
    assert.equal(m.searchUrl(null, 'ab'), null);
    assert.equal(m.searchUrl(B, ' a '), null);
    assert.match(m.searchUrl(B, ' ab c '), /^\/api\/search\?book=book_1&q=ab%20c&limit=8&kinds=scene,entry,thread,event,doc,research$/);
  });

  test('reducer ignores stale results and failures', () => {
    let s = m.searchReducer(m.initialSearchState, { type: 'start', key: 'a' });
    s = m.searchReducer(s, { type: 'start', key: 'b' });
    assert.equal(m.searchReducer(s, { type: 'done', key: 'a', hits: [1] }), s);
    assert.equal(m.searchReducer(s, { type: 'fail', key: 'a' }), s);
    const done = m.searchReducer(s, { type: 'done', key: 'b', hits: [1] });
    assert.deepEqual([done.hits, done.settled, done.error], [[1], true, false]);
    assert.equal(m.searchReducer(s, { type: 'fail', key: 'b' }).error, true);
  });

  test('scheduleSearch debounces via injected timers; cancel stops the fetch and drops late responses', async () => {
    const timers = [];
    const cleared = [];
    const setTimer = (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length - 1;
    };
    const clearTimer = (id) => cleared.push(id);
    const events = [];
    let fetches = 0;
    const fetchHits = async () => {
      fetches += 1;
      return [1];
    };
    const cancel1 = m.scheduleSearch({ url: 'u1', fetchHits, dispatch: (a) => events.push(a), setTimer, clearTimer });
    assert.equal(timers[0].ms, 150);
    cancel1();
    assert.deepEqual(cleared, [0]);
    const cancel2 = m.scheduleSearch({ url: 'u2', fetchHits, dispatch: (a) => events.push(a), setTimer, clearTimer });
    timers[1].fn();
    await tick();
    assert.equal(fetches, 1);
    assert.deepEqual(events, [{ type: 'done', key: 'u2', hits: [1] }]);
    cancel2();
    let resolve;
    const late = [];
    const cancel3 = m.scheduleSearch({ url: 'u3', fetchHits: () => new Promise((r) => (resolve = r)), dispatch: (a) => late.push(a), setTimer, clearTimer });
    timers[2].fn();
    cancel3();
    resolve([2]);
    await tick();
    assert.deepEqual(late, []);
  });

  test('statusText', () => {
    assert.equal(m.statusText(false, false, 0), '');
    assert.equal(m.statusText(true, true, 0), 'Searching…');
    assert.equal(m.statusText(true, false, 1), '1 result');
    assert.equal(m.statusText(true, false, 3), '3 results');
  });
});

describe('palette markup with a book', () => {
  test('has a polite status region, and the open palette passes the audit', () => {
    const r = m.createCommandRegistry();
    r.register({ id: 'test.go', label: 'Go somewhere', group: 'Navigate', run() {} });
    const html = renderToStaticMarkup(h(m.CommandPalette, { open: true, onClose() {}, registry: r, ctx: {}, bookId: B }));
    assert.deepEqual(audit(html), []);
    assert.ok([...walk(parse(html))].some((n) => n.attrs && n.attrs.role === 'status' && n.attrs['aria-live'] === 'polite'));
  });

  test('an object row markup (command + object rows) passes the audit', () => {
    const r = m.createCommandRegistry();
    r.register({ id: 'test.go', label: 'Go somewhere', group: 'Navigate', run() {} });
    const rows = m.paletteRows(r, '', {}, m.objectRows(ALL, B));
    assert.equal(new Set(rows.map((x) => x.optionId)).size, rows.length);
    const html = renderToStaticMarkup(
      h(
        'div',
        { role: 'listbox', 'aria-label': 'Commands' },
        m.groupRows(rows).map((g) =>
          h(
            'div',
            { key: g.group, role: 'group', 'aria-label': g.group },
            g.rows.map((row) => h('button', { key: row.optionId, id: row.optionId, role: 'option', 'aria-selected': false, type: 'button' }, h('span', null, row.label), row.detail && h('span', { className: 'cmdk-detail' }, row.detail))),
          ),
        ),
      ),
    );
    assert.deepEqual(audit(html), []);
  });
});

describe('review fixes', () => {
  test('snippets read wiki-links as their label and drop links cut off at either end', () => {
    assert.equal(m.cleanSnippet('Runs the ferry between [[port-aldine]] and'), 'Runs the ferry between port-aldine and');
    assert.equal(m.cleanSnippet('met [[maren-hollis|Maren]] at the'), 'met Maren at the');
    assert.equal(m.cleanSnippet('cut [[tobin-re'), 'cut');
    assert.equal(m.cleanSnippet('reyes|Tobin]] then left'), 'then left');
  });
  test('Ctrl+K does not open the palette on top of another modal dialog', () => {
    assert.equal(m.anotherModalOpen({ querySelector: (sel) => (sel === '[role="dialog"][aria-modal="true"]' ? {} : null) }), true);
    assert.equal(m.anotherModalOpen({ querySelector: () => null }), false);
    assert.equal(m.anotherModalOpen(undefined), false);
  });
});
