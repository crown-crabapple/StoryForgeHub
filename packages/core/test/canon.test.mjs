// V3-P6 section 4: canon snapshots of a series' shared codex, on a copy of the tidewater fixture (shared entries: ilse-hollis, port-aldine).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
const PORT = 'entry_01W10000000000000000000004';
const ILSE_FILE = 'tidewater/codex/characters/ilse-hollis.md';
const SERIES_ROOT = 'tidewater';

const repos = [];
after(async () => {
  for (const r of repos) await r.close();
});

async function setup() {
  const root = await copyFixture('valid/tidewater');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repo);
  return { root, repo };
}
const snap = (root) => snapshot(root, { skipStoryforge: true });
const errors = async (root) => (await validate(root)).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code} ${d.file} ${d.location}`);
const read = (root, rel) => fs.readFile(path.join(root, ...rel.split('/')), 'utf8');
const exists = (root, rel) => fs.access(path.join(root, ...rel.split('/'))).then(() => true, () => false);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const objectRel = (hash) => `${SERIES_ROOT}/canon/objects/${hash.slice(0, 2)}/${hash}`;
const objectCount = async (root) => {
  let n = 0;
  const dir = path.join(root, SERIES_ROOT, 'canon', 'objects');
  for (const d of await fs.readdir(dir).catch(() => [])) n += (await fs.readdir(path.join(dir, d))).length;
  return n;
};
const states = (c) => Object.fromEntries(c.drift.map((d) => [d.slug, d.state]));

test('create: the snapshot file, the kept objects and one journaled op; the validator sees nothing new', async () => {
  const { root, repo } = await setup();
  const errorsBefore = await errors(root);
  const r = await repo.createCanon(SO, { title: 'Book One published', note: 'Everything as published.', book: SO });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(typeof r.opId, 'string');
  assert.equal(r.snapshot.slug, 'book-one-published', 'the slug defaults to a slug of the title');
  assert.equal(r.snapshot.title, 'Book One published');
  assert.equal(r.snapshot.entries, 2);
  assert.equal(r.snapshot.book, SO);
  assert.match(r.snapshot.id, /^note_[0-9A-HJKMNP-TV-Z]{26}$/);
  assert.match(r.snapshot.taken, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);

  const file = await read(root, 'tidewater/canon/book-one-published.md');
  assert.match(file, /^---\nschema: storyforge\.canon-snapshot\/v1\nid: note_/);
  assert.match(file, /\nentries:\n {2}- \{ id: entry_01W10000000000000000000003, slug: ilse-hollis, sha256: [0-9a-f]{64} \}\n/);
  assert.match(file, /Everything as published\.\n$/);
  // the objects are the entry files, kept by their hash
  for (const rel of [ILSE_FILE, 'tidewater/codex/locations/port-aldine.md']) {
    const bytes = await fs.readFile(path.join(root, ...rel.split('/')));
    assert.deepEqual(await fs.readFile(path.join(root, ...objectRel(sha(bytes)).split('/'))), bytes, rel);
    assert.match(file, new RegExp(`sha256: ${sha(bytes)}`));
  }
  assert.deepEqual(await errors(root), errorsBefore, 'canon/ is outside codex/ and archive/: the validator ignores it');
  assert.equal(JSON.stringify(await validate(root)).includes('canon-snapshot'), false);

  const list = await repo.listCanon(LT);
  assert.deepEqual(list.problems, []);
  assert.deepEqual(list.series.slug, 'tidewater');
  assert.deepEqual(list.snapshots, [{ id: r.snapshot.id, slug: 'book-one-published', title: 'Book One published', taken: r.snapshot.taken, book: SO, entries: 2 }]);
  const one = await repo.getCanon(LT, 'book-one-published');
  assert.equal(one.note, 'Everything as published.');
  assert.deepEqual(one.entries.map((e) => e.slug), ['ilse-hollis', 'port-aldine']);
  assert.deepEqual(states(one), { 'ilse-hollis': 'same', 'port-aldine': 'same' });
  // the store's journal knows the op
  const store = await openStore(path.join(root, SERIES_ROOT));
  const rec = JSON.parse((await store.readTrash(r.opId, 'op.json')).toString('utf8'));
  assert.equal(rec.op, 'createCanon');
});

test('create: an explicit slug; a second snapshot reuses the objects it already has and keeps only what is new', async () => {
  const { root, repo } = await setup();
  assert.equal((await repo.createCanon(SO, { title: 'First', slug: 'first-take' })).ok, true);
  assert.equal(await objectCount(root), 2);
  const second = await repo.createCanon(LT, { title: 'Unchanged' });
  assert.equal(second.ok, true);
  assert.equal(await objectCount(root), 2, 'identical entry files are not stored twice');
  assert.equal((await repo.setEntryFields(SO, ILSE, { role: 'Lamp keeper' })).ok, true);
  assert.equal((await repo.createCanon(SO, { title: 'After the edit' })).ok, true);
  assert.equal(await objectCount(root), 3, 'only the changed entry file is stored again');
  assert.deepEqual((await repo.listCanon(SO)).snapshots.map((s) => s.slug).sort(), ['after-the-edit', 'first-take', 'unchanged']);
});

test('create: a taken slug is SLUG_TAKEN and changes nothing; bad arguments are BAD_ARGS', async () => {
  const { root, repo } = await setup();
  assert.equal((await repo.createCanon(SO, { title: 'Same name' })).ok, true);
  const before = await snap(root);
  const again = await repo.createCanon(LT, { title: 'Same name' });
  assert.deepEqual([again.ok, again.code], [false, 'SLUG_TAKEN']);
  const explicit = await repo.createCanon(SO, { title: 'Other', slug: 'same-name' });
  assert.equal(explicit.code, 'SLUG_TAKEN');
  for (const [args, field] of [[{}, 'title'], [{ title: '  ' }, 'title'], [{ title: 'x', slug: 'Bad Slug' }, 'slug'], [{ title: '!!!' }, 'slug'], [{ title: 'x', note: 5 }, 'note'], [{ title: 'x', book: PR }, 'book'], [{ title: 'x', book: 7 }, 'book']]) {
    const r = await repo.createCanon(SO, args);
    assert.deepEqual([r.ok, r.code, r.field], [false, 'BAD_ARGS', field], JSON.stringify(args));
  }
  assert.deepEqual(await snap(root), before);
});

test('a standalone book: reads are empty, writes are NOT_IN_SERIES; an unknown book is not found', async () => {
  const { root, repo } = await setup();
  const before = await snap(root);
  assert.deepEqual(await repo.listCanon(PR), { series: null, snapshots: [], problems: [] });
  assert.equal(await repo.getCanon(PR, 'x'), null);
  assert.equal(await repo.canonDiff(PR, 'x', ILSE), null);
  const c = await repo.createCanon(PR, { title: 'Nope' });
  assert.deepEqual([c.ok, c.code], [false, 'NOT_IN_SERIES']);
  const d = await repo.deleteCanon(PR, 'nope');
  assert.deepEqual([d.ok, d.code], [false, 'NOT_IN_SERIES']);
  assert.equal(await repo.listCanon('book_01W1000000000000000000000Z'), null);
  assert.equal((await repo.createCanon('book_01W1000000000000000000000Z', { title: 'Nope' })).code, 'NOT_FOUND');
  assert.deepEqual(await snap(root), before);
});

test('drift: an edited shared entry is changed, an archived one archived, a new one added, a deleted file removed; the rest is same', async () => {
  const { root, repo } = await setup();
  assert.equal((await repo.createCanon(SO, { title: 'Baseline' })).ok, true);
  assert.deepEqual(states(await repo.getCanon(LT, 'baseline')), { 'ilse-hollis': 'same', 'port-aldine': 'same' });

  assert.equal((await repo.setEntryFields(SO, ILSE, { role: 'Lamp keeper' })).ok, true);
  assert.deepEqual(states(await repo.getCanon(LT, 'baseline')), { 'ilse-hollis': 'changed', 'port-aldine': 'same' });

  const arch = await repo.archiveEntry(SO, 'port-aldine');
  assert.equal(arch.ok, true, JSON.stringify(arch));
  assert.deepEqual(states(await repo.getCanon(LT, 'baseline')), { 'ilse-hollis': 'changed', 'port-aldine': 'archived' });

  const made = await repo.createEntry(SO, { type: 'character', name: 'Tobin Reyes', slug: 'tobin-reyes', where: 'series' });
  assert.equal(made.ok, true, JSON.stringify(made));
  const c = await repo.getCanon(SO, 'baseline');
  assert.deepEqual(states(c), { 'ilse-hollis': 'changed', 'port-aldine': 'archived', 'tobin-reyes': 'added' });
  assert.deepEqual(c.drift.map((d) => d.slug), ['ilse-hollis', 'port-aldine', 'tobin-reyes'], 'the snapshot\'s entries in its order, then the added ones');
  assert.equal(c.drift.find((d) => d.slug === 'tobin-reyes').id, made.id);
  assert.equal(c.entries.length, 2, 'the snapshot itself never changes');

  await fs.rm(path.join(root, ...ILSE_FILE.split('/')));
  assert.equal(states(await repo.getCanon(SO, 'baseline'))['ilse-hollis'], 'removed');
});

test('diff: the text before (from the kept object) and now; added and removed entries have one side only', async () => {
  const { root, repo } = await setup();
  const original = await read(root, ILSE_FILE);
  assert.equal((await repo.createCanon(SO, { title: 'Baseline' })).ok, true);
  assert.deepEqual(await repo.canonDiff(LT, 'baseline', ILSE), { before: original, after: original });
  assert.equal((await repo.setEntryFields(SO, ILSE, { role: 'Lamp keeper' })).ok, true);
  const d = await repo.canonDiff(LT, 'baseline', ILSE);
  assert.equal(d.before, original);
  assert.match(d.before, /role: Keeper of the lamp/);
  assert.match(d.after, /role: Lamp keeper/);
  assert.equal(d.after, await read(root, ILSE_FILE));
  assert.equal((await repo.archiveEntry(SO, 'port-aldine')).ok, true);
  const archived = await repo.canonDiff(SO, 'baseline', PORT);
  assert.equal(typeof archived.before, 'string');
  assert.equal(typeof archived.after, 'string', 'an archived entry gives its archived text');

  const made = await repo.createEntry(SO, { type: 'character', name: 'Tobin Reyes', slug: 'tobin-reyes', where: 'series' });
  const added = await repo.canonDiff(SO, 'baseline', made.id);
  assert.equal(added.before, null);
  assert.match(added.after, /Tobin Reyes/);

  await fs.rm(path.join(root, ...ILSE_FILE.split('/')));
  const removed = await repo.canonDiff(SO, 'baseline', ILSE);
  assert.equal(removed.before, original);
  assert.equal(removed.after, null);
  assert.equal(await repo.canonDiff(SO, 'baseline', 'entry_01W1000000000000000000000Z'), null, 'an entry in neither is not found');
  assert.equal(await repo.canonDiff(SO, 'no-such-snapshot', ILSE), null);
});

test('diff: an object that is missing or altered gives no before text', async () => {
  const { root, repo } = await setup();
  assert.equal((await repo.createCanon(SO, { title: 'Baseline' })).ok, true);
  const hash = sha(await fs.readFile(path.join(root, ...ILSE_FILE.split('/'))));
  await fs.writeFile(path.join(root, ...objectRel(hash).split('/')), 'tampered');
  assert.equal((await repo.canonDiff(SO, 'baseline', ILSE)).before, null);
  await fs.rm(path.join(root, ...objectRel(hash).split('/')));
  assert.equal((await repo.canonDiff(SO, 'baseline', ILSE)).before, null);
});

test('delete: the snapshot file goes to the trash in one journaled op, the objects stay, and the trashed bytes bring it back', async () => {
  const { root, repo } = await setup();
  const made = await repo.createCanon(SO, { title: 'Baseline' });
  const rel = 'tidewater/canon/baseline.md';
  const bytes = await fs.readFile(path.join(root, ...rel.split('/')));
  const objects = await objectCount(root);
  const r = await repo.deleteCanon(LT, 'baseline');
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(typeof r.opId, 'string');
  assert.notEqual(r.opId, made.opId);
  assert.equal(await exists(root, rel), false);
  assert.deepEqual((await repo.listCanon(SO)).snapshots, []);
  assert.equal(await objectCount(root), objects, 'the kept objects are left alone');
  const store = await openStore(path.join(root, SERIES_ROOT));
  assert.deepEqual(await store.readTrash(r.opId, 'canon/baseline.md'), bytes, 'the trash of the op holds the file as it was');
  assert.equal(JSON.parse((await store.readTrash(r.opId, 'op.json')).toString('utf8')).op, 'deleteCanon');
  // undo = put the trashed copy back
  assert.equal((await store.create('canon/baseline.md', await store.readTrash(r.opId, 'canon/baseline.md'))).ok, true);
  assert.deepEqual(await fs.readFile(path.join(root, ...rel.split('/'))), bytes);
  assert.deepEqual((await repo.getCanon(SO, 'baseline')).drift.map((d) => d.state), ['same', 'same']);
  // refusals
  assert.equal((await repo.deleteCanon(SO, 'no-such')).code, 'NOT_FOUND');
  assert.equal((await repo.deleteCanon(SO, '../series')).code, 'NOT_FOUND');
});

test('a bad snapshot file is a listed problem, never a crash; the good ones still list', async () => {
  const { root, repo } = await setup();
  assert.equal((await repo.createCanon(SO, { title: 'Good one' })).ok, true);
  const dir = path.join(root, 'tidewater', 'canon');
  const head = 'schema: storyforge.canon-snapshot/v1';
  await fs.writeFile(path.join(dir, 'broken.md'), '---\nschema: [unclosed\n---\n');
  await fs.writeFile(path.join(dir, 'no-front-matter.md'), 'just text\n');
  await fs.writeFile(path.join(dir, 'wrong-schema.md'), '---\nschema: storyforge.something/v1\nid: note_01W10000000000000000000099\nslug: wrong-schema\ntitle: X\ntaken: "2026-11-29T14:00:00Z"\nentries: []\n---\n');
  await fs.writeFile(path.join(dir, 'bad-entry.md'), `---\n${head}\nid: note_01W10000000000000000000098\nslug: bad-entry\ntitle: X\ntaken: "2026-11-29T14:00:00Z"\nentries:\n  - { id: entry_01W10000000000000000000003, slug: ilse-hollis, sha256: nothex }\n---\n`);
  await fs.writeFile(path.join(dir, 'other-name.md'), `---\n${head}\nid: note_01W10000000000000000000097\nslug: not-the-stem\ntitle: X\ntaken: "2026-11-29T14:00:00Z"\nentries: []\n---\n`);
  await fs.writeFile(path.join(dir, 'notes.txt'), 'not a snapshot file at all');
  const list = await repo.listCanon(LT);
  assert.deepEqual(list.snapshots.map((s) => s.slug), ['good-one']);
  assert.deepEqual(list.problems.map((p) => p.path).sort(), ['tidewater/canon/bad-entry.md', 'tidewater/canon/broken.md', 'tidewater/canon/no-front-matter.md', 'tidewater/canon/other-name.md', 'tidewater/canon/wrong-schema.md']);
  for (const p of list.problems) assert.equal(typeof p.message, 'string');
  assert.equal(await repo.getCanon(SO, 'broken'), null);
  assert.equal(await repo.canonDiff(SO, 'broken', ILSE), null);
  // a bad file can still be removed (to the trash) so the problem goes away
  assert.equal((await repo.deleteCanon(SO, 'broken')).ok, true);
  assert.equal((await repo.listCanon(SO)).problems.length, 4);
});

test('a snapshot of a series with no shared entries lists none', async () => {
  const { root, repo } = await setup();
  await fs.rm(path.join(root, 'tidewater', 'codex', 'characters', 'ilse-hollis.md'));
  await fs.rm(path.join(root, 'tidewater', 'codex', 'locations', 'port-aldine.md'));
  const r = await repo.createCanon(SO, { title: 'Empty' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.snapshot.entries, 0);
  assert.match(await read(root, 'tidewater/canon/empty.md'), /\nentries: \[\]\n/);
  assert.deepEqual((await repo.getCanon(SO, 'empty')).drift, []);
});
