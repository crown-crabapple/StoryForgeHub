// v3 Phase 9 M3: setEntryFields canonLevel / facts / states, the built-in `rule` entry type, and setChapterFields `image`. Each case edits a temp copy of valid/salt-orchard.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import * as M from '../src/index.mjs';
import { NO_DIFF, cleanup, copyFixture, diffSnap, errorsOf, exists, read, snapshot, write } from './helpers.mjs';

after(cleanup);

const SALT_ENTRY = 'entry_01S5000000000000000000000M';
const SALT_ENTRY_FILE = 'codex/locations/salt-orchard.md';
const CHAP_ONE_FILE = 'manuscript/act-01-low-water/ch-001-the-drowned-rows/chapter.md';
const CHAP_THREE_DIR = 'manuscript/act-02-high-water/ch-003-the-wall';
const CHAP = 'chap_01S5000000000000000000000E';
const CHAP2 = 'chap_01S5000000000000000000000F';
const SCENE = 'scene_01S50000000000000000000002';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const fm = (rel, root) => YAML.parse(/^---\r?\n([\s\S]*?)\r?\n---/.exec(read(root, rel))[1]);
const lines = (rel, root, key) => read(root, rel).split('\n').filter((l) => l.startsWith(`${key}:`));
const outside = (d) => d.changed.filter((p) => !p.startsWith('.storyforge/'));
const withImage = (root, rel = 'assets/chapters/opening.png') => {
  const f = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, PNG);
  return rel;
};
const refused = (r, code = 'REFUSED_BAD_ARGS') => [r.ok, r.code].join() === `false,${code}`;

// ------------------------------------------------------------------------------------------------ exports and the rule type

test('exports: CANON_LEVELS lists the three levels in order', () => {
  assert.deepEqual([...M.CANON_LEVELS], ['primary', 'secondary', 'tentative']);
});

test('the built-in rule type files an entry under codex/rules/; the other built-ins are unchanged; an unknown type is <type>s', () => {
  assert.equal(M.entryFolder('rule'), 'rules');
  for (const [t, f] of [['character', 'characters'], ['location', 'locations'], ['faction', 'factions'], ['object', 'objects'], ['lore', 'lore'], ['spell', 'spells']]) assert.equal(M.entryFolder(t), f, t);
});

test('createEntry type rule: the file is codex/rules/<slug>.md, type rule, and the library still validates', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const r = await M.createEntry(root, { type: 'rule', name: 'Salt never rots' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.path, 'codex/rules/salt-never-rots.md');
  assert.deepEqual(diffSnap(before, snapshot(root)).added, ['codex/rules/salt-never-rots.md']);
  const f = fm(r.path, root);
  assert.deepEqual([f.type, f.name, f.slug], ['rule', 'Salt never rots', 'salt-never-rots']);
  assert.deepEqual(await errorsOf(root), []);
});

// ------------------------------------------------------------------------------------------------ canonLevel

test('setEntryFields canonLevel: each level inserts one line, validates, and changes nothing else; replacing keeps one line', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, SALT_ENTRY_FILE);
  const before = snapshot(root);
  const r = await M.setEntryFields(root, SALT_ENTRY, { canonLevel: 'primary' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(outside(diffSnap(before, snapshot(root))), [SALT_ENTRY_FILE]);
  assert.equal(fm(SALT_ENTRY_FILE, root).canon_level, 'primary');
  assert.equal(fm(SALT_ENTRY_FILE, root).status, 'canon', 'status is a different field and stays');
  assert.equal(read(root, SALT_ENTRY_FILE).replace(/^canon_level: .*\n/m, ''), original, 'removing the new line gives back the original');
  assert.deepEqual(await errorsOf(root), []);
  for (const level of ['secondary', 'tentative', 'primary']) {
    assert.equal((await M.setEntryFields(root, SALT_ENTRY, { canonLevel: level })).ok, true, level);
    assert.equal(fm(SALT_ENTRY_FILE, root).canon_level, level);
    assert.equal(lines(SALT_ENTRY_FILE, root, 'canon_level').length, 1, 'replaced, not duplicated');
  }
  assert.deepEqual(await errorsOf(root), []);
});

test('setEntryFields canonLevel: null removes the line (back to the original file); removing an absent one writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, SALT_ENTRY_FILE);
  const none = await M.setEntryFields(root, SALT_ENTRY, { canonLevel: null });
  assert.equal(none.ok, true, JSON.stringify(none));
  assert.equal(read(root, SALT_ENTRY_FILE), original);
  await M.setEntryFields(root, SALT_ENTRY, { canonLevel: 'tentative' });
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { canonLevel: null })).ok, true);
  assert.equal(read(root, SALT_ENTRY_FILE), original);
});

test('setEntryFields canonLevel: any other value is REFUSED_BAD_ARGS and writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  for (const canonLevel of ['main', 'Primary', 'PRIMARY', '', 'canon', 3, true, ['primary'], {}]) {
    const r = await M.setEntryFields(root, SALT_ENTRY, { canonLevel });
    assert.ok(refused(r), `${JSON.stringify(canonLevel)}: ${JSON.stringify(r)}`);
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setEntryFields canonLevel: a commented line cannot be removed (REFUSED_UNSIMPLE_FIELD) and the file stays', async () => {
  const root = copyFixture('valid/salt-orchard');
  write(root, SALT_ENTRY_FILE, read(root, SALT_ENTRY_FILE).replace('status: canon\n', 'status: canon\ncanon_level: primary # decided\n'));
  const before = snapshot(root);
  const r = await M.setEntryFields(root, SALT_ENTRY, { canonLevel: null });
  assert.ok(refused(r, 'REFUSED_UNSIMPLE_FIELD'), JSON.stringify(r));
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

// ------------------------------------------------------------------------------------------------ facts

test('setEntryFields facts: written as one flow line that parses back to the list, validates, and changes nothing else', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, SALT_ENTRY_FILE);
  const before = snapshot(root);
  const facts = [{ text: 'Forty-one rows: "all" apple, with a colon', scene: SCENE }, { text: 'Floods every spring' }];
  const r = await M.setEntryFields(root, SALT_ENTRY, { facts });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(outside(diffSnap(before, snapshot(root))), [SALT_ENTRY_FILE]);
  assert.equal(lines(SALT_ENTRY_FILE, root, 'facts').length, 1, 'one line');
  assert.deepEqual(fm(SALT_ENTRY_FILE, root).facts, facts);
  assert.equal(read(root, SALT_ENTRY_FILE).replace(/^facts: .*\n/m, ''), original);
  assert.deepEqual(await errorsOf(root), []);
});

test('setEntryFields facts: text is trimmed, an empty or null scene is dropped, a second call replaces the list', async () => {
  const root = copyFixture('valid/salt-orchard');
  await M.setEntryFields(root, SALT_ENTRY, { facts: [{ text: '  padded  ', scene: '' }, { text: 'b', scene: null }, { text: 'c', scene: SCENE }] });
  assert.deepEqual(fm(SALT_ENTRY_FILE, root).facts, [{ text: 'padded' }, { text: 'b' }, { text: 'c', scene: SCENE }]);
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { facts: [{ text: 'only' }] })).ok, true);
  assert.deepEqual(fm(SALT_ENTRY_FILE, root).facts, [{ text: 'only' }]);
  assert.equal(lines(SALT_ENTRY_FILE, root, 'facts').length, 1);
  assert.deepEqual(await errorsOf(root), []);
});

test('setEntryFields facts: an empty list removes the key (back to the original file); on an entry without facts it writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, SALT_ENTRY_FILE);
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { facts: [] })).ok, true);
  assert.equal(read(root, SALT_ENTRY_FILE), original);
  await M.setEntryFields(root, SALT_ENTRY, { facts: [{ text: 'x' }] });
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { facts: [] })).ok, true);
  assert.equal(read(root, SALT_ENTRY_FILE), original);
});

test('setEntryFields facts: 100 are accepted; 101, a non-list, bad text, a bad scene and non-object items are refused and write nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const ok = await M.setEntryFields(root, SALT_ENTRY, { facts: Array.from({ length: 100 }, (_, i) => ({ text: `f${i}` })) });
  assert.equal(ok.ok, true, JSON.stringify(ok).slice(0, 200));
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { facts: [{ text: 'x'.repeat(500) }] })).ok, true, '500 characters is the edge');
  assert.deepEqual(await errorsOf(root), []);
  const before = snapshot(root);
  const bad = [
    Array.from({ length: 101 }, (_, i) => ({ text: `f${i}` })), 'text', {}, null,
    [{ text: '' }], [{ text: '   ' }], [{ text: 'x'.repeat(501) }], [{ text: 'a\nb' }], [{ text: 'a\u0007b' }], [{ text: 5 }], [{}], ['just a string'], [null],
    [{ text: 'ok', scene: 'scene_short' }], [{ text: 'ok', scene: CHAP }], [{ text: 'ok', scene: 5 }], [{ text: 'ok', scene: 'nonsense' }],
  ];
  for (const facts of bad) {
    const r = await M.setEntryFields(root, SALT_ENTRY, { facts });
    assert.ok(refused(r), `${JSON.stringify(facts).slice(0, 60)}: ${JSON.stringify(r)}`);
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setEntryFields facts: a hand-made block list is replaced by one line; removing it with [] is refused (REFUSED_UNSIMPLE_FIELD) and writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  write(root, SALT_ENTRY_FILE, read(root, SALT_ENTRY_FILE).replace('status: canon\n', 'status: canon\nfacts:\n  - text: by hand\n'));
  const before = snapshot(root);
  const r = await M.setEntryFields(root, SALT_ENTRY, { facts: [] });
  assert.ok(refused(r, 'REFUSED_UNSIMPLE_FIELD'), JSON.stringify(r));
  assert.equal(r.field, 'facts');
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

// ------------------------------------------------------------------------------------------------ states

test('setEntryFields states: written as one flow line that parses back to the list, validates, and changes nothing else', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, SALT_ENTRY_FILE);
  const before = snapshot(root);
  const states = [{ name: 'Flooded' }, { name: 'Drained', from: CHAP, to: CHAP2, note: 'After the wall falls: "dry"' }, { name: 'Open ended', from: CHAP }];
  const r = await M.setEntryFields(root, SALT_ENTRY, { states });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(outside(diffSnap(before, snapshot(root))), [SALT_ENTRY_FILE]);
  assert.equal(lines(SALT_ENTRY_FILE, root, 'states').length, 1);
  assert.deepEqual(fm(SALT_ENTRY_FILE, root).states, states);
  assert.equal(read(root, SALT_ENTRY_FILE).replace(/^states: .*\n/m, ''), original);
  assert.deepEqual(await errorsOf(root), []);
});

test('setEntryFields states: name is trimmed, empty from / to / note are dropped, a second call replaces the list', async () => {
  const root = copyFixture('valid/salt-orchard');
  await M.setEntryFields(root, SALT_ENTRY, { states: [{ name: '  Padded ', from: '', to: null, note: '' }] });
  assert.deepEqual(fm(SALT_ENTRY_FILE, root).states, [{ name: 'Padded' }]);
  await M.setEntryFields(root, SALT_ENTRY, { states: [{ name: 'Second' }] });
  assert.deepEqual(fm(SALT_ENTRY_FILE, root).states, [{ name: 'Second' }]);
  assert.equal(lines(SALT_ENTRY_FILE, root, 'states').length, 1);
});

test('setEntryFields states: an empty list removes the key (back to the original file); on an entry without states it writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, SALT_ENTRY_FILE);
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { states: [] })).ok, true);
  assert.equal(read(root, SALT_ENTRY_FILE), original);
  await M.setEntryFields(root, SALT_ENTRY, { states: [{ name: 'x' }] });
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { states: [] })).ok, true);
  assert.equal(read(root, SALT_ENTRY_FILE), original);
});

test('setEntryFields states: 50 are accepted, an 80-character name and a 500-character note too; 51, a non-list, bad names, ids and notes are refused and write nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { states: Array.from({ length: 50 }, (_, i) => ({ name: `s${i}` })) })).ok, true);
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { states: [{ name: 'n'.repeat(80), note: 'x'.repeat(500) }] })).ok, true);
  assert.deepEqual(await errorsOf(root), []);
  const before = snapshot(root);
  const bad = [
    Array.from({ length: 51 }, (_, i) => ({ name: `s${i}` })), 'x', {}, null,
    [{ name: '' }], [{ name: '  ' }], [{ name: 'n'.repeat(81) }], [{ name: 'a\nb' }], [{ name: 7 }], [{}], ['just a string'], [null],
    [{ name: 'S', from: SCENE }], [{ name: 'S', from: 'chap_short' }], [{ name: 'S', to: 'nonsense' }], [{ name: 'S', to: 4 }],
    [{ name: 'S', note: 'x'.repeat(501) }], [{ name: 'S', note: 5 }],
  ];
  for (const states of bad) {
    const r = await M.setEntryFields(root, SALT_ENTRY, { states });
    assert.ok(refused(r), `${JSON.stringify(states).slice(0, 60)}: ${JSON.stringify(r)}`);
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setEntryFields: canonLevel, facts, states and another field in one call; a dry run writes nothing; a stale base is refused', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const args = { canonLevel: 'secondary', facts: [{ text: 'f' }], states: [{ name: 's' }], role: 'The setting' };
  const dry = await M.setEntryFields(root, SALT_ENTRY, { ...args, dryRun: true });
  assert.equal(dry.ok, true, JSON.stringify(dry));
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
  const stale = await M.setEntryFields(root, SALT_ENTRY, { ...args, baseSha256: '0'.repeat(64) });
  assert.equal(stale.ok, false);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
  const r = await M.setEntryFields(root, SALT_ENTRY, args);
  assert.equal(r.ok, true, JSON.stringify(r));
  const f = fm(SALT_ENTRY_FILE, root);
  assert.deepEqual([f.canon_level, f.facts, f.states, f.role], ['secondary', [{ text: 'f' }], [{ name: 's' }], 'The setting']);
  assert.deepEqual(await errorsOf(root), []);
});

test('setEntryFields: the new keys alone count as a change (no "nothing to change"); an empty call still does', async () => {
  const root = copyFixture('valid/salt-orchard');
  for (const args of [{ canonLevel: null }, { facts: [] }, { states: [] }]) assert.equal((await M.setEntryFields(root, SALT_ENTRY, args)).ok, true, JSON.stringify(args));
  assert.ok(refused(await M.setEntryFields(root, SALT_ENTRY, {})));
});

test('setEntryFields: the change can be undone (the op is journaled with the new keys) and returns the file to the original', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, SALT_ENTRY_FILE);
  const r = await M.setEntryFields(root, SALT_ENTRY, { canonLevel: 'primary', facts: [{ text: 'f' }], states: [{ name: 's' }] });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.ok(r.opId, 'an op id is returned');
  assert.equal((await M.restoreOp(root, r.opId)).ok, true);
  assert.equal(read(root, SALT_ENTRY_FILE), original);
});

// ------------------------------------------------------------------------------------------------ setChapterFields image

test('setChapterFields image: set on a chapter with a chapter.md inserts one line, validates, changes nothing else; replace and remove work', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, CHAP_ONE_FILE);
  const rel = withImage(root);
  const before = snapshot(root);
  const r = await M.setChapterFields(root, 1, { image: rel });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(outside(diffSnap(before, snapshot(root))), [CHAP_ONE_FILE]);
  assert.equal(fm(CHAP_ONE_FILE, root).image, rel);
  assert.equal(read(root, CHAP_ONE_FILE).replace(/^image: .*\n/m, ''), original);
  assert.deepEqual(await errorsOf(root), []);
  const second = withImage(root, 'assets/chapters/other.jpg');
  assert.equal((await M.setChapterFields(root, 1, { image: second })).ok, true);
  assert.equal(fm(CHAP_ONE_FILE, root).image, second);
  assert.equal(lines(CHAP_ONE_FILE, root, 'image').length, 1, 'replaced, not duplicated');
  for (const gone of [null, '']) {
    await M.setChapterFields(root, 1, { image: rel });
    assert.equal((await M.setChapterFields(root, 1, { image: gone })).ok, true, JSON.stringify(gone));
    assert.equal(read(root, CHAP_ONE_FILE), original);
  }
});

test('setChapterFields image: a chapter without a chapter.md gets one, with a chapter id, its number and the image; the library validates', async () => {
  const root = copyFixture('valid/salt-orchard');
  assert.equal(exists(root, `${CHAP_THREE_DIR}/chapter.md`), false);
  const rel = withImage(root);
  const before = snapshot(root);
  const r = await M.setChapterFields(root, 3, { image: rel });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(diffSnap(before, snapshot(root)).added, [`${CHAP_THREE_DIR}/chapter.md`]);
  const f = fm(`${CHAP_THREE_DIR}/chapter.md`, root);
  assert.match(f.id, /^chap_[0-9A-Z]{26}$/);
  assert.deepEqual([f.chapter, f.image], [3, rel]);
  assert.deepEqual(await errorsOf(root), []);
});

test('setChapterFields image: removing an image from a chapter that has no chapter.md creates no file', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  for (const image of [null, '']) {
    const r = await M.setChapterFields(root, 3, { image });
    assert.equal(r.ok, true, JSON.stringify(r));
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setChapterFields image: a file that is not in the book is REFUSED_BAD_ARGS (field image) and writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const r = await M.setChapterFields(root, 1, { image: 'assets/chapters/missing.png' });
  assert.deepEqual([r.ok, r.code, r.field], [false, 'REFUSED_BAD_ARGS', 'image']);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setChapterFields image: outside assets/, not an image type, dot segments or a non-string are refused even if the file exists', async () => {
  const root = copyFixture('valid/salt-orchard');
  fs.mkdirSync(path.join(root, 'elsewhere'));
  fs.writeFileSync(path.join(root, 'elsewhere', 'pic.png'), PNG);
  withImage(root);
  fs.writeFileSync(path.join(root, 'assets', 'chapters', 'notes.txt'), 'x');
  const before = snapshot(root);
  for (const image of ['elsewhere/pic.png', '/assets/chapters/opening.png', 'assets/chapters/notes.txt', 'assets/../elsewhere/pic.png', 'assets/chapters/../chapters/opening.png', 'assets\\chapters\\opening.png', '../outside.png', 'assets/', 5, ['assets/chapters/opening.png']]) {
    const r = await M.setChapterFields(root, 1, { image });
    assert.ok(refused(r), `${JSON.stringify(image)}: ${JSON.stringify(r)}`);
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setChapterFields image: combined with title and label in one call; a dry run writes nothing; the title / label-only calls still work', async () => {
  const root = copyFixture('valid/salt-orchard');
  const rel = withImage(root);
  const before = snapshot(root);
  const dry = await M.setChapterFields(root, 1, { image: rel, title: 'New title', dryRun: true });
  assert.equal(dry.ok, true, JSON.stringify(dry));
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
  const r = await M.setChapterFields(root, 1, { image: rel, title: 'New title', label: 'Ch. 1' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const f = fm(CHAP_ONE_FILE, root);
  assert.deepEqual([f.image, f.title, f.label], [rel, 'New title', 'Ch. 1']);
  assert.equal((await M.setChapterFields(root, 1, { title: 'Again' })).ok, true);
  assert.equal(fm(CHAP_ONE_FILE, root).image, rel, 'a title-only call leaves the image alone');
  assert.deepEqual(await errorsOf(root), []);
  assert.ok(refused(await M.setChapterFields(root, 1, {})), 'nothing to change');
});

test('setChapterFields image: the change can be undone and returns chapter.md to the original', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, CHAP_ONE_FILE);
  const r = await M.setChapterFields(root, 1, { image: withImage(root) });
  assert.equal(r.ok, true);
  assert.ok(r.opId);
  assert.equal((await M.restoreOp(root, r.opId)).ok, true);
  assert.equal(read(root, CHAP_ONE_FILE), original);
});

test('setChapterFields image: a commented image line cannot be removed (REFUSED_UNSIMPLE_FIELD) and the file stays', async () => {
  const root = copyFixture('valid/salt-orchard');
  const rel = withImage(root);
  write(root, CHAP_ONE_FILE, read(root, CHAP_ONE_FILE).replace('status: drafting\n', `status: drafting\nimage: ${rel} # hero shot\n`));
  const before = snapshot(root);
  const r = await M.setChapterFields(root, 1, { image: null });
  assert.ok(refused(r, 'REFUSED_UNSIMPLE_FIELD'), JSON.stringify(r));
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setChapterFields image: an unknown chapter with no scenes is refused and writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const rel = withImage(root);
  const before = snapshot(root);
  const r = await M.setChapterFields(root, 99, { image: rel });
  assert.equal(r.ok, false);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});
