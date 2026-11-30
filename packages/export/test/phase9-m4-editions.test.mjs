// v3 Phase 9 M4 (ADR 0012): exporting a chosen edition. Metadata, cover, include lists and exclude_statuses come from the edition file;
// a book without edition files is exported as before.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assembleManuscript, editionLayout, exportBook, renderInterior } from '../src/index.mjs';
import { SCENES, checkXml, cleanup, copyBook, readEpub, readZip, textOf } from './helpers.mjs';

after(cleanup);

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82, 1, 2, 3, 4, 250, 251]);
const OUTLINE = Object.values(SCENES).find((s) => s.status === 'outline').phrase;
const DRAFTING = Object.values(SCENES).find((s) => s.status === 'drafting').phrase;
const REVISED = Object.values(SCENES).find((s) => s.status === 'revised').phrase;

const PAPERBACK = `---
schema: storyforge.edition/v1
id: note_01H00000000000000000000053
slug: paperback
name: Paperback
format: print
primary: true
isbn: "978-0-306-40615-7"
version: "First edition"
interior: {"trim":"5.5x8.5","fontSize":11.5}
include: {"front":["title","copyright","dedication"],"back":["about-author"],"exclude_statuses":["outline"]}
distribution: {"bisac":["FIC019000","FIC002000"],"keywords":["orchard","coastal fiction"],"price":{"amount":14.99,"currency":"USD"},"publication_date":"2027-03-01","publisher":"Saltmarsh Press"}
cover: assets/images/cover.png
created: "2026-11-30T10:00:00Z"
---

The trade paperback.
`;

const EBOOK = `---
schema: storyforge.edition/v1
id: note_01H00000000000000000000054
slug: ebook
name: Ebook
format: ebook
primary: false
isbn: "978-1-4028-9462-6"
version: "Digital edition"
interior: {}
include: {"front":["copyright"],"back":[],"exclude_statuses":["drafting","outline"]}
distribution: {"bisac":[],"keywords":[],"price":null,"publication_date":null,"publisher":null}
created: "2026-11-30T10:05:00Z"
---

The ebook.
`;

/** A copy of the sample book with two edition files and a cover image for the paperback. */
function bookWithEditions() {
  const root = copyBook();
  const dir = path.join(root, 'publish', 'editions');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'paperback.md'), PAPERBACK);
  fs.writeFileSync(path.join(dir, 'ebook.md'), EBOOK);
  fs.mkdirSync(path.join(root, 'assets', 'images'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets', 'images', 'cover.png'), PNG);
  return root;
}

const text = async (root, format, options = {}) => textOf(format, (await exportBook(root, format, options)).bytes);

test('default export uses the primary edition: its ISBN is the EPUB identifier and its version is the edition', async () => {
  const root = bookWithEditions();
  const ep = readEpub((await exportBook(root, 'epub', {})).bytes);
  assert.match(ep.opf, /<dc:identifier id="bookid">urn:isbn:9780306406157<\/dc:identifier>/);
  assert.deepEqual(checkXml(ep.opf), []);
  const m = await assembleManuscript(root, {});
  assert.equal(m.isbn, '978-0-306-40615-7');
  assert.equal(m.edition, 'First edition');
  assert.equal(m.editionInfo.slug, 'paperback');
  assert.equal(m.editionInfo.virtual, false);
});

test('edition: "ebook" uses the other edition ISBN, and an unknown slug is NO_EDITION', async () => {
  const root = bookWithEditions();
  const ep = readEpub((await exportBook(root, 'epub', { edition: 'ebook' })).bytes);
  assert.match(ep.opf, /<dc:identifier id="bookid">urn:isbn:9781402894626<\/dc:identifier>/);
  await assert.rejects(exportBook(root, 'epub', { edition: 'audio' }), (e) => e.code === 'NO_EDITION' && /no edition audio in this book/.test(e.message));
});

test('a bad slug is BAD_OPTION', async () => {
  const root = bookWithEditions();
  for (const edition of ['Not A Slug', '../x', '', 5]) {
    await assert.rejects(exportBook(root, 'markdown', { edition }), (e) => e.code === 'BAD_OPTION', String(edition));
  }
});

test('exclude_statuses of the edition drops those scenes, and an explicit option wins', async () => {
  const root = bookWithEditions();
  for (const format of ['markdown', 'epub']) {
    const paper = await text(root, format);
    assert.ok(!paper.includes(OUTLINE), `${format}: paperback drops outline scenes`);
    assert.ok(paper.includes(DRAFTING) && paper.includes(REVISED), `${format}: paperback keeps the rest`);
    const ebook = await text(root, format, { edition: 'ebook' });
    assert.ok(!ebook.includes(OUTLINE) && !ebook.includes(DRAFTING), `${format}: ebook drops drafting and outline`);
    assert.ok(ebook.includes(REVISED), `${format}: ebook keeps revised`);
    const override = await text(root, format, { edition: 'ebook', excludeStatuses: [] });
    assert.ok(override.includes(OUTLINE) && override.includes(DRAFTING), `${format}: excludeStatuses [] overrides the edition`);
  }
});

test('a front list without "title" drops the title page; titlePage passed by the caller wins', async () => {
  const root = bookWithEditions();
  assert.equal((await assembleManuscript(root, {})).options.titlePage, true);
  assert.equal((await assembleManuscript(root, { edition: 'ebook' })).options.titlePage, false);
  assert.equal((await assembleManuscript(root, { edition: 'ebook', titlePage: true })).options.titlePage, true);
  const withTitle = readEpub((await exportBook(root, 'epub', {})).bytes);
  const without = readEpub((await exportBook(root, 'epub', { edition: 'ebook' })).bytes);
  const html = (ep) => ep.spine.map((p) => ep.byName.get(p).data.toString('utf8')).join('');
  assert.ok(html(withTitle).includes('epub:type="titlepage"'));
  assert.ok(!html(without).includes('epub:type="titlepage"'));
});

test('epub opf: publisher, date, subjects (BISAC first, then keywords) after the language, in a fixed order', async () => {
  const ep = readEpub((await exportBook(bookWithEditions(), 'epub', {})).bytes);
  const at = (s) => ep.opf.indexOf(s);
  const order = [
    '<dc:language>', '<dc:publisher>Saltmarsh Press</dc:publisher>', '<dc:date>2027-03-01</dc:date>', '<dc:subject>FIC019000</dc:subject>',
    '<dc:subject>FIC002000</dc:subject>', '<dc:subject>orchard</dc:subject>', '<dc:subject>coastal fiction</dc:subject>', 'dcterms:modified',
  ].map(at);
  assert.ok(order.every((n) => n >= 0), 'all present');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'in order');
  const plain = readEpub((await exportBook(bookWithEditions(), 'epub', { edition: 'ebook' })).bytes);
  assert.ok(!/<dc:(publisher|date|subject)>/.test(plain.opf), 'an edition without distribution data adds nothing');
});

test('epub cover: in the manifest with cover-image, a cover meta, and the bytes in the zip; none for an edition without one', async () => {
  const ep = readEpub((await exportBook(bookWithEditions(), 'epub', {})).bytes);
  const cover = [...ep.manifest.values()].find((i) => i.properties.split(/\s+/).includes('cover-image'));
  assert.ok(cover, 'manifest item with properties="cover-image"');
  assert.equal(cover.type, 'image/png');
  assert.equal(cover.path, 'OEBPS/images/cover.png');
  assert.ok(ep.byName.get(cover.path).data.equals(PNG), 'the image bytes are copied unchanged');
  assert.match(ep.opf, /<meta name="cover" content="cover-image"\/>/);
  assert.deepEqual(checkXml(ep.opf), []);
  const none = readEpub((await exportBook(bookWithEditions(), 'epub', { edition: 'ebook' })).bytes);
  assert.ok(![...none.manifest.values()].some((i) => i.properties.includes('cover-image')));
  assert.ok(!none.zip.entries.some((e) => e.name.includes('images/')));
});

test('epub cover: the book.md cover of a book without edition files is included too; a missing file, a non-image and a path outside the book are not', async () => {
  const root = copyBook();
  fs.mkdirSync(path.join(root, 'assets', 'images'), { recursive: true });
  fs.writeFileSync(path.join(root, 'assets', 'images', 'orchard-map.png'), PNG);
  const bookFile = path.join(root, 'book.md');
  fs.writeFileSync(bookFile, fs.readFileSync(bookFile, 'utf8').replace(/\r?\nprofile:/, (m) => `\ncover: assets/images/orchard-map.png${m}`));
  const ep = readEpub((await exportBook(root, 'epub', {})).bytes);
  assert.ok(ep.byName.has('OEBPS/images/cover.png'));
  assert.ok([...ep.manifest.values()].some((i) => i.properties === 'cover-image'));

  const bookMd = bookFile;
  const original = fs.readFileSync(bookMd, 'utf8');
  for (const cover of ['assets/images/missing.png', 'assets/notes.txt', 'assets/../../outside.png']) {
    fs.writeFileSync(path.join(root, 'assets', 'notes.txt'), 'not an image');
    fs.writeFileSync(bookMd, original.replace(/^cover: .*$/m, `cover: ${cover}`));
    const e = readEpub((await exportBook(root, 'epub', {})).bytes);
    assert.ok(![...e.manifest.values()].some((i) => i.properties.includes('cover-image')), cover);
    assert.ok(!e.zip.entries.some((x) => x.name.includes('images/')), cover);
  }
});

test('epub output stays deterministic with an edition and a cover', async () => {
  const a = await exportBook(bookWithEditions(), 'epub', {});
  const b = await exportBook(bookWithEditions(), 'epub', {});
  assert.ok(a.bytes.equals(b.bytes));
});

test('docx core.xml carries the ISBN as dc:identifier; pdf Info carries the edition as /Subject (named editions only)', async () => {
  const root = bookWithEditions();
  const core = readZip((await exportBook(root, 'docx', {})).bytes).entries.find((e) => e.name === 'docProps/core.xml').data.toString('utf8');
  assert.match(core, /<dc:identifier>978-0-306-40615-7<\/dc:identifier>/);
  assert.deepEqual(checkXml(core), []);
  const plain = readZip((await exportBook(copyBook(), 'docx', {})).bytes).entries.find((e) => e.name === 'docProps/core.xml').data.toString('utf8');
  assert.ok(!plain.includes('dc:identifier'));
  const hex = (s) => `/Subject <FEFF${Buffer.from(s, 'utf16le').swap16().toString('hex').toUpperCase()}>`;
  assert.ok((await exportBook(root, 'pdf', {})).bytes.toString('latin1').includes(hex('Paperback, First edition')));
  assert.ok(!(await exportBook(copyBook(), 'pdf', {})).bytes.toString('latin1').includes('/Subject'));
});

test('a book without edition files: virtual primary edition, options as before', async () => {
  const m = await assembleManuscript(copyBook(), {});
  assert.equal(m.editionInfo.virtual, true);
  assert.equal(m.editionInfo.slug, null);
  assert.equal(m.options.titlePage, true);
  assert.deepEqual(m.options.excludeStatuses, []);
  await assert.rejects(assembleManuscript(copyBook(), { edition: 'paperback' }), (e) => e.code === 'NO_EDITION');
});

test('interior: copyright, dedication and about-the-author follow the edition include lists', async () => {
  const root = bookWithEditions();
  const layout = { frontMatter: { dedication: 'For Ilse' }, backMatter: { aboutAuthor: 'R. Fenwick writes by the sea.' } };
  const paper = renderInterior(await assembleManuscript(root, {}), layout).html;
  assert.ok(paper.includes('copyright-page') && paper.includes('class="front dedication"') && paper.includes('About the Author') && paper.includes('title-page'));
  assert.ok(paper.includes('ISBN 978-0-306-40615-7') && paper.includes('First edition'));
  const ebook = renderInterior(await assembleManuscript(root, { edition: 'ebook' }), layout).html;
  assert.ok(ebook.includes('copyright-page'));
  assert.ok(ebook.includes('ISBN 978-1-4028-9462-6'));
  assert.ok(!ebook.includes('class="front dedication"') && !ebook.includes('About the Author') && !ebook.includes('title-page'));
  // no edition files: everything stays on
  const plain = renderInterior(await assembleManuscript(copyBook(), {}), layout).html;
  assert.ok(plain.includes('copyright-page') && plain.includes('class="front dedication"') && plain.includes('About the Author'));
});

test('editionLayout: the edition interior over the book layout, margins and matter merged key by key', () => {
  const book = { trim: '6x9', fontSize: 11, margins: { inside: 0.9, outside: 0.6 }, frontMatter: { dedication: 'For Ilse', copyright: 'C' }, backMatter: { aboutAuthor: 'Bio' } };
  const ed = { interior: { trim: '5.5x8.5', margins: { inside: 1 }, frontMatter: { dedication: 'For Tobin' } } };
  const merged = editionLayout(book, ed);
  assert.deepEqual(merged, { trim: '5.5x8.5', fontSize: 11, margins: { inside: 1, outside: 0.6 }, frontMatter: { dedication: 'For Tobin', copyright: 'C' }, backMatter: { aboutAuthor: 'Bio' } });
  assert.equal(book.trim, '6x9', 'the book layout is not changed');
  assert.deepEqual(editionLayout(book, { interior: {} }), book);
  assert.deepEqual(editionLayout(undefined, null), {});
  assert.deepEqual(editionLayout({}, ed), ed.interior);
});
