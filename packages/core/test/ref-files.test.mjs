// V3-P5 section 3: refFiles turns StoryRefs into book-relative file paths that getRawFile accepts, on a copy of salt-orchard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFsRepository } from '../src/index.mjs';
import { copyFixture } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const ARRIVAL = 'scene_01S50000000000000000000002';
const ARCHIVED_SCENE = 'scene_01S50000000000000000000007';
const MAREN = 'entry_01S5000000000000000000000G';
const THREAD = 'thread_01S5000000000000000000000T';
const EVENT = 'event_01S5000000000000000000000W';
const NOTE = 'note_01S50000000000000000000011';
const GONE = 'scene_01S5ZZZZZZZZZZZZZZZZZZZZZZ';
const ref = (id) => ({ kind: id.slice(0, id.indexOf('_')), id });

test('refFiles: ok refs resolve to book-relative paths getRawFile reads, in request order', async () => {
  const repo = createFsRepository(await copyFixture('valid/salt-orchard'));
  try {
    const ids = [MAREN, ARRIVAL, THREAD, EVENT, NOTE];
    const out = await repo.refFiles(BOOK, ids.map(ref));
    assert.deepEqual(out.map((r) => r.ref), ids.map((id) => `${id.slice(0, id.indexOf('_'))}:${id}`));
    for (const r of out) {
      assert.equal(r.state, 'ok', r.ref);
      assert.equal(typeof r.title, 'string');
      assert.match(r.path, /\.md$/);
      assert.equal(r.path.startsWith('/'), false);
      assert.ok(await repo.getRawFile(BOOK, r.path), `getRawFile accepts ${r.path}`);
    }
  } finally {
    await repo.close();
  }
});

test('refFiles: archived is reported, missing and unsupported kinds have no path, no such book is null', async () => {
  const repo = createFsRepository(await copyFixture('valid/salt-orchard'));
  try {
    const out = await repo.refFiles(BOOK, [ref(ARCHIVED_SCENE), ref(GONE), { kind: 'canvas', id: 'plan' }, { kind: 'suggestion', id: 'note_01S5ZZZZZZZZZZZZZZZZZZZZZZ' }]);
    assert.equal(out[0].state, 'archived');
    assert.ok(await repo.getRawFile(BOOK, out[0].path));
    for (const r of out.slice(1)) assert.deepEqual({ state: r.state, title: r.title, path: r.path }, { state: 'missing', title: null, path: null });
    assert.equal(await repo.refFiles('book_NOPE', [ref(ARRIVAL)]), null);
    assert.deepEqual(await repo.refFiles(BOOK, []), []);
  } finally {
    await repo.close();
  }
});
