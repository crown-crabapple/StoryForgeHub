// v3 Phase 9 M2: query.chapters() carries the chapter's own id when the chapter folder has a chapter.md with an id.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { copyFixture, openFor } from './helpers.mjs';

const plain = (v) => JSON.parse(JSON.stringify(v));
const CH = 'manuscript/act-01-low-water/ch-002-the-grafting/chapter.md';

async function chaptersOf(root) {
  const { idx } = await openFor(root);
  const built = await idx.rebuild();
  assert.equal(built.ok, true, JSON.stringify(built));
  return plain(await idx.query.chapters());
}

test('chapters(): ids of chapters that have a chapter.md, no id key for the one that has none; other fields unchanged', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const chapters = await chaptersOf(root);
  assert.deepEqual(chapters.map((c) => [c.act, c.chapter, c.id]), [
    [1, 0, 'chap_01S5000000000000000000000D'],
    [1, 1, 'chap_01S5000000000000000000000E'],
    [1, 2, 'chap_01S5000000000000000000000F'],
    [2, 3, undefined],
  ]);
  const last = chapters.at(-1);
  assert.equal(Object.hasOwn(last, 'id'), false);
  assert.equal(chapters[1].title, 'The Drowned Rows');
  assert.equal(chapters[1].label, 'Chapter One');
});

test('chapters(): a chapter.md with its id line removed gives no id key; the rest of the list is unaffected', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const file = path.join(root, ...CH.split('/'));
  await fs.writeFile(file, (await fs.readFile(file, 'utf8')).replace(/^id: .*\r?\n/m, ''));
  const chapters = await chaptersOf(root);
  const two = chapters.find((c) => c.chapter === 2);
  assert.equal(Object.hasOwn(two, 'id'), false);
  assert.deepEqual(chapters.filter((c) => c.id).map((c) => c.chapter), [0, 1]);
});
