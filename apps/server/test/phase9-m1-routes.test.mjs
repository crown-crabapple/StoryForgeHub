// v3 Phase 9 M1 routes, personal mode over a copy of salt-orchard (and shared mode for the role checks):
//   POST /api/books/:b/tasks/:id/priority      { priority: high | medium | low | null, base_sha256? }     route task-priority, class write
//   POST /api/books/:b/assets?for=cover|inspiration|chapter|entry&name=<file>   raw image bytes, 10 MB max   route asset-upload, class write
//   PUT  /api/books/:b/metadata                the new keys: draft_version, word_target, planned_chapters, planned_scenes, milestones, cover
//   POST /api/books/:b/entries/:id/fields      { image }        POST /api/books/:b/notes/:id/fields   { stage, priority }
//   GET  /api/books and /api/books/:id         carry draft_version, planned_chapters, planned_scenes, milestones
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { validate } from '../../../packages/format/src/index.mjs';
import { MAX_IMAGE_UPLOAD_BYTES } from '../src/server.mjs';
import { WRITE_CLASSES } from '../src/policy.mjs';
import { matchWriteRoute } from '../src/router.mjs';
import { BOOK, closeAll, freshBook, readAll, send } from './move-helpers.mjs';
import * as shared from './shared-helpers.mjs';

after(async () => {
  await closeAll();
  await shared.closeAll();
});

const TIDES = 'note_01S50000000000000000000011';
const PLAN = 'note_01S50000000000000000000010';
const SALT_ENTRY = 'entry_01S5000000000000000000000M';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const u = (...p) => `/api/books/${BOOK}/${p.join('/')}`;
const UP = { 'x-storyforge': '1', 'content-type': 'image/png' };

/** Raw request with a Buffer body; tolerates a server that answers (413) before it has read the whole body. */
function raw(port, method, pathname, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const h = { Host: `127.0.0.1:${port}`, ...headers };
    if (body !== undefined) h['content-length'] = body.length;
    let done = false;
    const finish = (v) => {
      if (!done) {
        done = true;
        resolve(v);
      }
    };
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
        finish({ status: res.statusCode, text, json });
      });
      res.on('error', () => {});
    });
    req.on('error', (e) => {
      if (!done) reject(e);
    });
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const upload = (port, query, body = PNG, headers = UP) => raw(port, 'POST', `${u('assets')}?${query}`, { headers, body });
const read = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const exists = (root, rel) => fs.stat(path.join(root, ...rel.split('/'))).then(() => true, () => false);
/** Every file of the book except receipts and .storyforge: path -> Buffer (see move-helpers readAll). */
const changedPaths = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((p) => !a.has(p) || !b.has(p) || !a.get(p).equals(b.get(p))).sort();
const errorKeys = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code}|${d.file}|${d.location}`);

// ------------------------------------------------------------------------------------------------ router and policy

test('router: the two new routes match and are classified write', () => {
  const p = matchWriteRoute('POST', `/api/books/${BOOK}/tasks/note_X/priority`);
  assert.equal(p?.route, 'task-priority');
  assert.equal(p.taskId, 'note_X');
  assert.equal(WRITE_CLASSES['task-priority'], 'write');
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/assets`)?.route, 'asset-upload');
  assert.equal(WRITE_CLASSES['asset-upload'], 'write');
  assert.equal(matchWriteRoute('GET', `/api/books/${BOOK}/assets`), null, 'uploads are POST only');
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/assets/x`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/tasks/note_X/priority/extra`), null);
  assert.equal(matchWriteRoute('PUT', `/api/books/${BOOK}/tasks/note_X/priority`), null);
});

// ------------------------------------------------------------------------------------------------ task priority

async function withTask(ctx) {
  const made = await send(ctx.port, 'POST', u('tasks'), { body: { title: 'Fix the eyes' } });
  assert.equal(made.status, 201, made.text);
  return made.json;
}

test('task-priority: set, replace and remove by id or slug; one line of the task file changes; the list and the task carry it', async () => {
  const ctx = await freshBook();
  const task = await withTask(ctx);
  const s0 = await readAll(ctx.root);
  const set = await send(ctx.port, 'POST', u('tasks', task.id, 'priority'), { body: { priority: 'high' } });
  assert.equal(set.status, 200, set.text);
  assert.deepEqual([set.json.ok, set.json.id, set.json.slug, set.json.priority], [true, task.id, task.slug, 'high']);
  const s1 = await readAll(ctx.root);
  assert.deepEqual(changedPaths(s0, s1).filter((p) => !p.startsWith('provenance/')), [task.file], 'only the task file changed');
  const before = s0.get(task.file).toString('utf8');
  const after = s1.get(task.file).toString('utf8');
  assert.equal(after, before.replace(/^status: open\n/m, 'status: open\npriority: high\n'));
  assert.equal((await send(ctx.port, 'GET', u('tasks'))).json.tasks[0].priority, 'high');
  assert.equal((await send(ctx.port, 'GET', u('tasks', task.id))).json.task.priority, 'high');
  const replaced = await send(ctx.port, 'POST', u('tasks', task.slug, 'priority'), { body: { priority: 'low' } });
  assert.equal(replaced.status, 200, replaced.text);
  assert.equal((await send(ctx.port, 'GET', u('tasks'))).json.tasks[0].priority, 'low');
  const removed = await send(ctx.port, 'POST', u('tasks', task.id, 'priority'), { body: { priority: null } });
  assert.equal(removed.status, 200, removed.text);
  assert.equal(removed.json.priority, null);
  assert.equal((await send(ctx.port, 'GET', u('tasks'))).json.tasks[0].priority, null);
  assert.equal(await read(ctx.root, task.file), before, 'back to the original bytes');
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('task-priority: a status change keeps the priority; base_sha256 of the current file works, a stale one is 409 and writes nothing', async () => {
  const ctx = await freshBook();
  const task = await withTask(ctx);
  const original = await fs.readFile(path.join(ctx.root, ...task.file.split('/')));
  assert.equal((await send(ctx.port, 'POST', u('tasks', task.id, 'priority'), { body: { priority: 'medium', base_sha256: sha(original) } })).status, 200);
  assert.equal((await send(ctx.port, 'POST', u('tasks', task.id, 'status'), { body: { status: 'doing' } })).status, 200);
  const text = await read(ctx.root, task.file);
  assert.match(text, /^status: doing$/m);
  assert.match(text, /^priority: medium$/m);
  const stale = await send(ctx.port, 'POST', u('tasks', task.id, 'priority'), { body: { priority: 'high', base_sha256: sha(original) } });
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.json.error, 'conflict');
  assert.equal(await read(ctx.root, task.file), text);
});

test('task-priority: 400 for a missing or bad priority and a non-string base_sha256; 404 for an unknown task or book; 403 without the write headers', async () => {
  const ctx = await freshBook();
  const task = await withTask(ctx);
  const s0 = await readAll(ctx.root);
  for (const body of [{}, { priority: 'urgent' }, { priority: 'High' }, { priority: '' }, { priority: 1 }, { priority: true }, { priority: 'high', base_sha256: 5 }, { base_sha256: 'x' }]) {
    const r = await send(ctx.port, 'POST', u('tasks', task.id, 'priority'), { body });
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  assert.equal((await send(ctx.port, 'POST', u('tasks', task.id, 'priority'), { body: '[1]' })).status, 400, 'not an object');
  assert.equal((await send(ctx.port, 'POST', u('tasks', 'note_01ZZZZZZZZZZZZZZZZZZZZZZZZ', 'priority'), { body: { priority: 'high' } })).status, 404);
  assert.equal((await send(ctx.port, 'POST', u('tasks', 'no-such-slug', 'priority'), { body: { priority: 'high' } })).status, 404);
  assert.equal((await send(ctx.port, 'POST', `/api/books/book_01S5ZZZZZZZZZZZZZZZZZZZZZZ/tasks/${task.id}/priority`, { body: { priority: 'high' } })).status, 404);
  assert.equal((await send(ctx.port, 'POST', u('tasks', task.id, 'priority'), { body: { priority: 'high' }, headers: { 'content-type': 'application/json' } })).status, 403, 'no x-storyforge header');
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), [], 'every refusal wrote nothing');
});

// ------------------------------------------------------------------------------------------------ asset upload

test('asset-upload: 201 with the stored path for each purpose; the bytes are on disk; a taken name gets -2', async () => {
  const ctx = await freshBook();
  const s0 = await readAll(ctx.root);
  const dirs = { cover: 'assets/covers', inspiration: 'assets/inspiration', chapter: 'assets/chapters', entry: 'assets/entries' };
  for (const [purpose, dir] of Object.entries(dirs)) {
    const r = await upload(ctx.port, `for=${purpose}&name=${encodeURIComponent('My Pic.png')}`);
    assert.equal(r.status, 201, `${purpose}: ${r.text}`);
    assert.equal(r.json.ok, true);
    assert.match(r.json.path, new RegExp(`^${dir}/[^/]+\\.png$`));
    assert.equal(typeof r.json.name, 'string');
    assert.ok((await fs.readFile(path.join(ctx.root, ...r.json.path.split('/')))).equals(PNG), 'the bytes are stored as sent');
  }
  const a = await upload(ctx.port, 'for=cover&name=front.png');
  const b = await upload(ctx.port, 'for=cover&name=front.png');
  assert.equal(a.json.path, 'assets/covers/front.png');
  assert.equal(b.json.path, 'assets/covers/front-2.png');
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)).filter((p) => !p.startsWith('provenance/') && !p.startsWith('assets/')), [], 'nothing outside assets/ changed');
});

test('asset-upload: 403 without x-storyforge or without a content-type; nothing is stored', async () => {
  const ctx = await freshBook();
  assert.equal((await upload(ctx.port, 'for=cover&name=a.png', PNG, { 'content-type': 'image/png' })).status, 403);
  assert.equal((await upload(ctx.port, 'for=cover&name=a.png', PNG, { 'x-storyforge': '1' })).status, 403);
  assert.equal((await upload(ctx.port, 'for=cover&name=a.png', PNG, {})).status, 403);
  assert.equal(await exists(ctx.root, 'assets/covers/a.png'), false);
});

test('asset-upload: 400 for a missing, unknown or attachment-only `for`, a `note` param, or no name; nothing is stored', async () => {
  const ctx = await freshBook();
  for (const q of ['name=a.png', 'for=&name=a.png', 'for=research&name=a.png', 'for=canvas&name=a.png', 'for=elsewhere&name=a.png', 'for=COVER&name=a.png', 'for=cover&name=a.png&note=note_X', 'for=cover', 'for=cover&name=']) {
    const r = await upload(ctx.port, q);
    assert.equal(r.status, 400, `${q}: ${r.text}`);
  }
  assert.equal(await exists(ctx.root, 'assets'), false, 'no assets folder was made');
});

test('asset-upload: 415 for a non-image (pdf, text, a text file renamed .png, svg); nothing is stored', async () => {
  const ctx = await freshBook();
  const cases = [['doc.pdf', Buffer.from('%PDF-1.4\n')], ['notes.txt', Buffer.from('hello')], ['fake.png', Buffer.from('this is not a png')], ['wrong.jpg', PNG], ['logo.svg', Buffer.from('<svg/>')]];
  for (const [name, body] of cases) {
    const r = await upload(ctx.port, `for=cover&name=${name}`, body);
    assert.equal(r.status, 415, `${name}: ${r.text}`);
    assert.equal(r.json.code, 'UNSUPPORTED_TYPE');
  }
  assert.equal(await exists(ctx.root, 'assets'), false);
});

test('asset-upload: over 10 MB is 413 and nothing is stored; exactly 10 MB is stored; the 25 MB attachments limit is not the image limit', async () => {
  const ctx = await freshBook();
  assert.equal(MAX_IMAGE_UPLOAD_BYTES, 10 * 1024 * 1024);
  const over = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 1 - PNG.length)]);
  const r = await upload(ctx.port, 'for=cover&name=big.png', over);
  assert.equal(r.status, 413, r.text);
  assert.equal(r.json?.code, 'TOO_LARGE');
  assert.equal(await exists(ctx.root, 'assets/covers/big.png'), false);
  const exact = Buffer.concat([PNG, Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES - PNG.length)]);
  const ok = await upload(ctx.port, 'for=cover&name=exact.png', exact);
  assert.equal(ok.status, 201, ok.text);
  // the same size is fine for a research attachment (limit 25 MB)
  const att = await raw(ctx.port, 'POST', `${u('attachments')}?name=big.pdf`, { headers: { 'x-storyforge': '1', 'content-type': 'application/pdf' }, body: Buffer.alloc(MAX_IMAGE_UPLOAD_BYTES + 1024, 1) });
  assert.equal(att.status, 201, att.text);
});

test('asset-upload: 404 for an unknown book; the existing attachments route still refuses for=cover (400) and stores research files as before', async () => {
  const ctx = await freshBook();
  const r = await raw(ctx.port, 'POST', `/api/books/book_01S5ZZZZZZZZZZZZZZZZZZZZZZ/assets?for=cover&name=a.png`, { headers: UP, body: PNG });
  assert.equal(r.status, 404);
  const att = await raw(ctx.port, 'POST', `${u('attachments')}?name=a.png&for=cover`, { headers: UP, body: PNG });
  assert.equal(att.status, 400, 'for=cover belongs to /assets');
  const ok = await raw(ctx.port, 'POST', `${u('attachments')}?name=tides.pdf`, { headers: { 'x-storyforge': '1', 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.4\n') });
  assert.equal(ok.status, 201, ok.text);
  assert.equal(ok.json.path, 'assets/research/tides.pdf');
});

// ------------------------------------------------------------------------------------------------ metadata

const put = (ctx, patch, base) => ctx.bookSha().then((cur) => send(ctx.port, 'PUT', u('metadata'), { body: { base_sha256: base ?? cur, ...patch } }));
async function metaBook() {
  const ctx = await freshBook();
  ctx.bookSha = async () => sha(await fs.readFile(path.join(ctx.root, 'book.md')));
  return ctx;
}

test('metadata: the new keys are written; the summaries carry them (list and one book); null / absent when unset', async () => {
  const ctx = await metaBook();
  const unset = (await send(ctx.port, 'GET', u(''))).json;
  const book0 = (await send(ctx.port, 'GET', '/api/books')).json.find((b) => b.id === BOOK);
  for (const b of [unset, book0]) {
    assert.equal(b.draft_version, null);
    assert.equal(b.planned_chapters, null);
    assert.equal(b.planned_scenes, null);
    assert.equal(b.milestones, null);
  }
  const milestones = { outline: { done: true, done_at: '2026-01-05' }, first_draft: { done: false, target: '2026-06-30' } };
  const r = await put(ctx, { draft_version: 'Draft 2', planned_chapters: 30, planned_scenes: '120', word_target: 85000, milestones });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([...r.json.changed].sort(), ['draft_version', 'milestones', 'planned_chapters', 'planned_scenes', 'word_target']);
  assert.equal(r.json.sha256, await ctx.bookSha());
  const text = await read(ctx.root, 'book.md');
  assert.match(text, /^planned_chapters: 30$/m);
  assert.match(text, /^planned_scenes: 120$/m);
  assert.match(text, /^word_target: 85000$/m);
  assert.match(text, /^draft_version: Draft 2$/m);
  assert.equal(text.split('\n').filter((l) => l.startsWith('milestones:')).length, 1, 'one JSON line');
  assert.deepEqual((await validate(ctx.root)).diagnostics.filter((d) => d.file === 'book.md'), []);
  const want = { draft_version: 'Draft 2', planned_chapters: 30, planned_scenes: 120, milestones };
  const pick = (b) => ({ draft_version: b.draft_version, planned_chapters: b.planned_chapters, planned_scenes: b.planned_scenes, milestones: b.milestones });
  assert.deepEqual(pick((await send(ctx.port, 'GET', u(''))).json), want, 'GET /api/books/:id');
  assert.deepEqual(pick((await send(ctx.port, 'GET', '/api/books')).json.find((b) => b.id === BOOK)), want, 'GET /api/books');
  assert.equal((await send(ctx.port, 'POST', '/api/index/rebuild', { body: {} })).status, 200);
  assert.deepEqual(pick((await send(ctx.port, 'GET', u(''))).json), want, 'GET /api/books/:id from the index');
  assert.deepEqual(pick((await send(ctx.port, 'GET', '/api/books')).json.find((b) => b.id === BOOK)), want, 'GET /api/books from the index');
  // rewriting the same values changes nothing; removal brings the nulls back
  const before = await read(ctx.root, 'book.md');
  const same = await put(ctx, { draft_version: 'Draft 2', planned_chapters: 30, milestones });
  assert.equal(same.status, 200);
  assert.deepEqual(same.json.changed, []);
  assert.equal(await read(ctx.root, 'book.md'), before);
  const gone = await put(ctx, { draft_version: '', planned_chapters: null, planned_scenes: '', milestones: {} });
  assert.equal(gone.status, 200, gone.text);
  assert.deepEqual(pick((await send(ctx.port, 'GET', u(''))).json), { draft_version: null, planned_chapters: null, planned_scenes: null, milestones: null });
});

test('metadata: cover set to an uploaded image works; a missing file, a path outside assets/ or a non-image is 400 field cover; "" removes it', async () => {
  const ctx = await metaBook();
  const up = await upload(ctx.port, 'for=cover&name=front.png');
  assert.equal(up.status, 201, up.text);
  const before = await read(ctx.root, 'book.md');
  for (const cover of ['assets/covers/missing.png', 'book.md', 'assets/../book.md', 'assets/covers/front.txt', '/etc/passwd.png']) {
    const r = await put(ctx, { cover });
    assert.equal(r.status, 400, `${cover}: ${r.text}`);
    assert.equal(r.json.field, 'cover', cover);
  }
  assert.equal(await read(ctx.root, 'book.md'), before);
  const ok = await put(ctx, { cover: up.json.path });
  assert.equal(ok.status, 200, ok.text);
  assert.match(await read(ctx.root, 'book.md'), /^cover: assets\/covers\/front\.png$/m);
  const book = (await send(ctx.port, 'GET', u(''))).json;
  assert.equal(book.cover_state, 'image');
  assert.match(book.cover_url, /^\/api\/books\/[^/]+\/cover\?v=[0-9a-f]{8}$/);
  const off = await put(ctx, { cover: '' });
  assert.equal(off.status, 200, off.text);
  assert.doesNotMatch(await read(ctx.root, 'book.md'), /^cover:/m);
});

test('metadata: 400 with the field for bad new values (planned 0, draft_version too long, bad milestone); nothing is written', async () => {
  const ctx = await metaBook();
  const before = await read(ctx.root, 'book.md');
  const cases = [
    [{ planned_chapters: 0 }, 'planned_chapters'],
    [{ planned_scenes: -4 }, 'planned_scenes'],
    [{ planned_chapters: 'many' }, 'planned_chapters'],
    [{ word_target: -1 }, 'word_target'],
    [{ draft_version: 'x'.repeat(33) }, 'draft_version'],
    [{ draft_version: 'a\nb' }, 'draft_version'],
    [{ milestones: { proofreading: { done: true } } }, 'milestones'],
    [{ milestones: { outline: { done: 'yes' } } }, 'milestones'],
    [{ milestones: { outline: { done: true, done_at: '2026-02-30' } } }, 'milestones'],
    [{ milestones: { outline: { done: true, colour: 'red' } } }, 'milestones'],
  ];
  for (const [patch, field] of cases) {
    const r = await put(ctx, patch);
    assert.equal(r.status, 400, JSON.stringify(patch));
    assert.equal(r.json.code, 'BAD_ARGS');
    assert.equal(r.json.field, field, JSON.stringify(patch));
  }
  assert.equal(await read(ctx.root, 'book.md'), before);
});

test('metadata: word_target 0 is accepted; a stale base_sha256 is 409 and writes nothing', async () => {
  const ctx = await metaBook();
  const stale = await ctx.bookSha();
  assert.equal((await put(ctx, { word_target: 0 })).status, 200);
  assert.match(await read(ctx.root, 'book.md'), /^word_target: 0$/m);
  const before = await read(ctx.root, 'book.md');
  const r = await put(ctx, { planned_chapters: 12 }, stale);
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'CONFLICT');
  assert.equal(await read(ctx.root, 'book.md'), before);
});

// ------------------------------------------------------------------------------------------------ entry image, note stage and priority

test('entry-fields: image set to an uploaded file, 400 for a missing or outside path, null removes', async () => {
  const ctx = await freshBook();
  const up = await upload(ctx.port, 'for=entry&name=orchard.png');
  assert.equal(up.status, 201, up.text);
  const file = 'codex/locations/salt-orchard.md';
  const original = await read(ctx.root, file);
  const bad = await send(ctx.port, 'POST', u('entries', SALT_ENTRY, 'fields'), { body: { image: 'assets/entries/missing.png' } });
  assert.equal(bad.status, 400, bad.text);
  assert.equal((await send(ctx.port, 'POST', u('entries', SALT_ENTRY, 'fields'), { body: { image: 'book.md' } })).status, 400);
  assert.equal((await send(ctx.port, 'POST', u('entries', SALT_ENTRY, 'fields'), { body: { image: 'assets/../book.md' } })).status, 400);
  assert.equal(await read(ctx.root, file), original);
  const ok = await send(ctx.port, 'POST', u('entries', SALT_ENTRY, 'fields'), { body: { image: up.json.path } });
  assert.equal(ok.status, 200, ok.text);
  assert.match(await read(ctx.root, file), /^image: "?assets\/entries\/orchard\.png"?$/m);
  assert.deepEqual(await errorKeys(ctx.root), []);
  const off = await send(ctx.port, 'POST', u('entries', SALT_ENTRY, 'fields'), { body: { image: null } });
  assert.equal(off.status, 200, off.text);
  assert.equal(await read(ctx.root, file), original);
});

test('note-fields: stage and priority on a research note show in the notes list; null removes; a bad value is 400; a doc is refused', async () => {
  const ctx = await freshBook();
  const list = async () => (await send(ctx.port, 'GET', u('notes'))).json.notes;
  const find = async (id) => (await list()).find((n) => n.id === id);
  assert.deepEqual([(await find(TIDES)).stage, (await find(TIDES)).priority], [null, null]);
  const r = await send(ctx.port, 'POST', u('notes', TIDES, 'fields'), { body: { stage: 'explore', priority: 'high' } });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual([(await find(TIDES)).stage, (await find(TIDES)).priority], ['explore', 'high']);
  assert.deepEqual(await errorKeys(ctx.root), []);
  const some = await send(ctx.port, 'POST', u('notes', TIDES, 'fields'), { body: { stage: null } });
  assert.equal(some.status, 200, some.text);
  assert.deepEqual([(await find(TIDES)).stage, (await find(TIDES)).priority], [null, 'high']);
  const s0 = await readAll(ctx.root);
  for (const body of [{ stage: 'done' }, { priority: 'urgent' }]) assert.equal((await send(ctx.port, 'POST', u('notes', TIDES, 'fields'), { body })).status, 400, JSON.stringify(body));
  const doc = await send(ctx.port, 'POST', u('notes', PLAN, 'fields'), { body: { stage: 'idea' } });
  assert.equal(doc.status, 400, doc.text);
  assert.match(doc.text, /a doc has no stage/);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
  assert.equal((await find(PLAN)).stage, null);
});

// ------------------------------------------------------------------------------------------------ roles (shared mode)

test('roles: a viewer, a reviewer, a share link and an anonymous caller are refused the new writes; an editor and the owner are allowed; refusals change no file', async () => {
  const t = await shared.boot();
  const snap = async () => readAll(t.root);
  const s0 = await snap();
  const taskMade = await t.call('POST', `/api/books/${BOOK}/tasks`, { cookie: t.c.owner, body: { title: 'Role task' } });
  assert.equal(taskMade.status, 201, taskMade.text);
  const task = taskMade.json;
  const s1 = await snap();
  const imageHeaders = { 'content-type': 'image/png' };
  const attempts = (cookie) => [
    () => t.call('POST', `/api/books/${BOOK}/tasks/${task.id}/priority`, { cookie, body: { priority: 'high' } }),
    () => t.call('POST', `/api/books/${BOOK}/assets?for=cover&name=a.png`, { cookie, body: 'png', headers: imageHeaders }),
    () => t.call('PUT', `/api/books/${BOOK}/metadata`, { cookie, body: { base_sha256: 'x', planned_chapters: 9, milestones: { outline: { done: true } } } }),
    () => t.call('POST', `/api/books/${BOOK}/entries/${SALT_ENTRY}/fields`, { cookie, body: { image: 'assets/entries/a.png' } }),
    () => t.call('POST', `/api/books/${BOOK}/notes/${TIDES}/fields`, { cookie, body: { stage: 'idea' } }),
  ];
  for (const [who, cookie] of [['viewer', t.c.viewer], ['reviewer', t.c.reviewer], ['share', t.c.share], ['export share', t.c.exportShare], ['anonymous', undefined]]) {
    for (const [i, attempt] of attempts(cookie).entries()) {
      const r = await attempt();
      assert.equal(r.status, who === 'anonymous' ? 401 : 403, `${who} #${i}: ${r.text}`);
    }
  }
  assert.deepEqual(changedPaths(s1, await snap()), [], 'no refusal wrote anything');
  assert.equal(await exists(t.root, 'assets'), false);

  // an editor and the owner may
  for (const who of ['editor', 'owner']) {
    const pr = await t.call('POST', `/api/books/${BOOK}/tasks/${task.id}/priority`, { cookie: t.c[who], body: { priority: who === 'owner' ? 'low' : 'high' } });
    assert.equal(pr.status, 200, `${who}: ${pr.text}`);
    const up = await t.call('POST', `/api/books/${BOOK}/assets?for=cover&name=${who}.png`, { cookie: t.c[who], body: '', headers: imageHeaders });
    assert.notEqual(up.status, 403, `${who} is not refused the upload: ${up.status} ${up.text}`);
  }
  assert.match(await read(t.root, task.file), /^priority: low$/m);
  const book = await t.call('GET', `/api/books/${BOOK}`, { cookie: t.c.viewer });
  assert.equal(book.status, 200);
  assert.ok('milestones' in book.json && 'planned_chapters' in book.json && 'draft_version' in book.json, 'a viewer still reads the new summary fields');
  void s0;
});
