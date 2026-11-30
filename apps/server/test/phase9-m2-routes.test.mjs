// v3 Phase 9 M2 routes, personal mode over a copy of salt-orchard (and shared mode for the role checks):
//   GET  /api/books/:b/passes                  { passes }               GET /api/books/:b/review/deferred   { deferred }
//   POST /api/books/:b/passes                  { title, goals? }        route pass-create   201 { ok, id, slug, file }
//   POST /api/books/:b/passes/:slug            patch + base_sha256?     route pass-update   409 on a stale base
//   POST /api/books/:b/passes/:slug/archive                             route pass-archive
//   POST /api/books/:b/review/defer | reopen   { ref }                  routes review-defer / review-reopen (by = the account id in shared mode, 'local' otherwise)
//   GET  /api/books/:id                        chapter nodes carry `id` when the chapter has a chapter.md
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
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

const CHAP_ONE = 'chap_01S5000000000000000000000E';
const REF_A = 'task:fix-arrival-eyes';
const REF_B = 'suggestion:sug_01ABC';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const u = (...p) => `/api/books/${BOOK}/${p.join('/')}`;
const read = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const exists = (root, rel) => fs.stat(path.join(root, ...rel.split('/'))).then(() => true, () => false);
const changedPaths = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((p) => !a.has(p) || !b.has(p) || !a.get(p).equals(b.get(p))).sort();
const errorKeys = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code}|${d.file}|${d.location}`);

// ------------------------------------------------------------------------------------------------ router and policy

test('router: the five write routes match, carry their slug, and are classified write', () => {
  const create = matchWriteRoute('POST', `/api/books/${BOOK}/passes`);
  assert.equal(create?.route, 'pass-create');
  assert.equal(create.bookId, BOOK);
  const update = matchWriteRoute('POST', `/api/books/${BOOK}/passes/my-pass`);
  assert.deepEqual([update?.route, update.slug], ['pass-update', 'my-pass']);
  const archive = matchWriteRoute('POST', `/api/books/${BOOK}/passes/my-pass/archive`);
  assert.deepEqual([archive?.route, archive.slug], ['pass-archive', 'my-pass']);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/review/defer`)?.route, 'review-defer');
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/review/reopen`)?.route, 'review-reopen');
  for (const route of ['pass-create', 'pass-update', 'pass-archive', 'review-defer', 'review-reopen']) assert.equal(WRITE_CLASSES[route], 'write', route);
  // things that must not match
  assert.equal(matchWriteRoute('GET', `/api/books/${BOOK}/passes`), null);
  assert.equal(matchWriteRoute('PUT', `/api/books/${BOOK}/passes/my-pass`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/passes/my-pass/archive/x`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/passes/my-pass/other`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/review/other`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/review/defer/x`), null);
  assert.equal(matchWriteRoute('GET', `/api/books/${BOOK}/review/defer`), null);
});

// ------------------------------------------------------------------------------------------------ passes

test('GET passes: { passes: [] } when there are none; a created pass is listed with its fields; the list is newest first', async () => {
  const ctx = await freshBook();
  const empty = await send(ctx.port, 'GET', u('passes'));
  assert.equal(empty.status, 200, empty.text);
  assert.deepEqual(empty.json, { passes: [] });
  const made = await send(ctx.port, 'POST', u('passes'), { body: { title: 'Continuity sweep', goals: [{ text: 'Check eyes', done: true }, { text: 'Tide table' }] } });
  assert.equal(made.status, 201, made.text);
  assert.deepEqual(made.json, { ok: true, id: made.json.id, slug: 'continuity-sweep', file: 'planning/passes/continuity-sweep.md' });
  assert.match(made.json.id, /^note_[0-9A-Z]{26}$/);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal((await send(ctx.port, 'POST', u('passes'), { body: { title: 'Later pass' } })).status, 201);
  const list = await send(ctx.port, 'GET', u('passes'));
  assert.equal(list.status, 200);
  assert.deepEqual(Object.keys(list.json), ['passes']);
  assert.deepEqual(list.json.passes.map((p) => p.slug), ['later-pass', 'continuity-sweep']);
  const p = list.json.passes[1];
  assert.deepEqual([p.title, p.status, p.goals, p.chapters_reviewed, p.items], ['Continuity sweep', 'active', [{ text: 'Check eyes', done: true }, { text: 'Tide table', done: false }], [], []]);
  assert.match(p.created, /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(p.sha256, sha(await fs.readFile(path.join(ctx.root, ...made.json.file.split('/')))));
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('POST passes: 400 for a missing or bad title and bad goals, 404 for an unknown book, 403 without the write header; nothing is written', async () => {
  const ctx = await freshBook();
  const s0 = await readAll(ctx.root);
  for (const body of [{}, { title: '' }, { title: 'a\nb' }, { title: 'x'.repeat(121) }, { title: 5 }, { title: 'T', goals: 'x' }, { title: 'T', goals: [{ text: '' }] }, { title: 'T', goals: [{ text: 'a', done: 'y' }] }, { title: 'T', goals: Array.from({ length: 31 }, (_, i) => ({ text: `g${i}` })) }]) {
    const r = await send(ctx.port, 'POST', u('passes'), { body });
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
  }
  assert.equal((await send(ctx.port, 'POST', u('passes'), { body: '[1]' })).status, 400, 'not an object');
  assert.equal((await send(ctx.port, 'POST', `/api/books/${UNKNOWN_BOOK}/passes`, { body: { title: 'T' } })).status, 404);
  assert.equal((await send(ctx.port, 'POST', u('passes'), { body: { title: 'T' }, headers: { 'content-type': 'application/json' } })).status, 403);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
});

test('POST passes/:slug: each field changes; the answer carries the new sha256; the body of the file is kept; GET shows it', async () => {
  const ctx = await freshBook();
  const made = (await send(ctx.port, 'POST', u('passes'), { body: { title: 'Sweep' } })).json;
  await fs.appendFile(path.join(ctx.root, ...made.file.split('/')), 'Notes for me.\n');
  const r = await send(ctx.port, 'POST', u('passes', 'sweep'), { body: { title: 'Final sweep', status: 'done', goals: [{ text: 'one', done: true }], chapters_reviewed: [CHAP_ONE], items: [REF_A, REF_B] } });
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.slug, 'sweep');
  assert.equal(r.json.unchanged, undefined);
  const text = await read(ctx.root, made.file);
  assert.equal(r.json.sha256, sha(Buffer.from(text, 'utf8')));
  assert.ok(text.endsWith('Notes for me.\n'));
  const [p] = (await send(ctx.port, 'GET', u('passes'))).json.passes;
  assert.deepEqual([p.title, p.status, p.goals, p.chapters_reviewed, p.items], ['Final sweep', 'done', [{ text: 'one', done: true }], [CHAP_ONE], [REF_A, REF_B]]);
  assert.deepEqual(await errorKeys(ctx.root), []);
  // the same patch again changes nothing and says so
  const before = await read(ctx.root, made.file);
  const same = await send(ctx.port, 'POST', u('passes', 'sweep'), { body: { status: 'done', items: [REF_A, REF_B] } });
  assert.equal(same.status, 200, same.text);
  assert.equal(same.json.unchanged, true);
  assert.equal(await read(ctx.root, made.file), before);
});

test('POST passes/:slug: a stale base_sha256 is 409 conflict and writes nothing; the current one works; a non-string base is 400', async () => {
  const ctx = await freshBook();
  const made = (await send(ctx.port, 'POST', u('passes'), { body: { title: 'Sweep' } })).json;
  const old = sha(await fs.readFile(path.join(ctx.root, ...made.file.split('/'))));
  const ok = await send(ctx.port, 'POST', u('passes', 'sweep'), { body: { title: 'Second', base_sha256: old } });
  assert.equal(ok.status, 200, ok.text);
  const after = await read(ctx.root, made.file);
  const stale = await send(ctx.port, 'POST', u('passes', 'sweep'), { body: { title: 'Third', base_sha256: old } });
  assert.equal(stale.status, 409, stale.text);
  assert.equal(stale.json.error, 'conflict');
  assert.equal(await read(ctx.root, made.file), after);
  assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep'), { body: { title: 'Third', base_sha256: ok.json.sha256 } })).status, 200);
  assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep'), { body: { title: 'Fourth', base_sha256: 5 } })).status, 400);
  assert.equal((await read(ctx.root, made.file)).includes('Fourth'), false);
});

test('POST passes/:slug: 400 for an unknown key, an empty patch (base alone is empty) and bad values; 404 for an unknown slug or book or an archived pass', async () => {
  const ctx = await freshBook();
  await send(ctx.port, 'POST', u('passes'), { body: { title: 'Sweep' } });
  const s0 = await readAll(ctx.root);
  const bads = [{ slug: 'other' }, { id: 'x' }, { colour: 'red' }, {}, { base_sha256: 'x' }, { status: 'paused' }, { title: '' }, { title: 'a\nb' }, { goals: [{ text: 'x'.repeat(201) }] }, { goals: [{ text: 'a', done: 'yes' }] },
    { chapters_reviewed: ['chap_short'] }, { chapters_reviewed: [BOOK] }, { items: ['note:abc'] }, { items: ['task:'] }, { items: 'task:x' }];
  for (const body of bads) assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep'), { body })).status, 400, JSON.stringify(body));
  assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep'), { body: '[1]' })).status, 400);
  assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep'), { body: { title: 'T' }, headers: { 'content-type': 'application/json' } })).status, 403);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), [], 'every refusal wrote nothing');
  assert.equal((await send(ctx.port, 'POST', u('passes', 'no-such'), { body: { title: 'T' } })).status, 404);
  assert.equal((await send(ctx.port, 'POST', `/api/books/${UNKNOWN_BOOK}/passes/sweep`, { body: { title: 'T' } })).status, 404);
  assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep', 'archive'), { body: {} })).status, 200);
  assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep'), { body: { title: 'T' } })).status, 404, 'archived');
});

test('POST passes/:slug/archive: moves the file to archive/, drops it from the list; 404 the second time, for an unknown slug and an unknown book', async () => {
  const ctx = await freshBook();
  const made = (await send(ctx.port, 'POST', u('passes'), { body: { title: 'Sweep' } })).json;
  const bytes = await fs.readFile(path.join(ctx.root, ...made.file.split('/')));
  const r = await send(ctx.port, 'POST', u('passes', 'sweep', 'archive'), { body: {} });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, slug: 'sweep', archived: 'archive/planning/passes/sweep.md' });
  assert.equal(await exists(ctx.root, made.file), false);
  assert.ok((await fs.readFile(path.join(ctx.root, 'archive', 'planning', 'passes', 'sweep.md'))).equals(bytes));
  assert.deepEqual((await send(ctx.port, 'GET', u('passes'))).json, { passes: [] });
  assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep', 'archive'), { body: {} })).status, 404);
  assert.equal((await send(ctx.port, 'POST', u('passes', 'zzz', 'archive'), { body: {} })).status, 404);
  assert.equal((await send(ctx.port, 'POST', `/api/books/${UNKNOWN_BOOK}/passes/sweep/archive`, { body: {} })).status, 404);
  assert.equal((await send(ctx.port, 'POST', u('passes', 'sweep', 'archive'), { body: {}, headers: { 'content-type': 'application/json' } })).status, 403);
  // a new pass with the same title does not reuse the archived slug
  assert.equal((await send(ctx.port, 'POST', u('passes'), { body: { title: 'Sweep' } })).json.slug, 'sweep-2');
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('GET passes and deferred: 404 for an unknown book', async () => {
  const ctx = await freshBook();
  assert.equal((await send(ctx.port, 'GET', `/api/books/${UNKNOWN_BOOK}/passes`)).status, 404);
  assert.equal((await send(ctx.port, 'GET', `/api/books/${UNKNOWN_BOOK}/review/deferred`)).status, 404);
});

// ------------------------------------------------------------------------------------------------ defer and reopen

test('review defer / reopen: GET deferred is { deferred: [] } at first; defer records ref, at and by "local"; reopen removes it', async () => {
  const ctx = await freshBook();
  assert.deepEqual((await send(ctx.port, 'GET', u('review', 'deferred'))).json, { deferred: [] });
  const d = await send(ctx.port, 'POST', u('review', 'defer'), { body: { ref: REF_A } });
  assert.equal(d.status, 200, d.text);
  assert.deepEqual(d.json, { ok: true, ref: REF_A, deferred: true });
  const list = (await send(ctx.port, 'GET', u('review', 'deferred'))).json;
  assert.deepEqual(Object.keys(list), ['deferred']);
  assert.equal(list.deferred.length, 1);
  assert.deepEqual([list.deferred[0].ref, list.deferred[0].by], [REF_A, 'local']);
  assert.match(list.deferred[0].at, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal((await send(ctx.port, 'POST', u('review', 'defer'), { body: { ref: REF_B } })).status, 200);
  assert.deepEqual((await send(ctx.port, 'GET', u('review', 'deferred'))).json.deferred.map((x) => x.ref), [REF_A, REF_B]);
  const re = await send(ctx.port, 'POST', u('review', 'reopen'), { body: { ref: REF_A } });
  assert.equal(re.status, 200, re.text);
  assert.deepEqual(re.json, { ok: true, ref: REF_A, deferred: false });
  assert.deepEqual((await send(ctx.port, 'GET', u('review', 'deferred'))).json.deferred.map((x) => x.ref), [REF_B]);
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('review defer / reopen: repeating either is 200 with unchanged:true and the file is byte for byte the same', async () => {
  const ctx = await freshBook();
  const reopenFirst = await send(ctx.port, 'POST', u('review', 'reopen'), { body: { ref: REF_A } });
  assert.equal(reopenFirst.status, 200);
  assert.equal(reopenFirst.json.unchanged, true);
  assert.equal(await exists(ctx.root, 'planning/review/deferred.md'), false);
  await send(ctx.port, 'POST', u('review', 'defer'), { body: { ref: REF_A } });
  const before = await read(ctx.root, 'planning/review/deferred.md');
  const again = await send(ctx.port, 'POST', u('review', 'defer'), { body: { ref: REF_A } });
  assert.deepEqual(again.json, { ok: true, ref: REF_A, deferred: true, unchanged: true });
  assert.equal((await send(ctx.port, 'POST', u('review', 'reopen'), { body: { ref: REF_B } })).json.unchanged, true);
  assert.equal(await read(ctx.root, 'planning/review/deferred.md'), before);
});

test('review defer / reopen: 400 for a missing, non-string or malformed ref; 404 for an unknown book; 403 without the write header; nothing is written', async () => {
  const ctx = await freshBook();
  const s0 = await readAll(ctx.root);
  for (const route of ['defer', 'reopen']) {
    for (const body of [{}, { ref: 5 }, { ref: null }, { ref: '' }, { ref: 'task:' }, { ref: 'note:abc' }, { ref: 'task:has space' }, { ref: `task:${'x'.repeat(81)}` }, { reference: REF_A }]) {
      assert.equal((await send(ctx.port, 'POST', u('review', route), { body })).status, 400, `${route} ${JSON.stringify(body)}`);
    }
    assert.equal((await send(ctx.port, 'POST', u('review', route), { body: '[1]' })).status, 400);
    assert.equal((await send(ctx.port, 'POST', `/api/books/${UNKNOWN_BOOK}/review/${route}`, { body: { ref: REF_A } })).status, 404);
    assert.equal((await send(ctx.port, 'POST', u('review', route), { body: { ref: REF_A }, headers: { 'content-type': 'application/json' } })).status, 403);
  }
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
});

// ------------------------------------------------------------------------------------------------ chapter ids in the book outline

test('GET book: chapter nodes carry their id when the chapter has a chapter.md, and have no id key when it has none; same from the index', async () => {
  const ctx = await freshBook();
  const ids = (b) => b.acts.flatMap((a) => a.chapters).map((c) => [c.chapter, c.id]);
  const want = [[0, 'chap_01S5000000000000000000000D'], [1, CHAP_ONE], [2, 'chap_01S5000000000000000000000F'], [3, undefined]];
  const files = (await send(ctx.port, 'GET', u(''))).json;
  assert.deepEqual(ids(files), want);
  assert.equal(Object.hasOwn(files.acts[1].chapters[0], 'id'), false, 'no id key for a chapter without chapter.md');
  assert.equal((await send(ctx.port, 'POST', '/api/index/rebuild', { body: {} })).status, 200);
  const indexed = (await send(ctx.port, 'GET', u(''))).json;
  assert.deepEqual(ids(indexed), want);
  assert.equal(Object.hasOwn(indexed.acts[1].chapters[0], 'id'), false);
});

// ------------------------------------------------------------------------------------------------ shared mode

test('roles: a viewer, a reviewer, a share link and an anonymous caller are refused every M2 write; an editor and the owner are allowed; refusals change no file', async () => {
  const t = await shared.boot();
  const snap = async () => readAll(t.root);
  const made = await t.call('POST', `/api/books/${BOOK}/passes`, { cookie: t.c.owner, body: { title: 'Role pass' } });
  assert.equal(made.status, 201, made.text);
  const s1 = await snap();
  const attempts = (cookie) => [
    ['create', () => t.call('POST', `/api/books/${BOOK}/passes`, { cookie, body: { title: 'Intruder' } })],
    ['update', () => t.call('POST', `/api/books/${BOOK}/passes/role-pass`, { cookie, body: { status: 'done' } })],
    ['archive', () => t.call('POST', `/api/books/${BOOK}/passes/role-pass/archive`, { cookie, body: {} })],
    ['defer', () => t.call('POST', `/api/books/${BOOK}/review/defer`, { cookie, body: { ref: REF_A } })],
    ['reopen', () => t.call('POST', `/api/books/${BOOK}/review/reopen`, { cookie, body: { ref: REF_A } })],
  ];
  for (const [who, cookie] of [['viewer', t.c.viewer], ['reviewer', t.c.reviewer], ['share', t.c.share], ['export share', t.c.exportShare], ['anonymous', undefined]]) {
    for (const [name, attempt] of attempts(cookie)) {
      const r = await attempt();
      assert.equal(r.status, who === 'anonymous' ? 401 : 403, `${who} ${name}: ${r.text}`);
    }
  }
  assert.deepEqual(changedPaths(s1, await snap()), [], 'no refusal wrote anything');
  assert.equal(await exists(t.root, 'planning/review/deferred.md'), false);

  for (const who of ['editor', 'owner']) {
    const c = await t.call('POST', `/api/books/${BOOK}/passes`, { cookie: t.c[who], body: { title: `By ${who}` } });
    assert.equal(c.status, 201, `${who} create: ${c.text}`);
    const slug = c.json.slug;
    assert.equal((await t.call('POST', `/api/books/${BOOK}/passes/${slug}`, { cookie: t.c[who], body: { status: 'done' } })).status, 200, `${who} update`);
    assert.equal((await t.call('POST', `/api/books/${BOOK}/review/defer`, { cookie: t.c[who], body: { ref: `task:by-${who}` } })).status, 200, `${who} defer`);
    assert.equal((await t.call('POST', `/api/books/${BOOK}/review/reopen`, { cookie: t.c[who], body: { ref: `task:by-${who}` } })).status, 200, `${who} reopen`);
    assert.equal((await t.call('POST', `/api/books/${BOOK}/passes/${slug}/archive`, { cookie: t.c[who], body: {} })).status, 200, `${who} archive`);
  }
  assert.deepEqual(await errorKeys(t.root), []);
});

test('shared mode: defer records the account id as `by`; the GETs are open to every member role and refused to a share link and to anonymous callers', async () => {
  const t = await shared.boot();
  const ed = await t.call('POST', `/api/books/${BOOK}/review/defer`, { cookie: t.c.editor, body: { ref: REF_A } });
  assert.equal(ed.status, 200, ed.text);
  const ow = await t.call('POST', `/api/books/${BOOK}/review/defer`, { cookie: t.c.owner, body: { ref: REF_B } });
  assert.equal(ow.status, 200, ow.text);
  const made = await t.call('POST', `/api/books/${BOOK}/passes`, { cookie: t.c.editor, body: { title: 'Shared pass' } });
  assert.equal(made.status, 201, made.text);

  for (const role of ['owner', 'editor', 'editor2', 'reviewer', 'viewer']) {
    const d = await t.call('GET', `/api/books/${BOOK}/review/deferred`, { cookie: t.c[role] });
    assert.equal(d.status, 200, `${role}: ${d.text}`);
    assert.deepEqual(d.json.deferred.map((x) => [x.ref, x.by]), [[REF_A, t.users.editor.id], [REF_B, t.users.owner.id]], role);
    assert.ok(t.users.editor.id && t.users.owner.id && t.users.editor.id !== t.users.owner.id);
    const p = await t.call('GET', `/api/books/${BOOK}/passes`, { cookie: t.c[role] });
    assert.equal(p.status, 200, `${role}: ${p.text}`);
    assert.deepEqual(p.json.passes.map((x) => x.slug), ['shared-pass'], role);
  }
  for (const [who, cookie] of [['share', t.c.share], ['export share', t.c.exportShare]]) {
    for (const rel of ['passes', 'review/deferred']) {
      const r = await t.call('GET', `/api/books/${BOOK}/${rel}`, { cookie });
      assert.equal(r.status, 403, `${who} ${rel}: ${r.text}`);
      assert.equal(r.text.includes('Shared pass') || r.text.includes(REF_A), false, 'no content leaks in the refusal');
    }
  }
  for (const rel of ['passes', 'review/deferred']) assert.equal((await t.call('GET', `/api/books/${BOOK}/${rel}`)).status, 401, `anonymous ${rel}`);
});
