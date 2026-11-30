// v3 Phase 9 M6 (ADR 0014): `_universes/` in database mode, like `_templates/` in db-startup.test.mjs. The hosted-import fixture now holds one universe: it imports,
// the copy folder is rebuilt from the database with it, and every universe write (create, rename, move a series between universes, a universe entry) lands in the
// database first and on disk second, in the same operations the Markdown library uses (one writeNewTree, one batch for both files of a move).
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, test } from 'node:test';
import { BOOK, BOOK_DIR, bootDb, closeAll, diskFiles, freshDatabaseUrl, importInto } from './db-helpers.mjs';

after(closeAll);

const absOf = (root, rel) => path.join(root, ...rel.split('/'));
const UNI = '_universes/saltmarsh-world';

async function dbFiles(store) {
  const out = new Map();
  for (const f of await store.listFiles()) {
    if (f.path.endsWith('/') || f.path.split('/').some((s) => s.startsWith('.'))) continue;
    out.set(f.path, (await store.readFile(f.path)).bytes);
  }
  return out;
}

async function assertCopyMatches(t) {
  const want = await dbFiles(t.store);
  const have = await diskFiles(t.root);
  assert.deepEqual([...have.keys()].sort(), [...want.keys()].sort());
  for (const [p, bytes] of want) assert.ok(have.get(p).equals(bytes), `${p} differs from the database`);
}

test('the imported _universes files are in the database and in the rebuilt copy; the universe lists, and is not a book', async () => {
  const url = await freshDatabaseUrl();
  await importInto(url);
  const t = await bootDb({ url });
  for (const rel of [`${UNI}/universe.md`, `${UNI}/codex/locations/the-drowned-coast.md`]) {
    const inDb = await t.store.readFile(rel);
    assert.ok(inDb, `${rel} is in the database`);
    assert.ok(inDb.bytes.equals(await fs.readFile(absOf(t.root, rel))), `${rel} is on disk, the same bytes`);
  }
  await assertCopyMatches(t);
  const list = await t.member('GET', '/api/universes');
  assert.equal(list.status, 200, list.text);
  assert.deepEqual(list.json.map((u) => [u.slug, u.title, u.series, u.entries]), [['saltmarsh-world', 'The Saltmarsh World', ['saltmarsh'], 1]]);
  assert.equal((await t.member('GET', '/api/books')).json.length, 2, '_universes is not a book');
  const entry = await t.member('GET', `/api/books/${BOOK}/entries/the-drowned-coast`);
  assert.equal(entry.status, 200, entry.text);
  assert.deepEqual([entry.json.shared, entry.json.scope, entry.json.universe.slug], [true, 'universe', 'saltmarsh-world']);
  await t.stop();
});

test('create, rename, move a series between universes and write a universe entry in database mode: database first, then disk, and the copy keeps matching', async () => {
  const url = await freshDatabaseUrl();
  await importInto(url);
  const t = await bootDb({ url });

  // create: one writeNewTree operation holding the new universe.md
  const opsBefore = (await t.store.listOps({ limit: 100 })).length;
  const made = await t.member('POST', '/api/universes', { title: 'Second World' });
  assert.equal(made.status, 201, made.text);
  const rel = '_universes/second-world/universe.md';
  const inDb = await t.store.readFile(rel);
  assert.ok(inDb && inDb.bytes.equals(await fs.readFile(absOf(t.root, rel))));
  const ops = await t.store.listOps({ limit: 100 });
  assert.equal(ops.length, opsBefore + 1);
  assert.equal(ops[0].op, 'writeNewTree');
  assert.deepEqual(ops[0].files.map((f) => f.path), [rel]);
  await assertCopyMatches(t);

  // rename (title) with the hash the list gave
  const [first] = (await t.member('GET', '/api/universes')).json.filter((u) => u.slug === 'second-world');
  const renamed = await t.member('POST', '/api/universes/second-world', { title: 'The Second World', base_sha256: first.sha256 });
  assert.equal(renamed.status, 200, renamed.text);
  assert.match((await t.store.readFile(rel)).bytes.toString('utf8'), /^title: "The Second World"$/m);
  const stale = await t.member('POST', '/api/universes/second-world', { title: 'Stale', base_sha256: first.sha256 });
  assert.equal(stale.status, 409);
  assert.match((await t.store.readFile(rel)).bytes.toString('utf8'), /The Second World/);
  await assertCopyMatches(t);

  // move saltmarsh from the fixture's universe to the new one: both universe.md files change in ONE operation
  const before = (await t.store.listOps({ limit: 100 })).length;
  const moved = await t.member('POST', '/api/universes/second-world/series', { add: 'saltmarsh' });
  assert.deepEqual(moved.json, { ok: true, slug: 'second-world', series: ['saltmarsh'], moved_from: 'saltmarsh-world', changed: true });
  const after2 = await t.store.listOps({ limit: 100 });
  assert.equal(after2.length, before + 1, 'one operation');
  assert.equal(after2[0].op, 'setUniverseSeries');
  assert.deepEqual(after2[0].files.map((f) => f.path).sort(), [`${UNI}/universe.md`, rel].sort());
  assert.match((await t.store.readFile(`${UNI}/universe.md`)).bytes.toString('utf8'), /^series: \[\]$/m);
  assert.match((await t.store.readFile(rel)).bytes.toString('utf8'), /^series:\n {2}- saltmarsh$/m);
  await assertCopyMatches(t);
  // the book no longer sees the old universe's entry, and sees the new universe's (none yet)
  assert.equal((await t.member('GET', `/api/books/${BOOK}/entries/the-drowned-coast`)).status, 404);

  // a universe entry written through a member book lands in the new universe, in the database and on disk
  const entry = await t.member('POST', `/api/books/${BOOK}/entries`, { type: 'location', name: 'The Salt Flats', where: 'universe' });
  assert.equal(entry.status, 201, entry.text);
  const entryRel = `_universes/second-world/${entry.json.path}`;
  const entryDb = await t.store.readFile(entryRel);
  assert.ok(entryDb && entryDb.bytes.equals(await fs.readFile(absOf(t.root, entryRel))));
  assert.equal((await t.member('GET', '/api/universes')).json.find((u) => u.slug === 'second-world').entries, 1);
  await assertCopyMatches(t);
  assert.ok((await dbFiles(t.store)).has(`${BOOK_DIR}/book.md`));
  await t.stop();
});

test('an outside edit of a universe file in the copy is put back from the database', async () => {
  const url = await freshDatabaseUrl();
  await importInto(url);
  const t = await bootDb({ url, watch: true });
  const file = absOf(t.root, `${UNI}/codex/locations/the-drowned-coast.md`);
  const original = await fs.readFile(file);
  await new Promise((r) => setTimeout(r, 500)); // let the watches settle
  await fs.writeFile(file, `${original.toString('utf8')}
Edited outside the app.
`);
  const line = `db: outside change to _universes/saltmarsh-world/codex/locations/the-drowned-coast.md overwritten from the database`;
  let back = false;
  for (let i = 0; i < 150 && !back; i++) {
    await new Promise((r) => setTimeout(r, 100));
    back = t.logs.includes(line) && (await fs.readFile(file)).equals(original);
  }
  assert.ok(back, `the database version was restored and logged (${t.logs.join(' | ')})`);
  assert.ok((await t.store.readFile(`${UNI}/codex/locations/the-drowned-coast.md`)).bytes.equals(original), 'the database never saw the edit');
  await t.stop();
});
