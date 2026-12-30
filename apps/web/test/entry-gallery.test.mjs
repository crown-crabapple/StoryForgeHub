// The gallery card of a Codex entry: the list helpers (add, caption, move, remove, what is saved) and the card's render for editors and readers.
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
  for (const p of ['/src/world/entry/gallery-model.js', '/src/world/entry/GalleryCard.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const A = { path: 'assets/entries/map.png', caption: 'The map', url: '/api/books/b/attachments?path=assets%2Fentries%2Fmap.png' };
const B = { path: 'assets/entries/gate.png', url: '/api/books/b/attachments?path=assets%2Fentries%2Fgate.png' };
const nodes = (markup) => [...walk(parse(markup))];
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();

describe('gallery helpers', () => {
  test('what is saved drops the url and empty captions', () => {
    assert.deepEqual(m.toSaved([A, B]), [{ path: A.path, caption: 'The map' }, { path: B.path }]);
  });
  test('move, remove, and the ends', () => {
    assert.deepEqual(m.moveImage([A, B], 1, -1), [B, A]);
    assert.equal(m.moveImage([A, B], 0, -1), null);
    assert.equal(m.moveImage([A, B], 1, 1), null);
    assert.deepEqual(m.removeImage([A, B], 0), [B]);
  });
  test('captions are trimmed, emptied captions are removed, long or multi-line ones refused', () => {
    assert.equal(m.captionImage([A, B], 1, '  Gate  ').images[1].caption, 'Gate');
    assert.equal(m.captionImage([A, B], 0, '   ').images[0].caption, undefined);
    assert.ok(m.captionImage([A], 0, 'x'.repeat(201)).error);
    assert.ok(m.captionImage([A], 0, 'a\nb').error);
  });
  test('adding skips paths already there and stops at the limit', () => {
    assert.deepEqual(m.addImages([A], [A.path, 'assets/entries/new.png', 'assets/entries/new.png']).images.map((i) => i.path), [A.path, 'assets/entries/new.png']);
    const full = Array.from({ length: m.GALLERY_LIMIT }, (_, i) => ({ path: `assets/e${i}.png` }));
    assert.ok(m.addImages(full, ['assets/one-more.png']).error);
  });
  test('alt text: the caption, else the entry name and number', () => {
    assert.equal(m.altOf(A, 'Orchard', 0), 'The map');
    assert.equal(m.altOf(B, 'Orchard', 1), 'Orchard, image 2');
  });
});

describe('the card', () => {
  const card = (props) => renderToStaticMarkup(h(m.GalleryCard, { bookId: 'b', ...props }));
  test('an editor sees each picture, its caption, the buttons and + Add images', () => {
    const markup = card({ entry: { name: 'Orchard', images: [A, B] }, onSave: async () => null });
    const all = nodes(markup);
    assert.deepEqual(all.filter((n) => n.tag === 'img').map((n) => [n.attrs.src, n.attrs.alt]), [[A.url, 'The map'], [B.url, 'Orchard, image 2']]);
    assert.ok(markup.includes('+ Add images'));
    const buttons = all.filter((n) => n.tag === 'button');
    assert.equal(buttons.find((n) => n.attrs['aria-label'] === 'Move earlier: The map').attrs.disabled !== undefined, true);
    assert.equal(buttons.find((n) => n.attrs['aria-label'] === 'Move later: Orchard, image 2').attrs.disabled !== undefined, true);
    assert.deepEqual(audit(`<main>${markup}</main>`, { landmarks: ['main'] }), []);
  });
  test('an editor with no images gets the empty note and the add button', () => {
    const markup = card({ entry: { name: 'Orchard', images: [] }, onSave: async () => null });
    assert.match(markup, /No images yet/);
    assert.ok(markup.includes('+ Add images'));
  });
  test('a reader sees the pictures without buttons; with none the card is left out', () => {
    const markup = card({ entry: { name: 'Orchard', images: [A] } });
    assert.ok(markup.includes(A.url));
    assert.ok(!nodes(markup).some((n) => n.tag === 'button'));
    assert.equal(card({ entry: { name: 'Orchard', images: [] } }), '');
    assert.equal(card({ entry: { name: 'Orchard' } }), '');
  });
  test('a picture the server cannot serve (a series entry) shows its path', () => {
    assert.match(card({ entry: { name: 'Orchard', images: [{ path: 'assets/x.png', url: null }] } }), /assets\/x\.png/);
    assert.ok(text(nodes(card({ entry: { name: 'O', images: [{ path: 'assets/x.png', url: null }] } }))[0]).includes('Images'));
  });
});
