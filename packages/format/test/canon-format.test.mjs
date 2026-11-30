// V3-P6 section 4: the canon snapshot reader and writer. Pure: a bad file is a message, never an exception.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CANON_SCHEMA, canonObjectPath, isCanonSlug, parseCanonSnapshot, serializeCanonSnapshot } from '../src/index.mjs';

const HASH_A = 'a'.repeat(64);
const HASH_B = `ab${'c'.repeat(62)}`;
const snapshot = (extra = {}) => ({
  id: 'note_01W10000000000000000000099',
  slug: 'book-one-published',
  title: 'Book One published',
  taken: '2026-11-29T14:00:00Z',
  book: 'book_01W10000000000000000000006',
  entries: [
    { id: 'entry_01W10000000000000000000003', slug: 'ilse-hollis', sha256: HASH_A },
    { id: 'entry_01W10000000000000000000004', slug: 'port-aldine', sha256: HASH_B },
  ],
  note: 'Shipped.\n\nSecond paragraph.',
  ...extra,
});
const refused = (text, stem, re) => {
  const r = parseCanonSnapshot(text, stem);
  assert.equal(r.ok, false, text.slice(0, 120));
  if (re) assert.match(/** @type {any} */ (r).message, re);
};

test('the contract example reads as written', () => {
  const text = `---
schema: storyforge.canon-snapshot/v1
id: note_01W10000000000000000000099
slug: book-one-published
title: Book One published
taken: 2026-11-29T14:00:00Z
book: book_01W10000000000000000000006
entries:
  - { id: entry_01W10000000000000000000003, slug: maren-hollis, sha256: ${HASH_A} }
---
Optional note (Markdown).
`;
  const r = parseCanonSnapshot(text, 'book-one-published');
  assert.equal(r.ok, true);
  assert.deepEqual(/** @type {any} */ (r).snapshot, {
    id: 'note_01W10000000000000000000099',
    slug: 'book-one-published',
    title: 'Book One published',
    taken: '2026-11-29T14:00:00Z',
    book: 'book_01W10000000000000000000006',
    entries: [{ id: 'entry_01W10000000000000000000003', slug: 'maren-hollis', sha256: HASH_A }],
    note: 'Optional note (Markdown).',
  });
});

test('what serializeCanonSnapshot writes reads back the same, with CRLF too', () => {
  const s = snapshot();
  const text = serializeCanonSnapshot(s);
  assert.match(text, /^---\nschema: storyforge\.canon-snapshot\/v1\nid: note_/);
  assert.equal(text.endsWith('Second paragraph.\n'), true);
  assert.deepEqual(parseCanonSnapshot(text, 'book-one-published'), { ok: true, snapshot: s });
  assert.deepEqual(parseCanonSnapshot(text.replace(/\n/g, '\r\n'), 'book-one-published'), { ok: true, snapshot: s });
  assert.equal(serializeCanonSnapshot(s), text, 'the same input gives the same bytes');
});

test('optional parts: no book, no note, no entries', () => {
  const s = snapshot({ book: null, note: '', entries: [] });
  const text = serializeCanonSnapshot(s);
  assert.doesNotMatch(text, /^book:/m);
  assert.match(text, /\nentries: \[\]\n---\n$/);
  assert.deepEqual(parseCanonSnapshot(text, 'book-one-published'), { ok: true, snapshot: s });
});

test('a title or slug that YAML would read as something else is quoted and survives', () => {
  for (const title of ['true', '123', 'Colon: inside', '# not a comment', 'Quote " and \\ slash', 'Line\nbreak']) {
    const s = snapshot({ title: title.replace(/\n/g, ' ') });
    assert.equal(/** @type {any} */ (parseCanonSnapshot(serializeCanonSnapshot(s), s.slug)).snapshot.title, s.title, title);
  }
  const s = snapshot({ slug: '2026', entries: [{ id: 'entry_01W10000000000000000000003', slug: 'null', sha256: HASH_A }] });
  const back = /** @type {any} */ (parseCanonSnapshot(serializeCanonSnapshot(s), '2026'));
  assert.equal(back.ok, true);
  assert.equal(back.snapshot.slug, '2026');
  assert.equal(back.snapshot.entries[0].slug, 'null');
});

test('serializeCanonSnapshot refuses what the reader would refuse', () => {
  assert.throws(() => serializeCanonSnapshot(snapshot({ id: 'nope' })), /not a valid canon snapshot/);
  assert.throws(() => serializeCanonSnapshot(snapshot({ title: '' })), /title/);
});

test('bad files are refused with a message, and nothing throws', () => {
  const ok = serializeCanonSnapshot(snapshot());
  refused('', 'x', /no front matter/);
  refused('plain text\n', 'x', /no front matter/);
  refused('---\nschema: [unclosed\n---\n', 'x', /front matter cannot be read/);
  refused('---\nschema: storyforge.canon-snapshot/v1\n', 'x', /front matter cannot be read/);
  refused('---\n- a list\n---\n', 'x', /front matter cannot be read/);
  refused('---\na: &anchor 1\nb: *anchor\n---\n', 'x', /front matter cannot be read/);
  refused(ok.replace(CANON_SCHEMA, 'storyforge.canon-snapshot/v2'), 'book-one-published', /schema/);
  refused(ok.replace(/^id: .*$/m, 'id: note_short'), 'book-one-published', /id must be note_/);
  refused(ok.replace(/^id: .*$/m, 'id: entry_01W10000000000000000000099'), 'book-one-published', /id must be note_/);
  refused(ok, 'another-name', /must equal the file name/);
  refused(ok.replace(/^slug: .*$/m, 'slug: Not A Slug'), 'Not A Slug', /slug must be/);
  refused(ok.replace(/^title: .*$/m, 'title: ""'), 'book-one-published', /title/);
  refused(ok.replace(/^taken: .*$/m, 'taken: "yesterday"'), 'book-one-published', /taken/);
  refused(ok.replace(/^taken: .*$/m, 'taken: 20261129'), 'book-one-published', /taken/);
  refused(ok.replace(/^book: .*$/m, 'book: entry_01W10000000000000000000003'), 'book-one-published', /book must be/);
  refused(ok.replace(/^entries:\n( {2}- .*\n)+/m, 'entries: nope\n'), 'book-one-published', /entries must be a list/);
  refused(ok.replace(/sha256: a+/, 'sha256: nothex'), 'book-one-published', /sha256/);
  refused(ok.replace(/sha256: a+/, `sha256: ${'A'.repeat(64)}`), 'book-one-published', /sha256/);
  refused(ok.replace(/id: entry_01W10000000000000000000003/, 'id: scene_01W10000000000000000000003'), 'book-one-published', /entries\[0\]\.id/);
  refused(ok.replace(/entry_01W10000000000000000000004/, 'entry_01W10000000000000000000003'), 'book-one-published', /listed twice/);
  refused(ok.replace(/\n {2}- \{ id: entry_01W10000000000000000000003.*\n/, '\n  - just text\n'), 'book-one-published', /entries\[0\] must be a mapping/);
  assert.equal(parseCanonSnapshot(/** @type {any} */ (null), 'x').ok, false);
  assert.equal(parseCanonSnapshot(/** @type {any} */ (undefined), 'x').ok, false);
});

test('the object path is the receipts layout under canon/objects, and slugs are plain words', () => {
  assert.equal(canonObjectPath(HASH_B), `canon/objects/ab/${HASH_B}`);
  for (const ok of ['a', 'book-one', 'v2-final', '2026']) assert.equal(isCanonSlug(ok), true, ok);
  for (const bad of ['', 'Book', 'a b', 'a--b', '-a', 'a-', 'a/b', '..', 'objects.md', 7, null, 'x'.repeat(81)]) assert.equal(isCanonSlug(bad), false, String(bad));
});
