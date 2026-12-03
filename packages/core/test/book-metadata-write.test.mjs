// v3 Phase 4: withBookMetadata rewrites only the book.md front-matter lines whose value really changes (review fix: the first version re-serialised
// the whole front matter, which reformatted keys the author never touched, e.g. `genre: [literary, coastal gothic]` -> `[ literary, coastal gothic ]`).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkBookMetadata, withBookMetadata } from '../src/fs-writes.mjs';

const SRC = '---\nschema: storyforge.book/v1\ntitle: The Salt Orchard\nsubtitle: ""\ngenre: [literary, coastal gothic]\nlanguage: en # a comment\nedition:\nlist:\n  - a\n---\nBody stays.\n';
const fm = (buf) => buf.toString('utf8').split('---')[1];
const apply = (patch, src = SRC) => {
  const c = checkBookMetadata(patch);
  assert.ok(c.ok, JSON.stringify(c));
  const r = withBookMetadata(Buffer.from(src, 'utf8'), c.values);
  assert.ok(r.ok);
  return r;
};

test('sending values the file already has changes nothing, byte for byte', () => {
  const r = apply({ genre: 'literary, coastal gothic', language: 'en' });
  assert.equal(r.changed, false);
  assert.equal(r.buf.toString('utf8'), SRC);
});

test('a new key is appended; every other line, comment and the body stay exactly as written', () => {
  const r = apply({ isbn: '978-0-306-40615-7' });
  assert.equal(r.buf.toString('utf8'), SRC.replace('  - a\n---', '  - a\nisbn: 978-0-306-40615-7\n---'));
});

test('a changed key rewrites only its own line and keeps its trailing comment', () => {
  const out = fm(apply({ language: 'en-GB' }).buf);
  assert.match(out, /^language: en-GB # a comment$/m);
  assert.match(out, /^genre: \[literary, coastal gothic\]$/m);
  assert.match(out, /^subtitle: ""$/m);
});

test('an empty value (edition:) is filled in on its own line', () => {
  assert.match(fm(apply({ edition: 'First edition' }).buf), /^edition: First edition$/m);
});

test('null removes the whole line', () => {
  const out = fm(apply({ subtitle: null }).buf);
  assert.doesNotMatch(out, /subtitle/);
  assert.match(out, /^title: The Salt Orchard\ngenre:/m);
});

test('values that would read back differently are quoted', () => {
  assert.match(fm(apply({ isbn: '0306406152' }).buf), /^isbn: "0306406152"$/m); // digits only would read as a number
  assert.match(fm(apply({ genre: ['noir', 'sea, salt'] }).buf), /^genre: \[noir, "sea, salt"\]$/m); // a comma would split the item
  assert.match(fm(apply({ subtitle: 'yes' }).buf), /^subtitle: yes$/m); // YAML 1.2 core: "yes" is a string
  assert.match(fm(apply({ subtitle: 'true' }).buf), /^subtitle: "true"$/m);
  assert.match(fm(apply({ subtitle: 'Book #2' }).buf), /^subtitle: "Book #2"$/m);
});

test('a block list value is replaced as a whole', () => {
  const src = '---\ntitle: T\ngenre:\n  - a\n  - b\nlanguage: en\n---\nx\n';
  assert.equal(fm(apply({ genre: ['c'] }, src).buf), '\ntitle: T\ngenre: [c]\nlanguage: en\n');
});

test('CRLF files stay CRLF', () => {
  const crlf = SRC.replace(/\n/g, '\r\n');
  const out = apply({ isbn: '0306406152', language: 'fr' }, crlf).buf.toString('utf8');
  assert.equal(out.replace(/\r\n/g, ''), out.replace(/\r\n/g, '').replace(/\n/g, '')); // no bare LF left
  assert.match(out, /\r\nlanguage: fr # a comment\r\n/);
  assert.match(out, /\r\nisbn: "0306406152"\r\n---\r\n/);
});

const SRC_STATUS = '---\nschema: storyforge.book/v1\ntitle: T\nstatus: drafting # keep\nlanguage: en\n---\nBody.\n';

test('status: a valid status is saved and only the status line changes', () => {
  for (const status of ['planning', 'drafting', 'revising', 'complete', 'archived']) {
    const r = apply({ status }, SRC_STATUS);
    assert.equal(r.changed, status !== 'drafting');
  }
  const r = apply({ status: 'archived' }, SRC_STATUS);
  assert.equal(r.buf.toString('utf8'), SRC_STATUS.replace('status: drafting', 'status: archived'));
});

test('status: an unknown status is BAD_ARGS naming the field', () => {
  for (const bad of ['finished', 'Archived', 5, true, [], {}]) {
    const c = checkBookMetadata({ status: bad });
    assert.equal(c.ok, false, JSON.stringify(bad));
    assert.equal(c.code, 'BAD_ARGS');
    assert.equal(c.field, 'status');
  }
});

test('status: null and the empty string are BAD_ARGS, status cannot be removed', () => {
  for (const bad of [null, undefined, '', '  ']) {
    const c = checkBookMetadata({ status: bad });
    assert.equal(c.ok, false, JSON.stringify(bad));
    assert.equal(c.code, 'BAD_ARGS');
    assert.equal(c.field, 'status');
  }
});
