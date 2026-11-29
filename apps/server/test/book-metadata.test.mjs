// v3 Phase 4 (Preflight): PUT /api/books/:b/metadata (route `book-metadata`) over a copy of salt-orchard in personal mode. The role matrix (viewer, editor, share link) is in shared-mode.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { validate } from '../../../packages/format/src/index.mjs';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { createServer } from '../src/server.mjs';
import { close, copyFixture, listen } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const KEYS = ['subtitle', 'pen_name', 'genre', 'language', 'edition', 'isbn'];

const servers = [];
after(async () => {
  for (const s of servers) await close(s);
});

async function start() {
  const root = await copyFixture('valid/salt-orchard');
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  const server = createServer({ repository });
  servers.push(server);
  const port = await listen(server);
  const call = (method, url, body) =>
    new Promise((resolve, reject) => {
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const headers = { Host: `127.0.0.1:${port}` };
      if (method !== 'GET') Object.assign(headers, { Origin: `http://127.0.0.1:${port}`, 'content-type': 'application/json', 'x-storyforge': '1' });
      if (payload !== undefined) headers['content-length'] = Buffer.byteLength(payload);
      const req = http.request({ host: '127.0.0.1', port, method, path: url, headers }, (res) => {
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
          resolve({ status: res.statusCode, json, text });
        });
      });
      req.on('error', reject);
      if (payload !== undefined) req.write(payload);
      req.end();
    });
  const file = path.join(root, 'book.md');
  const read = () => fs.readFile(file, 'utf8');
  const sha = async () => createHash('sha256').update(await fs.readFile(file)).digest('hex');
  const put = async (patch, base) => call('PUT', `/api/books/${BOOK}/metadata`, { base_sha256: base ?? (await sha()), ...patch });
  return { root, call, read, sha, put };
}

/** The lines of a book.md that are not one of the six book-details keys (or the continuation of one). */
const otherLines = (text) => text.split('\n').filter((l) => !KEYS.some((k) => l.startsWith(`${k}:`)));

test('success: sets all six details, only those lines change, the body and the other keys are byte-for-byte the same', async () => {
  const t = await start();
  const before = await t.read();
  const r = await t.put({ subtitle: 'A Novel of the Tide', pen_name: 'r-fenwick', genre: ['literary', 'coastal gothic'], language: 'en-GB', edition: 'First edition', isbn: '978-0-306-40615-7' });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  assert.deepEqual([...r.json.changed].sort(), [...KEYS].sort());
  const after = await t.read();
  assert.equal(r.json.sha256, await t.sha(), 'the answer carries the new book.md sha256');
  assert.match(after, /^subtitle: "?A Novel of the Tide"?$/m);
  assert.match(after, /^isbn: 978-0-306-40615-7$/m);
  assert.match(after, /^edition: First edition$/m);
  assert.match(after, /^language: en-GB$/m);
  assert.match(after, /^genre: \[ ?literary, coastal gothic ?\]$/m);
  // everything that is not one of the six keys is untouched, in the same order (title, slug, id, profile, status, word_target, the body)
  assert.deepEqual(otherLines(after), otherLines(before));
  assert.match(after, /^title: The Salt Orchard$/m);
  assert.match(after, /^slug: salt-orchard$/m);
  const book = (await t.call('GET', `/api/books/${BOOK}`)).json;
  assert.equal(book.subtitle, 'A Novel of the Tide');
  assert.equal(book.language, 'en-GB');
  assert.deepEqual(book.genre, ['literary', 'coastal gothic']);
  assert.deepEqual((await validate(t.root)).diagnostics.filter((d) => d.file === 'book.md'), []);
});

test('partial update: only the keys sent change; the same values again are unchanged', async () => {
  const t = await start();
  const before = await t.read();
  const r = await t.put({ edition: 'Second edition' });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.changed, ['edition']);
  const after = await t.read();
  assert.notEqual(after, before);
  assert.deepEqual(otherLines(after), otherLines(before));
  assert.match(after, /^edition: Second edition$/m);
  assert.match(after, /^subtitle: ""$/m, 'subtitle was not sent, so it stays');
  const same = await t.put({ edition: 'Second edition' });
  assert.equal(same.status, 200);
  assert.equal(same.json.unchanged, true);
  assert.deepEqual(same.json.changed, []);
  assert.equal(await t.read(), after);
});

test('removal: null or an empty string removes the key; an empty genre list removes genre', async () => {
  const t = await start();
  assert.equal((await t.put({ subtitle: 'Sub', edition: 'Ed', isbn: '0306406152' })).status, 200);
  assert.match(await t.read(), /^isbn: "0306406152"$/m, 'a number-looking string is quoted so it stays text');
  const r = await t.put({ subtitle: null, edition: '', isbn: '  ', genre: [] });
  assert.equal(r.status, 200, r.text);
  const after = await t.read();
  for (const k of ['subtitle', 'edition', 'isbn', 'genre']) assert.doesNotMatch(after, new RegExp(`^${k}:`, 'm'), k);
  assert.match(after, /^language: en$/m);
  assert.deepEqual((await validate(t.root)).diagnostics.filter((d) => d.file === 'book.md'), []);
});

test('400 BAD_ARGS: an invalid isbn or language, an unknown key, bad types and no change at all; nothing is written', async () => {
  const t = await start();
  const before = await t.read();
  const cases = [
    [{ isbn: '978-0-306-40615-8' }, 'isbn'],
    [{ isbn: 'not an isbn' }, 'isbn'],
    [{ language: 'English' }, 'language'],
    [{ language: 'e' }, 'language'],
    [{ language: 'en_GB' }, 'language'],
    [{ edition: 'x'.repeat(81) }, 'edition'],
    [{ subtitle: 'two\nlines' }, 'subtitle'],
    [{ subtitle: 5 }, 'subtitle'],
    [{ genre: 'a,b,c,d,e,f,g,h,i,j,k' }, 'genre'],
    [{ genre: [1] }, 'genre'],
    [{ title: 'New title' }, 'title'],
    [{ slug: 'new-slug' }, 'slug'],
    [{ subtitle: 'ok', folder: 'x' }, 'folder'],
  ];
  for (const [patch, field] of cases) {
    const r = await t.put(patch);
    assert.equal(r.status, 400, JSON.stringify(patch));
    assert.equal(r.json.code, 'BAD_ARGS', JSON.stringify(patch));
    assert.equal(r.json.field, field, JSON.stringify(patch));
  }
  const empty = await t.put({});
  assert.equal(empty.status, 400);
  assert.equal(empty.json.code, 'BAD_ARGS');
  const noBase = await t.call('PUT', `/api/books/${BOOK}/metadata`, { edition: 'x' });
  assert.equal(noBase.status, 400);
  assert.equal(noBase.json.code, 'BAD_ARGS');
  assert.equal((await t.call('PUT', `/api/books/${BOOK}/metadata`, ['x'])).status, 400);
  assert.equal(await t.read(), before, 'nothing was written');
});

test('genre as one comma-separated string is the same as a list', async () => {
  const t = await start();
  assert.equal((await t.put({ genre: 'literary, gothic' })).status, 200);
  assert.match(await t.read(), /^genre: \[ ?literary, gothic ?\]$/m);
});

test('409 CONFLICT with a stale base_sha256; nothing is written; the right one works', async () => {
  const t = await start();
  const stale = await t.sha();
  assert.equal((await t.put({ edition: 'One' }, stale)).status, 200);
  const before = await t.read();
  const r = await t.put({ edition: 'Two' }, stale);
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'CONFLICT');
  assert.equal(await t.read(), before);
  assert.equal((await t.put({ edition: 'Two' })).status, 200);
});

test('404 for an unknown book', async () => {
  const t = await start();
  const r = await t.call('PUT', '/api/books/book_01S5000000000000000000009Z/metadata', { base_sha256: await t.sha(), edition: 'x' });
  assert.equal(r.status, 404);
});

test('values that would be mistaken for other YAML types stay text', async () => {
  const t = await start();
  assert.equal((await t.put({ subtitle: 'true', edition: '2nd: revised # draft' })).status, 200);
  const book = (await t.call('GET', `/api/books/${BOOK}`)).json;
  assert.equal(book.subtitle, 'true');
  assert.deepEqual((await validate(t.root)).diagnostics.filter((d) => d.file === 'book.md'), []);
});
