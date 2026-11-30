// v3 Phase 9 M6 (ADR 0014): a universe file changed outside the app reaches every book of the library, as a series.md change does for the books of its series.
// Both the watch path (a live fs.watch on _universes/, including a folder that appears after the watcher started) and the poll path (no watch).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { countReconciles, setup, waitFor } from './watch-helpers.mjs';

const SO = 'book_01W10000000000000000000006';
const LT = 'book_01W1000000000000000000000A';
const ENTRY = (slug) => `---\nschema: storyforge.entry/v1\nid: entry_01H00000000000000000000077\nslug: ${slug}\ntype: location\nname: ${slug}\nstatus: sketch\n---\n## Overview\nWritten outside the app.\n`;

async function universe(repo) {
  assert.equal((await repo.createUniverse({ title: 'Tide World' })).ok, true);
  assert.equal((await repo.setUniverseSeries('tide-world', { add: 'tidewater' })).ok, true);
}

test('watch: an entry file written into _universes outside the app is seen by member books, and their indexes are reconciled', async (t) => {
  const counter = countReconciles(t);
  const { root, repo } = await setup(t, { fixture: 'valid/tidewater', wait: false });
  await universe(repo);
  // the folder appeared after the watcher started: give the resync a moment, then count only what the outside write causes
  await new Promise((r) => setTimeout(r, 600));
  counter.reset();
  assert.equal(await repo.getEntry(LT, 'tide-chart'), null);
  const file = path.join(root, '_universes', 'tide-world', 'codex', 'locations', 'tide-chart.md');
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, ENTRY('tide-chart'));
  const got = await waitFor(async () => repo.getEntry(LT, 'tide-chart'), { what: 'the universe entry to show in a member book' });
  assert.equal(got.scope, 'universe');
  assert.equal((await repo.getEntry(SO, 'tide-chart')).scope, 'universe');
  await waitFor(() => counter.count() >= 2, { what: 'the member books to be reconciled' });
  assert.ok(counter.calls().length >= 2);
});

test('poll: with no watch, a changed universe file has the books reconciled at the next poll', async (t) => {
  const counter = countReconciles(t);
  const { root, repo } = await setup(t, { fixture: 'valid/tidewater', wait: false, opts: { watch: false, pollMs: 100 } });
  await universe(repo);
  await new Promise((r) => setTimeout(r, 500));
  counter.reset();
  const file = path.join(root, '_universes', 'tide-world', 'universe.md');
  const text = await fs.readFile(file, 'utf8');
  await fs.writeFile(file, text.replace('title: "Tide World"', 'title: "Tide World Renamed"'));
  await waitFor(() => counter.count() >= 2, { what: 'a reconcile of the member books at the poll' });
  await waitFor(async () => (await repo.listUniverses())[0].title === 'Tide World Renamed', { what: 'the new title' });
});
