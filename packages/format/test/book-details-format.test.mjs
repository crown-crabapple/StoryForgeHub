// v3 Phase 4 (Preflight, additive within v1): the optional book fields `isbn` (a valid ISBN-10 or ISBN-13) and `edition` (one line, at most 80 characters).
// Each case edits a temp copy of valid/salt-orchard and compares the diagnostics with the untouched copy's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate, isValidIsbn, EDITION_MAX } from '../src/index.mjs';
import { VALID } from './helpers.mjs';

const keys = (r) => r.diagnostics.map((d) => `${d.code} | ${d.file} | ${d.location}`).sort();
/** The diagnostics the given `book.md` lines add. */
async function added(lines) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fmt-book-'));
  const root = path.join(base, 'salt-orchard');
  fs.cpSync(path.join(VALID, 'salt-orchard'), root, { recursive: true });
  const before = keys(await validate(root));
  const file = path.join(root, 'book.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/\r?\nprofile:/, (m) => `\n${lines.join('\n')}${m}`));
  return keys(await validate(root)).filter((k) => !before.includes(k));
}

test('isValidIsbn: ISBN-13 and ISBN-10, with and without hyphens, check digit enforced', () => {
  for (const ok of ['9780306406157', '978-0-306-40615-7', '978 0 306 40615 7', '0306406152', '0-306-40615-2', '080442957X', '0-8044-2957-x']) assert.equal(isValidIsbn(ok), true, ok);
  for (const bad of ['9780306406158', '0306406153', '080442957Y', '978030640615', '97803064061577', '', ' ', 'abc', '978--0306406157', '0X06406152', 42, null, undefined]) assert.equal(isValidIsbn(bad), false, String(bad));
});

test('a book with no isbn and no edition is unchanged; valid ones add no diagnostics', async () => {
  assert.deepEqual(await added([]), []);
  assert.deepEqual(await added(['isbn: 978-0-306-40615-7', 'edition: First edition']), []);
  assert.deepEqual(await added([`isbn: "0306406152"`, `edition: "${'e'.repeat(EDITION_MAX)}"`]), []);
});

test('a bad isbn or an edition that is too long is E102 at that key', async () => {
  assert.deepEqual(await added(['isbn: 978-0-306-40615-8']), ['E102 | book.md | isbn']);
  assert.deepEqual(await added([`edition: "${'e'.repeat(EDITION_MAX + 1)}"`]), ['E102 | book.md | edition']);
  assert.deepEqual(await added(['isbn: 12', 'edition: 3']), ['E102 | book.md | edition', 'E102 | book.md | isbn']);
});
