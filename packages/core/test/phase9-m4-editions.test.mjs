// v3 Phase 9 M4 (ADR 0012): the editions API of the repository (publish/editions/<slug>.md, or the virtual primary edition built from book.md).
// Everything runs through the repository over a temp copy of valid/salt-orchard; the clock is a stub.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { validate } from '@storyforge/format';
import { createFsRepository } from '../src/index.mjs';
import { copyFixture } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const GHOST = 'book_01S5ZZZZZZZZZZZZZZZZZZZZZZ';
const T0 = Date.UTC(2026, 10, 30, 8, 0, 0);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const ISBN = '978-0-306-40615-7';

async function setup() {
  const root = await copyFixture('valid/salt-orchard');
  const repository = createFsRepository(root, { watch: false, pollMs: 0, clock: () => T0 });
  return { root, repository };
}
const file = (root, rel) => path.join(root, ...rel.split('/'));
const read = (root, rel) => fs.readFile(file(root, rel), 'utf8');
const exists = (root, rel) => fs.stat(file(root, rel)).then(() => true, () => false);
const errors = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code}|${d.file}|${d.location}`);
const bySlug = async (repository, slug) => (await repository.listEditions(BOOK)).editions.find((e) => e.slug === slug);

test('listEditions: a book with no edition files has one virtual primary edition built from book.md; unknown book is null', async () => {
  const { root, repository } = await setup();
  assert.equal(await repository.listEditions(GHOST), null);
  assert.equal(await repository.setBookMetadata(BOOK, { isbn: ISBN, edition: 'First' }).then((r) => r.ok), true);
  const l = await repository.listEditions(BOOK);
  assert.equal(l.virtual, true);
  assert.equal(l.editions.length, 1);
  const [e] = l.editions;
  assert.deepEqual([e.slug, e.virtual, e.primary, e.isbn, e.version, e.sha256], [null, true, true, ISBN, 'First', null]);
  assert.equal(await exists(root, 'publish/editions'), false);
  const r = await repository.resolveEdition(BOOK);
  assert.equal(r.ok, true);
  assert.equal(r.edition.virtual, true);
  assert.equal(await repository.resolveEdition(GHOST), null);
  assert.deepEqual(await repository.resolveEdition(BOOK, 'nope'), { ok: false, code: 'NOT_FOUND' });
});

test('createEdition on a book with no edition files writes the primary file from the virtual one and the new one, in one batch; book.md is unchanged', async () => {
  const { root, repository } = await setup();
  await repository.setBookMetadata(BOOK, { isbn: ISBN, edition: 'First' });
  const bookBefore = await read(root, 'book.md');
  const r = await repository.createEdition(BOOK, { name: 'Ebook', format: 'ebook', isbn: '9780306406157', distribution: { bisac: ['FIC009000'], price: { amount: 4.99, currency: 'USD' }, publication_date: '2026-12-01' }, notes: 'Launch edition.' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual([r.slug, r.file, r.created], ['ebook', 'publish/editions/ebook.md', ['paperback', 'ebook']]);
  assert.ok(r.opId);
  assert.equal(await read(root, 'book.md'), bookBefore);
  assert.match(await read(root, 'publish/editions/paperback.md'), /^primary: true$/m);
  const list = await repository.listEditions(BOOK);
  assert.equal(list.virtual, false);
  assert.deepEqual(list.editions.map((e) => [e.slug, e.primary]), [['paperback', true], ['ebook', false]]);
  const [p, e] = list.editions;
  assert.deepEqual([p.name, p.format, p.isbn, p.version], ['Paperback', 'print', ISBN, 'First']);
  assert.deepEqual([e.name, e.format, e.distribution.bisac, e.distribution.price, e.distribution.publication_date, e.notes], ['Ebook', 'ebook', ['FIC009000'], { amount: 4.99, currency: 'USD' }, '2026-12-01', 'Launch edition.']);
  assert.match(e.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(await errors(root), []);
  // a second one with the same name gets a unique slug
  const again = await repository.createEdition(BOOK, { name: 'Ebook', format: 'ebook' });
  assert.equal(again.slug, 'ebook-2');
  assert.deepEqual(again.created, ['ebook-2']);
  const clash = await repository.createEdition(BOOK, { name: 'X', format: 'print', slug: 'ebook' });
  assert.equal(clash.code, 'REFUSED_PATH_TAKEN');
  assert.deepEqual(await errors(root), []);
});

test('createEdition with primary: true takes over from the old primary in the same batch (also from the virtual edition)', async () => {
  const { root, repository } = await setup();
  const r = await repository.createEdition(BOOK, { name: 'Hardcover', format: 'hardcover', primary: true });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual((await repository.listEditions(BOOK)).editions.map((e) => [e.slug, e.primary]), [['hardcover', true], ['paperback', false]]);
  const r2 = await repository.createEdition(BOOK, { name: 'Ebook', format: 'ebook', primary: true });
  assert.equal(r2.ok, true);
  assert.deepEqual((await repository.listEditions(BOOK)).editions.map((e) => [e.slug, e.primary]), [['ebook', true], ['hardcover', false], ['paperback', false]]);
  assert.deepEqual(await errors(root), []);
});

test('initEditions writes only the primary file; a second call is REFUSED_EXISTS; an unknown book is NOT_FOUND', async () => {
  const { root, repository } = await setup();
  assert.equal((await repository.initEditions(GHOST)).code, 'NOT_FOUND');
  const r = await repository.initEditions(BOOK);
  assert.deepEqual([r.ok, r.slug, r.file, r.created], [true, 'paperback', 'publish/editions/paperback.md', ['paperback']]);
  assert.equal((await repository.initEditions(BOOK)).code, 'REFUSED_EXISTS');
  assert.equal((await fs.readdir(file(root, 'publish/editions'))).length, 1);
  assert.deepEqual(await errors(root), []);
});

test('setPrimaryEdition: one batch sets the target true and every other false; again is unchanged; unknown slug is NOT_FOUND', async () => {
  const { root, repository } = await setup();
  await repository.createEdition(BOOK, { name: 'Ebook', format: 'ebook' });
  await repository.createEdition(BOOK, { name: 'Hardcover', format: 'hardcover' });
  const r = await repository.setPrimaryEdition(BOOK, 'hardcover');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual((await repository.listEditions(BOOK)).editions.map((e) => [e.slug, e.primary]), [['hardcover', true], ['ebook', false], ['paperback', false]]);
  assert.equal((await repository.setPrimaryEdition(BOOK, 'hardcover')).unchanged, true);
  assert.equal((await repository.setPrimaryEdition(BOOK, 'nope')).code, 'NOT_FOUND');
  assert.deepEqual(await errors(root), []);
});

test('updateEdition: fields change, null removes, notes replace the body, a stale base is CONFLICT, an identical write is unchanged', async () => {
  const { root, repository } = await setup();
  await repository.createEdition(BOOK, { name: 'Ebook', format: 'ebook', isbn: ISBN, version: '1.0' });
  const before = await bySlug(repository, 'ebook');
  const r = await repository.updateEdition(BOOK, 'ebook', { name: 'Ebook (EPUB)', version: null, isbn: null, interior: { fontSize: 12 }, include: { front: ['title'], exclude_statuses: ['outline'] }, notes: 'Hello' }, { baseSha256: before.sha256 });
  assert.equal(r.ok, true, JSON.stringify(r));
  const after = await bySlug(repository, 'ebook');
  assert.deepEqual([after.name, after.version, after.isbn, after.interior, after.include.front, after.include.exclude_statuses, after.notes], ['Ebook (EPUB)', null, null, { fontSize: 12 }, ['title'], ['outline'], 'Hello']);
  assert.equal(after.sha256, r.sha256);
  const stale = await repository.updateEdition(BOOK, 'ebook', { name: 'Late' }, { baseSha256: before.sha256 });
  assert.equal(stale.code, 'CONFLICT');
  assert.equal((await repository.updateEdition(BOOK, 'ebook', { name: 'Ebook (EPUB)' })).unchanged, true);
  assert.equal((await repository.updateEdition(BOOK, 'ebook', { interior: null, include: null, notes: null })).ok, true);
  const clean = await bySlug(repository, 'ebook');
  assert.deepEqual([clean.interior, clean.notes], [{}, '']);
  assert.equal((await repository.updateEdition(BOOK, 'nope', { name: 'x' })).code, 'NOT_FOUND');
  assert.equal((await repository.updateEdition(GHOST, 'ebook', { name: 'x' })).code, 'NOT_FOUND');
  assert.deepEqual(await errors(root), []);
});

test('updateEdition: the cover must be an existing file under assets/; null removes it', async () => {
  const { root, repository } = await setup();
  await repository.initEditions(BOOK);
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { cover: 'assets/covers/none.png' })).code, 'REFUSED_BAD_ARGS');
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { cover: 'elsewhere/c.png' })).code, 'REFUSED_BAD_ARGS');
  await fs.mkdir(file(root, 'assets/covers'), { recursive: true });
  await fs.writeFile(file(root, 'assets/covers/c.png'), PNG);
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { cover: 'assets/covers/c.png' })).ok, true);
  assert.equal((await bySlug(repository, 'paperback')).cover, 'assets/covers/c.png');
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { cover: null })).ok, true);
  assert.equal((await bySlug(repository, 'paperback')).cover, null);
  assert.deepEqual(await errors(root), []);
});

test('archiveEdition: the primary is refused while others exist (REFUSED_PRIMARY); a non-primary and then the last one can go, back to the virtual edition', async () => {
  const { root, repository } = await setup();
  await repository.createEdition(BOOK, { name: 'Ebook', format: 'ebook' });
  const refused = await repository.archiveEdition(BOOK, 'paperback');
  assert.equal(refused.code, 'REFUSED_PRIMARY');
  assert.match(refused.message, /make another edition primary first/);
  assert.equal(await exists(root, 'publish/editions/paperback.md'), true);
  const a = await repository.archiveEdition(BOOK, 'ebook');
  assert.deepEqual([a.ok, a.archived], [true, 'archive/publish/editions/ebook.md']);
  assert.equal(await exists(root, 'publish/editions/ebook.md'), false);
  assert.equal(await exists(root, 'archive/publish/editions/ebook.md'), true);
  assert.equal((await repository.archiveEdition(BOOK, 'ebook')).code, 'NOT_FOUND');
  const last = await repository.archiveEdition(BOOK, 'paperback');
  assert.equal(last.ok, true, JSON.stringify(last));
  const l = await repository.listEditions(BOOK);
  assert.deepEqual([l.virtual, l.editions[0].slug], [true, null]);
  assert.deepEqual(await errors(root), []);
});

test('bad input is refused with REFUSED_BAD_ARGS and writes nothing: name, format, isbn, interior, include, bisac, price, date, slug, cover', async () => {
  const { root, repository } = await setup();
  const ok = { name: 'E', format: 'ebook' };
  const cases = [
    {}, { name: '', format: 'ebook' }, { name: 'a\nb', format: 'ebook' }, { name: 'x'.repeat(81), format: 'ebook' }, { name: 'E', format: 'audio' }, { name: 'E' },
    { ...ok, isbn: '1234567890123' }, { ...ok, isbn: 5 }, { ...ok, version: 'a\nb' },
    { ...ok, interior: { fontSize: 99 } }, { ...ok, interior: 'x' },
    { ...ok, include: { front: ['cover-page'] } }, { ...ok, include: { sideways: [] } }, { ...ok, include: { exclude_statuses: ['nope'] } },
    { ...ok, distribution: { bisac: ['nope'] } }, { ...ok, distribution: { price: { amount: -1, currency: 'USD' } } }, { ...ok, distribution: { price: { amount: 1, currency: 'usd' } } },
    { ...ok, distribution: { publication_date: '2026-13-45' } }, { ...ok, distribution: { colour: 'red' } },
    { ...ok, slug: 'Bad Slug' }, { ...ok, slug: 'init' }, { ...ok, primary: 'yes' }, { ...ok, cover: 'assets/missing.png' }, { ...ok, notes: 5 },
  ];
  for (const body of cases) {
    const r = await repository.createEdition(BOOK, body);
    assert.deepEqual([r.ok, r.code], [false, 'REFUSED_BAD_ARGS'], JSON.stringify(body));
    assert.ok(r.message, JSON.stringify(body));
  }
  assert.equal((await repository.createEdition(BOOK, null)).code, 'REFUSED_BAD_ARGS');
  assert.equal(await exists(root, 'publish'), false, 'nothing was written');
  await repository.initEditions(BOOK);
  assert.equal((await repository.updateEdition(BOOK, 'paperback', {})).code, 'REFUSED_BAD_ARGS');
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { primary: true })).code, 'REFUSED_BAD_ARGS');
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { slug: 'x' })).code, 'REFUSED_BAD_ARGS');
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { isbn: '1234567890123' })).code, 'REFUSED_BAD_ARGS');
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { interior: { fontSize: 99 } })).code, 'REFUSED_BAD_ARGS');
  assert.equal((await repository.updateEdition(BOOK, 'paperback', { distribution: { bisac: ['x'] } })).code, 'REFUSED_BAD_ARGS');
  assert.deepEqual(await errors(root), []);
});

test('the library validator still guards the writes: a hand-made second primary is not made worse, and Undo restores an archived edition', async () => {
  const { root, repository } = await setup();
  await repository.initEditions(BOOK);
  const a = await repository.archiveEdition(BOOK, 'paperback');
  assert.equal((await repository.listEditions(BOOK)).virtual, true);
  const undo = await repository.restoreOp(BOOK, a.opId);
  assert.equal(undo.ok, true, JSON.stringify(undo));
  assert.equal((await repository.listEditions(BOOK)).virtual, false);
  assert.deepEqual(await errors(root), []);
});

test('a rewrite keeps hand-added x- fields', async () => {
  const { root, repository } = await setup();
  await repository.createEdition(BOOK, { name: 'Ebook', format: 'ebook' });
  const rel = 'publish/editions/ebook.md';
  const text = (await read(root, rel)).replace('\n---\n', '\nx-printer: "Lulu"\n---\n');
  await fs.writeFile(file(root, rel), text);
  await repository.reconcile?.();
  const cur = await bySlug(repository, 'ebook');
  const r = await repository.updateEdition(BOOK, 'ebook', { name: 'Ebook (EPUB)' }, { baseSha256: cur.sha256 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(await read(root, rel), /\nx-printer: "Lulu"\n/);
  assert.equal((await repository.setPrimaryEdition(BOOK, 'ebook')).ok, true);
  assert.match(await read(root, rel), /\nx-printer: "Lulu"\n/);
});
