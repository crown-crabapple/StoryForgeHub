// v3 Phase 9 M3 routes, personal mode over a copy of salt-orchard (and shared mode for the role checks):
//   GET  /api/books/:b/decisions               { decisions }            GET /api/books/:b/inspiration   { images }        GET /api/books/:b/chapters/images   { images }
//   POST /api/books/:b/decisions               { title, ... }           route decision-create   201 { ok, id, slug, file }
//   POST /api/books/:b/decisions/:slug         patch + base_sha256?     route decision-update   200 { ok, slug, sha256, unchanged? }, 409 on a stale base
//   POST /api/books/:b/decisions/:slug/archive                          route decision-archive  200 { ok, slug, archived }
//   POST /api/books/:b/inspiration/note        { asset, caption?, tags?, links? }   route inspiration-note     200 { ok, asset, note_path, unchanged? }
//   POST /api/books/:b/inspiration/archive     { asset }                            route inspiration-archive  200 { ok, asset, archived }
//   POST /api/books/:b/entries/:id/fields      { canon_level, facts, states }       POST /api/books/:b/chapters/:n/fields   { image }
//   GET  /api/books/:b/codex/types             the built-in `rule` type;   GET /api/books/:b/codex/entries   canon_level, facts, states
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { validate } from '../../../packages/format/src/index.mjs';
import { WRITE_CLASSES } from '../src/policy.mjs';
import { matchWriteRoute } from '../src/router.mjs';
import { BOOK, UNKNOWN_BOOK, closeAll, freshBook, readAll, send } from './move-helpers.mjs';
import * as shared from './shared-helpers.mjs';

after(async () => {
  await closeAll();
  await shared.closeAll();
});

const SALT_ENTRY = 'entry_01S5000000000000000000000M';
const CHAP_ONE = 'chap_01S5000000000000000000000E';
const CHAP_TWO = 'chap_01S5000000000000000000000F';
const SCENE = 'scene_01S50000000000000000000002';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const u = (...p) => `/api/books/${BOOK}/${p.join('/')}`;
const read = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const exists = (root, rel) => fs.stat(path.join(root, ...rel.split('/'))).then(() => true, () => false);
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

test('router: the five write routes match, carry their slug, and are classified write', () => {
  const create = matchWriteRoute('POST', `/api/books/${BOOK}/decisions`);
  assert.equal(create?.route, 'decision-create');
  assert.equal(create.bookId, BOOK);
  const update = matchWriteRoute('POST', `/api/books/${BOOK}/decisions/my-choice`);
  assert.deepEqual([update?.route, update.slug], ['decision-update', 'my-choice']);
  const archive = matchWriteRoute('POST', `/api/books/${BOOK}/decisions/my-choice/archive`);
  assert.deepEqual([archive?.route, archive.slug], ['decision-archive', 'my-choice']);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/inspiration/note`)?.route, 'inspiration-note');
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/inspiration/archive`)?.route, 'inspiration-archive');
  for (const route of ['decision-create', 'decision-update', 'decision-archive', 'inspiration-note', 'inspiration-archive']) assert.equal(WRITE_CLASSES[route], 'write', route);
  // things that must not match
  assert.equal(matchWriteRoute('GET', `/api/books/${BOOK}/decisions`), null);
  assert.equal(matchWriteRoute('PUT', `/api/books/${BOOK}/decisions/my-choice`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/decisions/my-choice/archive/x`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/decisions/my-choice/other`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/inspiration`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/inspiration/other`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/inspiration/note/x`), null);
  assert.equal(matchWriteRoute('GET', `/api/books/${BOOK}/inspiration/note`), null);
  assert.equal(matchWriteRoute('GET', `/api/books/${BOOK}/inspiration/archive`), null);
});

// ------------------------------------------------------------------------------------------------ decisions

test('GET decisions: { decisions: [] } when there are none; a created decision is listed with all its fields; open first', async () => {
  const ctx = await freshBook();
  const empty = await get(ctx, u('decisions'));
  assert.equal(empty.status, 200, empty.text);
  assert.deepEqual(empty.json, { decisions: [] });
  const made = await post(ctx, u('decisions'), { title: 'Who finds the key?', question: 'Maren or Pell?', alternatives: [{ text: 'Maren' }, { key: 'pell', text: 'Pell', note: 'Closer' }], implications: ['New scene'], links: ['ilse-hollis'], rationale: 'Because.\n' });
  assert.equal(made.status, 201, made.text);
  assert.deepEqual(made.json, { ok: true, id: made.json.id, slug: 'who-finds-the-key', file: 'planning/decisions/who-finds-the-key.md' });
  assert.match(made.json.id, /^note_[0-9A-Z]{26}$/);
  assert.equal((await post(ctx, u('decisions'), { title: 'A decided one', alternatives: [{ key: 'x', text: 'X' }], chosen: 'x', status: 'decided' })).status, 201);
  const list = await get(ctx, u('decisions'));
  assert.equal(list.status, 200);
  assert.deepEqual(Object.keys(list.json), ['decisions']);
  assert.deepEqual(list.json.decisions.map((d) => d.slug), ['who-finds-the-key', 'a-decided-one']);
  const d = list.json.decisions[0];
  assert.deepEqual(
    { id: d.id, title: d.title, question: d.question, status: d.status, alternatives: d.alternatives, chosen: d.chosen, implications: d.implications, links: d.links, rationale: d.rationale, path: d.path },
    { id: made.json.id, title: 'Who finds the key?', question: 'Maren or Pell?', status: 'open', alternatives: [{ key: 'maren', text: 'Maren' }, { key: 'pell', text: 'Pell', note: 'Closer' }], chosen: null, implications: ['New scene'], links: ['ilse-hollis'], rationale: 'Because.\n', path: made.json.file },
  );
  assert.match(d.created, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(d.sha256, sha(await fs.readFile(path.join(ctx.root, ...made.json.file.split('/')))));
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('POST decisions: 400 for a missing or bad title and bad fields, 404 for an unknown book, 403 without the write header; nothing is written', async () => {
  const ctx = await freshBook();
  const s0 = await readAll(ctx.root);
  const alt = [{ key: 'a', text: 'A' }];
  const bodies = [
    {}, { title: '' }, { title: 'a\nb' }, { title: 'x'.repeat(201) }, { title: 5 },
    { title: 'T', question: 'q'.repeat(501) }, { title: 'T', status: 'closed' },
    { title: 'T', alternatives: 'x' }, { title: 'T', alternatives: [{ text: '' }] }, { title: 'T', alternatives: [{ key: 'Bad Key', text: 'T' }] }, { title: 'T', alternatives: [{ key: 'a', text: 'A' }, { key: 'a', text: 'B' }] },
    { title: 'T', alternatives: Array.from({ length: 21 }, (_, i) => ({ text: `t${i}` })) },
    { title: 'T', alternatives: alt, chosen: 'zzz' }, { title: 'T', status: 'decided' }, { title: 'T', alternatives: alt, status: 'decided' },
    { title: 'T', implications: ['a\nb'] }, { title: 'T', links: ['has space'] }, { title: 'T', rationale: 5 },
  ];
  for (const body of bodies) assert.equal((await post(ctx, u('decisions'), body)).status, 400, JSON.stringify(body).slice(0, 80));
  assert.equal((await post(ctx, u('decisions'), '[1]')).status, 400, 'not an object');
  assert.equal((await post(ctx, `/api/books/${UNKNOWN_BOOK}/decisions`, { title: 'T' })).status, 404);
  assert.equal((await post(ctx, u('decisions'), { title: 'T' }, { 'content-type': 'application/json' })).status, 403);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
});

test('POST decisions/:slug: each field changes; the answer carries the new sha256; the body is kept unless a rationale is given; GET shows it', async () => {
  const ctx = await freshBook();
  const made = (await post(ctx, u('decisions'), { title: 'Choice', alternatives: [{ key: 'a', text: 'A' }, { key: 'b', text: 'B' }], rationale: 'Original reasons.\n' })).json;
  const r = await post(ctx, u('decisions', 'choice'), { title: 'Final choice', question: 'Which?', alternatives: [{ key: 'a', text: 'A' }, { key: 'b', text: 'B' }], chosen: 'b', status: 'decided', implications: ['x'], links: ['y'] });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.slug, 'choice');
  assert.equal(r.json.unchanged, undefined);
  const text = await read(ctx.root, made.file);
  assert.equal(r.json.sha256, sha(Buffer.from(text, 'utf8')));
  assert.ok(text.endsWith('Original reasons.\n'), 'body kept');
  const [d] = (await get(ctx, u('decisions'))).json.decisions;
  assert.deepEqual([d.title, d.question, d.status, d.chosen, d.implications, d.links, d.rationale], ['Final choice', 'Which?', 'decided', 'b', ['x'], ['y'], 'Original reasons.\n']);
  const re = await post(ctx, u('decisions', 'choice'), { rationale: 'New reasons.\n' });
  assert.equal(re.status, 200, re.text);
  assert.equal((await get(ctx, u('decisions'))).json.decisions[0].rationale, 'New reasons.\n');
  assert.deepEqual(await errorKeys(ctx.root), []);
  // the same patch again changes nothing and says so
  const before = await read(ctx.root, made.file);
  const same = await post(ctx, u('decisions', 'choice'), { status: 'decided', chosen: 'b' });
  assert.equal(same.status, 200, same.text);
  assert.equal(same.json.unchanged, true);
  assert.equal(await read(ctx.root, made.file), before);
});

test('POST decisions/:slug: removing the chosen alternative reopens the decision', async () => {
  const ctx = await freshBook();
  await post(ctx, u('decisions'), { title: 'Choice', alternatives: [{ key: 'a', text: 'A' }, { key: 'b', text: 'B' }], chosen: 'b', status: 'decided' });
  const r = await post(ctx, u('decisions', 'choice'), { alternatives: [{ key: 'a', text: 'A' }] });
  assert.equal(r.status, 200, r.text);
  const [d] = (await get(ctx, u('decisions'))).json.decisions;
  assert.deepEqual([d.status, d.chosen], ['open', null]);
});

test('POST decisions/:slug: a stale base_sha256 is 409 conflict and writes nothing; the current one works; a non-string base is 400', async () => {
  const ctx = await freshBook();
  const made = (await post(ctx, u('decisions'), { title: 'Choice' })).json;
  const old = sha(await fs.readFile(path.join(ctx.root, ...made.file.split('/'))));
  const ok = await post(ctx, u('decisions', 'choice'), { title: 'Second', base_sha256: old });
  assert.equal(ok.status, 200, ok.text);
  const after = await read(ctx.root, made.file);
  const stale = await post(ctx, u('decisions', 'choice'), { title: 'Third', base_sha256: old });
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.json.error, 'conflict');
  assert.equal(await read(ctx.root, made.file), after);
  assert.equal((await post(ctx, u('decisions', 'choice'), { title: 'Third', base_sha256: ok.json.sha256 })).status, 200);
  assert.equal((await post(ctx, u('decisions', 'choice'), { title: 'Fourth', base_sha256: 5 })).status, 400);
  assert.equal((await read(ctx.root, made.file)).includes('Fourth'), false);
});

test('POST decisions/:slug: 400 for an unknown key, an empty patch (base alone is empty) and bad values; 404 for an unknown slug, book or an archived decision; 403 without the header', async () => {
  const ctx = await freshBook();
  await post(ctx, u('decisions'), { title: 'Choice', alternatives: [{ key: 'a', text: 'A' }] });
  const s0 = await readAll(ctx.root);
  const bads = [
    { slug: 'other' }, { id: 'x' }, { created: 'x' }, { colour: 'red' }, {}, { base_sha256: 'x' },
    { title: '' }, { title: 'a\nb' }, { status: 'closed' }, { status: 'decided' }, { chosen: 'zzz' }, { chosen: 5 },
    { alternatives: [{ text: '' }] }, { alternatives: [{ key: 'a', text: 'A' }, { key: 'a', text: 'B' }] },
    { implications: 'x' }, { implications: ['a\nb'] }, { links: ['has space'] }, { rationale: 5 },
  ];
  for (const body of bads) assert.equal((await post(ctx, u('decisions', 'choice'), body)).status, 400, JSON.stringify(body));
  assert.equal((await post(ctx, u('decisions', 'choice'), '[1]')).status, 400);
  assert.equal((await post(ctx, u('decisions', 'choice'), { title: 'T' }, { 'content-type': 'application/json' })).status, 403);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), [], 'every refusal wrote nothing');
  assert.equal((await post(ctx, u('decisions', 'no-such'), { title: 'T' })).status, 404);
  assert.equal((await post(ctx, `/api/books/${UNKNOWN_BOOK}/decisions/choice`, { title: 'T' })).status, 404);
  assert.equal((await post(ctx, u('decisions', 'choice', 'archive'), {})).status, 200);
  assert.equal((await post(ctx, u('decisions', 'choice'), { title: 'T' })).status, 404, 'archived');
});

test('POST decisions/:slug/archive: moves the file to archive/, drops it from the list; 404 the second time, for an unknown slug and an unknown book; 403 without the header', async () => {
  const ctx = await freshBook();
  const made = (await post(ctx, u('decisions'), { title: 'Choice' })).json;
  const bytes = await fs.readFile(path.join(ctx.root, ...made.file.split('/')));
  assert.equal((await post(ctx, u('decisions', 'choice', 'archive'), {}, { 'content-type': 'application/json' })).status, 403);
  assert.equal(await exists(ctx.root, made.file), true, 'a refused archive moves nothing');
  const r = await post(ctx, u('decisions', 'choice', 'archive'), {});
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, slug: 'choice', archived: 'archive/planning/decisions/choice.md' });
  assert.equal(await exists(ctx.root, made.file), false);
  assert.ok((await fs.readFile(path.join(ctx.root, 'archive', 'planning', 'decisions', 'choice.md'))).equals(bytes));
  assert.deepEqual((await get(ctx, u('decisions'))).json, { decisions: [] });
  assert.equal((await post(ctx, u('decisions', 'choice', 'archive'), {})).status, 404);
  assert.equal((await post(ctx, u('decisions', 'zzz', 'archive'), {})).status, 404);
  assert.equal((await post(ctx, `/api/books/${UNKNOWN_BOOK}/decisions/choice/archive`, {})).status, 404);
  assert.equal((await post(ctx, u('decisions'), { title: 'Choice' })).json.slug, 'choice-2', 'the archived slug stays taken');
  assert.deepEqual(await errorKeys(ctx.root), []);
});

// ------------------------------------------------------------------------------------------------ inspiration

test('GET inspiration: { images: [] } at first; an uploaded image is listed without a note; the url serves the image bytes', async () => {
  const ctx = await freshBook();
  assert.deepEqual((await get(ctx, u('inspiration'))).json, { images: [] });
  const rel = await uploaded(ctx, 'inspiration', 'storm.png');
  assert.equal(rel, 'assets/inspiration/storm.png');
  const list = await get(ctx, u('inspiration'));
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(Object.keys(list.json), ['images']);
  assert.deepEqual(list.json.images, [{ asset: rel, url: `/api/books/${BOOK}/attachments?path=${encodeURIComponent(rel)}`, caption: '', tags: [], links: [], created: null, note_path: null }]);
  const img = await get(ctx, list.json.images[0].url);
  assert.equal(img.status, 200);
  assert.equal(img.text.length > 0, true);
});

test('POST inspiration/note: writes the note, GET shows caption, tags, links and note_path; the same call again is unchanged; a rewrite replaces the fields', async () => {
  const ctx = await freshBook();
  const rel = await uploaded(ctx, 'inspiration', 'storm.png');
  const r = await post(ctx, u('inspiration', 'note'), { asset: rel, caption: 'Low tide at dusk', tags: ['mood', 'water'], links: ['salt-orchard', SALT_ENTRY] });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, asset: rel, note_path: 'assets/inspiration/storm--png.md' });
  const text = await read(ctx.root, 'assets/inspiration/storm--png.md');
  assert.match(text, /^schema: storyforge\.asset-note\/v1$/m);
  assert.ok(text.includes(sha(PNG)), 'the note records the image sha256');
  const [i] = (await get(ctx, u('inspiration'))).json.images;
  assert.deepEqual({ caption: i.caption, tags: i.tags, links: i.links, note_path: i.note_path }, { caption: 'Low tide at dusk', tags: ['mood', 'water'], links: ['salt-orchard', SALT_ENTRY], note_path: 'assets/inspiration/storm--png.md' });
  assert.match(i.created, /^\d{4}-\d{2}-\d{2}T/);
  const same = await post(ctx, u('inspiration', 'note'), { asset: rel, caption: 'Low tide at dusk', tags: ['mood', 'water'], links: ['salt-orchard', SALT_ENTRY] });
  assert.deepEqual(same.json, { ok: true, asset: rel, note_path: 'assets/inspiration/storm--png.md', unchanged: true });
  const re = await post(ctx, u('inspiration', 'note'), { asset: rel, caption: 'Changed' });
  assert.equal(re.status, 200, re.text);
  const [j] = (await get(ctx, u('inspiration'))).json.images;
  assert.deepEqual([j.caption, j.tags, j.links, j.created], ['Changed', [], [], i.created]);
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('POST inspiration/note: 400 for a bad asset, caption, tags or links; 404 for a missing image or unknown book; 403 without the header; nothing is written', async () => {
  const ctx = await freshBook();
  const rel = await uploaded(ctx, 'inspiration', 'storm.png');
  await uploaded(ctx, 'cover', 'front.png');
  const s0 = await readAll(ctx.root);
  const bads = [
    {}, { asset: 5 }, { asset: 'assets/covers/front.png' }, { asset: 'assets/inspiration/sub/x.png' }, { asset: 'assets/inspiration/notes.txt' }, { asset: 'assets/inspiration/../covers/front.png' }, { asset: 'book.md' },
    { asset: rel, caption: 'c'.repeat(301) }, { asset: rel, caption: 'a\nb' }, { asset: rel, caption: 5 },
    { asset: rel, tags: 'x' }, { asset: rel, tags: [''] }, { asset: rel, tags: ['t'.repeat(41)] }, { asset: rel, tags: Array.from({ length: 31 }, (_, i) => `t${i}`) },
    { asset: rel, links: 'x' }, { asset: rel, links: ['has space'] }, { asset: rel, links: Array.from({ length: 101 }, (_, i) => `l${i}`) },
  ];
  for (const body of bads) assert.equal((await post(ctx, u('inspiration', 'note'), body)).status, 400, JSON.stringify(body).slice(0, 80));
  assert.equal((await post(ctx, u('inspiration', 'note'), '[1]')).status, 400);
  assert.equal((await post(ctx, u('inspiration', 'note'), { asset: rel, caption: 'x' }, { 'content-type': 'application/json' })).status, 403);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
  assert.equal((await post(ctx, u('inspiration', 'note'), { asset: 'assets/inspiration/missing.png', caption: 'x' })).status, 404);
  assert.equal((await post(ctx, `/api/books/${UNKNOWN_BOOK}/inspiration/note`, { asset: rel })).status, 404);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
});

test('POST inspiration/archive: moves the image and its note to archive/ and drops them from the list; 400 for a bad asset; 404 the second time and for an unknown book; 403 without the header', async () => {
  const ctx = await freshBook();
  const rel = await uploaded(ctx, 'inspiration', 'storm.png');
  const keep = await uploaded(ctx, 'inspiration', 'keep.png');
  await post(ctx, u('inspiration', 'note'), { asset: rel, caption: 'soon gone' });
  const noteBytes = await fs.readFile(path.join(ctx.root, 'assets', 'inspiration', 'storm--png.md'));
  const s0 = await readAll(ctx.root);
  for (const body of [{}, { asset: 5 }, { asset: null }, { asset: 'assets/covers/front.png' }, { asset: 'assets/inspiration/notes.txt' }, { asset: 'storm.png' }]) assert.equal((await post(ctx, u('inspiration', 'archive'), body)).status, 400, JSON.stringify(body));
  assert.equal((await post(ctx, u('inspiration', 'archive'), { asset: rel }, { 'content-type': 'application/json' })).status, 403);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), [], 'every refusal moved nothing');
  const r = await post(ctx, u('inspiration', 'archive'), { asset: rel });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, asset: rel, archived: `archive/${rel}` });
  assert.equal(await exists(ctx.root, rel), false);
  assert.equal(await exists(ctx.root, 'assets/inspiration/storm--png.md'), false);
  assert.ok((await fs.readFile(path.join(ctx.root, 'archive', ...rel.split('/')))).equals(PNG));
  assert.ok((await fs.readFile(path.join(ctx.root, 'archive', 'assets', 'inspiration', 'storm--png.md'))).equals(noteBytes));
  assert.deepEqual((await get(ctx, u('inspiration'))).json.images.map((i) => i.asset), [keep]);
  assert.equal((await post(ctx, u('inspiration', 'archive'), { asset: rel })).status, 404);
  assert.equal((await post(ctx, `/api/books/${UNKNOWN_BOOK}/inspiration/archive`, { asset: keep })).status, 404);
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('GET decisions, inspiration and chapters/images: 404 for an unknown book', async () => {
  const ctx = await freshBook();
  for (const rel of ['decisions', 'inspiration', 'chapters/images']) assert.equal((await get(ctx, `/api/books/${UNKNOWN_BOOK}/${rel}`)).status, 404, rel);
});

// ------------------------------------------------------------------------------------------------ chapter images

test('chapter-fields image: set to an uploaded file, GET chapters/images lists it with id, chapter, image and url; null removes it', async () => {
  const ctx = await freshBook();
  assert.deepEqual((await get(ctx, u('chapters', 'images'))).json, { images: [] });
  const rel = await uploaded(ctx, 'chapter', 'opening.png');
  assert.equal(rel, 'assets/chapters/opening.png');
  const file = 'manuscript/act-01-low-water/ch-001-the-drowned-rows/chapter.md';
  const original = await read(ctx.root, file);
  const ok = await post(ctx, u('chapters', '1', 'fields'), { image: rel });
  assert.equal(ok.status, 200, ok.text);
  assert.match(await read(ctx.root, file), /^image: "?assets\/chapters\/opening\.png"?$/m);
  const list = await get(ctx, u('chapters', 'images'));
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(list.json, { images: [{ id: CHAP_ONE, chapter: 1, image: rel, url: `/api/books/${BOOK}/attachments?path=${encodeURIComponent(rel)}` }] });
  assert.deepEqual(await errorKeys(ctx.root), []);
  assert.equal((await post(ctx, u('chapters', '1', 'fields'), { image: null })).status, 200);
  assert.equal(await read(ctx.root, file), original);
  assert.deepEqual((await get(ctx, u('chapters', 'images'))).json, { images: [] });
});

test('chapter-fields image: a chapter without a chapter.md gets one; image with a title in one call; GET lists both chapters', async () => {
  const ctx = await freshBook();
  const a = await uploaded(ctx, 'chapter', 'one.png');
  const b = await uploaded(ctx, 'chapter', 'three.png');
  assert.equal(await exists(ctx.root, 'manuscript/act-02-high-water/ch-003-the-wall/chapter.md'), false);
  assert.equal((await post(ctx, u('chapters', '1', 'fields'), { image: a, title: 'Drowned' })).status, 200);
  assert.equal((await post(ctx, u('chapters', '3', 'fields'), { image: b })).status, 200);
  assert.equal(await exists(ctx.root, 'manuscript/act-02-high-water/ch-003-the-wall/chapter.md'), true);
  const images = (await get(ctx, u('chapters', 'images'))).json.images;
  assert.deepEqual(images.map((i) => [i.chapter, i.image]).sort((x, y) => x[0] - y[0]), [[1, a], [3, b]]);
  assert.equal(images.find((i) => i.chapter === 1).id, CHAP_ONE);
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('chapter-fields image: 400 for a missing file, a path outside assets/, a non-image or a non-string; nothing is written', async () => {
  const ctx = await freshBook();
  await uploaded(ctx, 'chapter', 'opening.png');
  const s0 = await readAll(ctx.root);
  for (const image of ['assets/chapters/missing.png', 'book.md', 'assets/../book.md', '../outside.png', 'assets/chapters/', 5, ['assets/chapters/opening.png'], {}, true]) {
    const r = await post(ctx, u('chapters', '1', 'fields'), { image });
    assert.equal(r.status, 400, `${JSON.stringify(image)}: ${r.text}`);
  }
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
  assert.equal((await post(ctx, u('chapters', '1', 'fields'), { image: 'assets/chapters/opening.png' }, { 'content-type': 'application/json' })).status, 403);
  assert.equal((await post(ctx, u('chapters', '42', 'fields'), { image: 'assets/chapters/opening.png' })).status, 404, 'an unknown chapter');
});

// ------------------------------------------------------------------------------------------------ entries: canon level, facts, states; the rule type

test('entry-fields: canon_level, facts and states are written, listed back by GET codex/entries, and null / [] remove them', async () => {
  const ctx = await freshBook();
  const file = 'codex/locations/salt-orchard.md';
  const original = await read(ctx.root, file);
  const entry = async () => (await get(ctx, u('codex', 'entries'))).json.entries.find((e) => e.id === SALT_ENTRY);
  assert.deepEqual([(await entry()).canon_level, (await entry()).facts, (await entry()).states], [null, [], []]);
  const facts = [{ text: 'Forty-one rows', scene: SCENE }, { text: 'Floods every spring' }];
  const states = [{ name: 'Flooded', to: CHAP_ONE }, { name: 'Drained', from: CHAP_ONE, to: CHAP_TWO, note: 'After the wall falls' }];
  const r = await post(ctx, u('entries', SALT_ENTRY, 'fields'), { canon_level: 'secondary', facts, states });
  assert.equal(r.status, 200, r.text);
  const e = await entry();
  assert.deepEqual([e.canon_level, e.facts, e.states, e.status], ['secondary', facts, states, 'canon']);
  assert.deepEqual(await errorKeys(ctx.root), []);
  const off = await post(ctx, u('entries', SALT_ENTRY, 'fields'), { canon_level: null, facts: [], states: [] });
  assert.equal(off.status, 200, off.text);
  assert.equal(await read(ctx.root, file), original);
});

test('entry-fields: 400 for a canon_level that is not a level (or not a string), and for bad facts or states; nothing is written', async () => {
  const ctx = await freshBook();
  const s0 = await readAll(ctx.root);
  const bads = [
    { canon_level: 'main' }, { canon_level: 'Primary' }, { canon_level: '' }, { canon_level: 5 }, { canon_level: ['primary'] }, { canon_level: true },
    { facts: 'x' }, { facts: [{ text: '' }] }, { facts: [{ text: 'a\nb' }] }, { facts: [{ text: 'x'.repeat(501) }] }, { facts: [{ text: 'ok', scene: CHAP_ONE }] }, { facts: Array.from({ length: 101 }, (_, i) => ({ text: `f${i}` })) },
    { states: 'x' }, { states: [{ name: '' }] }, { states: [{ name: 'S', from: SCENE }] }, { states: [{ name: 'S', to: 'nope' }] }, { states: [{ name: 'S', note: 'n'.repeat(501) }] }, { states: Array.from({ length: 51 }, (_, i) => ({ name: `s${i}` })) },
  ];
  for (const body of bads) assert.equal((await post(ctx, u('entries', SALT_ENTRY, 'fields'), body)).status, 400, JSON.stringify(body).slice(0, 80));
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
  assert.equal((await post(ctx, u('entries', SALT_ENTRY, 'fields'), { canon_level: 'primary' }, { 'content-type': 'application/json' })).status, 403);
});

test('GET codex/types: the built-in rule type is there with Statement and Scope; a rule entry made through the entries route lands in codex/rules/ and is counted', async () => {
  const ctx = await freshBook();
  const types = (await get(ctx, u('codex', 'types'))).json;
  const rule = types.find((t) => t.type === 'rule');
  assert.deepEqual({ name: rule.name, plural: rule.plural, fields: rule.fields, builtin: rule.builtin, defined: rule.defined, count: rule.count }, { name: 'Rule', plural: 'Rules', fields: ['Statement', 'Scope'], builtin: true, defined: false, count: 0 });
  const made = await post(ctx, u('entries'), { type: 'rule', name: 'Salt never rots' });
  assert.equal(made.status, 201, made.text);
  assert.equal(await exists(ctx.root, 'codex/rules/salt-never-rots.md'), true);
  assert.equal((await get(ctx, u('codex', 'types'))).json.find((t) => t.type === 'rule').count, 1);
  assert.deepEqual(await errorKeys(ctx.root), []);
});

// ------------------------------------------------------------------------------------------------ shared mode

test('roles: a viewer, a reviewer, a share link and an anonymous caller are refused every M3 write; an editor and the owner are allowed; refusals change no file', async () => {
  const t = await shared.boot();
  const snap = async () => readAll(t.root);
  await fs.mkdir(path.join(t.root, 'assets', 'inspiration'), { recursive: true });
  await fs.mkdir(path.join(t.root, 'assets', 'chapters'), { recursive: true });
  await fs.writeFile(path.join(t.root, 'assets', 'inspiration', 'storm.png'), PNG);
  await fs.writeFile(path.join(t.root, 'assets', 'chapters', 'opening.png'), PNG);
  const made = await t.call('POST', `/api/books/${BOOK}/decisions`, { cookie: t.c.owner, body: { title: 'Role decision' } });
  assert.equal(made.status, 201, made.text);
  const s1 = await snap();
  const base = `/api/books/${BOOK}`;
  const attempts = (cookie) => [
    ['decision-create', () => t.call('POST', `${base}/decisions`, { cookie, body: { title: 'Intruder' } })],
    ['decision-update', () => t.call('POST', `${base}/decisions/role-decision`, { cookie, body: { title: 'Hijacked' } })],
    ['decision-archive', () => t.call('POST', `${base}/decisions/role-decision/archive`, { cookie, body: {} })],
    ['inspiration-note', () => t.call('POST', `${base}/inspiration/note`, { cookie, body: { asset: 'assets/inspiration/storm.png', caption: 'x' } })],
    ['inspiration-archive', () => t.call('POST', `${base}/inspiration/archive`, { cookie, body: { asset: 'assets/inspiration/storm.png' } })],
    ['entry-fields', () => t.call('POST', `${base}/entries/${SALT_ENTRY}/fields`, { cookie, body: { canon_level: 'primary', facts: [{ text: 'f' }], states: [{ name: 's' }] } })],
    ['chapter-fields', () => t.call('POST', `${base}/chapters/1/fields`, { cookie, body: { image: 'assets/chapters/opening.png' } })],
  ];
  for (const [who, cookie] of [['viewer', t.c.viewer], ['reviewer', t.c.reviewer], ['share', t.c.share], ['export share', t.c.exportShare], ['anonymous', undefined]]) {
    for (const [name, attempt] of attempts(cookie)) {
      const r = await attempt();
      assert.equal(r.status, who === 'anonymous' ? 401 : 403, `${who} ${name}: ${r.text}`);
    }
  }
  assert.deepEqual(changedPaths(s1, await snap()), [], 'no refusal wrote anything');

  for (const who of ['editor', 'owner']) {
    const c = await t.call('POST', `${base}/decisions`, { cookie: t.c[who], body: { title: `By ${who}` } });
    assert.equal(c.status, 201, `${who} create: ${c.text}`);
    assert.equal((await t.call('POST', `${base}/decisions/${c.json.slug}`, { cookie: t.c[who], body: { question: 'Why?' } })).status, 200, `${who} update`);
    assert.equal((await t.call('POST', `${base}/decisions/${c.json.slug}/archive`, { cookie: t.c[who], body: {} })).status, 200, `${who} archive`);
    assert.equal((await t.call('POST', `${base}/inspiration/note`, { cookie: t.c[who], body: { asset: 'assets/inspiration/storm.png', caption: `by ${who}` } })).status, 200, `${who} note`);
    assert.equal((await t.call('POST', `${base}/entries/${SALT_ENTRY}/fields`, { cookie: t.c[who], body: { canon_level: who === 'owner' ? 'primary' : 'tentative' } })).status, 200, `${who} entry-fields`);
    assert.equal((await t.call('POST', `${base}/chapters/1/fields`, { cookie: t.c[who], body: { image: 'assets/chapters/opening.png' } })).status, 200, `${who} chapter-fields`);
  }
  assert.equal((await t.call('POST', `${base}/inspiration/archive`, { cookie: t.c.editor, body: { asset: 'assets/inspiration/storm.png' } })).status, 200, 'editor archive');
  assert.deepEqual(await errorKeys(t.root), []);
});

test('shared mode: the M3 GETs are open to every member role and refused to a share link and to anonymous callers, with no content in the refusal', async () => {
  const t = await shared.boot();
  await fs.mkdir(path.join(t.root, 'assets', 'inspiration'), { recursive: true });
  await fs.writeFile(path.join(t.root, 'assets', 'inspiration', 'storm.png'), PNG);
  const base = `/api/books/${BOOK}`;
  const made = await t.call('POST', `${base}/decisions`, { cookie: t.c.editor, body: { title: 'Shared decision' } });
  assert.equal(made.status, 201, made.text);
  const note = await t.call('POST', `${base}/inspiration/note`, { cookie: t.c.editor, body: { asset: 'assets/inspiration/storm.png', caption: 'Shared caption' } });
  assert.equal(note.status, 200, note.text);
  const set = await t.call('POST', `${base}/chapters/1/fields`, { cookie: t.c.editor, body: { image: 'assets/inspiration/storm.png' } });
  assert.equal(set.status, 200, set.text);

  for (const role of ['owner', 'editor', 'editor2', 'reviewer', 'viewer']) {
    const d = await t.call('GET', `${base}/decisions`, { cookie: t.c[role] });
    assert.equal(d.status, 200, `${role} decisions: ${d.text}`);
    assert.deepEqual(d.json.decisions.map((x) => x.slug), ['shared-decision'], role);
    const i = await t.call('GET', `${base}/inspiration`, { cookie: t.c[role] });
    assert.equal(i.status, 200, `${role} inspiration: ${i.text}`);
    assert.deepEqual(i.json.images.map((x) => [x.asset, x.caption]), [['assets/inspiration/storm.png', 'Shared caption']], role);
    const c = await t.call('GET', `${base}/chapters/images`, { cookie: t.c[role] });
    assert.equal(c.status, 200, `${role} chapter images: ${c.text}`);
    assert.deepEqual(c.json.images.map((x) => [x.chapter, x.image]), [[1, 'assets/inspiration/storm.png']], role);
  }
  for (const [who, cookie] of [['share', t.c.share], ['export share', t.c.exportShare]]) {
    for (const rel of ['decisions', 'inspiration', 'chapters/images']) {
      const r = await t.call('GET', `${base}/${rel}`, { cookie });
      assert.equal(r.status, 403, `${who} ${rel}: ${r.text}`);
      assert.equal(r.text.includes('Shared decision') || r.text.includes('Shared caption') || r.text.includes('storm.png'), false, 'no content leaks in the refusal');
    }
  }
  for (const rel of ['decisions', 'inspiration', 'chapters/images']) assert.equal((await t.call('GET', `${base}/${rel}`)).status, 401, `anonymous ${rel}`);
});
