// The gallery of a Codex entry (`images` in its front matter): POST /api/books/:b/entries/:id/fields { images } and GET /api/books/:b/codex/entries.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { validate } from '../../../packages/format/src/index.mjs';
import { BOOK, closeAll, freshBook, readAll, send } from './move-helpers.mjs';
import * as shared from './shared-helpers.mjs';

after(async () => {
  await closeAll();
  await shared.closeAll();
});

const SALT_ENTRY = 'entry_01S5000000000000000000000M';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const u = (...p) => `/api/books/${BOOK}/${p.join('/')}`;
const read = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const changedPaths = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((p) => !a.has(p) || !b.has(p) || !a.get(p).equals(b.get(p))).sort();
const errorKeys = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code}|${d.file}|${d.location}`);
const post = (ctx, p, body, headers) => send(ctx.port, 'POST', p, { body, headers });
const get = (ctx, p) => send(ctx.port, 'GET', p);

/** Raw request with a Buffer body (image uploads through the real upload route). */
function raw(port, method, pathname, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const h = { Host: `127.0.0.1:${port}`, ...headers };
    if (body !== undefined) h['content-length'] = body.length;
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try {
          json = JSON.parse(text);
        } catch {
          /* not json */
        }
        resolve({ status: res.statusCode, text, json });
      });
    });
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const upload = (ctx, purpose, name) => raw(ctx.port, 'POST', `${u('assets')}?for=${purpose}&name=${encodeURIComponent(name)}`, { headers: { 'x-storyforge': '1', 'content-type': 'image/png' }, body: PNG });
async function uploaded(ctx, purpose, name) {
  const r = await upload(ctx, purpose, name);
  assert.equal(r.status, 201, r.text);
  return r.json.path;
}

// ------------------------------------------------------------------------------------------------ router and policy

// ------------------------------------------------------------------------------------------------ the entry gallery: images [{ path, caption? }]

test('entry gallery: uploaded images are saved in order with captions, listed back with an address that serves them, and [] removes them', async () => {
  const ctx = await freshBook();
  const file = 'codex/locations/salt-orchard.md';
  const original = await read(ctx.root, file);
  const entry = async () => (await get(ctx, u('codex', 'entries'))).json.entries.find((e) => e.id === SALT_ENTRY);
  assert.deepEqual((await entry()).images, []);
  const a = await uploaded(ctx, 'entry', 'map.png');
  const b = await uploaded(ctx, 'entry', 'gate sketch.png');
  const r = await post(ctx, u('entries', SALT_ENTRY, 'fields'), { images: [{ path: b, caption: '  The gate, first sketch ' }, { path: a }] });
  assert.equal(r.status, 200, r.text);
  const e = await entry();
  assert.deepEqual(e.images.map((i) => [i.path, i.caption ?? null]), [[b, 'The gate, first sketch'], [a, null]]);
  assert.match(await read(ctx.root, file), /^images: \[\{"path":/m);
  const served = await raw(ctx.port, 'GET', e.images[0].url);
  assert.equal(served.status, 200);
  assert.deepEqual(await errorKeys(ctx.root), []);
  // other fields are untouched by a gallery change, and a gallery change keeps the portrait
  const withPortrait = await post(ctx, u('entries', SALT_ENTRY, 'fields'), { image: a });
  assert.equal(withPortrait.status, 200, withPortrait.text);
  assert.equal((await post(ctx, u('entries', SALT_ENTRY, 'fields'), { images: [{ path: a }] })).status, 200);
  assert.equal((await entry()).image, a);
  const off = await post(ctx, u('entries', SALT_ENTRY, 'fields'), { images: [], image: null });
  assert.equal(off.status, 200, off.text);
  assert.equal(await read(ctx.root, file), original);
});

test('entry gallery: 400 for bad lists, paths outside assets/, files that are not there, repeats and bad captions; nothing is written', async () => {
  const ctx = await freshBook();
  const a = await uploaded(ctx, 'entry', 'map.png');
  const s0 = await readAll(ctx.root);
  const bads = [
    { images: 'x' }, { images: { path: a } }, { images: [a] }, { images: [{ path: '../book.md' }] }, { images: [{ path: 'codex/x.png' }] }, { images: [{ path: 'assets/x.svg' }] },
    { images: [{ path: 'assets/entries/missing.png' }] }, { images: [{ path: a }, { path: a }] }, { images: [{ path: a, caption: 'a\nb' }] }, { images: [{ path: a, caption: 'c'.repeat(201) }] },
    { images: Array.from({ length: 51 }, (_, i) => ({ path: `assets/entries/x${i}.png` })) },
  ];
  for (const body of bads) assert.equal((await post(ctx, u('entries', SALT_ENTRY, 'fields'), body)).status, 400, JSON.stringify(body).slice(0, 80));
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
});

test('entry gallery: an image whose file has gone can still be kept or removed', async () => {
  const ctx = await freshBook();
  const a = await uploaded(ctx, 'entry', 'map.png');
  const b = await uploaded(ctx, 'entry', 'gate.png');
  assert.equal((await post(ctx, u('entries', SALT_ENTRY, 'fields'), { images: [{ path: a }, { path: b }] })).status, 200);
  await fs.rm(path.join(ctx.root, ...a.split('/')));
  const r = await post(ctx, u('entries', SALT_ENTRY, 'fields'), { images: [{ path: b }, { path: a, caption: 'Lost' }] });
  assert.equal(r.status, 200, r.text);
  assert.equal((await post(ctx, u('entries', SALT_ENTRY, 'fields'), { images: [{ path: b }] })).status, 200);
});
