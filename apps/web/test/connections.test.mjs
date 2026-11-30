// v3 Phase 3: the ref summary cache (batching, expiry), the Connections panel from fixture links, the RefLink markup, the preview card, the selection.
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
    '/src/platform/use-refs.js',
    '/src/platform/connections-model.js',
    '/src/platform/ref-preview-model.js',
    '/src/platform/selection.js',
    '/src/platform/Connections.jsx',
    '/src/platform/RefPreview.jsx',
    '/src/platform/panels.js',
  ]) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const BOOK = 'book_01S5000000000000000000000A';
const id = (prefix, n) => `${prefix}_01S50000000000000000000${String(n).padStart(3, '0')}`;
const ref = (kind, n) => ({ kind, bookId: BOOK, id: id(kind === 'entry' ? 'entry' : kind === 'scene' ? 'scene' : 'note', n) });
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();
const nodes = (html) => [...walk(parse(html))];

describe('ref summary store', () => {
  const manual = () => {
    const queue = [];
    return { schedule: (f) => queue.push(f), run: async () => { while (queue.length) await queue.shift()(); } };
  };
  const answer = (bookId, texts) => texts.map((t) => ({ ref: t, state: 'ok', kind: t.split(':')[0], id: t.split(':')[1], title: `T ${t}`, summary: '' }));

  test('planBatches groups by book, drops repeats and cuts at 50', () => {
    const refs = Array.from({ length: 120 }, (_, i) => ref('scene', i));
    const plan = m.planBatches([...refs, refs[0], { ...refs[1], bookId: 'book_other' }]);
    assert.deepEqual(plan.map((p) => [p.bookId, p.refs.length]), [[BOOK, 50], [BOOK, 50], [BOOK, 20], ['book_other', 1]]);
    assert.deepEqual(m.chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  });

  test('everything asked in one tick goes out in batches of at most 50, and in-flight refs are not asked twice', async () => {
    const calls = [];
    const t = manual();
    const store = m.createRefStore({ fetchRefs: async (b, texts) => (calls.push(texts.length), answer(b, texts)), schedule: t.schedule });
    const refs = Array.from({ length: 70 }, (_, i) => ref('scene', i));
    store.request(refs.slice(0, 40));
    store.request(refs); // 40 repeated
    store.request([refs[3]]);
    assert.equal(store.inflightCount(), 70);
    await t.run();
    assert.deepEqual(calls.sort((a, b) => b - a), [50, 20]);
    assert.equal(store.get(refs[69]).value.title.startsWith('T scene:'), true);
    store.request(refs);
    assert.equal(store.pendingCount(), 0);
  });

  test('a summary is fresh for 60 seconds, then asked for again (the old one stays readable meanwhile)', async () => {
    let clock = 1000;
    const calls = [];
    const t = manual();
    const store = m.createRefStore({ fetchRefs: async (b, texts) => (calls.push(texts), answer(b, texts)), now: () => clock, schedule: t.schedule });
    const r = ref('entry', 1);
    store.request([r]);
    await t.run();
    assert.equal(store.get(r).fresh, true);
    clock += 59_999;
    store.request([r]);
    assert.equal(store.pendingCount(), 0);
    clock += 2;
    assert.equal(store.get(r).fresh, false);
    assert.equal(store.get(r).value.state, 'ok');
    store.request([r]);
    await t.run();
    assert.equal(calls.length, 2);
    assert.equal(m.REFS_TTL_MS, 60_000);
  });

  test('a 403/404 (null) and a network failure both read as missing', async () => {
    const t = manual();
    const gone = m.createRefStore({ fetchRefs: async () => null, schedule: t.schedule });
    const r = ref('scene', 1);
    gone.request([r]);
    await t.run();
    assert.equal(gone.get(r).value.state, 'missing');
    const failing = m.createRefStore({ fetchRefs: async () => { throw new Error('offline'); }, schedule: t.schedule });
    failing.request([r]);
    await t.run();
    assert.equal(failing.get(r).value.state, 'missing');
  });

  test('the default fetch treats 403 and 404 as missing and builds the ids query', async () => {
    const real = globalThis.fetch;
    const urls = [];
    try {
      globalThis.fetch = async (u) => (urls.push(u), { status: 403, ok: false });
      assert.equal(await m.fetchRefs(BOOK, ['scene:a', 'note:b']), null);
      assert.equal(urls[0], `/api/books/${BOOK}/refs?ids=scene:a,note:b`);
      globalThis.fetch = async () => ({ status: 404, ok: false });
      assert.equal(await m.fetchRefs(BOOK, ['scene:a']), null);
      globalThis.fetch = async () => ({ status: 200, ok: true, json: async () => ({ refs: [{ kind: 'scene' }] }) });
      assert.equal((await m.fetchRefs(BOOK, ['scene:a'])).length, 1);
    } finally {
      globalThis.fetch = real;
    }
  });
});

describe('link rows', () => {
  const E1 = id('entry', 1);
  const row = (extra) => ({ src_id: id('scene', 9), src_path: 'x', src_kind: 'scene', src_title: 'Opening', location: '', raw: '[[Marta]]', target_id: E1, target_kind: 'entry', target_title: 'Marta', resolution: 'ok', ...extra });

  test('outlinks: ok, broken, archived, cross_book, and a kind with no ref', () => {
    const rows = m.linkRows(
      [
        row({}),
        row({ raw: '[[Marta]] again' }), // same target: one row
        row({ target_id: null, raw: '[[Nobody]]', resolution: 'broken', target_kind: null, target_title: null }),
        row({ target_id: id('entry', 2), target_title: 'Old', resolution: 'archived' }),
        row({ target_id: 'entry_elsewhere', target_title: 'Far', resolution: 'cross_book' }),
        row({ target_id: id('note', 3), target_kind: 'beat', target_title: 'A beat' }),
      ],
      'out',
      BOOK,
    );
    assert.deepEqual(rows.map((r) => r.kind), ['link', 'broken', 'archived', 'text', 'text']);
    assert.equal(rows[0].ref.id, E1);
    assert.equal(rows[1].title, '[[Nobody]]');
    assert.equal(rows[1].note, 'broken link');
    assert.equal(rows[1].sourceRef.kind, 'scene'); // the author is sent to the source, never to a guessed target
    assert.equal(rows[2].ref, null);
    assert.equal(rows[3].note, 'another book');
  });

  test('backlinks list the sources, one per source', () => {
    const rows = m.linkRows([row({}), row({ raw: 'again' }), row({ src_id: id('scene', 8), src_title: 'Second' })], 'back', BOOK);
    assert.deepEqual(rows.map((r) => r.title), ['Opening', 'Second']);
    assert.equal(rows[0].ref.kind, 'scene');
  });

  test('capRows keeps 20 until expanded', () => {
    const items = Array.from({ length: 25 }, (_, i) => i);
    assert.equal(m.capRows(items, false).length, 20);
    assert.equal(m.capRows(items, true).length, 25);
    assert.equal(m.capRows(items.slice(0, 20), false).length, 20);
  });

  test('a slug selection is resolved to the real id before backlinks are asked for', () => {
    assert.equal(m.linkTargetId({ kind: 'entry', id: 'marta-voss' }, 'loading'), null);
    assert.equal(m.linkTargetId({ kind: 'entry', id: 'marta-voss' }, { state: 'ok', id: E1 }), E1);
    assert.equal(m.linkTargetId({ kind: 'entry', id: 'marta-voss' }, { state: 'missing', id: 'marta-voss' }), null);
    assert.equal(m.linkTargetId({ kind: 'entry', id: E1 }, undefined), E1);
  });

  test('loadLinks: 503 is not_ready, 403 and 404 are empty, a failure is an error', async () => {
    const f = (status, body) => async () => ({ status, ok: status >= 200 && status < 300, json: async () => body });
    assert.deepEqual(await m.loadLinks(BOOK, 'outlinks', E1, f(503, { error: 'index_not_ready' })), { status: 'not_ready', rows: [] });
    assert.deepEqual(await m.loadLinks(BOOK, 'backlinks', E1, f(403, {})), { status: 'ready', rows: [] });
    assert.deepEqual(await m.loadLinks(BOOK, 'backlinks', E1, f(404, {})), { status: 'ready', rows: [] });
    assert.equal((await m.loadLinks(BOOK, 'backlinks', E1, f(500, {}))).status, 'error');
    assert.equal((await m.loadLinks(BOOK, 'backlinks', E1, async () => { throw new Error('x'); })).status, 'error');
    assert.equal((await m.loadLinks(BOOK, 'outlinks', E1, f(200, [{ a: 1 }]))).rows.length, 1);
  });
});

describe('Connections panel', () => {
  const E1 = id('entry', 1);
  const mk = (extra) => ({ src_id: id('scene', 9), src_path: 'x', src_kind: 'scene', src_title: 'Opening', location: '', raw: '[[Marta]]', target_id: E1, target_kind: 'entry', target_title: 'Marta', resolution: 'ok', ...extra });
  const none = () => {};
  const view = (links, pinned = new Set()) => renderToStaticMarkup(h(m.ConnectionsView, { bookId: BOOK, links, pinned, onPin: none, onUnpin: none, onRetry: none }));

  test('both lists, previews wired, pin buttons named, broken rows point at the source', () => {
    const html = view({
      out: {
        status: 'ready',
        rows: [
          mk({}),
          mk({ target_id: null, raw: '[[Nobody]]', resolution: 'broken', target_kind: null, target_title: null }),
          mk({ target_id: id('entry', 2), target_title: 'Old', resolution: 'archived' }),
          mk({ target_id: 'entry_elsewhere', target_title: 'Far', resolution: 'cross_book' }),
        ],
      },
      back: { status: 'ready', rows: [mk({})] },
    });
    const t = text({ tag: 'x', children: parse(html).children });
    assert.match(t, /Links to/);
    assert.match(t, /Linked from/);
    assert.match(t, /\[\[Nobody\]\] broken link/);
    assert.match(t, /Old archived/);
    assert.match(t, /Far another book/);
    const all = nodes(html);
    const labels = all.filter((n) => n.tag === 'button').map((n) => n.attrs['aria-label']);
    assert.ok(labels.includes('Pin Marta'));
    assert.ok(labels.includes('Pin Opening'));
    // the broken row links to its source (the scene), the archived row has no link at all
    const hrefs = all.filter((n) => n.tag === 'a').map((n) => n.attrs.href);
    assert.ok(hrefs.some((x) => x.includes(`scene=${id('scene', 9)}`)));
    assert.ok(!all.some((n) => n.tag === 'a' && /Old/.test(text(n))));
    assert.ok(all.some((n) => n.attrs['aria-describedby'] !== undefined && n.tag === 'a'));
  });

  test('a pinned row offers Unpin', () => {
    const html = view({ out: { status: 'ready', rows: [mk({})] }, back: { status: 'ready', rows: [] } }, new Set([`entry:${E1}`]));
    assert.ok(nodes(html).some((n) => n.tag === 'button' && n.attrs['aria-label'] === 'Unpin Marta'));
  });

  test('index not ready: a status line and a retry button', () => {
    const html = view({ out: { status: 'not_ready', rows: [] }, back: { status: 'ready', rows: [] } });
    const status = nodes(html).find((n) => n.attrs.role === 'status');
    assert.equal(text(status), 'Connections are being indexed…');
    assert.ok(nodes(html).some((n) => n.tag === 'button' && /Try again/.test(text(n))));
  });

  test('shows 20 rows and "Show all (N)" for more', () => {
    const rows = Array.from({ length: 25 }, (_, i) => mk({ target_id: id('entry', 100 + i), target_title: `Entry ${i}` }));
    const html = view({ out: { status: 'ready', rows }, back: { status: 'ready', rows: [] } });
    assert.equal(nodes(html).filter((n) => n.tag === 'li').length, 20);
    assert.match(html, /Show all \(25\)/);
  });

  test('registered as the first explorer contribution, only with a selection', () => {
    const on = m.panelRegistry.contributionsFor('explorer', ref('scene', 1), { bookId: BOOK });
    assert.equal(on[0].id, 'core.connections');
    assert.equal(on[0].title, 'Connections');
    assert.deepEqual(m.panelRegistry.contributionsFor('explorer', null, { bookId: BOOK }).map((c) => c.id), []);
  });
});

describe('RefLink and the preview card', () => {
  const target = ref('entry', 1);

  test('a real link with aria-describedby naming a hidden tooltip, no focus stealing', () => {
    const html = renderToStaticMarkup(h(m.RefLink, { target, label: 'Marta' }));
    const all = nodes(html);
    const a = all.find((n) => n.tag === 'a');
    assert.match(a.attrs.href, /entry=/);
    const tip = all.find((n) => n.attrs.role === 'tooltip');
    assert.equal(a.attrs['aria-describedby'], tip.attrs.id);
    assert.ok('hidden' in tip.attrs);
    assert.equal(tip.attrs.tabindex, undefined);
    assert.deepEqual(audit(`<main id="main">${html}</main>`, { landmarks: ['main'] }), []);
  });

  test('a missing target and a kind with no page are plain text', () => {
    assert.equal(nodes(renderToStaticMarkup(h(m.RefLink, { target, label: 'Gone', missing: true }))).some((n) => n.tag === 'a'), false);
  });

  test('a title with markup renders as text, never as HTML', () => {
    const evil = '<img src=x onerror=alert(1)>';
    const html = renderToStaticMarkup(h(m.RefLink, { target, label: evil }));
    assert.ok(!html.includes('<img'));
    assert.ok(html.includes('&lt;img'));
    const card = renderToStaticMarkup(h(m.RefCardBody, { target, summary: { state: 'ok', kind: 'entry', title: evil, summary: `${evil} body`, facts: { type: '<b>x</b>', status: 'draft' } } }));
    assert.ok(!card.includes('<img') && !card.includes('<b>'));
    assert.match(card, /&lt;img/);
  });

  test('card content: title, kind, facts as a definition list, summary; missing and archived in plain words', () => {
    const ok = renderToStaticMarkup(h(m.RefCardBody, { target, summary: { state: 'ok', kind: 'entry', title: 'Marta Voss', summary: 'A sharp-eyed orchardist.', facts: { type: 'character', status: 'active', ignored: { a: 1 } } } }));
    assert.match(ok, /Codex entry/);
    assert.match(ok, /Marta Voss/);
    assert.match(ok, /<dl[^>]*>.*<dt>Type<\/dt><dd>character<\/dd>.*<dt>Status<\/dt><dd>active<\/dd>/s);
    assert.match(ok, /A sharp-eyed orchardist\./);
    const gone = renderToStaticMarkup(h(m.RefCardBody, { target, summary: { state: 'missing', kind: 'entry', title: null, summary: '' } }));
    assert.match(gone, /missing, or you do not have access/);
    const old = renderToStaticMarkup(h(m.RefCardBody, { target, summary: { state: 'archived', kind: 'entry', title: 'Old', summary: '' } }));
    assert.match(old, /archived/);
    assert.match(renderToStaticMarkup(h(m.RefCardBody, { target, summary: 'loading' })), /Loading/);
  });

  test('previewFacts per kind and the card placement stays in the viewport and off the trigger', () => {
    assert.deepEqual(m.previewFacts({ kind: 'scene', facts: { status: 'draft', pov: 'Marta', act: 2, chapter: 3 } }), [['Status', 'draft'], ['POV', 'Marta'], ['Act', '2'], ['Chapter', '3']]);
    assert.deepEqual(m.previewFacts({ kind: 'suggestion', facts: { status: 'open', target: 'scene_x', target_title: 'Opening', source: 'mcp' } }), [['Status', 'open'], ['About', 'Opening'], ['From', 'mcp']]);
    assert.deepEqual(m.previewFacts({ kind: 'canvas', facts: { nodes: 4, edges: 2 } }), [['Cards', '4'], ['Connections', '2']]);
    assert.deepEqual(m.previewFacts({ kind: 'bogus', facts: { a: 1 } }), []);
    const vp = { width: 1000, height: 700 };
    const card = { width: 320, height: 200 };
    const below = m.placeCard({ top: 100, bottom: 130, left: 20, right: 200 }, card, vp);
    assert.ok(below.top >= 130);
    const above = m.placeCard({ top: 600, bottom: 630, left: 900, right: 990 }, card, vp);
    assert.ok(above.top + card.height <= 600);
    assert.ok(above.left + card.width <= vp.width);
    assert.ok(m.placeCard({ top: 5, bottom: 20, left: -50, right: 0 }, card, vp).left >= 0);
  });
});

describe('selection', () => {
  const route = { name: 'tab', bookId: BOOK, tab: 'codex' };

  test('read from the address; a mode route is read as its view; nothing is selected without an id', () => {
    const E = id('entry', 1);
    assert.deepEqual(m.selectionForLocation(route, 'codex', `?entry=${E}`), { kind: 'entry', bookId: BOOK, id: E });
    assert.equal(m.selectionForLocation(route, 'codex', ''), null);
    const mode = { name: 'mode', bookId: BOOK, mode: 'world' };
    assert.equal(m.selectionForLocation(mode, 'codex', `?entry=${E}`)?.kind, 'entry');
    assert.equal(m.selectionForLocation(mode, null, `?entry=${E}`), null);
    assert.equal(m.selectionForLocation(null, null, ''), null);
  });

  test('a slug selection is kept as the slug (the panel resolves it)', () => {
    assert.equal(m.selectionForLocation(route, 'codex', '?entry=marta-voss').id, 'marta-voss');
  });
});

describe('progress line', () => {
  test('words today, with the goal when there is one; nothing for an unreadable answer', () => {
    assert.equal(m.progressLine({ goal: 500, today: { net: 412 } }), 'Today: 412 words · goal 500');
    assert.equal(m.progressLine({ goal: null, today: { net: 1 } }), 'Today: 1 word');
    assert.equal(m.progressLine(null), null);
    assert.equal(m.progressLine({ today: {} }), null);
  });
});
