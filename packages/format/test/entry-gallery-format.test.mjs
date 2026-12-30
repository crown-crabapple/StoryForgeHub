// The gallery of a Codex entry (`images` in its front matter, additive within storyforge.entry/v1): what the validator accepts and reports.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate } from '../src/index.mjs';
import { VALID } from './helpers.mjs';

const keys = (r) => r.diagnostics.map((d) => `${d.code} | ${d.file} | ${d.location}`).sort();
const bases = [];
after(() => {
  for (const b of bases.splice(0)) fs.rmSync(b, { recursive: true, force: true });
});
function copy() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fmt-p9m3-'));
  bases.push(base);
  const root = path.join(base, 'salt-orchard');
  fs.cpSync(path.join(VALID, 'salt-orchard'), root, { recursive: true });
  return root;
}
/** Insert `lines` just before the closing --- of an existing file's front matter. */
async function editedFile(rel, lines) {
  const root = copy();
  const before = keys(await validate(root));
  const file = path.join(root, ...rel.split('/'));
  const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  const at = text.indexOf('\n---\n', 4);
  fs.writeFileSync(file, `${text.slice(0, at)}\n${lines}${text.slice(at)}`);
  return keys(await validate(root)).filter((k) => !before.includes(k));
}

const ENTRY = 'codex/locations/salt-orchard.md';

test('entry images: a list of { path, caption? } under the book is valid', async () => {
  assert.deepEqual(await editedFile(ENTRY, 'images: [{"path":"assets/entries/map.png","caption":"The orchard, mapped"},{"path":"assets/entries/gate.png"}]'), []);
});

test('entry images: a path that escapes the book is E103; a missing path, a bad caption or more than 50 images is E102', async () => {
  assert.deepEqual(await editedFile(ENTRY, 'images: [{"path":"../outside.png"}]'), [`E103 | ${ENTRY} | images[0].path`]);
  assert.deepEqual(await editedFile(ENTRY, 'images: ["assets/entries/map.png", {"caption":"x"}]'), [`E102 | ${ENTRY} | images[0].path`, `E102 | ${ENTRY} | images[1].path`]);
  assert.deepEqual(await editedFile(ENTRY, `images: [{"path":"assets/a.png","caption":"${'c'.repeat(201)}"}]`), [`E102 | ${ENTRY} | images[0].caption`]);
  const many = JSON.stringify(Array.from({ length: 51 }, (_, i) => ({ path: `assets/e${i}.png` })));
  assert.deepEqual(await editedFile(ENTRY, `images: ${many}`), [`E102 | ${ENTRY} | images`]);
});
