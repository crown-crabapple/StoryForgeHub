// Phase 9 M1: what an interior preset holds and what applying one would change (pure), and the upload helper's refusals.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MAX_IMAGE_BYTES, explainImageFailure, uploadAsset } from '../src/notes/upload.js';
import { presetChanges, presetFromLayout } from '../src/interior/presets.js';
import { DEFAULT_LAYOUT } from '../src/interior/requests.js';

test('a preset is made from the page settings (typed numbers too) and leaves the texts out', () => {
  const layout = { ...DEFAULT_LAYOUT, fontSize: '12', lineHeight: '1.5', margins: { inside: '0.8', outside: 0.5, top: 0.6, bottom: 0.6 }, frontMatter: { copyright: 'x', dedication: 'y' } };
  const p = presetFromLayout(layout);
  assert.equal(p.fontSize, 12);
  assert.equal(p.margins.inside, 0.8);
  assert.equal(p.frontMatter, undefined);
  assert.equal(presetFromLayout({ ...DEFAULT_LAYOUT, fontSize: 'abc' }), null);
});

test('presetChanges names each setting that differs, in words', () => {
  const preset = presetFromLayout({ ...DEFAULT_LAYOUT, trim: '5.5x8.5', font: 'inter', margins: { ...DEFAULT_LAYOUT.margins, top: 0.9 }, runningHeads: false });
  const changes = presetChanges(DEFAULT_LAYOUT, preset);
  assert.deepEqual(changes.map((c) => c.key), ['trim', 'font', 'margins.top', 'runningHeads']);
  assert.deepEqual(changes[0], { key: 'trim', label: 'Trim size', from: '6 x 9 inches', to: '5.5 x 8.5 inches' });
  assert.deepEqual(changes[2], { key: 'margins.top', label: 'Top margin', from: '0.6 inches', to: '0.9 inches' });
  assert.deepEqual(changes[3], { key: 'runningHeads', label: 'Running heads', from: 'on', to: 'off' });
  assert.deepEqual(presetChanges(DEFAULT_LAYOUT, presetFromLayout(DEFAULT_LAYOUT)), []);
});

test('uploadAsset sends the raw file with the write header and reads the path', async () => {
  let seen;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return { status: 201, json: async () => ({ path: 'assets/covers/x.png' }) };
  };
  const file = new File([new Uint8Array(4)], 'my cover.png', { type: 'image/png' });
  const r = await uploadAsset('book-1', file, 'cover', fetchImpl);
  assert.deepEqual(r, { ok: true, path: 'assets/covers/x.png' });
  assert.equal(seen.url, '/api/books/book-1/assets?for=cover&name=my%20cover.png');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.headers['x-storyforge'], '1');
  assert.equal(seen.init.headers['content-type'], 'image/png');
});

test('uploadAsset puts refusals in plain words', async () => {
  const answer = (status, json = null) => async () => ({ status, json: async () => json });
  const file = new File([new Uint8Array(4)], 'a.png', { type: 'image/png' });
  assert.match((await uploadAsset('b', file, 'entry', answer(413))).message, /too large.*10 MB/);
  assert.match((await uploadAsset('b', file, 'entry', answer(415))).message, /not an image.*PNG, JPEG, WebP or GIF/);
  assert.match((await uploadAsset('b', file, 'entry', async () => { throw new Error('down'); })).message, /could not be reached/);
  const big = { size: MAX_IMAGE_BYTES + 1, name: 'big.png', type: 'image/png' };
  assert.equal((await uploadAsset('b', big, 'cover', async () => assert.fail('must not send'))).message, explainImageFailure(413, null));
});
