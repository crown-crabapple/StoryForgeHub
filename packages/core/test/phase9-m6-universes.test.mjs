// v3 Phase 9 M6 (ADR 0014): universes in the repository, on a copy of the tidewater fixture (series tidewater: salt-orchard-2 is book 1, low-tide is
// book 2; pilgrims-road is standalone). List, create, update, which series belong (including a move between universes in one batch), universe
// entries (create / edit / archive reconcile every member book), the entry lists and the usage answer. Every refusal is checked to change nothing.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { validate } from '@storyforge/format';
import { openStore } from '@storyforge/store';
import { createFsRepository } from '../src/index.mjs';
import { copyFixture, snapshot } from './helpers.mjs';

const SO = 'book_01W10000000000000000000006';
const LT = 'book_01W1000000000000000000000A';
const PR = 'book_01W1000000000000000000000E';
const ILSE = 'entry_01W10000000000000000000003';
const LT_SCENE = 'tidewater/low-tide/manuscript/act-01-one/ch-001-one/0010-ebb.md';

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
const text = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const exists = (root, rel) => fs.access(path.join(root, ...rel.split('/'))).then(() => true, () => false);
const errors = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error');

test('a library with no universe lists none, and an entry listing has no universe key', async () => {
  const { repo } = await setup();
  assert.deepEqual(await repo.listUniverses(), []);
  const list = await repo.listCodexEntries(SO);
  assert.equal(list.universe, undefined);
  // series entries now say where they come from
  const ilse = list.entries.find((e) => e.slug === 'ilse-hollis');
  assert.equal(ilse.scope, 'series');
  assert.equal(ilse.shared, true);
  assert.equal(list.entries.find((e) => e.slug === 'maren-hollis').scope, undefined);
});

test('createUniverse writes _universes/<slug>/universe.md, lists it, and refuses a taken name, a bad title or slug, and changes nothing then', async () => {
  const { root, repo } = await setup();
  const made = await repo.createUniverse({ title: 'The Tide World' });
  assert.equal(made.ok, true, JSON.stringify(made));
  assert.equal(made.slug, 'the-tide-world');
  assert.equal(made.path, '_universes/the-tide-world');
  assert.match(made.universeId, /^universe_[0-9A-Z]{26}$/);
  const file = await text(root, '_universes/the-tide-world/universe.md');
  assert.match(file, /^---\nschema: storyforge\.universe\/v1\n/);
  assert.match(file, /\nseries: \[\]\n/);
  assert.deepEqual(await errors(root), []);
  const rows = await repo.listUniverses();
  assert.equal(rows.length, 1);
  assert.deepEqual({ ...rows[0], sha256: typeof rows[0].sha256 }, { id: made.universeId, slug: 'the-tide-world', title: 'The Tide World', path: '_universes/the-tide-world', sha256: 'string', series: [], labels: [], entries: 0 });
  assert.match(rows[0].sha256, /^[0-9a-f]{64}$/);

  const before = await snap(root);
  const refusals = [
    [{ title: 'Again', slug: 'the-tide-world' }, 'SLUG_TAKEN', 'slug'],
    [{ title: 'Tidewater', slug: 'tidewater' }, 'SLUG_TAKEN', 'slug'], // a series
    [{ title: 'Low', slug: 'low-tide' }, 'SLUG_TAKEN', 'slug'], // a book
    [{ title: '   ' }, 'BAD_TITLE', 'title'],
    [{ title: 'x'.repeat(121) }, 'BAD_TITLE', 'title'],
    [{ title: 'Fine', slug: 'Bad Slug' }, 'BAD_SLUG', 'slug'],
    [{ title: '!!!' }, 'BAD_SLUG', 'slug'],
    [null, 'BAD_TITLE', 'title'],
  ];
  for (const [input, code, field] of refusals) {
    const r = await repo.createUniverse(input);
    assert.equal(r.ok, false, JSON.stringify(input));
    assert.equal(r.code, code, JSON.stringify(input));
    assert.equal(r.field, field);
  }
  assert.deepEqual(await snap(root), before);
});

test('a folder under _universes without a universe.md still holds its name', async () => {
  const { root, repo } = await setup();
  await fs.mkdir(path.join(root, '_universes', 'ghost'), { recursive: true });
  const r = await repo.createUniverse({ title: 'Ghost' });
  assert.equal(r.ok, false);
  assert.equal(r.code, 'SLUG_TAKEN');
});

test('updateUniverse changes the title and labels only, refuses a stale base_sha256 (CONFLICT) and bad input, and changes nothing then', async () => {
  const { root, repo } = await setup();
  const { slug } = await repo.createUniverse({ title: 'Tide World' });
  const [row] = await repo.listUniverses();
  const original = await text(root, `_universes/${slug}/universe.md`);
  const r = await repo.updateUniverse(slug, { title: 'The Great Tide World', labels: [{ name: 'Canon', color: '#3a5f7d' }], base_sha256: row.sha256 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.changed, ['title', 'labels']);
  const after1 = await text(root, `_universes/${slug}/universe.md`);
  assert.match(after1, /\ntitle: "The Great Tide World"\n/);
  assert.match(after1, /labels:\n {2}- name: Canon\n {4}color: "#3A5F7D"/);
  assert.equal(after1.replace(/title: .*\n/, '').replace(/labels:\n.*\n.*\n/, ''), original.replace(/title: .*\n/, ''), 'only the title and labels lines changed');
  assert.deepEqual(await errors(root), []);
  const [now] = await repo.listUniverses();
  assert.equal(now.title, 'The Great Tide World');
  assert.deepEqual(now.labels, [{ name: 'Canon', color: '#3A5F7D' }]);
  assert.equal(now.sha256, r.sha256);
  assert.notEqual(now.sha256, row.sha256);

  // the old hash is stale now
  const before = await snap(root);
  const stale = await repo.updateUniverse(slug, { title: 'Nope', base_sha256: row.sha256 });
  assert.deepEqual([stale.ok, stale.code], [false, 'CONFLICT']);
  for (const [patch, field] of [[{ title: '' }, 'title'], [{ title: 5 }, 'title'], [{ labels: 'x' }, 'labels'], [{ labels: [{ name: 'A', color: 'red' }] }, 'labels'], [{ labels: [{ name: 'A', color: '#000000' }, { name: 'a', color: '#000000' }] }, 'labels'], [{ title: 'ok', base_sha256: 'abc' }, 'base_sha256'], [{}, null]]) {
    const bad = await repo.updateUniverse(slug, patch);
    assert.deepEqual([bad.ok, bad.code, bad.field ?? null], [false, 'BAD_ARGS', field], JSON.stringify(patch));
  }
  assert.equal((await repo.updateUniverse('no-such-universe', { title: 'x' })).code, 'NOT_FOUND');
  assert.equal((await repo.updateUniverse('../x', { title: 'x' })).code, 'NOT_FOUND');
  assert.deepEqual(await snap(root), before);
  // the same title again is a no-op
  const same = await repo.updateUniverse(slug, { title: 'The Great Tide World' });
  assert.equal(same.unchanged, true);
  assert.deepEqual(await snap(root), before);
});

test('setUniverseSeries adds and removes a series; a series in another universe moves in one batch; refusals change nothing', async () => {
  const { root, repo } = await setup();
  await repo.createUniverse({ title: 'Alpha World' });
  await repo.createUniverse({ title: 'Beta World' });
  const a = await repo.setUniverseSeries('alpha-world', { add: 'tidewater' });
  assert.deepEqual([a.ok, a.series, a.moved_from, a.changed], [true, ['tidewater'], null, true]);
  assert.match(await text(root, '_universes/alpha-world/universe.md'), /\nseries:\n {2}- tidewater\n/);
  assert.deepEqual(await errors(root), []);
  assert.deepEqual((await repo.listUniverses()).map((u) => [u.slug, u.series]), [['alpha-world', ['tidewater']], ['beta-world', []]]);

  // adding it again changes nothing
  const before = await snap(root);
  const again = await repo.setUniverseSeries('alpha-world', { add: 'tidewater' });
  assert.deepEqual([again.ok, again.changed], [true, false]);
  assert.deepEqual(await snap(root), before);

  // moving: beta takes it, alpha loses it, in ONE operation of the store
  const moved = await repo.setUniverseSeries('beta-world', { add: 'tidewater' });
  assert.deepEqual([moved.ok, moved.series, moved.moved_from, moved.changed], [true, ['tidewater'], 'alpha-world', true]);
  assert.match(await text(root, '_universes/beta-world/universe.md'), /\nseries:\n {2}- tidewater\n/);
  assert.match(await text(root, '_universes/alpha-world/universe.md'), /\nseries: \[\]\n/);
  const rec = JSON.parse((await (await openStore(root)).readTrash(moved.opId, 'op.json')).toString('utf8'));
  assert.equal(rec.op, 'setUniverseSeries');
  assert.deepEqual(rec.changes.map((c) => c.to).sort(), ['_universes/alpha-world/universe.md', '_universes/beta-world/universe.md'], 'one operation holds both files');
  assert.equal((await validate(root)).diagnostics.some((d) => d.code === 'E213'), false);
  assert.deepEqual((await repo.listUniverses()).map((u) => [u.slug, u.series]), [['alpha-world', []], ['beta-world', ['tidewater']]]);

  // removing, and removing what is not there
  const rm = await repo.setUniverseSeries('beta-world', { remove: 'tidewater' });
  assert.deepEqual([rm.ok, rm.series], [true, []]);
  const rm2 = await repo.setUniverseSeries('beta-world', { remove: 'tidewater' });
  assert.deepEqual([rm2.ok, rm2.changed], [true, false]);

  const snapNow = await snap(root);
  for (const [slug, args, code, field] of [
    ['beta-world', { add: 'no-such-series' }, 'BAD_ARGS', 'add'],
    ['beta-world', { add: 'Bad Slug' }, 'BAD_ARGS', 'add'],
    ['beta-world', { remove: 5 }, 'BAD_ARGS', 'remove'],
    ['beta-world', {}, 'BAD_ARGS', null],
    ['beta-world', { add: 'tidewater', remove: 'tidewater' }, 'BAD_ARGS', 'remove'],
    ['no-such-universe', { add: 'tidewater' }, 'NOT_FOUND', undefined],
  ]) {
    const r = await repo.setUniverseSeries(slug, args);
    assert.deepEqual([r.ok, r.code, r.field], [false, code, field], JSON.stringify(args));
  }
  assert.deepEqual(await snap(root), snapNow);
});

/** A universe over tidewater with one entry already linked from a low-tide scene (the link is broken until the entry exists). */
async function world() {
  const { root, repo } = await setup();
  await repo.createUniverse({ title: 'Tide World' });
  assert.equal((await repo.setUniverseSeries('tide-world', { add: 'tidewater' })).ok, true);
  const scene = path.join(root, ...LT_SCENE.split('/'));
  await fs.appendFile(scene, '\nThe [[the-tide-chart]] hung by the door.\n');
  await repo.rebuildIndex();
  return { root, repo };
}

test('a universe entry is created from any member book, lands in the universe folder, reconciles every member book and is seen by both books', async () => {
  const { root, repo } = await world();
  assert.equal((await repo.getBacklinks(LT, 'the-tide-chart'))?.length ?? 0, 0);
  const r = await repo.createEntry(SO, { type: 'location', name: 'The Tide Chart', slug: 'the-tide-chart', where: 'universe' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.universe, { slug: 'tide-world', path: '_universes/tide-world' });
  assert.equal(r.path, 'codex/locations/the-tide-chart.md');
  assert.equal(await exists(root, '_universes/tide-world/codex/locations/the-tide-chart.md'), true);
  assert.equal(await exists(root, 'tidewater/salt-orchard-2/codex/locations/the-tide-chart.md'), false);
  assert.deepEqual(await errors(root), []);
  // the book that links it (not the one the write came through) was reconciled: its index has the backlink
  const backlinks = await repo.getBacklinks(LT, r.id);
  assert.ok(backlinks.length >= 1, 'low-tide index knows the link');

  for (const book of [SO, LT]) {
    const list = await repo.listCodexEntries(book);
    const e = list.entries.find((x) => x.slug === 'the-tide-chart');
    assert.equal(e.shared, true);
    assert.equal(e.scope, 'universe');
    assert.deepEqual(e.universe, { slug: 'tide-world', title: 'Tide World' });
    assert.equal(e.series, undefined);
    assert.equal(e.path, '_universes/tide-world/codex/locations/the-tide-chart.md');
    assert.deepEqual(list.universe, { id: (await repo.listUniverses())[0].id, slug: 'tide-world', title: 'Tide World', path: '_universes/tide-world' });
    assert.equal(list.entries.find((x) => x.slug === 'ilse-hollis').scope, 'series');
    const got = await repo.getEntry(book, 'the-tide-chart');
    assert.equal(got.scope, 'universe');
    assert.equal(got.universe.slug, 'tide-world');
    assert.equal(got.series, undefined);
    assert.equal((await repo.getObjects(book)).find((o) => o.slug === 'the-tide-chart').scope, 'universe');
  }
  // a standalone book does not see it
  assert.equal(await repo.getEntry(PR, 'the-tide-chart'), null);
  assert.equal((await repo.listCodexEntries(PR)).entries.some((x) => x.slug === 'the-tide-chart'), false);
  // the universe's entries are counted
  assert.equal((await repo.listUniverses())[0].entries, 1);
  // the link picker offers it as a universe group
  const targets = await repo.getLinkTargets(LT);
  assert.deepEqual(targets.universe.items.map((i) => i.slug), ['the-tide-chart']);
  // the book's problem list carries a universe's own problems, badged
  await fs.writeFile(path.join(root, '_universes/tide-world/codex/locations/odd.md'), '---\nschema: storyforge.entry/v1\nid: entry_01H00000000000000000000099\nslug: odd\ntype: location\nname: Odd\nstatus: sketch\nmystery_field: 1\n---\n');
  const diags = await repo.getDiagnostics(SO);
  assert.ok(diags.some((d) => d.scope === 'universe' && d.universe === 'tide-world' && d.file.endsWith('odd.md')));

  // refused without a universe
  const noUni = await repo.createEntry(PR, { type: 'location', name: 'X', where: 'universe' });
  assert.deepEqual([noUni.ok, noUni.code], [false, 'REFUSED_NO_SERIES']);
  const { repo: bare } = await setup();
  const none = await bare.createEntry(SO, { type: 'location', name: 'X', where: 'universe' });
  assert.deepEqual([none.ok, none.code], [false, 'REFUSED_NO_UNIVERSE']);
  const bad = await bare.createEntry(SO, { type: 'location', name: 'X', where: 'galaxy' });
  assert.equal(bad.code, 'BAD_ARGS');
});

test('editing, renaming, archiving and restoring a universe entry through a member book writes the universe file and reconciles the members', async () => {
  const { root, repo } = await world();
  const made = await repo.createEntry(SO, { type: 'location', name: 'The Tide Chart', slug: 'the-tide-chart', where: 'universe' });
  const rel = '_universes/tide-world/codex/locations/the-tide-chart.md';

  const fields = await repo.setEntryFields(LT, 'the-tide-chart', { role: 'Navigation aid' });
  assert.equal(fields.ok, true, JSON.stringify(fields));
  assert.deepEqual(fields.universe, { slug: 'tide-world', path: '_universes/tide-world' });
  assert.match(await text(root, rel), /\nrole: Navigation aid\n/);

  const entry = await repo.getEntry(SO, made.id);
  const body = await repo.updateEntryBody(LT, made.id, '## Overview\nA chart of the tides.\n', { baseSha256: entry.sha256 });
  assert.equal(body.ok, true, JSON.stringify(body));
  assert.match(await text(root, rel), /A chart of the tides\./);
  const stale = await repo.updateEntryBody(SO, made.id, 'x', { baseSha256: entry.sha256 });
  assert.deepEqual([stale.ok, stale.code], [false, 'CONFLICT']);
  assert.match(await text(root, rel), /A chart of the tides\./);

  const slug = await repo.changeEntrySlug(SO, made.id, { slug: 'tide-chart' });
  assert.equal(slug.ok, true, JSON.stringify(slug));
  assert.equal(slug.slug, 'tide-chart');
  assert.match(await text(root, rel), /^slug: tide-chart$/m);
  assert.match(await text(root, rel), /^previous_slugs: \[the-tide-chart\]$/m);
  assert.deepEqual(await errors(root).then((e) => e.filter((d) => d.file !== LT_SCENE)), []);

  const arch = await repo.archiveEntry(SO, made.id, {});
  assert.equal(arch.ok, true, JSON.stringify(arch));
  assert.equal(await exists(root, '_universes/tide-world/archive/codex/locations/the-tide-chart.md'), true);
  assert.equal(await repo.getEntry(SO, made.id), null);
  const back = await repo.restoreEntry(SO, made.id, {});
  assert.equal(back.ok, true, JSON.stringify(back));
  assert.equal(await exists(root, rel), true);
  assert.equal((await repo.getEntry(LT, made.id)).scope, 'universe');
});

test('a series entry beats a universe entry with the same slug; a book entry beats both (nearer wins, and the shadow is reported)', async () => {
  const { root, repo } = await world();
  const up = await repo.createEntry(SO, { type: 'character', name: 'Ilse of the World', slug: 'ilse-hollis', where: 'universe' });
  assert.equal(up.ok, true, JSON.stringify(up));
  // a reference by slug resolves to the series' entry; by id to the universe's
  const bySlug = await repo.getEntry(LT, 'ilse-hollis');
  assert.equal(bySlug.scope, 'series');
  assert.equal(bySlug.id, ILSE);
  assert.equal((await repo.getEntry(LT, up.id)).scope, 'universe');
  const diags = (await validate(root)).diagnostics;
  assert.ok(diags.some((d) => d.code === 'W322' && d.file === 'tidewater/codex/characters/ilse-hollis.md'));
  // an edit by slug goes to the series' file, not the universe's
  const edit = await repo.setEntryFields(LT, 'ilse-hollis', { role: 'Keeper' });
  assert.equal(edit.ok, true);
  assert.equal(edit.series.slug, 'tidewater');
  assert.equal(edit.universe, undefined);
  assert.match(await text(root, 'tidewater/codex/characters/ilse-hollis.md'), /role: Keeper/);
  assert.doesNotMatch(await text(root, '_universes/tide-world/codex/characters/ilse-hollis.md'), /role: Keeper/);
  // a book entry with a universe entry's slug: W309 names the universe
  assert.equal((await repo.createEntry(LT, { type: 'location', name: 'Local Chart', slug: 'the-tide-chart' })).ok, true);
  assert.equal((await repo.createEntry(SO, { type: 'location', name: 'The Tide Chart', slug: 'the-tide-chart', where: 'universe' })).ok, true);
  const w309 = (await validate(root)).diagnostics.find((d) => d.code === 'W309' && d.file.includes('low-tide/codex/locations/the-tide-chart'));
  assert.match(w309.message, /universe Tide World/);
  assert.equal((await repo.getEntry(LT, 'the-tide-chart')).scope, undefined, 'the book\'s own entry wins');
});

test('seriesUsage of a universe entry lists every book of every member series and says scope universe', async () => {
  const { root, repo } = await world();
  // a second series with a book of its own, also in the universe
  assert.equal((await repo.createSeries({ title: 'Second Series' })).ok, true);
  assert.equal((await repo.moveBookToSeries(PR, { seriesSlug: 'second-series' })).ok, true);
  assert.equal((await repo.setUniverseSeries('tide-world', { add: 'second-series' })).ok, true);
  const made = await repo.createEntry(SO, { type: 'location', name: 'The Tide Chart', slug: 'the-tide-chart', where: 'universe' });
  await repo.rebuildIndex();
  const before = await snap(root);
  const u = await repo.seriesUsage(LT, made.id);
  assert.equal(u.shared, true);
  assert.equal(u.scope, 'universe');
  assert.deepEqual(u.universe, { id: (await repo.listUniverses())[0].id, slug: 'tide-world', title: 'Tide World' });
  assert.deepEqual(u.series, { id: 'series_01W10000000000000000000002', slug: 'tidewater', title: 'The Tidewater Books' });
  assert.equal(u.hidden, 0);
  assert.deepEqual(u.books.map((b) => [b.id, b.series]), [[PR, 'second-series'], [SO, 'tidewater'], [LT, 'tidewater']]);
  const lt = u.books.find((b) => b.id === LT);
  assert.ok(lt.links >= 1, 'the scene link counts');
  assert.ok(lt.scenes.length >= 1);
  assert.equal(lt.shadowed, false);
  assert.equal(u.books.find((b) => b.id === SO).links, 0);
  // by slug, from a book of the other series
  assert.equal((await repo.seriesUsage(PR, 'the-tide-chart')).scope, 'universe');
  // a series entry is still answered as before (no scope key)
  const s = await repo.seriesUsage(SO, ILSE);
  assert.equal(s.shared, true);
  assert.equal(s.scope, undefined);
  assert.equal(s.books.length, 2);
  assert.deepEqual(await snap(root), before, 'reads change nothing');
});

test('a member book after the series leaves the universe no longer sees its entries', async () => {
  const { repo } = await world();
  await repo.createEntry(SO, { type: 'location', name: 'The Tide Chart', slug: 'the-tide-chart', where: 'universe' });
  assert.ok(await repo.getEntry(LT, 'the-tide-chart'));
  assert.equal((await repo.setUniverseSeries('tide-world', { remove: 'tidewater' })).ok, true);
  assert.equal(await repo.getEntry(LT, 'the-tide-chart'), null);
  assert.equal((await repo.listCodexEntries(LT)).entries.some((e) => e.slug === 'the-tide-chart'), false);
  assert.equal((await repo.listCodexEntries(LT)).universe, undefined);
});
