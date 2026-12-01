// Book covers and Codex entry images in PostgreSQL database mode (a PGlite folder database): upload, point the book / entry at the file, serve it, and
// get the same bytes back after a restart onto a NEW empty copy folder, so the bytes can only have come from the database.
//   POST /api/books/:b/assets?for=cover|entry&name=<file>   PUT /api/books/:b/metadata { cover }   POST /api/books/:b/entries/:id/fields { image }
//   GET  /api/books/:b/cover   GET /api/books/:b/entries/:id/image
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import http from 'node:http';
import { after, test } from 'node:test';
import { BOOK, BOOK_DIR, bootDb, closeAll, freshDatabaseUrl, importInto } from './db-helpers.mjs';

after(closeAll);

const ENTRY = 'entry_01S5000000000000000000000M'; // salt-orchard (a location) in the hosted-import fixture
const sha = (b) => createHash('sha256').update(b).digest('hex');
// PNG signature, a minimal IHDR chunk, then marker bytes unique to each image
const png = (...marker) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0, ...marker]);
const COVER = png(0xc0, 0xde, 0x01, 0x02);
const PIC = png(0xe1, 0x7e, 0x03, 0x04, 0x05);

/** A request with a Buffer or JSON body, answering the raw bytes. */
function req(port, method, pathname, { body, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const h = { Host: `127.0.0.1:${port}`, ...headers };
    if (payload !== undefined) h['content-length'] = payload.length;
    const r = http.request({ host: '127.0.0.1', port, method, path: pathname, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const bytes = Buffer.concat(chunks);
        let json;
        try {
          json = JSON.parse(bytes.toString('utf8'));
        } catch {
          /* not json */
        }
        resolve({ status: res.statusCode, headers: res.headers, bytes, text: bytes.toString('utf8'), json });
      });
    });
    r.on('error', reject);
    r.end(payload);
  });
}

const WRITE = { 'x-storyforge': '1' };
const upload = (t, kind, name, bytes) => req(t.port, 'POST', `/api/books/${BOOK}/assets?for=${kind}&name=${name}`, { body: bytes, headers: { ...WRITE, 'content-type': 'application/octet-stream' } });
const getCover = (t) => req(t.port, 'GET', `/api/books/${BOOK}/cover`);
const getEntryImage = (t) => req(t.port, 'GET', `/api/books/${BOOK}/entries/${ENTRY}/image`);
const setEntryImage = (t, image) => req(t.port, 'POST', `/api/books/${BOOK}/entries/${ENTRY}/fields`, { body: { image }, headers: { ...WRITE, 'content-type': 'application/json' } });
/** PUT the book metadata with base_sha256 taken from the book.md the database holds right now. */
async function setCover(t, cover) {
  const cur = (await t.store.readFile(`${BOOK_DIR}/book.md`)).bytes;
  return req(t.port, 'PUT', `/api/books/${BOOK}/metadata`, { body: { base_sha256: sha(cur), cover }, headers: { ...WRITE, 'content-type': 'application/json' } });
}

function assertImage(r, want, what) {
  assert.equal(r.status, 200, `${what}: ${r.text.slice(0, 200)}`);
  assert.match(r.headers['content-type'] ?? '', /^image\/png/, `${what} content-type`);
  assert.ok(r.bytes.equals(want), `${what}: bytes differ from the upload`);
}

test('a cover and an entry image upload in database mode, are served, are stored in the database, and survive a restart onto an empty copy folder', async () => {
  const url = await freshDatabaseUrl();
  await importInto(url);
  const a = await bootDb({ url });

  const upCover = await upload(a, 'cover', 'front.png', COVER);
  assert.equal(upCover.status, 201, upCover.text);
  assert.match(upCover.json.path, /^assets\/covers\/front\.png$/);
  const setC = await setCover(a, upCover.json.path);
  assert.equal(setC.status, 200, setC.text);
  assertImage(await getCover(a), COVER, 'cover');

  const upEntry = await upload(a, 'entry', 'orchard.png', PIC);
  assert.equal(upEntry.status, 201, upEntry.text);
  assert.match(upEntry.json.path, /^assets\/entries\/orchard\.png$/);
  const setE = await setEntryImage(a, upEntry.json.path);
  assert.equal(setE.status, 200, setE.text);
  assertImage(await getEntryImage(a), PIC, 'entry image');

  // the files are in the database, not only in the copy folder
  const coverRow = await a.store.readFile(`${BOOK_DIR}/${upCover.json.path}`);
  assert.ok(coverRow?.bytes.equals(COVER), 'the cover is in the database');
  const entryRow = await a.store.readFile(`${BOOK_DIR}/${upEntry.json.path}`);
  assert.ok(entryRow?.bytes.equals(PIC), 'the entry image is in the database');
  assert.match((await a.store.readFile(`${BOOK_DIR}/book.md`)).bytes.toString('utf8'), /^cover: assets\/covers\/front\.png$/m);
  await a.stop();

  // restart on the same database with a NEW empty copy folder
  const b = await bootDb({ url });
  assert.notEqual(b.root, a.root, 'a different copy folder');
  assertImage(await getCover(b), COVER, 'cover after restart');
  assertImage(await getEntryImage(b), PIC, 'entry image after restart');
  const book = await req(b.port, 'GET', `/api/books/${BOOK}`);
  assert.equal(book.json.cover_state, 'image');
  await b.stop();
});

test('removing the cover and the entry image in database mode makes both routes answer 404, also after a restart', async () => {
  const url = await freshDatabaseUrl();
  await importInto(url);
  const a = await bootDb({ url });
  const upCover = await upload(a, 'cover', 'front.png', COVER);
  assert.equal((await setCover(a, upCover.json.path)).status, 200);
  const upEntry = await upload(a, 'entry', 'orchard.png', PIC);
  assert.equal((await setEntryImage(a, upEntry.json.path)).status, 200);
  assert.equal((await getCover(a)).status, 200);
  assert.equal((await getEntryImage(a)).status, 200);

  const offCover = await setCover(a, '');
  assert.equal(offCover.status, 200, offCover.text);
  const offEntry = await setEntryImage(a, null);
  assert.equal(offEntry.status, 200, offEntry.text);
  assert.equal((await getCover(a)).status, 404);
  assert.equal((await getEntryImage(a)).status, 404);
  assert.doesNotMatch((await a.store.readFile(`${BOOK_DIR}/book.md`)).bytes.toString('utf8'), /^cover:/m);
  await a.stop();

  const b = await bootDb({ url });
  assert.equal((await getCover(b)).status, 404);
  assert.equal((await getEntryImage(b)).status, 404);
  await b.stop();
});
