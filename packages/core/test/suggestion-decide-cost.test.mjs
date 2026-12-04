// Deciding suggestions does the least work that keeps the result right: the book's index is brought up to date by re-reading only the
// files that changed (never a full rebuild), once per call and once per batch, and the reply reuses the validate() the decision already ran.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createSuggestionMethods } from '../src/suggestions.mjs';
import { copyFixture } from './helpers.mjs';
import { ARRIVAL, ARRIVAL_REL, BOOK, abs, countReconciles, rowsOf, setup } from './watch-helpers.mjs';

const LINE_A = 'The ferry nudged the jetty and [[tobin-reyes|the ferryman]] threw her bag ashore.';
const LINE_B = 'Past the dunes lay [[salt-orchard]], half under water.';

/** Two suggestions on Arrival, each changing a different line of the scene as it is now. */
async function twoSuggestions(root, create) {
  const text = await fs.readFile(abs(root, ARRIVAL_REL), 'utf8');
  assert.ok(text.includes(LINE_A) && text.includes(LINE_B), 'fixture lines');
  const a = await create(BOOK, { target: ARRIVAL, proposedText: text.replace(LINE_A, 'The ferry kissed the jetty and the ferryman threw her bag ashore.'), source: 'author' });
  const b = await create(BOOK, { target: ARRIVAL, proposedText: text.replace(LINE_B, 'Past the dunes lay [[salt-orchard]], drowned to the knees of its quinces.'), source: 'author' });
  assert.ok(a.ok && b.ok, JSON.stringify([a, b]));
  return [a.id, b.id];
}

test('a batch decides each suggestion on its own but updates the index once, and the index sees the accepted text', async (t) => {
  const { root, repo } = await setup(t);
  const [a, b] = await twoSuggestions(root, (...x) => repo.createSuggestion(...x));
  const rc = countReconciles(t);
  const r = await repo.decideSuggestions(BOOK, [a, b, 'note_missing'], { decision: 'accept' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const [ra, rb, gone] = r.results;
  assert.deepEqual([ra.ok, rb.ok, ra.status, rb.status], [true, true, 'accepted', 'accepted']);
  assert.ok(ra.opId && rb.opId && ra.opId !== rb.opId, 'each accept is its own undoable change');
  assert.deepEqual([gone.id, gone.ok, gone.code], ['note_missing', false, 'NOT_FOUND']);
  const scene = await fs.readFile(abs(root, ARRIVAL_REL), 'utf8');
  assert.ok(scene.includes('kissed the jetty') && scene.includes('knees of its quinces'), 'both hunks applied');
  assert.equal(rc.calls().filter((c) => c.reason === 'write').length, 1, `one index update for the batch: ${JSON.stringify(rc.calls())}`);
  const hits = rowsOf(await repo.search('quinces', { bookId: BOOK }));
  assert.ok(hits.some((h) => JSON.stringify(h).includes(ARRIVAL)), `the index has the accepted text: ${JSON.stringify(hits)}`);
});

test('one decision updates the index once and answers with the decided suggestion', async (t) => {
  const { root, repo } = await setup(t);
  const [a, b] = await twoSuggestions(root, (...x) => repo.createSuggestion(...x));
  const rc = countReconciles(t);
  const d = await repo.decideSuggestion(BOOK, a, { decision: 'decline' });
  assert.equal(d.ok, true, JSON.stringify(d));
  assert.equal(d.suggestion?.status, 'declined');
  assert.equal(d.suggestion?.target_title, 'Arrival');
  const acc = await repo.decideSuggestion(BOOK, b, { decision: 'accept' });
  assert.equal(acc.ok, true, JSON.stringify(acc));
  assert.equal(acc.suggestion?.status, 'accepted');
  assert.equal(acc.suggestion?.hunks.every((h) => h.status === 'accepted'), true);
  assert.equal(rc.calls().filter((c) => c.reason === 'write').length, 2, 'one index update per decision');
  const again = await repo.decideSuggestion(BOOK, b, { decision: 'accept' });
  assert.equal(again.code, 'ALREADY_DECIDED');
});

test('decisions use the incremental index update, never the full rebuild', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const full = [];
  const changed = [];
  const m = createSuggestionMethods({ root, reconcile: async (p) => full.push(p), reconcileChanged: async (p) => changed.push(p) });
  const [a, b] = await twoSuggestions(root, m.createSuggestion);
  changed.length = 0;
  assert.equal((await m.decideSuggestion(BOOK, a, { decision: 'accept' })).ok, true);
  const batch = await m.decideSuggestions(BOOK, [b], { decision: 'decline' });
  assert.deepEqual(batch.results.map((x) => [x.ok, x.status]), [[true, 'declined']]);
  assert.deepEqual([full.length, changed.length], [0, 2]);
  const none = await m.decideSuggestions(BOOK, [b], { decision: 'decline' });
  assert.equal(none.results[0].code, 'ALREADY_DECIDED');
  assert.equal(changed.length, 2, 'a batch that changed nothing does not touch the index');
  assert.equal((await m.decideSuggestions('book_nope', [b], { decision: 'accept' })).code, 'NOT_FOUND');
});
