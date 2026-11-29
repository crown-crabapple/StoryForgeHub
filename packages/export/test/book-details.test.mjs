// v3 Phase 4 (Preflight): `isbn` and `edition` in book.md reach the EPUB identifier and the interior's copyright page; a book without them is exported as before.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { assembleManuscript, exportBook, renderInterior } from '../src/index.mjs';
import { checkXml, cleanup, copyBook, readEpub } from './helpers.mjs';

after(cleanup);

/** A copy of the sample book whose book.md has the given extra front-matter lines. */
function bookWith(lines) {
  const root = copyBook();
  const file = path.join(root, 'book.md');
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, text.replace(/\r?\nprofile:/, (m) => `\n${lines.join('\n')}${m}`));
  return root;
}

test('epub: dc:identifier is urn:isbn:<digits> when book.md has an isbn; the book id stays as a second identifier', async () => {
  const ep = readEpub((await exportBook(bookWith(['isbn: 978-0-306-40615-7']), 'epub', {})).bytes);
  assert.match(ep.opf, /<dc:identifier id="bookid">urn:isbn:9780306406157<\/dc:identifier>/);
  assert.match(ep.opf, /<dc:identifier>book_01S5000000000000000000000A<\/dc:identifier>/);
  assert.deepEqual(checkXml(ep.opf), []);
});

test('epub: no isbn (or one that is not an ISBN) keeps the book id as the identifier, exactly as before', async () => {
  for (const lines of [[], ['isbn: not-an-isbn']]) {
    const ep = readEpub((await exportBook(bookWith(lines), 'epub', {})).bytes);
    assert.match(ep.opf, /<dc:identifier id="bookid">book_01S5000000000000000000000A<\/dc:identifier>/);
    assert.equal((ep.opf.match(/<dc:identifier/g) ?? []).length, 1);
  }
});

test('interior: the copyright page lists the edition and the ISBN, and nothing is added without them', async () => {
  const withBoth = renderInterior(await assembleManuscript(bookWith(['isbn: 978-0-306-40615-7', 'edition: First edition']), {}), {}).html;
  assert.match(withBoth, /<section class="front copyright-page">[\s\S]*<p>First edition<\/p>\s*<p>ISBN 978-0-306-40615-7<\/p>\s*<\/section>/);
  const plain = renderInterior(await assembleManuscript(copyBook(), {}), {}).html;
  assert.ok(!plain.includes('ISBN') && !plain.includes('edition'));
});
