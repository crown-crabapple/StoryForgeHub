// The Series world: POST /api/books/:b/series-world/move (many entries into the series at once, their images and custom types with them), and the
// images of shared entries (portrait and gallery served from the series folder; uploads with where=series). On a copy of the tidewater fixture.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { validate } from '@storyforge/format';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { createServer } from '../src/server.mjs';
import { matchWriteRoute } from '../src/router.mjs';
import { WRITE_CLASSES } from '../src/policy.mjs';
import { close, copyFixture, listen, snapshot } from './helpers.mjs';

const SO = 'book_01W10000000000000000000006';
const LT = 'book_01W1000000000000000000000A';
const PR = 'book_01W1000000000000000000000E';
const MAREN = 'entry_01W10000000000000000000008';
const VESSEL = 'entry_01W10000000000000000000009';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const PNG2 = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9, 9]);

const servers = [];
const dirs = [];
after(async () => {
  for (const s of servers) await close(s);
  for (const d of dirs) await fs.rm(d, { recursive: true, force: true });
});

async function fresh() {
  const root = await copyFixture('valid/tidewater');
  const outer = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-web-'));
  dirs.push(outer);
  const webRoot = path.join(outer, 'dist');
  await fs.mkdir(webRoot);
  await fs.writeFile(path.join(webRoot, 'index.html'), '<!doctype html><title>SPA</title>');
  const server = createServer({ repository: createFsRepository(root), webRoot });
  servers.push(server);
  return { root, port: await listen(server) };
}

function send(port, method, pathname, { body, headers } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? undefined : Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
    const h = { Host: `127.0.0.1:${port}`, 'x-storyforge': '1', ...(Buffer.isBuffer(body) ? { 'content-type': 'image/png' } : { 'content-type': 'application/json' }), ...headers };
    if (payload !== undefined) h['content-length'] = payload.length;
    const req = http.request({ host: '127.0.0.1', port, method, path: pathname, headers: h }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const buf = Buffer.concat(chunks);
        let json;
        try {
          json = JSON.parse(buf.toString('utf8'));
        } catch {
          /* not json */
        }
        resolve({ status: res.statusCode, text: buf.toString('utf8'), bytes: buf, json });
      });
    });
    req.on('error', reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}
const post = (port, p, body) => send(port, 'POST', p, { body });
const get = (port, p) => send(port, 'GET', p);
const put = async (root, rel, bytes) => {
  await fs.mkdir(path.dirname(path.join(root, ...rel.split('/'))), { recursive: true });
  await fs.writeFile(path.join(root, ...rel.split('/')), bytes);
};
const text = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const exists = (root, rel) => fs.access(path.join(root, ...rel.split('/'))).then(
  () => true,
  () => false,
);
const snap = (root) => snapshot(root, { skipStoryforge: true });
const errors = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error');
const move = (port, book, entries, extra = {}) => post(port, `/api/books/${book}/series-world/move`, { entries, ...extra });
const entriesOf = async (port, book) => (await get(port, `/api/books/${book}/codex/entries`)).json.entries;

/** Give Maren (Salt Orchard 2's own entry) a portrait and a captioned gallery image, as files of that book. */
async function withImages(root) {
  const file = 'tidewater/salt-orchard-2/codex/characters/maren-hollis.md';
  await put(root, 'tidewater/salt-orchard-2/assets/entries/maren.png', PNG);
  await put(root, 'tidewater/salt-orchard-2/assets/entries/maren-boat.png', PNG2);
  const src = await text(root, file);
  await fs.writeFile(path.join(root, ...file.split('/')), src.replace(/^type: (.*)$/m, 'type: $1\nimage: assets/entries/maren.png\nimages: [{"path":"assets/entries/maren-boat.png","caption":"On the Gull"}]'));
}

test('the bulk move route is matched, is a write, and needs the write header', async () => {
  assert.equal(matchWriteRoute('POST', `/api/books/${SO}/series-world/move`)?.route, 'entries-move-to-series');
  assert.equal(matchWriteRoute('GET', `/api/books/${SO}/series-world/move`)?.route ?? null, null);
  assert.equal(WRITE_CLASSES['entries-move-to-series'], 'write');
  const { port } = await fresh();
  const r = await send(port, 'POST', `/api/books/${SO}/series-world/move`, { body: { entries: [MAREN] }, headers: { 'x-storyforge': '' } });
  assert.equal(r.status, 403);
});

test('bulk move: entries, their images and their custom type move into the series in one batch; ids are kept and the other book sees them', async () => {
  const { root, port } = await fresh();
  await withImages(root);
  // the vessel type lives in the series already; give the book a type of its own to see it carried along
  await put(root, 'tidewater/salt-orchard-2/codex/_types/boat.md', '---\nschema: storyforge.codex-type/v1\ntype: boat\nname: Boat\nplural: Boats\nfields: []\n---\n');
  const before = await snap(root);
  const known = (await errors(root)).length;

  const dry = await move(port, SO, [MAREN, VESSEL], { dryRun: true });
  assert.equal(dry.status, 200, dry.text);
  assert.equal(dry.json.dryRun, true);
  assert.deepEqual(dry.json.moved.map((m) => m.id).sort(), [MAREN, VESSEL].sort());
  assert.deepEqual(dry.json.assets.sort(), ['tidewater/assets/entries/maren-boat.png', 'tidewater/assets/entries/maren.png']);
  assert.deepEqual(await snap(root), before, 'a dry run writes nothing');

  const w = await move(port, SO, [MAREN, VESSEL, 'entry_NONE']);
  assert.equal(w.status, 200, w.text);
  assert.deepEqual(w.json.moved.map((m) => m.path).sort(), ['tidewater/codex/characters/maren-hollis.md', 'tidewater/codex/vessels/gull-and-ledger.md']);
  assert.deepEqual(w.json.skipped.map((s) => [s.ref, s.code]), [['entry_NONE', 'NOT_FOUND']]);
  assert.equal(typeof w.json.opId, 'string');
  assert.equal(await exists(root, 'tidewater/salt-orchard-2/codex/characters/maren-hollis.md'), false);
  assert.match(await text(root, 'tidewater/codex/characters/maren-hollis.md'), new RegExp(`^id: ${MAREN}$`, 'm'));
  assert.equal(await exists(root, 'tidewater/assets/entries/maren.png'), true);
  assert.equal(await exists(root, 'tidewater/salt-orchard-2/assets/entries/maren.png'), true, 'the book keeps its copy of the image');
  assert.equal((await errors(root)).length, known);

  // Low Tide now has Maren, shared, with her portrait and gallery served from the series folder
  const maren = (await entriesOf(port, LT)).find((e) => e.id === MAREN);
  assert.equal(maren.shared, true);
  assert.match(maren.image_url, new RegExp(`^/api/books/${LT}/entries/${MAREN}/image`));
  const portrait = await get(port, maren.image_url);
  assert.equal(portrait.status, 200);
  assert.deepEqual(portrait.bytes, PNG);
  assert.equal(maren.images[0].caption, 'On the Gull');
  const gallery = await get(port, maren.images[0].url);
  assert.equal(gallery.status, 200);
  assert.deepEqual(gallery.bytes, PNG2);
  // only a path the entry lists is served
  assert.equal((await get(port, `/api/books/${LT}/entries/${MAREN}/image?path=${encodeURIComponent('assets/entries/other.png')}`)).status, 404);
});

test('bulk move: a slug the series has, or a different image at the same path, is skipped with a reason and the rest still move', async () => {
  const { root, port } = await fresh();
  await withImages(root);
  await put(root, 'tidewater/assets/entries/maren.png', PNG2); // the series already has a different file there
  const w = await move(port, LT, ['port-aldine']);
  assert.equal(w.status, 200, w.text);
  assert.deepEqual(w.json.moved, []);
  assert.equal(w.json.skipped[0].code, 'SLUG_TAKEN');
  const both = await move(port, SO, [MAREN, VESSEL]);
  assert.equal(both.status, 200, both.text);
  assert.deepEqual(both.json.moved.map((m) => m.id), [VESSEL]);
  assert.deepEqual(both.json.skipped.map((s) => [s.id, s.code]), [[MAREN, 'ASSET_TAKEN']]);
  assert.equal(await exists(root, 'tidewater/salt-orchard-2/codex/characters/maren-hollis.md'), true);
});

test('bulk move: a standalone book is refused (409 NOT_IN_SERIES), a bad body is 400, and neither writes anything', async () => {
  const { root, port } = await fresh();
  const before = await snap(root);
  const alone = await move(port, PR, ['captain-vane']);
  assert.equal(alone.status, 409, alone.text);
  assert.equal(alone.json.code, 'NOT_IN_SERIES');
  assert.equal((await post(port, `/api/books/${SO}/series-world/move`, { entries: [] })).status, 400);
  assert.equal((await post(port, `/api/books/${SO}/series-world/move`, { entries: 'maren' })).status, 400);
  assert.deepEqual(await snap(root), before);
});

test('uploads with where=series go to the series folder, and a shared entry can list them in its gallery', async () => {
  const { root, port } = await fresh();
  const up = await send(port, 'POST', `/api/books/${LT}/assets?for=entry&where=series&name=ilse.png`, { body: PNG });
  assert.equal(up.status, 201, up.text);
  assert.equal(await exists(root, `tidewater/${up.json.path}`), true);
  assert.equal(await exists(root, `tidewater/low-tide/${up.json.path}`), false);
  const save = await post(port, `/api/books/${LT}/entries/ilse-hollis/fields`, { images: [{ path: up.json.path, caption: 'Ilse' }] });
  assert.equal(save.status, 200, save.text);
  const ilse = (await entriesOf(port, SO)).find((e) => e.slug === 'ilse-hollis');
  assert.equal((await get(port, ilse.images[0].url)).status, 200);
  assert.equal((await send(port, 'POST', `/api/books/${PR}/assets?for=entry&where=series&name=x.png`, { body: PNG })).status, 409);
  assert.equal((await send(port, 'POST', `/api/books/${LT}/assets?for=cover&where=series&name=x.png`, { body: PNG })).status, 400);
  assert.deepEqual(await errors(root), []);
});

// ------------------------------------------------------------------------------------------------ series notes

const notesUrl = (book, ...p) => [`/api/books/${book}/series-notes`, ...p].join('/');

test('series notes: routes are matched as writes; a note made from one book is read from every book of the series, not from a standalone one', async () => {
  assert.equal(matchWriteRoute('POST', notesUrl(SO))?.route, 'series-note-create');
  assert.equal(matchWriteRoute('POST', notesUrl(SO, 'themes'))?.route, 'series-note-update');
  assert.equal(matchWriteRoute('POST', notesUrl(SO, 'themes', 'delete'))?.route, 'series-note-delete');
  for (const r of ['series-note-create', 'series-note-update', 'series-note-delete']) assert.equal(WRITE_CLASSES[r], 'write');
  const { root, port } = await fresh();
  const known = (await errors(root)).length;
  assert.deepEqual((await get(port, notesUrl(SO))).json, { series: { id: (await get(port, notesUrl(SO))).json.series.id, slug: 'tidewater', title: 'The Tidewater Books' }, notes: [], problems: [] });
  const made = await post(port, notesUrl(SO), { title: 'Themes across the books', category: 'Themes', body: 'Salt, debt and **inheritance**.\n\nSee [[ilse-hollis]].' });
  assert.equal(made.status, 201, made.text);
  assert.equal(made.json.note.slug, 'themes-across-the-books');
  const file = await text(root, 'tidewater/notes/themes-across-the-books.md');
  assert.match(file, /^schema: storyforge\.series-note\/v1$/m);
  assert.match(file, /^category: "Themes"$/m);
  assert.equal((await errors(root)).length, known, 'the validator does not read series notes');
  const fromLt = (await get(port, notesUrl(LT))).json;
  assert.deepEqual(fromLt.notes.map((n) => [n.title, n.category, n.body]), [['Themes across the books', 'Themes', 'Salt, debt and **inheritance**.\n\nSee [[ilse-hollis]].']]);
  // the same title again gets its own file
  assert.equal((await post(port, notesUrl(LT), { title: 'Themes across the books' })).json.note.slug, 'themes-across-the-books-2');
  const alone = (await get(port, notesUrl(PR))).json;
  assert.equal(alone.series, null);
  assert.equal((await post(port, notesUrl(PR), { title: 'x' })).status, 409);
});

test('series notes: edit with the hash the author saw (a stale one is a 409 with the current note), clear the category, delete to the trash; bad input writes nothing', async () => {
  const { root, port } = await fresh();
  const made = (await post(port, notesUrl(SO), { title: 'Long plan', category: 'Plan', body: 'Book three ends at sea.' })).json.note;
  const edit = await post(port, notesUrl(SO, made.slug), { body: 'Book three ends in the orchard.', category: null, base_sha256: made.sha256 });
  assert.equal(edit.status, 200, edit.text);
  assert.equal(edit.json.note.body, 'Book three ends in the orchard.');
  assert.equal(edit.json.note.category, null);
  assert.equal(edit.json.note.title, 'Long plan');
  assert.equal(edit.json.note.created, made.created);
  const stale = await post(port, notesUrl(SO, made.slug), { body: 'lost', base_sha256: made.sha256 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.current.body, 'Book three ends in the orchard.');
  const before = await snap(root);
  assert.equal((await post(port, notesUrl(SO), { title: '' })).status, 400);
  assert.equal((await post(port, notesUrl(SO), { title: 'two\nlines' })).status, 400);
  assert.equal((await post(port, notesUrl(SO, made.slug), { category: 'x'.repeat(61) })).status, 400);
  assert.equal((await post(port, notesUrl(SO, 'no-such-note'), { body: 'x' })).status, 404);
  assert.deepEqual(await snap(root), before);
  const del = await post(port, notesUrl(LT, made.slug, 'delete'), {});
  assert.equal(del.status, 200, del.text);
  assert.equal(await exists(root, `tidewater/notes/${made.slug}.md`), false);
  assert.deepEqual((await get(port, notesUrl(SO))).json.notes, []);
  assert.equal((await post(port, notesUrl(LT, made.slug, 'delete'), {})).status, 404);
});
