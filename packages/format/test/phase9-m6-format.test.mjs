// v3 Phase 9 M6 (ADR 0014, additive within v1): storyforge.universe/v1 at _universes/<slug>/universe.md, universe-wide Codex entries,
// the library-level checks (E213, W321, W322, W309 with the universe's name) and the book -> series -> universe link lookup.
// Each case adds files to a temp copy of valid/tidewater (series tidewater: books salt-orchard-2 and low-tide; standalone pilgrims-road)
// and compares the diagnostics with the untouched copy's.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { extractLinks, extractShared, extractUniverses, validate } from '../src/index.mjs';
import { KINDS } from '../src/schema.mjs';
import { VALID } from './helpers.mjs';

const keys = (r) => r.diagnostics.map((d) => `${d.code} | ${d.file} | ${d.location}`).sort();
const bases = [];
after(() => {
  for (const b of bases.splice(0)) fs.rmSync(b, { recursive: true, force: true });
});

/** A fresh copy of valid/tidewater. */
function copy() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fmt-p9m6-'));
  bases.push(base);
  const root = path.join(base, 'tidewater');
  fs.cpSync(path.join(VALID, 'tidewater'), root, { recursive: true });
  return root;
}
function put(root, files) {
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
}
/** Add files to a copy: { root, result, before, added } (added = the diagnostics that are new). */
async function added(files) {
  const root = copy();
  const before = keys(await validate(root));
  put(root, files);
  const result = await validate(root);
  return { root, result, before, added: keys(result).filter((k) => !before.includes(k)) };
}

const id = (prefix, n) => `${prefix}_01H${String(n).padStart(23, '0')}`;
const UNI = (n, slug, { series = ['tidewater'], title = `World ${slug}`, extra = '' } = {}) =>
  `---\nschema: storyforge.universe/v1\nid: ${id('universe', n)}\nslug: ${slug}\ntitle: ${title}\nseries: [${series.join(', ')}]\n${extra}---\nA universe.\n`;
const ENTRY = (n, slug, name = slug) => `---\nschema: storyforge.entry/v1\nid: ${id('entry', n)}\nslug: ${slug}\ntype: location\nname: ${name}\nstatus: sketch\n---\n## Overview\nShared across the universe.\n`;
const uni = (slug) => `_universes/${slug}/universe.md`;
const uentry = (slug, entry) => `_universes/${slug}/codex/locations/${entry}.md`;

test('KINDS: universe has id prefix universe and requires slug and title; the id prefix is accepted', () => {
  assert.equal(KINDS.universe.prefix, 'universe');
  assert.deepEqual(KINDS.universe.required, ['slug', 'title']);
  assert.deepEqual(Object.keys(KINDS.universe.fields).sort(), ['labels', 'previous_slugs', 'series', 'slug', 'title']);
});

test('a valid universe with one entry adds no diagnostic, and _universes is not a book', async () => {
  const { result, added: got } = await added({ [uni('tide-world')]: UNI(1, 'tide-world'), [uentry('tide-world', 'the-tide-chart')]: ENTRY(2, 'the-tide-chart') });
  assert.deepEqual(got, []);
  assert.equal(result.books.some((b) => b.path.startsWith('_universes')), false);
  // a book.md inside a universe folder is never discovered
  const { result: r2, added: g2 } = await added({ [uni('tide-world')]: UNI(1, 'tide-world'), '_universes/tide-world/book.md': '---\nschema: storyforge.book/v1\n---\n' });
  assert.equal(r2.books.some((b) => b.path.startsWith('_universes')), false);
  assert.deepEqual(g2, []);
});

test('extractUniverses and extractShared tell the universe, its series and its entries', async () => {
  const { result } = await added({ [uni('tide-world')]: UNI(1, 'tide-world', { title: 'Tide World' }), [uentry('tide-world', 'the-tide-chart')]: ENTRY(2, 'the-tide-chart') });
  const [u] = extractUniverses(result);
  assert.equal(u.slug, 'tide-world');
  assert.equal(u.id, id('universe', 1));
  assert.equal(u.title, 'Tide World');
  assert.equal(u.path, '_universes/tide-world');
  assert.deepEqual(u.series, ['tidewater']);
  assert.deepEqual(u.docs.filter((d) => d.kind === 'entry').map((d) => d.fm.slug), ['the-tide-chart']);
  for (const book of ['tidewater/low-tide', 'tidewater/salt-orchard-2']) {
    const shared = extractShared(result, book);
    assert.deepEqual({ id: shared.universe.id, slug: shared.universe.slug, title: shared.universe.title, path: shared.universe.path }, { id: id('universe', 1), slug: 'tide-world', title: 'Tide World', path: '_universes/tide-world' });
    assert.deepEqual(shared.universe.docs.map((d) => d.fm.slug), ['the-tide-chart']);
  }
});

test('placement: universe.md only at _universes/<slug>/universe.md, and the slug must equal the folder name (E102)', async () => {
  const wrong = await added({ [uni('tide-world')]: UNI(1, 'other-name') });
  assert.deepEqual(wrong.added, [`E102 | ${uni('tide-world')} | slug`]);
  const noFile = await added({ '_universes/empty/codex/readme.md': '# nothing\n' });
  assert.deepEqual(noFile.added, ['E102 | _universes/empty/universe.md | ']);
  const noSchema = await added({ [uni('plain')]: '---\ntitle: x\n---\n' });
  assert.deepEqual(noSchema.added, [`E102 | ${uni('plain')} | schema`]);
  const wrongKind = await added({ [uni('tide-world')]: `---\nschema: storyforge.series/v1\nid: ${id('series', 9)}\nslug: tide-world\ntitle: x\nstatus: active\n---\n` });
  assert.deepEqual(wrongKind.added, [`E102 | ${uni('tide-world')} | schema`]);
  // universe.md anywhere else is not read as a universe (it is not at the one place): no diagnostic, no universe
  const stray = await added({ 'universe.md': UNI(1, 'stray'), 'notes/universe.md': UNI(2, 'stray2') });
  assert.deepEqual(stray.added, []);
  assert.deepEqual(extractUniverses(stray.result), []);
});

test('required fields, id prefix and the series list are checked (E102)', async () => {
  const noTitle = await added({ [uni('tide-world')]: `---\nschema: storyforge.universe/v1\nid: ${id('universe', 1)}\nslug: tide-world\nseries: []\n---\n` });
  assert.deepEqual(noTitle.added, [`E102 | ${uni('tide-world')} | title`]);
  const badId = await added({ [uni('tide-world')]: UNI(1, 'tide-world').replace(/universe_/, 'series_') });
  assert.deepEqual(badId.added, [`E102 | ${uni('tide-world')} | id`]);
  const badList = await added({ [uni('tide-world')]: UNI(1, 'tide-world', { series: ['"Not A Slug"'] }) });
  assert.ok(badList.added.includes(`E102 | ${uni('tide-world')} | series[0]`), badList.added.join('\n'));
  const badLabel = await added({ [uni('tide-world')]: UNI(1, 'tide-world', { extra: 'labels:\n  - name: Canon\n    color: red\n' }) });
  assert.deepEqual(badLabel.added, [`E102 | ${uni('tide-world')} | labels[0].color`]);
});

test('a series listed in two universes is E213 on both universe files; a slug that is no series is W321', async () => {
  const two = await added({ [uni('a-world')]: UNI(1, 'a-world'), [uni('b-world')]: UNI(2, 'b-world') });
  assert.deepEqual(two.added, [`E213 | ${uni('a-world')} | series[0]`, `E213 | ${uni('b-world')} | series[0]`]);
  const unknown = await added({ [uni('tide-world')]: UNI(1, 'tide-world', { series: ['tidewater', 'no-such-series'] }) });
  assert.deepEqual(unknown.added, [`W321 | ${uni('tide-world')} | series[1]`]);
  assert.equal(unknown.result.diagnostics.find((d) => d.code === 'W321').severity, 'warning');
  assert.equal(two.result.diagnostics.find((d) => d.code === 'E213').severity, 'error');
  // the first universe by folder name owns the series for lookup
  assert.equal(extractShared(two.result, 'tidewater/low-tide').universe.slug, 'a-world');
});

test('a series entry with the same slug as a universe entry is W322 (the series one wins)', async () => {
  // the series already has ilse-hollis and port-aldine
  const { added: got } = await added({ [uni('tide-world')]: UNI(1, 'tide-world'), [uentry('tide-world', 'ilse-hollis')]: ENTRY(2, 'ilse-hollis', 'Ilse of the World') });
  assert.deepEqual(got, ['W322 | tidewater/codex/characters/ilse-hollis.md | slug']);
});

test('a book entry shadowing a universe entry is W309 naming the universe; a slug the series also has is reported once, against the series', async () => {
  const world = { [uni('tide-world')]: UNI(1, 'tide-world', { title: 'The Tide World' }), [uentry('tide-world', 'the-tide-chart')]: ENTRY(2, 'the-tide-chart') };
  const book = { 'tidewater/low-tide/codex/locations/the-tide-chart.md': ENTRY(3, 'the-tide-chart', 'Local chart') };
  const { result, added: got } = await added({ ...world, ...book });
  assert.deepEqual(got, ['W309 | tidewater/low-tide/codex/locations/the-tide-chart.md | slug']);
  const d = result.diagnostics.find((x) => x.file === 'tidewater/low-tide/codex/locations/the-tide-chart.md');
  assert.match(d.message, /universe The Tide World/);
  // port-aldine is in the series (W309 already in the baseline) and in the universe: still one W309 for the book entry, and it says "series"
  const both = await added({ [uni('tide-world')]: UNI(1, 'tide-world'), [uentry('tide-world', 'port-aldine')]: ENTRY(2, 'port-aldine') });
  const w309 = both.result.diagnostics.filter((x) => x.code === 'W309');
  assert.equal(w309.length, 1);
  assert.match(w309[0].message, /series entry/);
});

test('link resolution goes book, then series, then universe; the nearer entry wins', async () => {
  const linkTo = (slug) => `---\nschema: storyforge.entry/v1\nid: ${id('entry', 20)}\nslug: harbour\ntype: location\nname: Harbour\nstatus: sketch\n---\nSee [[${slug}]].\n`;
  const world = { [uni('tide-world')]: UNI(1, 'tide-world'), [uentry('tide-world', 'the-tide-chart')]: ENTRY(2, 'the-tide-chart') };
  // control: without the universe the link is broken in the book
  const control = copy();
  put(control, { 'tidewater/low-tide/codex/locations/harbour.md': linkTo('the-tide-chart') });
  assert.ok(keys(await validate(control)).some((k) => k.startsWith('E301 | tidewater/low-tide/codex/locations/harbour.md')));
  // with the universe: resolved, and the link record names the universe entry
  const { result, added: got } = await added({ ...world, 'tidewater/low-tide/codex/locations/harbour.md': linkTo('the-tide-chart') });
  assert.equal(got.some((k) => k.startsWith('E301')), false, got.join('\n'));
  const link = extractLinks(result, 'tidewater/low-tide').find((l) => l.raw === 'the-tide-chart');
  assert.equal(link.resolution, 'ok');
  assert.equal(link.target_id, id('entry', 2));
  // a series entry reaches a universe entry too
  const series = await added({ ...world, 'tidewater/codex/locations/lighthouse.md': linkTo('the-tide-chart').replace(id('entry', 20), id('entry', 21)).replace('slug: harbour', 'slug: lighthouse') });
  assert.equal(series.added.some((k) => k.startsWith('E301')), false, series.added.join('\n'));
  // nearer wins: the series has its own the-tide-chart, so a book link reaches the series' entry
  const nearer = await added({ ...world, 'tidewater/codex/locations/the-tide-chart.md': ENTRY(5, 'the-tide-chart', 'Series chart'), 'tidewater/low-tide/codex/locations/harbour.md': linkTo('the-tide-chart') });
  const l2 = extractLinks(nearer.result, 'tidewater/low-tide').find((l) => l.raw === 'the-tide-chart');
  assert.equal(l2.target_id, id('entry', 5));
  assert.ok(nearer.added.includes('W322 | tidewater/codex/locations/the-tide-chart.md | slug'));
  // an entry of the book wins over both
  const own = await added({ ...world, 'tidewater/low-tide/codex/locations/the-tide-chart.md': ENTRY(6, 'the-tide-chart'), 'tidewater/low-tide/codex/locations/harbour.md': linkTo('the-tide-chart') });
  assert.equal(extractLinks(own.result, 'tidewater/low-tide').find((l) => l.raw === 'the-tide-chart').target_id, id('entry', 6));
});

test('a book outside any universe, and a series in none, are unchanged', async () => {
  const root = copy();
  const base = await validate(root);
  put(root, { [uni('lonely')]: UNI(1, 'lonely', { series: [] }), [uentry('lonely', 'the-tide-chart')]: ENTRY(2, 'the-tide-chart') });
  const after = await validate(root);
  assert.deepEqual(keys(after), keys(base));
  for (const b of base.books) {
    assert.deepEqual(extractLinks(after, b.path), extractLinks(base, b.path));
    assert.deepEqual(after.books.find((x) => x.path === b.path), b);
    const was = extractShared(base, b.path);
    const now = extractShared(after, b.path);
    if (was) assert.equal(now.universe, null);
    else assert.equal(now, null);
  }
  // the series' world is the same too
  assert.deepEqual(extractShared(after, 'tidewater/low-tide').docs.map((d) => d.file), extractShared(base, 'tidewater/low-tide').docs.map((d) => d.file));
  // a standalone book never sees a universe entry, even when the universe lists its slug as a "series"
  const standalone = await added({ [uni('tide-world')]: UNI(1, 'tide-world', { series: ['pilgrims-road'] }), [uentry('tide-world', 'the-tide-chart')]: ENTRY(2, 'the-tide-chart') });
  assert.equal(extractShared(standalone.result, 'pilgrims-road'), null);
  assert.deepEqual(standalone.added, [`W321 | ${uni('tide-world')} | series[0]`]);
});

test('universe entries get the checks a series entry gets (E208 duplicate slug, W201 folder)', async () => {
  const dup = await added({ [uni('tide-world')]: UNI(1, 'tide-world'), [uentry('tide-world', 'a')]: ENTRY(2, 'same-slug', 'First'), [uentry('tide-world', 'b')]: ENTRY(3, 'same-slug', 'Second') });
  assert.deepEqual(dup.added, [`E208 | ${uentry('tide-world', 'a')} | slug`, `E208 | ${uentry('tide-world', 'b')} | slug`]);
  const dupId = await added({ [uni('tide-world')]: UNI(1, 'tide-world'), [uentry('tide-world', 'a')]: ENTRY(2, 'one'), [uentry('tide-world', 'b')]: ENTRY(2, 'two') });
  assert.deepEqual(dupId.added, [`E201 | ${uentry('tide-world', 'a')} | id`, `E201 | ${uentry('tide-world', 'b')} | id`]);
  const folder = await added({ [uni('tide-world')]: UNI(1, 'tide-world'), '_universes/tide-world/codex/characters/misfiled.md': ENTRY(2, 'misfiled') });
  assert.deepEqual(folder.added, ['W201 | _universes/tide-world/codex/characters/misfiled.md | type']);
});

test('validating a series or a book root on its own never reads _universes (library roots only)', async () => {
  const root = copy();
  put(root, { [uni('tide-world')]: UNI(1, 'tide-world'), [uentry('tide-world', 'the-tide-chart')]: ENTRY(2, 'the-tide-chart') });
  const series = await validate(path.join(root, 'tidewater'));
  assert.deepEqual(extractUniverses(series), []);
  assert.equal(extractShared(series, 'low-tide').universe, null);
});
