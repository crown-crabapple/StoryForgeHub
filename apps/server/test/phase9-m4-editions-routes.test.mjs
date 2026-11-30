// v3 Phase 9 M4 (ADR 0012) editions routes, personal mode over a copy of salt-orchard (and shared mode for the role checks):
//   GET  /api/books/:b/editions                  { editions, virtual }                      members only
//   POST /api/books/:b/editions                  { name, format, ... }  route edition-create   201 { ok, slug, file, created }
//   POST /api/books/:b/editions/init                                    route edition-init     201 { ok, slug, file, created }
//   POST /api/books/:b/editions/:slug            patch + base_sha256?   route edition-update   200 { ok, slug, sha256, unchanged? }, 409 on a stale base
//   POST /api/books/:b/editions/:slug/primary                           route edition-primary  200 { ok, slug }
//   POST /api/books/:b/editions/:slug/archive                           route edition-archive  200 { ok, slug, archived }, 400 REFUSED_PRIMARY
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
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

const u = (...p) => `/api/books/${BOOK}/${p.join('/')}`;
const exists = (root, rel) => fs.stat(path.join(root, ...rel.split('/'))).then(() => true, () => false);
const changedPaths = (a, b) => [...new Set([...a.keys(), ...b.keys()])].filter((p) => !a.has(p) || !b.has(p) || !a.get(p).equals(b.get(p))).sort();
const errorKeys = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code}|${d.file}|${d.location}`);
const post = (ctx, p, body, headers) => send(ctx.port, 'POST', p, { body, headers });
const get = (ctx, p) => send(ctx.port, 'GET', p);

test('router: the five write routes match, init before :slug, carry their slug, and are classified write', () => {
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/editions`)?.route, 'edition-create');
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/editions/init`)?.route, 'edition-init');
  const update = matchWriteRoute('POST', `/api/books/${BOOK}/editions/ebook`);
  assert.deepEqual([update?.route, update.slug, update.bookId], ['edition-update', 'ebook', BOOK]);
  const primary = matchWriteRoute('POST', `/api/books/${BOOK}/editions/ebook/primary`);
  assert.deepEqual([primary?.route, primary.slug], ['edition-primary', 'ebook']);
  const archive = matchWriteRoute('POST', `/api/books/${BOOK}/editions/ebook/archive`);
  assert.deepEqual([archive?.route, archive.slug], ['edition-archive', 'ebook']);
  for (const route of ['edition-create', 'edition-init', 'edition-update', 'edition-primary', 'edition-archive']) assert.equal(WRITE_CLASSES[route], 'write', route);
  assert.equal(matchWriteRoute('GET', `/api/books/${BOOK}/editions`), null);
  assert.equal(matchWriteRoute('PUT', `/api/books/${BOOK}/editions/ebook`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/editions/ebook/other`), null);
  assert.equal(matchWriteRoute('POST', `/api/books/${BOOK}/editions/ebook/archive/x`), null);
});

test('GET editions: the virtual edition for a book with none (200); 404 for an unknown book', async () => {
  const ctx = await freshBook();
  const r = await get(ctx, u('editions'));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(Object.keys(r.json), ['editions', 'virtual']);
  assert.equal(r.json.virtual, true);
  assert.equal(r.json.editions.length, 1);
  assert.equal(r.json.editions[0].slug, null);
  assert.equal((await get(ctx, `/api/books/${UNKNOWN_BOOK}/editions`)).status, 404);
});

test('POST editions: 201 creates the primary file and the new one; the list shows both; update, primary and archive routes work with their status codes', async () => {
  const ctx = await freshBook();
  const made = await post(ctx, u('editions'), { name: 'Ebook', format: 'ebook', distribution: { bisac: ['FIC009000'], publication_date: '2026-12-01' }, include: { exclude_statuses: ['outline'] } });
  assert.equal(made.status, 201, made.text);
  assert.deepEqual(made.json, { ok: true, slug: 'ebook', file: 'publish/editions/ebook.md', created: ['paperback', 'ebook'] });
  const list = await get(ctx, u('editions'));
  assert.equal(list.json.virtual, false);
  assert.deepEqual(list.json.editions.map((e) => [e.slug, e.primary]), [['paperback', true], ['ebook', false]]);
  const sha = list.json.editions[1].sha256;

  const upd = await post(ctx, u('editions', 'ebook'), { name: 'Ebook (EPUB)', isbn: '9780306406157', base_sha256: sha });
  assert.equal(upd.status, 200, upd.text);
  assert.deepEqual([upd.json.ok, upd.json.slug], [true, 'ebook']);
  assert.match(upd.json.sha256, /^[0-9a-f]{64}$/);
  const stale = await post(ctx, u('editions', 'ebook'), { name: 'Late', base_sha256: sha });
  assert.equal(stale.status, 409, stale.text);
  assert.equal((await post(ctx, u('editions', 'ebook'), { name: 'Ebook (EPUB)' })).json.unchanged, true);
  assert.equal((await post(ctx, u('editions', 'ebook'), { name: 'x', base_sha256: 5 })).status, 400);
  assert.equal((await post(ctx, u('editions', 'nope'), { name: 'x' })).status, 404);

  const refused = await post(ctx, u('editions', 'paperback', 'archive'), {});
  assert.equal(refused.status, 400, refused.text);
  assert.equal(refused.json.code, 'REFUSED_PRIMARY');
  const prim = await post(ctx, u('editions', 'ebook', 'primary'), {});
  assert.equal(prim.status, 200, prim.text);
  assert.deepEqual((await get(ctx, u('editions'))).json.editions.map((e) => [e.slug, e.primary]), [['ebook', true], ['paperback', false]]);
  assert.equal((await post(ctx, u('editions', 'nope', 'primary'), {})).status, 404);
  const arch = await post(ctx, u('editions', 'paperback', 'archive'), {});
  assert.deepEqual([arch.status, arch.json], [200, { ok: true, slug: 'paperback', archived: 'archive/publish/editions/paperback.md' }]);
  assert.equal((await post(ctx, u('editions', 'paperback', 'archive'), {})).status, 404);
  assert.deepEqual(await errorKeys(ctx.root), []);
});

test('POST editions/init: 201 once, then 400 REFUSED_EXISTS; "init" is not taken as a slug', async () => {
  const ctx = await freshBook();
  const r = await post(ctx, u('editions', 'init'), {});
  assert.deepEqual([r.status, r.json], [201, { ok: true, slug: 'paperback', file: 'publish/editions/paperback.md', created: ['paperback'] }]);
  const again = await post(ctx, u('editions', 'init'), {});
  assert.deepEqual([again.status, again.json.code], [400, 'REFUSED_EXISTS']);
  assert.equal((await post(ctx, u('editions'), { name: 'Init', format: 'ebook' })).json.slug, 'init-2');
});

test('POST editions: 400 for bad fields, 404 for an unknown book, 403 without the write header; nothing is written', async () => {
  const ctx = await freshBook();
  const s0 = await readAll(ctx.root);
  const bodies = [{}, { name: 'E' }, { name: 'E', format: 'audio' }, { name: 'E', format: 'ebook', isbn: '1234567890123' }, { name: 'E', format: 'ebook', interior: { fontSize: 99 } }, { name: 'E', format: 'ebook', distribution: { bisac: ['x'] } }];
  for (const body of bodies) {
    const r = await post(ctx, u('editions'), body);
    assert.equal(r.status, 400, JSON.stringify(body) + r.text);
    assert.equal(r.json.code, 'REFUSED_BAD_ARGS');
  }
  assert.equal((await post(ctx, `/api/books/${UNKNOWN_BOOK}/editions`, { name: 'E', format: 'ebook' })).status, 404);
  assert.equal((await send(ctx.port, 'POST', u('editions'), { body: { name: 'E', format: 'ebook' }, headers: { 'x-storyforge': '' } })).status, 403);
  assert.deepEqual(changedPaths(s0, await readAll(ctx.root)), []);
  assert.equal(await exists(ctx.root, 'publish/editions'), false);
});

test('shared mode: a viewer, a reviewer, a share link and an anonymous caller are refused every edition write and the GET (share link and anonymous) ; editor and owner are allowed', async () => {
  const t = await shared.boot();
  const base = `/api/books/${BOOK}`;
  const made = await t.call('POST', `${base}/editions`, { cookie: t.c.owner, body: { name: 'Ebook', format: 'ebook' } });
  assert.equal(made.status, 201, made.text);
  const s1 = await readAll(t.root);
  const attempts = (cookie) => [
    ['edition-create', () => t.call('POST', `${base}/editions`, { cookie, body: { name: 'Intruder', format: 'ebook' } })],
    ['edition-init', () => t.call('POST', `${base}/editions/init`, { cookie, body: {} })],
    ['edition-update', () => t.call('POST', `${base}/editions/ebook`, { cookie, body: { name: 'Hijacked' } })],
    ['edition-primary', () => t.call('POST', `${base}/editions/ebook/primary`, { cookie, body: {} })],
    ['edition-archive', () => t.call('POST', `${base}/editions/ebook/archive`, { cookie, body: {} })],
  ];
  for (const [who, cookie] of [['viewer', t.c.viewer], ['reviewer', t.c.reviewer], ['share', t.c.share], ['export share', t.c.exportShare], ['anonymous', undefined]]) {
    for (const [name, attempt] of attempts(cookie)) {
      const r = await attempt();
      assert.equal(r.status, who === 'anonymous' ? 401 : 403, `${who} ${name}: ${r.text}`);
    }
  }
  assert.deepEqual(changedPaths(s1, await readAll(t.root)), [], 'no refusal wrote anything');
  for (const who of ['viewer', 'reviewer', 'editor', 'owner']) assert.equal((await t.call('GET', `${base}/editions`, { cookie: t.c[who] })).status, 200, `${who} GET`);
  for (const [who, status] of [['share', 403], ['exportShare', 403], ['anon', 401]]) {
    const r = await t.call('GET', `${base}/editions`, { cookie: who === 'anon' ? undefined : t.c[who] });
    assert.equal(r.status, status, `${who} GET: ${r.text}`);
    assert.ok(!/Ebook/.test(r.text), `${who}: no content in the refusal`);
  }
  for (const who of ['editor', 'owner']) {
    const c = await t.call('POST', `${base}/editions`, { cookie: t.c[who], body: { name: `By ${who}`, format: 'print' } });
    assert.equal(c.status, 201, `${who} create: ${c.text}`);
    assert.equal((await t.call('POST', `${base}/editions/${c.json.slug}`, { cookie: t.c[who], body: { version: '2' } })).status, 200, `${who} update`);
    assert.equal((await t.call('POST', `${base}/editions/${c.json.slug}/primary`, { cookie: t.c[who], body: {} })).status, 200, `${who} primary`);
    assert.equal((await t.call('POST', `${base}/editions/ebook/primary`, { cookie: t.c[who], body: {} })).status, 200, `${who} primary back`);
    assert.equal((await t.call('POST', `${base}/editions/${c.json.slug}/archive`, { cookie: t.c[who], body: {} })).status, 200, `${who} archive`);
  }
  assert.deepEqual(await errorKeys(t.root), []);
});
