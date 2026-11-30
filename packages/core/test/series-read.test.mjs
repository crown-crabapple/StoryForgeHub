// V3-P6 sections 2 and 3: the series timeline and where a shared entry is used, on a copy of the tidewater fixture
// (series tidewater: salt-orchard-2 is book 1, low-tide is book 2; pilgrims-road is standalone). Reads only: every call is checked to change nothing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFsRepository } from '../src/index.mjs';
import { copyFixture, snapshot } from './helpers.mjs';

const SO = 'book_01W10000000000000000000006';
const LT = 'book_01W1000000000000000000000A';
const PR = 'book_01W1000000000000000000000E';
const ILSE = 'entry_01W10000000000000000000003';
const PORT = 'entry_01W10000000000000000000004'; // shared; low-tide has its own port-aldine (W309)
const MAREN = 'entry_01W10000000000000000000008'; // salt-orchard-2 only
const SCENE_SO = 'scene_01W10000000000000000000007';
const SCENE_LT = 'scene_01W1000000000000000000000B';

const repos = [];
after(async () => {
  for (const r of repos) await r.close();
});

async function setup() {
  const root = await copyFixture('valid/tidewater');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repo);
  await repo.rebuildIndex();
  return { root, repo };
}
const snap = (root) => snapshot(root, { skipStoryforge: true });
const SERIES = { id: 'series_01W10000000000000000000002', slug: 'tidewater', title: 'The Tidewater Books' };

test('series timeline: a standalone book is empty and well formed; an unknown book is null', async () => {
  const { repo } = await setup();
  assert.deepEqual(await repo.seriesTimeline(PR), { series: null, books: [], hidden: 0 });
  assert.equal(await repo.seriesTimeline('book_01W1000000000000000000000Z'), null);
});

test('series timeline: every book of the series in series_number order, each with its own events unchanged, the same from either book', async () => {
  const { root, repo } = await setup();
  assert.equal((await repo.createEvent(LT, { title: 'The ledger is lost', slug: 'ledger-lost', order: 2, when: 'Autumn' })).ok, true);
  assert.equal((await repo.createEvent(LT, { title: 'The ebb', slug: 'the-ebb', order: 1 })).ok, true);
  assert.equal((await repo.createEvent(SO, { title: 'Arrival at the quay', slug: 'arrival-at-quay', order: 1 })).ok, true);
  const before = await snap(root);
  const t = await repo.seriesTimeline(SO);
  assert.deepEqual(t.series, SERIES);
  assert.equal(t.hidden, 0);
  assert.deepEqual(t.books.map((b) => [b.id, b.slug, b.title, b.series_number]), [
    [SO, 'salt-orchard-2', 'Salt Orchard Two', 1],
    [LT, 'low-tide', 'Low Tide', 2],
  ]);
  assert.deepEqual(t.books[0].events.map((e) => e.slug), ['arrival-at-quay']);
  assert.deepEqual(t.books[1].events.map((e) => e.slug), ['the-ebb', 'ledger-lost'], 'a book keeps its own event order');
  assert.deepEqual(t.books[0].events, (await repo.getTimeline(SO)).events, 'the events are the book\'s GET /timeline events, unchanged');
  assert.deepEqual(t.books[1].events, (await repo.getTimeline(LT)).events);
  assert.deepEqual(await repo.seriesTimeline(LT), t);
  assert.deepEqual(await snap(root), before, 'a read writes nothing');
});

test('series timeline: a book of the series without events is listed with an empty list', async () => {
  const { repo } = await setup();
  const t = await repo.seriesTimeline(LT);
  assert.deepEqual(t.books.map((b) => b.events), [[], []]);
});

test('series usage: a shared entry lists every book with links and scenes, in series order; the same from either book', async () => {
  const { root, repo } = await setup();
  const before = await snap(root);
  const u = await repo.seriesUsage(SO, ILSE);
  assert.equal(u.shared, true);
  assert.deepEqual(u.series, SERIES);
  assert.equal(u.hidden, 0);
  assert.deepEqual(u.books.map((b) => b.id), [SO, LT]);
  const [so, lt] = u.books;
  assert.deepEqual([so.slug, so.title, so.series_number], ['salt-orchard-2', 'Salt Orchard Two', 1]);
  assert.deepEqual(so.scenes, [{ id: SCENE_SO, title: 'Arrival' }]);
  assert.deepEqual(lt.scenes, [{ id: SCENE_LT, title: 'Ebb' }]);
  // links = the link rows that reach the entry in that book's index (salt-orchard-2: the scene's pov, characters and prose link, and its Maren entry's two); low-tide: the scene's three
  assert.equal(so.links, (await repo.getBacklinks(SO, ILSE)).length);
  assert.equal(lt.links, (await repo.getBacklinks(LT, ILSE)).length);
  assert.deepEqual([so.links, lt.links], [5, 3]);
  assert.deepEqual([so.mentions, lt.mentions], [0, 0]);
  assert.deepEqual([so.shadowed, lt.shadowed], [false, false]);
  assert.deepEqual(await repo.seriesUsage(LT, 'ilse-hollis'), u, 'by slug, from the other book');
  assert.deepEqual(await snap(root), before);
});

test('series usage: a book with its own entry of the same slug is shadowed (W309)', async () => {
  const { repo } = await setup();
  const u = await repo.seriesUsage(SO, PORT);
  assert.equal(u.shared, true);
  assert.deepEqual(u.books.map((b) => [b.id, b.shadowed]), [[SO, false], [LT, true]]);
});

test('series usage: a book of the series that does not use the entry is still listed, with zeros', async () => {
  const { repo } = await setup();
  const u = await repo.seriesUsage(SO, 'port-aldine');
  const so = u.books.find((b) => b.id === SO);
  assert.equal(so.links > 0, true);
  const made = await repo.createEntry(SO, { type: 'character', name: 'Tobin Reyes', slug: 'tobin-reyes', where: 'series' });
  assert.equal(made.ok, true, JSON.stringify(made));
  const unused = await repo.seriesUsage(LT, 'tobin-reyes');
  assert.equal(unused.shared, true);
  assert.deepEqual(unused.books.map((b) => [b.id, b.links, b.mentions, b.scenes, b.shadowed]), [[SO, 0, 0, [], false], [LT, 0, 0, [], false]]);
});

test('series usage: the book\'s own entry is shared: false with no books; a standalone book is empty; unknown entries and books are null', async () => {
  const { repo } = await setup();
  assert.deepEqual(await repo.seriesUsage(SO, MAREN), { shared: false, series: SERIES, books: [], hidden: 0 });
  assert.deepEqual(await repo.seriesUsage(SO, 'maren-hollis'), { shared: false, series: SERIES, books: [], hidden: 0 });
  assert.deepEqual(await repo.seriesUsage(PR, ILSE), { shared: false, series: null, books: [], hidden: 0 });
  assert.equal(await repo.seriesUsage(SO, 'entry_01W1000000000000000000000Z'), null);
  assert.equal(await repo.seriesUsage('book_01W1000000000000000000000Z', ILSE), null);
  assert.equal(await repo.seriesUsage(SO, ''), null);
});

test('series usage: at most 20 scenes are listed', async () => {
  const { repo } = await setup();
  for (let i = 0; i < 22; i++) {
    const r = await repo.createScene(LT, { chapter: 1, after: null, title: `Extra ${i}`, slug: `extra-${i}`, body: 'The [[ilse-hollis]] light.\n' });
    assert.equal(r.ok, true, JSON.stringify(r));
  }
  await repo.rebuildIndex();
  const lt = (await repo.seriesUsage(SO, ILSE)).books.find((b) => b.id === LT);
  assert.equal(lt.scenes.length, 20);
  assert.equal(lt.links >= 22, true);
});
