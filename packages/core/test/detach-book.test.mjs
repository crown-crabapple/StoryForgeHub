// detachBookFromSeries (V3-P6 contract section 5): a book leaves its series for the library root, keeps every id, loses series_number, and (by default)
// takes copies of the shared entries it uses so its wiki-links keep resolving. Runs on a copy of the tidewater fixture: series tidewater with books
// salt-orchard-2 and low-tide (which shadows the shared port-aldine with its own), shared entries ilse-hollis and port-aldine, standalone pilgrims-road.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { validate } from '@storyforge/format';
import { createFsRepository } from '../src/index.mjs';
import { detachBookFromSeriesMethod, detachUsage, withoutSeriesNumber } from '../src/detach-book.mjs';
import { copyFixture, snapshot } from './helpers.mjs';

const SO = 'book_01W10000000000000000000006';
const LT = 'book_01W1000000000000000000000A';
const PR = 'book_01W1000000000000000000000E';
const ILSE = 'entry_01W10000000000000000000003';
const PORT = 'entry_01W10000000000000000000004';
const SERIES = 'tidewater';
const SO_DIR = 'tidewater/salt-orchard-2';
const SO_SCENE_REL = 'manuscript/act-01-one/ch-001-one/0010-arrival.md';
const SO_SCENE = `${SO_DIR}/${SO_SCENE_REL}`;

const repos = [];
after(async () => {
  for (const r of repos) await r.close();
});

async function setup() {
  const root = await copyFixture('valid/tidewater');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repo);
  return { root, repo };
}
const snap = (root) => snapshot(root, { skipStoryforge: true });
const abs = (root, rel) => path.join(root, ...rel.split('/'));
const read = (root, rel) => fs.readFile(abs(root, rel), 'utf8');
const exists = (root, rel) => fs.access(abs(root, rel)).then(() => true, () => false);
const diags = async (root) => (await validate(root)).diagnostics;
const errorCodes = async (root) => (await diags(root)).filter((d) => d.severity === 'error').map((d) => d.code);

/** Every `id:` of every markdown file under a folder (front matter ids), sorted. */
async function idsUnder(dir) {
  const out = [];
  async function walk(d) {
    for (const e of await fs.readdir(d, { withFileTypes: true })) {
      if (e.name === '.storyforge') continue;
      const full = path.join(d, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.name.endsWith('.md')) for (const m of (await fs.readFile(full, 'utf8')).matchAll(/^id: (\S+)$/gm)) out.push(m[1]);
    }
  }
  await walk(dir);
  return out.sort();
}
/** Name a shared entry by id in the body of a scene of salt-orchard-2 (an id reference a copy cannot follow). */
async function addIdRef(root, id = PORT) {
  const file = abs(root, SO_SCENE);
  await fs.writeFile(file, `${await fs.readFile(file, 'utf8')}\nSee also ${id}.\n`);
}

// ---- withoutSeriesNumber

test('withoutSeriesNumber removes only the series_number line of the front matter', () => {
  const src = '---\nid: book_X\nseries_number: 2\ntitle: T\n---\nbody\n';
  assert.equal(withoutSeriesNumber(Buffer.from(src)).toString('utf8'), '---\nid: book_X\ntitle: T\n---\nbody\n');
});

test('withoutSeriesNumber keeps CRLF line endings and a BOM', () => {
  const src = '﻿---\r\nid: book_X\r\nseries_number: 2\r\ntitle: T\r\n---\r\nbody\r\n';
  assert.equal(withoutSeriesNumber(Buffer.from(src)).toString('utf8'), '﻿---\r\nid: book_X\r\ntitle: T\r\n---\r\nbody\r\n');
});

test('withoutSeriesNumber ignores a series_number line in the body and returns null when the front matter has none', () => {
  assert.equal(withoutSeriesNumber(Buffer.from('---\nid: b\n---\nseries_number: 2\n')), null);
  assert.equal(withoutSeriesNumber(Buffer.from('---\nid: b\ntitle: T\n---\n')), null);
  assert.equal(withoutSeriesNumber(Buffer.from('no front matter\nseries_number: 2\n')), null);
  assert.equal(withoutSeriesNumber(Buffer.from('')), null);
});

test('withoutSeriesNumber leaves a nested (indented) series_number alone', () => {
  assert.equal(withoutSeriesNumber(Buffer.from('---\nid: b\nextra:\n  series_number: 2\n---\n')), null);
});

// ---- detachUsage

test('detachUsage: lists the shared entries the book links to, with link counts; a standalone book gives null', async () => {
  const { root } = await setup();
  const result = await validate(root);
  const u = detachUsage(result, { path: SO_DIR });
  assert.equal(u.series.slug, SERIES);
  assert.deepEqual(u.used.map((x) => x.slug), ['ilse-hollis', 'port-aldine'], 'port-aldine is reached through ilse-hollis, which links to it');
  assert.equal(u.used.find((x) => x.slug === 'ilse-hollis').id, ILSE);
  for (const x of u.used) {
    assert.ok(x.links > 0, x.slug);
    assert.deepEqual(x.idRefs, []);
    assert.equal(x.shadowed, undefined);
  }
  assert.equal(detachUsage(result, { path: 'pilgrims-road' }), null);
});

test('detachUsage: an entry the book shadows by slug is flagged shadowed', async () => {
  const { root } = await setup();
  const u = detachUsage(await validate(root), { path: 'tidewater/low-tide' });
  const port = u.used.find((x) => x.slug === 'port-aldine');
  assert.equal(port.shadowed, true);
  assert.equal(port.id, PORT);
  assert.equal(u.used.find((x) => x.slug === 'ilse-hollis').shadowed, undefined);
});

test('detachUsage: with a book entry shadowing port-aldine, plain links to it are not counted against the shared one', async () => {
  const plain = await setup();
  const base = detachUsage(await validate(plain.root), { path: SO_DIR }).used.find((x) => x.slug === 'port-aldine');
  const { root } = await setup();
  await fs.mkdir(abs(root, `${SO_DIR}/codex/locations`), { recursive: true });
  await fs.writeFile(abs(root, `${SO_DIR}/codex/locations/port-aldine.md`), '---\nschema: storyforge.entry/v1\nid: entry_01W1000000000000000000F001\nslug: port-aldine\ntype: location\nname: Own Port\nstatus: canon\n---\nOwn.\n');
  const u = detachUsage(await validate(root), { path: SO_DIR });
  const port = u.used.find((x) => x.slug === 'port-aldine');
  assert.equal(port.shadowed, true);
  assert.ok(port.links <= base.links, 'links that land on the book\'s own entry are not counted');
});

test('detachUsage: counts id references in the book and lists the files', async () => {
  const { root } = await setup();
  await addIdRef(root, PORT);
  const u = detachUsage(await validate(root), { path: SO_DIR });
  assert.deepEqual(u.used.find((x) => x.id === PORT).idRefs, [SO_SCENE_REL]);
  assert.deepEqual(u.used.find((x) => x.id === ILSE).idRefs, []);
});

test('detachUsage: a shared entry reached only by id pulls in the shared entries it links to', async () => {
  const { root } = await setup();
  // salt-orchard-2 no longer links to ilse-hollis by slug; it names its id instead
  const file = abs(root, SO_SCENE);
  const text = (await fs.readFile(file, 'utf8')).replace(/\[\[ilse-hollis\]\]/g, 'Ilse').replace('characters: [ilse-hollis]\n', '').replace('pov: ilse-hollis\n', '');
  await fs.writeFile(file, `${text}\n${ILSE}\n`);
  const maren = abs(root, `${SO_DIR}/codex/characters/maren-hollis.md`);
  await fs.writeFile(maren, (await fs.readFile(maren, 'utf8')).replace('[[ilse-hollis]]', 'Ilse').replace('related:\n  - to: ilse-hollis\n    as: aunt\n', ''));
  const u = detachUsage(await validate(root), { path: SO_DIR });
  const slugs = u.used.map((x) => x.slug);
  assert.ok(slugs.includes('ilse-hollis'));
  assert.ok(slugs.includes('port-aldine'), 'transitive: ilse-hollis links to [[port-aldine]]');
  assert.equal(u.used.find((x) => x.slug === 'ilse-hollis').idRefs.length, 1);
});

// ---- repository: preview

test('dryRun changes nothing on disk and reports used, unresolved, conflicts and the folder', async () => {
  const { root, repo } = await setup();
  await addIdRef(root, PORT);
  const before = await snap(root);
  const r = await repo.detachBookFromSeries(SO, { expectSeries: SERIES, dryRun: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.dryRun, true);
  assert.equal(r.folder, 'salt-orchard-2');
  assert.equal(r.series.slug, SERIES);
  assert.deepEqual(r.used.map((u) => u.slug), ['ilse-hollis', 'port-aldine']);
  assert.equal(r.used.find((u) => u.id === PORT).idRefs, 1);
  assert.deepEqual(r.conflicts, []);
  assert.deepEqual(await snap(root), before);
  assert.equal((await repo.getBook(SO)).path, SO_DIR);
});

test('dryRun with copyShared:false lists every linked entry as unresolved; with copyShared:true only the id-referenced ones', async () => {
  const { root, repo } = await setup();
  await addIdRef(root, PORT);
  const no = await repo.detachBookFromSeries(SO, { expectSeries: SERIES, dryRun: true, copyShared: false });
  assert.deepEqual(no.unresolved.map((u) => u.slug).sort(), ['ilse-hollis', 'port-aldine']);
  assert.ok(no.unresolved.every((u) => u.links > 0));
  const yes = await repo.detachBookFromSeries(SO, { expectSeries: SERIES, dryRun: true, copyShared: true });
  assert.deepEqual(yes.unresolved.map((u) => u.slug), ['port-aldine']);
  assert.deepEqual(yes.unresolved[0].idRefs, [SO_SCENE_REL]);
  const dflt = await repo.detachBookFromSeries(SO, { expectSeries: SERIES, dryRun: true });
  assert.deepEqual(dflt.unresolved, yes.unresolved, 'copyShared defaults to true');
});

test('dryRun reports a FOLDER_TAKEN conflict instead of refusing', async () => {
  const { root, repo } = await setup();
  await fs.mkdir(abs(root, 'salt-orchard-2'));
  const r = await repo.detachBookFromSeries(SO, { expectSeries: SERIES, dryRun: true });
  assert.equal(r.ok, true);
  assert.deepEqual(r.conflicts.map((c) => c.code), ['FOLDER_TAKEN']);
});

// ---- repository: run

test('run (copyShared default): book at the library root, no series_number, every id kept, copies with new ids and the same slugs, shared files stay', async () => {
  const { root, repo } = await setup();
  const idsBefore = await idsUnder(abs(root, SO_DIR));
  const sharedBefore = await snap(abs(root, 'tidewater/codex'));
  assert.deepEqual(await errorCodes(root), []);

  const r = await repo.detachBookFromSeries(SO, { expectSeries: SERIES });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.bookId, SO);
  assert.equal(r.path, 'salt-orchard-2');
  assert.equal(r.from, SO_DIR);
  assert.equal(r.series.slug, SERIES);
  assert.equal(r.warning, undefined);

  assert.equal(await exists(root, SO_DIR), false, 'old place gone');
  const bookMd = await read(root, 'salt-orchard-2/book.md');
  assert.doesNotMatch(bookMd, /series_number/);
  assert.match(bookMd, new RegExp(`^id: ${SO}$`, 'm'));
  assert.match(bookMd, /^title: Salt Orchard Two$/m);

  const idsAfter = await idsUnder(abs(root, 'salt-orchard-2'));
  for (const id of idsBefore) assert.ok(idsAfter.includes(id), `id kept: ${id}`);
  const added = idsAfter.filter((id) => !idsBefore.includes(id));
  assert.equal(added.length, 2, 'one copy per shared entry used');
  assert.ok(!added.includes(ILSE) && !added.includes(PORT), 'copies get new ids');
  assert.deepEqual(r.copied.map((c) => c.slug).sort(), ['ilse-hollis', 'port-aldine']);
  assert.deepEqual(r.copied.map((c) => c.id).sort(), [...added].sort());
  assert.deepEqual(r.copied.map((c) => c.from).sort(), [ILSE, PORT].sort());
  assert.deepEqual(r.unresolved, []);

  assert.deepEqual(await snap(abs(root, 'tidewater/codex')), sharedBefore, 'shared files remain in the series, untouched');
  assert.equal(await exists(root, 'tidewater/series.md'), true);

  // nothing in the book broke: the links to the two slugs resolve to the copies
  assert.deepEqual(await errorCodes(root), []);
  const book = await repo.getBook(SO);
  assert.equal(book.path, 'salt-orchard-2');
  assert.ok(!book.series, 'no series');
  assert.ok(book.series_number == null, 'no series number');
  assert.ok((await repo.getEntry(SO, 'ilse-hollis')) !== null);
  // the other book of the series is untouched
  assert.equal((await repo.getBook(LT)).path, 'tidewater/low-tide');
});

test('run with an id reference: the result lists it as unresolved', async () => {
  const { root, repo } = await setup();
  await addIdRef(root, PORT);
  const r = await repo.detachBookFromSeries(SO, { expectSeries: SERIES });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.unresolved.map((u) => u.id), [PORT]);
});

test('run with copyShared:false: nothing is copied and the links to shared entries show as broken (E301)', async () => {
  const { root, repo } = await setup();
  const idsBefore = await idsUnder(abs(root, SO_DIR));
  const r = await repo.detachBookFromSeries(SO, { expectSeries: SERIES, copyShared: false });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.copied, []);
  assert.deepEqual(r.unresolved.map((u) => u.slug).sort(), ['ilse-hollis', 'port-aldine']);
  assert.deepEqual(await idsUnder(abs(root, 'salt-orchard-2')), idsBefore);
  const e301 = (await diags(root)).filter((d) => d.code === 'E301');
  assert.ok(e301.length > 0, 'broken links reported');
  assert.ok(e301.every((d) => d.file.startsWith('salt-orchard-2/')));
});

test('run on a book that shadows a shared entry copies only the entries it does not already have', async () => {
  const { root, repo } = await setup();
  const r = await repo.detachBookFromSeries(LT, { expectSeries: SERIES });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.copied.map((c) => c.slug), ['ilse-hollis'], 'port-aldine is already the book\'s own');
  assert.deepEqual(await errorCodes(root), []);
  assert.match(await read(root, 'low-tide/codex/locations/port-aldine.md'), /as it is in this book/);
});

// ---- repository: refusals

test('SERIES_CHANGED: expectSeries names another series; nothing moves', async () => {
  const { root, repo } = await setup();
  const before = await snap(root);
  const r = await repo.detachBookFromSeries(SO, { expectSeries: 'some-other-series' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'SERIES_CHANGED');
  assert.deepEqual(await snap(root), before);
});

test('NOT_IN_SERIES: a standalone book is refused; nothing moves', async () => {
  const { root, repo } = await setup();
  const before = await snap(root);
  const r = await repo.detachBookFromSeries(PR, { expectSeries: SERIES });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'NOT_IN_SERIES');
  assert.deepEqual(await snap(root), before);
});

test('NOT_FOUND: an unknown book or a non-string id', async () => {
  const { repo } = await setup();
  for (const id of ['book_01W1000000000000000000ZZZZ', '', undefined, null, 42]) {
    const r = await repo.detachBookFromSeries(id, { expectSeries: SERIES });
    assert.equal(r.ok, false, String(id));
    assert.equal(r.code, 'NOT_FOUND', String(id));
  }
});

test('BAD_ARGS: missing or empty expectSeries, non-boolean dryRun or copyShared; nothing changes', async () => {
  const { root, repo } = await setup();
  const before = await snap(root);
  for (const input of [{}, { expectSeries: '' }, { expectSeries: 5 }, undefined, null, { expectSeries: SERIES, dryRun: 'yes' }, { expectSeries: SERIES, copyShared: 1 }]) {
    const r = await repo.detachBookFromSeries(SO, input);
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.equal(r.code, 'BAD_ARGS', JSON.stringify(input));
  }
  assert.deepEqual(await snap(root), before);
});

test('FOLDER_TAKEN: a top-level folder of the same name exists; nothing is moved or copied', async () => {
  const { root, repo } = await setup();
  await fs.mkdir(abs(root, 'salt-orchard-2'));
  const before = await snap(root);
  const r = await repo.detachBookFromSeries(SO, { expectSeries: SERIES });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'FOLDER_TAKEN');
  assert.deepEqual(await snap(root), before, 'no copies written either');
  assert.equal((await repo.getBook(SO)).path, SO_DIR);
});

// ---- reconnect

test('detach, then move back into the same series: ids unchanged and no link that resolved before is broken', async () => {
  const { root, repo } = await setup();
  const idsBefore = await idsUnder(abs(root, SO_DIR));
  const d = await repo.detachBookFromSeries(SO, { expectSeries: SERIES });
  assert.equal(d.ok, true, JSON.stringify(d));
  const copiedIds = d.copied.map((c) => c.id);
  const m = await repo.moveBookToSeries(SO, { seriesSlug: SERIES });
  assert.equal(m.ok, true, JSON.stringify(m));
  assert.equal(m.path, SO_DIR);

  const idsAfter = await idsUnder(abs(root, SO_DIR));
  for (const id of idsBefore) assert.ok(idsAfter.includes(id), `id kept: ${id}`);
  assert.deepEqual(idsAfter.filter((id) => !idsBefore.includes(id)).sort(), [...copiedIds].sort(), 'only the copies are new');
  const all = await diags(root);
  assert.equal(all.filter((x) => x.code === 'E301').length, 0, 'no broken links');
  assert.deepEqual(all.filter((x) => x.severity === 'error').map((x) => x.code), []);
  // the copies shadow the shared entries again: W309 is expected and acceptable
  assert.ok(all.filter((x) => x.code === 'W309').length >= 2);
});

test('COPY_FAILED: a copy that fails stops before the move; the copies already made are listed and the folder stays in the series', async () => {
  const { root, repo } = await setup();
  let calls = 0;
  let moved = false;
  const detach = detachBookFromSeriesMethod({
    root,
    probe: { libraryKind: async () => 'library', exists: (rel) => exists(root, rel) },
    readValidate: () => validate(root),
    bookById: async (id) => (await validate(root)).books.find((b) => b.id === id) ?? null,
    // the first copy goes through the real repository; the second one fails
    copyEntry: async (id, entryId) => (++calls === 1 ? repo.copyEntryIntoBook(id, entryId) : { ok: false, code: 'DISK_FULL', message: 'no space left' }),
    beforeMove: async () => {
      moved = true;
    },
    afterMove: async () => {},
  });
  const r = await detach(SO, { expectSeries: SERIES });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'COPY_FAILED');
  assert.equal(r.copied.length, 1, 'the one copy made is listed');
  assert.match(r.copied[0].id, /^entry_/);
  assert.equal(r.failed.code, 'DISK_FULL');
  assert.equal(moved, false, 'the move never started');
  assert.ok(await exists(root, 'tidewater/salt-orchard-2/book.md'), 'the book is still in the series');
  assert.ok(!(await exists(root, 'salt-orchard-2')));
});
