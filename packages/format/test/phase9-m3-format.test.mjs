// v3 Phase 9 M3 (additive within v1): storyforge.decision/v1, entry canon_level / facts / states, inspiration asset-note caption / tags / links, chapter image, and where they may live.
// Each case adds or edits a file in a temp copy of valid/salt-orchard and compares the diagnostics with the untouched copy's.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate, M3_LIMITS } from '../src/index.mjs';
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
async function addedFile(rel, content) {
  const root = copy();
  const before = keys(await validate(root));
  const file = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return keys(await validate(root)).filter((k) => !before.includes(k));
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

const CHAP = 'chap_01S5000000000000000000000E';
const CHAP2 = 'chap_01S5000000000000000000000F';
const SCENE = 'scene_01S50000000000000000000002';
const J = JSON.stringify;

// ------------------------------------------------------------------------------------------------ limits

test('exports: M3_LIMITS holds the documented limits and is frozen', () => {
  assert.deepEqual({ ...M3_LIMITS }, { alternatives: 20, altKey: 40, altText: 300, altNote: 1000, question: 500, implications: 30, implication: 300, links: 100, facts: 100, factText: 500, states: 50, stateName: 80, stateNote: 500, caption: 300, tags: 30 });
  assert.equal(Object.isFrozen(M3_LIMITS), true);
});

// ------------------------------------------------------------------------------------------------ decision

const DEC_FILE = 'planning/decisions/dilemma.md';
const decision = (extra = {}, { omit = [] } = {}) => {
  const fm = { schema: 'storyforge.decision/v1', id: 'note_01H00000000000000000000060', slug: 'dilemma', title: '"Dilemma"', status: 'open', ...extra };
  for (const k of omit) delete fm[k];
  return `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\nWhy.\n`;
};
const addedDecision = (extra, opts) => addedFile(DEC_FILE, decision(extra, opts));
const alt = (key, text = 'An option', note) => J({ key, text, ...(note === undefined ? {} : { note }) });
const alts = (...items) => `[${items.join(', ')}]`;
const E = (rel, loc) => `E102 | ${rel} | ${loc}`;

test('decision: a full valid decision (decided, with alternatives, implications and links) adds no diagnostics', async () => {
  const extra = {
    question: J('Who finds the key?'),
    alternatives: alts(alt('maren', 'Maren finds it', 'Closer to the theme'), alt('pell', 'Pell finds it')),
    chosen: 'maren',
    status: 'decided',
    implications: J(['Pell needs a new scene', 'Chapter 2 changes']),
    links: J(['entry_01S5000000000000000000000M', 'ilse-hollis', 'chap_01S5000000000000000000000E']),
    created: J('2026-11-04T09:00:00.000Z'),
  };
  assert.deepEqual(await addedDecision(extra), []);
});

test('decision: only the required fields (slug, title, status) is valid; status open and decided are the only values', async () => {
  assert.deepEqual(await addedDecision({}), []);
  assert.deepEqual(await addedDecision({ status: 'decided', alternatives: alts(alt('a')), chosen: 'a' }), []);
  for (const s of ['closed', 'Open', 'DECIDED', '""']) assert.deepEqual(await addedDecision({ status: s }), [E(DEC_FILE, 'status')], s);
});

test('decision: each missing required field is E102 at that field', async () => {
  for (const k of ['slug', 'title', 'status']) {
    const got = await addedDecision({}, { omit: [k] });
    assert.ok(got.includes(E(DEC_FILE, k)), `${k}: ${got}`);
  }
});

test('decision question: up to 500 characters is fine, 501 or a non-text value is E102 at question', async () => {
  assert.deepEqual(await addedDecision({ question: J('q'.repeat(500)) }), []);
  assert.deepEqual(await addedDecision({ question: J('q'.repeat(501)) }), [E(DEC_FILE, 'question')]);
  assert.deepEqual(await addedDecision({ question: '5' }), [E(DEC_FILE, 'question')]);
  assert.deepEqual(await addedDecision({ question: J('') }), []);
});

test('decision alternatives: a bad key (not a slug, empty, missing, over 40 characters) is E102 at alternatives[i].key', async () => {
  for (const bad of ['Bad Key', 'UPPER', 'a_b', '-a', 'a--b', 'a-', '', 'x'.repeat(41)]) {
    assert.deepEqual(await addedDecision({ alternatives: alts(alt('ok'), alt(bad)) }), [E(DEC_FILE, 'alternatives[1].key')], J(bad));
  }
  assert.deepEqual(await addedDecision({ alternatives: alts(J({ text: 'No key' })) }), [E(DEC_FILE, 'alternatives[0].key')]);
  assert.deepEqual(await addedDecision({ alternatives: alts(J({ key: 7, text: 'Numeric key' })) }), [E(DEC_FILE, 'alternatives[0].key')]);
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('x'.repeat(40))) }), [], '40 characters is the edge');
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('a'), alt('a1'), alt('1-2-3')) }), []);
});

test('decision alternatives: a repeated key is E102 at the second one', async () => {
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('a'), alt('b'), alt('a')) }), [E(DEC_FILE, 'alternatives[2].key')]);
});

test('decision alternatives: text must be one line of 1..300 characters (E102 at alternatives[i].text); a note may be up to 1000', async () => {
  for (const text of ['', '   ', 'x'.repeat(301), 'one\ntwo']) {
    assert.deepEqual(await addedDecision({ alternatives: alts(alt('a', 'fine'), alt('b', text)) }), [E(DEC_FILE, 'alternatives[1].text')], J(text).slice(0, 20));
  }
  assert.deepEqual(await addedDecision({ alternatives: alts(J({ key: 'a' })) }), [E(DEC_FILE, 'alternatives[0].text')], 'missing text');
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('a', 'x'.repeat(300))) }), [], '300 is the edge');
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('a', 'ok', 'n'.repeat(1000))) }), []);
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('a', 'ok', 'n'.repeat(1001))) }), [E(DEC_FILE, 'alternatives[0].note')]);
  assert.deepEqual(await addedDecision({ alternatives: alts(J({ key: 'a', text: 'ok', note: 5 })) }), [E(DEC_FILE, 'alternatives[0].note')]);
});

test('decision alternatives: 20 are fine, 21 is E102 at alternatives; an item that is not a map is E102 at alternatives[i]; an empty list is fine', async () => {
  const many = (n) => alts(...Array.from({ length: n }, (_, i) => alt(`k${i}`)));
  assert.deepEqual(await addedDecision({ alternatives: many(20) }), []);
  assert.deepEqual(await addedDecision({ alternatives: many(21) }), [E(DEC_FILE, 'alternatives')]);
  assert.deepEqual(await addedDecision({ alternatives: '[just a string]' }), [E(DEC_FILE, 'alternatives[0]')]);
  assert.deepEqual(await addedDecision({ alternatives: '[]' }), []);
  assert.deepEqual(await addedDecision({ alternatives: 'nope' }), [E(DEC_FILE, 'alternatives')]);
});

test('decision chosen: must be the key of an alternative; a decided decision needs one; an open one may have none or an empty one', async () => {
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('a')), chosen: 'a' }), [], 'open with a choice is fine');
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('a')), chosen: 'b' }), [E(DEC_FILE, 'chosen')]);
  assert.deepEqual(await addedDecision({ chosen: 'a' }), [E(DEC_FILE, 'chosen')], 'no alternatives at all');
  assert.deepEqual(await addedDecision({ alternatives: alts(alt('a')), chosen: 'A' }), [E(DEC_FILE, 'chosen')], 'keys are case sensitive');
  assert.deepEqual(await addedDecision({ status: 'decided' }), [E(DEC_FILE, 'chosen')], 'decided without chosen');
  assert.deepEqual(await addedDecision({ status: 'decided', alternatives: alts(alt('a')), chosen: '""' }), [E(DEC_FILE, 'chosen')], 'decided with an empty chosen');
  assert.deepEqual(await addedDecision({ status: 'decided', alternatives: alts(alt('a')), chosen: 'z' }), [E(DEC_FILE, 'chosen')], 'decided with an unknown chosen');
  assert.deepEqual(await addedDecision({ chosen: '""' }), [], 'open with an empty chosen');
});

test('decision implications: one line of 1..300 characters each (E102 at implications[i]); 30 fine, 31 is E102 at implications', async () => {
  for (const bad of ['', '  ', 'x'.repeat(301), 'a\nb']) assert.deepEqual(await addedDecision({ implications: J(['fine', bad]) }), [E(DEC_FILE, 'implications[1]')], J(bad).slice(0, 20));
  assert.deepEqual(await addedDecision({ implications: J([7]) }), [E(DEC_FILE, 'implications[0]')]);
  assert.deepEqual(await addedDecision({ implications: J(['x'.repeat(300)]) }), []);
  const many = (n) => J(Array.from({ length: n }, (_, i) => `i${i}`));
  assert.deepEqual(await addedDecision({ implications: many(30) }), []);
  assert.deepEqual(await addedDecision({ implications: many(31) }), [E(DEC_FILE, 'implications')]);
  assert.deepEqual(await addedDecision({ implications: '[]' }), []);
});

test('decision links: ids or slugs, at most 100; an empty, over-120-character, non-string or multi-line link is E102 at links[i]', async () => {
  assert.deepEqual(await addedDecision({ links: J(['a', 'entry_01S5000000000000000000000M', 'x'.repeat(120)]) }), []);
  for (const bad of ['', 'x'.repeat(121), 'a\nb']) assert.deepEqual(await addedDecision({ links: J(['ok', bad]) }), [E(DEC_FILE, 'links[1]')], J(bad).slice(0, 20));
  assert.deepEqual(await addedDecision({ links: J(['ok', 4]) }), [E(DEC_FILE, 'links[1]')]);
  const many = (n) => J(Array.from({ length: n }, (_, i) => `l${i}`));
  assert.deepEqual(await addedDecision({ links: many(100) }), []);
  assert.deepEqual(await addedDecision({ links: many(101) }), [E(DEC_FILE, 'links')]);
});

test('decision: an x-* field is not reported; labels is a known field (only the undefined label is W311, never I401)', async () => {
  assert.deepEqual(await addedDecision({ 'x-mine': '1' }), []);
  assert.deepEqual(await addedDecision({ labels: J(['draft']) }), [`W311 | ${DEC_FILE} | labels[0]`]);
  assert.deepEqual(await addedDecision({ colour: 'red' }), [`I401 | ${DEC_FILE} | colour`]);
});

test('decision placement: only under planning/decisions/ (W201 anywhere else); any file name under it is fine', async () => {
  assert.deepEqual(await addedFile('planning/tasks/dilemma.md', decision()), ['W201 | planning/tasks/dilemma.md | schema']);
  assert.deepEqual(await addedFile('planning/dilemma.md', decision()), ['W201 | planning/dilemma.md | schema']);
  assert.deepEqual(await addedFile('dilemma.md', decision()), ['W201 | dilemma.md | schema']);
  assert.deepEqual(await addedFile('planning/decisions/another-name.md', decision()), []);
});

// ------------------------------------------------------------------------------------------------ entry canon_level / facts / states

const ENTRY_FILE = 'codex/locations/salt-orchard.md';
const addedEntry = (lines) => editedFile(ENTRY_FILE, `${lines}\n`);

test('entry canon_level: primary, secondary and tentative are valid; anything else is E102 at canon_level', async () => {
  for (const level of ['primary', 'secondary', 'tentative']) assert.deepEqual(await addedEntry(`canon_level: ${level}`), [], level);
  for (const bad of ['main', 'Primary', 'canon', '""', '3']) assert.deepEqual(await addedEntry(`canon_level: ${bad}`), [E(ENTRY_FILE, 'canon_level')], bad);
});

test('entry canon_level is separate from status: an entry may be status canon and canon_level tentative', async () => {
  assert.deepEqual(await addedEntry('canon_level: tentative'), []);
});

test('entry facts: a full valid list (with and without scene) adds no diagnostics; an empty list is fine', async () => {
  assert.deepEqual(await addedEntry(`facts: ${J([{ text: 'Forty-one rows', scene: SCENE }, { text: 'Flooded every spring' }])}`), []);
  assert.deepEqual(await addedEntry('facts: []'), []);
});

test('entry facts: text must be one line of 1..500 characters (E102 at facts[i].text); a non-map item or missing text is too', async () => {
  for (const text of ['', '   ', 'x'.repeat(501), 'a\nb']) assert.deepEqual(await addedEntry(`facts: ${J([{ text: 'ok' }, { text }])}`), [E(ENTRY_FILE, 'facts[1].text')], J(text).slice(0, 20));
  assert.deepEqual(await addedEntry(`facts: ${J([{ text: 'x'.repeat(500) }])}`), [], '500 is the edge');
  assert.deepEqual(await addedEntry('facts: [just a string]'), [E(ENTRY_FILE, 'facts[0].text')]);
  assert.deepEqual(await addedEntry(`facts: ${J([{ scene: SCENE }])}`), [E(ENTRY_FILE, 'facts[0].text')]);
  assert.deepEqual(await addedEntry(`facts: ${J([{ text: 5 }])}`), [E(ENTRY_FILE, 'facts[0].text')]);
});

test('entry facts: scene must be a scene id (E102 at facts[i].scene); 100 facts are fine, 101 is E102 at facts', async () => {
  for (const scene of [CHAP, 'scene_short', 'nonsense', 7]) assert.deepEqual(await addedEntry(`facts: ${J([{ text: 'ok', scene }])}`), [E(ENTRY_FILE, 'facts[0].scene')], J(scene));
  assert.deepEqual(await addedEntry(`facts: ${J([{ text: 'ok', scene: null }])}`), [], 'a null scene is absent');
  const many = (n) => J(Array.from({ length: n }, (_, i) => ({ text: `f${i}` })));
  assert.deepEqual(await addedEntry(`facts: ${many(100)}`), []);
  assert.deepEqual(await addedEntry(`facts: ${many(101)}`), [E(ENTRY_FILE, 'facts')]);
});

test('entry states: a full valid list (name only, a range, a note) adds no diagnostics', async () => {
  const states = [{ name: 'Flooded' }, { name: 'Drained', from: CHAP, to: CHAP2, note: 'After the wall falls' }, { name: 'Open ended', from: CHAP }];
  assert.deepEqual(await addedEntry(`states: ${J(states)}`), []);
  assert.deepEqual(await addedEntry('states: []'), []);
});

test('entry states: name must be one line of 1..80 characters (E102 at states[i].name)', async () => {
  for (const name of ['', '  ', 'x'.repeat(81), 'a\nb']) assert.deepEqual(await addedEntry(`states: ${J([{ name: 'ok' }, { name }])}`), [E(ENTRY_FILE, 'states[1].name')], J(name).slice(0, 20));
  assert.deepEqual(await addedEntry(`states: ${J([{ name: 'x'.repeat(80) }])}`), [], '80 is the edge');
  assert.deepEqual(await addedEntry('states: [just a string]'), [E(ENTRY_FILE, 'states[0].name')]);
  assert.deepEqual(await addedEntry(`states: ${J([{ from: CHAP }])}`), [E(ENTRY_FILE, 'states[0].name')]);
});

test('entry states: from and to must be chapter ids (E102 at states[i].from / .to); a note is at most 500 characters', async () => {
  for (const k of ['from', 'to']) {
    for (const bad of [SCENE, 'chap_short', 'nonsense', 4]) assert.deepEqual(await addedEntry(`states: ${J([{ name: 'S', [k]: bad }])}`), [E(ENTRY_FILE, `states[0].${k}`)], `${k} ${J(bad)}`);
  }
  assert.deepEqual(await addedEntry(`states: ${J([{ name: 'S', note: 'n'.repeat(500) }])}`), []);
  assert.deepEqual(await addedEntry(`states: ${J([{ name: 'S', note: 'n'.repeat(501) }])}`), [E(ENTRY_FILE, 'states[0].note')]);
  assert.deepEqual(await addedEntry(`states: ${J([{ name: 'S', note: 5 }])}`), [E(ENTRY_FILE, 'states[0].note')]);
});

test('entry states: 50 are fine, 51 is E102 at states', async () => {
  const many = (n) => J(Array.from({ length: n }, (_, i) => ({ name: `s${i}` })));
  assert.deepEqual(await addedEntry(`states: ${many(50)}`), []);
  assert.deepEqual(await addedEntry(`states: ${many(51)}`), [E(ENTRY_FILE, 'states')]);
});

// ------------------------------------------------------------------------------------------------ chapter image

const CHAPTER_FILE = 'manuscript/act-01-low-water/ch-001-the-drowned-rows/chapter.md';

test('chapter image: a book-relative path is valid (the field is known, so no I401)', async () => {
  assert.deepEqual(await editedFile(CHAPTER_FILE, 'image: assets/chapters/opening.png\n'), []);
});

test('chapter image: a path that escapes the book root is E103 at image', async () => {
  for (const bad of ['../outside.png', 'assets/../../outside.png', '/etc/outside.png']) {
    const got = await editedFile(CHAPTER_FILE, `image: ${J(bad)}\n`);
    assert.ok(got.some((k) => k.startsWith(`E103 | ${CHAPTER_FILE} | image`)), `${bad}: ${got}`);
  }
});

test('chapter image: a non-string value is E102 at image', async () => {
  assert.deepEqual(await editedFile(CHAPTER_FILE, 'image: 5\n'), [E(CHAPTER_FILE, 'image')]);
});

// ------------------------------------------------------------------------------------------------ inspiration asset note

const NOTE_FILE = 'assets/inspiration/storm-png.md';
const note = (extra = '') => `---\nschema: storyforge.asset-note/v1\nid: note_01H00000000000000000000061\nasset: "assets/inspiration/storm.png"\ncreated: "2026-11-04T09:00:00.000Z"\nsha256: ${'a'.repeat(64)}\n${extra}---\n`;
const addedNote = (extra, rel = NOTE_FILE) => addedFile(rel, note(extra));

test('inspiration note: a full valid note (caption, tags, links) adds no diagnostics; so does a bare one', async () => {
  assert.deepEqual(await addedNote(`caption: ${J('Low tide at dusk')}\ntags: ${J(['mood', 'water'])}\nlinks: ${J(['salt-orchard', 'entry_01S5000000000000000000000M'])}\n`), []);
  assert.deepEqual(await addedNote(''), []);
  assert.deepEqual(await addedNote('caption: ""\ntags: []\nlinks: []\n'), []);
});

test('inspiration note caption: one line of at most 300 characters (E102 at caption)', async () => {
  assert.deepEqual(await addedNote(`caption: ${J('c'.repeat(300))}\n`), []);
  assert.deepEqual(await addedNote(`caption: ${J('c'.repeat(301))}\n`), [E(NOTE_FILE, 'caption')]);
  assert.deepEqual(await addedNote(`caption: ${J('a\nb')}\n`), [E(NOTE_FILE, 'caption')]);
  assert.deepEqual(await addedNote('caption: 5\n'), [E(NOTE_FILE, 'caption')]);
});

test('inspiration note tags: 1..40-character one-line words (E102 at tags[i]); 30 fine, 31 is E102 at tags', async () => {
  assert.deepEqual(await addedNote(`tags: ${J(['t'.repeat(40)])}\n`), []);
  for (const bad of ['', '   ', 't'.repeat(41), 'a\nb']) assert.deepEqual(await addedNote(`tags: ${J(['ok', bad])}\n`), [E(NOTE_FILE, 'tags[1]')], J(bad).slice(0, 20));
  assert.deepEqual(await addedNote(`tags: ${J([5])}\n`), [E(NOTE_FILE, 'tags[0]')]);
  const many = (n) => J(Array.from({ length: n }, (_, i) => `t${i}`));
  assert.deepEqual(await addedNote(`tags: ${many(30)}\n`), []);
  assert.deepEqual(await addedNote(`tags: ${many(31)}\n`), [E(NOTE_FILE, 'tags')]);
});

test('inspiration note links: an empty, over-120-character, non-string or multi-line link is E102 at links[i]', async () => {
  assert.deepEqual(await addedNote(`links: ${J(['x'.repeat(120)])}\n`), []);
  for (const bad of ['', 'x'.repeat(121), 'a\nb', 3]) assert.deepEqual(await addedNote(`links: ${J(['ok', bad])}\n`), [E(NOTE_FILE, 'links[1]')], J(bad).slice(0, 20));
});

test('inspiration note: the old draft-note fields still validate next to the new ones', async () => {
  assert.deepEqual(await addedNote(`prompt: "A lighthouse"\nprovider: P\nmodel: m\nlocality: local\ncaption: "c"\n`, 'assets/drafts/storm-png.md'), []);
});

test('asset note placement: assets/inspiration/ and assets/drafts/ are fine; anywhere else is W201', async () => {
  assert.deepEqual(await addedNote('', 'assets/inspiration/other-name.md'), []);
  assert.deepEqual(await addedNote('', 'assets/drafts/storm-png.md'), []);
  assert.deepEqual(await addedNote('', 'assets/covers/storm-png.md'), ['W201 | assets/covers/storm-png.md | schema']);
  assert.deepEqual(await addedNote('', 'assets/storm-png.md'), ['W201 | assets/storm-png.md | schema']);
  assert.deepEqual(await addedNote('', 'storm-png.md'), ['W201 | storm-png.md | schema']);
});
