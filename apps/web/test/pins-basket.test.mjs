// v3 Phase 3: pins and the context basket (workspace document), their commands, the copy-as-list text and the explorer sections.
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
  for (const p of ['/src/platform/workspace-state.js', '/src/platform/core-commands.js', '/src/platform/connections-model.js', '/src/platform/Explorer.jsx', '/src/platform/Collections.jsx', '/src/platform/command-registry.js']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const B = 'book_01S5000000000000000000000A';
const sceneRef = (n) => ({ kind: 'scene', bookId: B, id: `scene_01S50000000000000000000${String(n).padStart(3, '0')}` });
const txt = (r) => `${r.kind}:${r.id}`;
const deepFreeze = (o) => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    Object.values(o).forEach(deepFreeze);
  }
  return o;
};
const ws = () => m.emptyWorkspace();

describe('pins', () => {
  test('pinRef adds, dedupes by ref, never mutates', () => {
    const s0 = deepFreeze(ws());
    const s1 = m.pinRef(s0, B, sceneRef(1), 'Opening');
    assert.deepEqual(s1.books[B].pins, [{ ref: txt(sceneRef(1)), label: 'Opening' }]);
    assert.deepEqual(s0.books, {});
    assert.equal(m.pinRef(deepFreeze(s1), B, sceneRef(1), 'Again'), s1);
    const s2 = m.pinRef(s1, B, sceneRef(2), 'Second');
    assert.deepEqual(m.pinsOf(s2, B).map((p) => p.label), ['Opening', 'Second']);
  });

  test('unpinRef removes one; an unknown pin changes nothing', () => {
    const s1 = m.pinRef(m.pinRef(ws(), B, sceneRef(1), 'A'), B, sceneRef(2), 'B');
    const s2 = m.unpinRef(deepFreeze(s1), B, sceneRef(1));
    assert.deepEqual(m.pinsOf(s2, B).map((p) => p.label), ['B']);
    assert.equal(m.unpinRef(s2, B, sceneRef(1)), s2);
  });

  test('limits: 20 pins, labels cut to 120, invalid refs and other books ignored', () => {
    let s = ws();
    for (let i = 0; i < 25; i += 1) s = m.pinRef(s, B, sceneRef(i), `P${i}`);
    assert.equal(m.pinsOf(s, B).length, 20);
    const long = m.pinRef(ws(), B, sceneRef(1), 'x'.repeat(300));
    assert.equal(long.books[B].pins[0].label.length, 120);
    const s0 = ws();
    assert.equal(m.pinRef(s0, B, { kind: 'scene', id: 'nope' }, 'x'), s0);
    assert.equal(m.pinRef(s0, B, { ...sceneRef(1), bookId: 'other' }, 'x'), s0);
    assert.equal(m.pinRef(s0, 'bad key!', sceneRef(1), 'x'), s0);
    assert.equal(m.pinRef(s0, B, sceneRef(1), 42), s0);
  });
});

describe('basket', () => {
  test('addToBasket, removeFromBasket, clearBasket are pure and dedupe', () => {
    const s0 = deepFreeze(ws());
    const s1 = m.addToBasket(s0, B, sceneRef(1), 'One');
    assert.equal(m.addToBasket(deepFreeze(s1), B, sceneRef(1), 'One'), s1);
    const s2 = m.addToBasket(s1, B, sceneRef(2), 'Two');
    assert.equal(m.basketOf(s2, B).length, 2);
    const s3 = m.removeFromBasket(deepFreeze(s2), B, sceneRef(1));
    assert.deepEqual(m.basketOf(s3, B).map((x) => x.label), ['Two']);
    const s4 = m.clearBasket(deepFreeze(s3), B);
    assert.deepEqual(m.basketOf(s4, B), []);
    assert.equal(m.clearBasket(s4, B), s4);
    assert.equal(m.clearBasket(s0, B), s0);
  });

  test('at most 50 items', () => {
    let s = ws();
    for (let i = 0; i < 60; i += 1) s = m.addToBasket(s, B, sceneRef(i), `I${i}`);
    assert.equal(m.basketOf(s, B).length, 50);
  });
});

describe('normalize', () => {
  const doc = (book) => ({ v: 1, books: { [B]: book } });

  test('keeps valid pins and basket, drops invalid, duplicate and over-limit entries', () => {
    const good = { ref: txt(sceneRef(1)), label: 'Ok' };
    const { value, problems } = m.normalizeWorkspace(
      doc({
        pins: [good, good, { ref: 'scene:nope', label: 'bad' }, { ref: 'zzz:x', label: 'bad' }, { ref: txt(sceneRef(2)) }, 'str', { ref: txt(sceneRef(3)), label: 'y'.repeat(200) }],
        basket: Array.from({ length: 60 }, (_, i) => ({ ref: txt(sceneRef(i)), label: `I${i}` })),
      }),
    );
    assert.equal(value.books[B].pins.length, 2);
    assert.equal(value.books[B].pins[1].label.length, 120);
    assert.equal(value.books[B].basket.length, 50);
    assert.ok(problems.length >= 4);
  });

  test('a pin whose ref text is a url-encoded id parses back; a non-array is dropped with a problem', () => {
    const { value, problems } = m.normalizeWorkspace(doc({ pins: 'x', basket: [{ ref: 'entry:marta-voss', label: 'Marta' }] }));
    assert.equal(value.books[B].pins, undefined);
    assert.deepEqual(value.books[B].basket, [{ ref: 'entry:marta-voss', label: 'Marta' }]);
    assert.ok(problems.some((p) => /pins is not an array/.test(p)));
  });

  test('round trip is stable', () => {
    const s = m.addToBasket(m.pinRef(ws(), B, sceneRef(1), 'One'), B, sceneRef(2), 'Two');
    assert.deepEqual(m.normalizeWorkspace(JSON.parse(m.serialize(s))), { value: s, problems: [] });
  });
});

describe('commands', () => {
  const env = (extra = {}) => {
    const calls = [];
    const state = { workspace: ws(), ...extra };
    return { calls, e: { navigate: () => {}, bookId: B, moduleOn: () => true, focus: { active: false, toggle: () => {} }, update: (fn) => calls.push(fn), showCheatSheet: () => {}, currentUrl: '/', selection: null, ...state } };
  };
  const reg = (e) => {
    const r = m.createCommandRegistry();
    for (const c of m.coreCommands(e)) r.register(c);
    return r;
  };
  const find = (e, id) => reg(e).list(e).find((x) => x.cmd.id === id);

  test('with no selection the item commands are disabled with a reason; the basket ones need items', () => {
    const { e } = env();
    for (const id of ['core.ref.pin', 'core.ref.unpin', 'core.basket.add']) {
      const x = find(e, id);
      assert.equal(x.enabled, false, id);
      assert.equal(x.reason, 'Select an item first');
    }
    for (const id of ['core.basket.copy', 'core.basket.clear']) {
      const x = find(e, id);
      assert.equal(x.enabled, false, id);
      assert.equal(x.reason, 'The basket is empty');
    }
  });

  test('with a selection, pin and basket-add are enabled and update the workspace; unpin needs a pin', () => {
    const sel = sceneRef(1);
    const { e, calls } = env({ selection: sel, refTitle: () => 'Opening' });
    assert.equal(find(e, 'core.ref.pin').enabled, true);
    assert.equal(find(e, 'core.ref.unpin').enabled, false);
    assert.equal(find(e, 'core.basket.add').enabled, true);
    find(e, 'core.ref.pin').cmd.run(e);
    find(e, 'core.basket.add').cmd.run(e);
    assert.equal(calls.length, 2);
    const next = calls.reduce((s, fn) => fn(s), ws());
    assert.deepEqual(m.pinsOf(next, B), [{ ref: txt(sel), label: 'Opening' }]);
    assert.deepEqual(m.basketOf(next, B), [{ ref: txt(sel), label: 'Opening' }]);
    const e2 = { ...e, workspace: next };
    assert.equal(find(e2, 'core.ref.pin').reason, 'Already pinned');
    assert.equal(find(e2, 'core.ref.unpin').enabled, true);
    assert.equal(find(e2, 'core.basket.add').enabled, false);
    assert.equal(find(e2, 'core.basket.copy').enabled, true);
    assert.equal(find(e2, 'core.basket.clear').enabled, true);
  });

  test('a selection from another book is not offered', () => {
    const { e } = env({ selection: { ...sceneRef(1), bookId: 'other' } });
    assert.equal(find(e, 'core.ref.pin').enabled, false);
  });

  test('clear empties the basket', () => {
    const base = m.addToBasket(ws(), B, sceneRef(1), 'One');
    const { e, calls } = env({ workspace: base });
    find(e, 'core.basket.clear').cmd.run(e);
    assert.deepEqual(m.basketOf(calls[0](base), B), []);
  });
});

describe('copy as list', () => {
  const items = [
    { ref: txt(sceneRef(1)), label: 'Stored one' },
    { ref: 'entry:marta-voss', label: 'Marta [the] \\ one' },
    { ref: 'note:nope', label: 'invalid' },
  ];

  test('one Markdown line per item with an absolute app URL; titles from the cache win over labels; brackets are escaped', () => {
    const titles = new Map([[items[0].ref, 'Live title']]);
    const md = m.basketMarkdown(items, B, 'https://sf.example/', titles);
    const lines = md.split('\n');
    assert.equal(lines.length, 2);
    assert.match(lines[0], /^- \[Live title\]\(<https:\/\/sf\.example\/books\/[^>]+scene=scene_/);
    assert.match(lines[1], /^- \[Marta \\\[the\\\] \\\\ one\]\(<https:\/\/sf\.example\/books\//);
    assert.match(lines[0], />\)$/);
  });

  test('copyText reports success with the count, and failure in words', async () => {
    const written = [];
    const ok = await m.copyText('x', 3, { clipboard: { writeText: async (t) => written.push(t) } });
    assert.deepEqual(ok, { ok: true, message: 'Copied 3 items' });
    assert.equal((await m.copyText('x', 1, { clipboard: { writeText: async () => {} } })).message, 'Copied 1 item');
    const denied = await m.copyText('x', 2, { clipboard: { writeText: async () => { throw new Error('Permission denied'); } } });
    assert.equal(denied.ok, false);
    assert.match(denied.message, /Could not copy: Permission denied/);
    assert.equal((await m.copyText('x', 2, undefined)).ok, false);
  });
});

describe('explorer sections', () => {
  const render = (workspace, extra = {}) =>
    renderToStaticMarkup(
      h(m.Explorer, { bookId: B, title: 'The Salt Orchard', modeId: null, activeKey: null, workspace, moduleOn: () => true, ...extra }),
    );
  const seeded = () => {
    let s = ws();
    s = m.pinRef(s, B, sceneRef(1), 'Opening');
    s = m.pinRef(s, B, sceneRef(2), 'Harvest');
    s = m.addToBasket(s, B, sceneRef(3), 'Frost');
    return s;
  };
  const nodes = (html) => [...walk(parse(html))];

  test('Pinned lists RefLinks with named unpin buttons; Basket (N) is a collapsed disclosure', () => {
    const html = render(seeded());
    const all = nodes(html);
    assert.match(html, /Pinned/);
    const labels = all.filter((n) => n.tag === 'button').map((n) => n.attrs['aria-label']);
    assert.ok(labels.includes('Unpin Opening'));
    assert.ok(labels.includes('Unpin Harvest'));
    const disclosure = all.find((n) => n.tag === 'button' && /Basket \(1\)/.test(n.children.map((c) => c.text ?? '').join('')));
    assert.ok(disclosure);
    assert.equal(disclosure.attrs['aria-expanded'], 'false');
    assert.ok(!/Copy as list/.test(html)); // collapsed: its contents are not drawn
    assert.ok(all.some((n) => n.attrs.id === disclosure.attrs['aria-controls'] && 'hidden' in n.attrs));
  });

  test('no pins and no basket: neither section is drawn', () => {
    const html = render(ws());
    assert.ok(!/Pinned/.test(html));
    assert.ok(!/Basket/.test(html));
  });

  test('the expanded basket has Copy as list, Clear basket and a polite status', () => {
    const html = renderToStaticMarkup(h(m.BasketSection, { bookId: B, workspace: seeded(), initiallyOpen: true }));
    assert.match(html, /Copy as list/);
    assert.match(html, /Clear basket/);
    assert.match(html, /role="status" aria-live="polite"/);
    assert.match(html, /aria-label="Remove Frost from the basket"/);
  });

  test('passes the accessibility audit with pins and an open basket', () => {
    const ws0 = seeded();
    const html = `<main id="main">${render(ws0)}${renderToStaticMarkup(h(m.BasketSection, { bookId: B, workspace: ws0, initiallyOpen: true }))}</main>`;
    // the open basket is drawn twice here (collapsed inside the explorer, open beside it): ids come from useId, so they stay unique
    assert.deepEqual(audit(html, { landmarks: ['main', 'complementary'] }), []);
  });
});
