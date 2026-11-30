// Phase 9 M1: the library part of the workspace document (pinned books, collections) and the interior presets: normalisation and the pure updaters.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  LIBRARY_LIMITS,
  addToCollection,
  collectionsOf,
  createCollection,
  deleteCollection,
  deletePreset,
  emptyWorkspace,
  fitsSize,
  isPinned,
  normalizeWorkspace,
  pinBook,
  pinnedBooks,
  presetsOf,
  removeFromCollection,
  renameCollection,
  savePreset,
  togglePin,
  unpinBook,
} from '../src/platform/workspace-state.js';

const deepFreeze = (o) => {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const k of Object.keys(o)) deepFreeze(o[k]);
  }
  return o;
};
const frozen = (o) => deepFreeze(structuredClone(o));
const INTERIOR = { trim: '6x9', font: 'literata', fontSize: 11, lineHeight: 1.35, margins: { inside: 0.75, outside: 0.5, top: 0.6, bottom: 0.6 }, chapterStart: 'right', sceneBreak: 'asterisks', runningHeads: true, pageNumbers: true };

test('a document without the new fields normalises without them, and clean documents have no problems', () => {
  const { value, problems } = normalizeWorkspace({ v: 1 });
  assert.deepEqual(problems, []);
  assert.equal(value.library, undefined);
  assert.equal(value.interiorPresets, undefined);
  assert.deepEqual(pinnedBooks(value), []);
  assert.deepEqual(collectionsOf(value), []);
  assert.deepEqual(presetsOf(value), []);
});

test('normalisation keeps a valid library and drops malformed items', () => {
  const raw = {
    v: 1,
    library: {
      pins: ['a', 'b', 'a', 5, 'bad id!', '__proto__'],
      collections: [
        { id: 'c1', name: '  Fantasy  ', books: ['a', 'a', 'x y', 'b'] },
        { id: 'c1', name: 'Dup', books: [] },
        { id: 'c2', name: '', books: [] },
        { id: 'c3 !', name: 'Bad id', books: [] },
        { id: 'c4', name: 'x'.repeat(61), books: [] },
        { id: 'c5', name: 'Fine' },
        'nope',
      ],
    },
    interiorPresets: [
      { id: 'p1', name: 'Pocket', interior: { ...INTERIOR, trim: '5.5x8.5', extra: 1 } },
      { id: 'p2', name: 'Bad size', interior: { ...INTERIOR, fontSize: 30 } },
      { id: 'p3', name: 'Bad margin', interior: { ...INTERIOR, margins: { inside: 0.75 } } },
      { id: 'p4', name: 'Missing', interior: {} },
      { id: 'p1', name: 'Dup', interior: INTERIOR },
      null,
    ],
  };
  const { value, problems } = normalizeWorkspace(raw);
  assert.ok(problems.length > 0);
  assert.deepEqual(value.library.pins, ['a', 'b']);
  assert.deepEqual(value.library.collections, [
    { id: 'c1', name: 'Fantasy', books: ['a', 'b'] },
    { id: 'c5', name: 'Fine', books: [] },
  ]);
  assert.deepEqual(value.interiorPresets, [{ id: 'p1', name: 'Pocket', interior: { ...INTERIOR, trim: '5.5x8.5' } }]);
});

test('normalisation enforces the limits', () => {
  const ids = (n) => Array.from({ length: n }, (_, i) => `b${i}`);
  const raw = {
    v: 1,
    library: {
      pins: ids(80),
      collections: Array.from({ length: 70 }, (_, i) => ({ id: `c${i}`, name: `C${i}`, books: i === 0 ? ids(600) : [] })),
    },
    interiorPresets: Array.from({ length: 40 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, interior: INTERIOR })),
  };
  const { value } = normalizeWorkspace(raw);
  assert.equal(value.library.pins.length, LIBRARY_LIMITS.pins);
  assert.equal(value.library.collections.length, LIBRARY_LIMITS.collections);
  assert.equal(value.library.collections[0].books.length, LIBRARY_LIMITS.booksPerCollection);
  assert.equal(value.interiorPresets.length, LIBRARY_LIMITS.presets);
});

test('a wrong-typed library or presets field is reported and ignored', () => {
  const a = normalizeWorkspace({ v: 1, library: 'x', interiorPresets: {} });
  assert.equal(a.problems.length, 2);
  assert.equal(a.value.library, undefined);
  assert.equal(a.value.interiorPresets, undefined);
});

test('pin, unpin and toggle never mutate and ignore duplicates and bad ids', () => {
  const s0 = frozen(emptyWorkspace());
  const s1 = pinBook(s0, 'a');
  assert.deepEqual(pinnedBooks(s1), ['a']);
  assert.deepEqual(pinnedBooks(s0), []);
  assert.equal(pinBook(s1, 'a'), s1);
  assert.equal(pinBook(s1, 'no good'), s1);
  const s2 = pinBook(s1, 'b');
  assert.deepEqual(pinnedBooks(s2), ['a', 'b']);
  assert.deepEqual(pinnedBooks(unpinBook(frozen(s2), 'a')), ['b']);
  assert.equal(unpinBook(s2, 'zzz'), s2);
  assert.equal(isPinned(togglePin(s0, 'a'), 'a'), true);
  assert.equal(isPinned(togglePin(togglePin(s0, 'a'), 'a'), 'a'), false);
});

test('pins stop at the limit', () => {
  let s = emptyWorkspace();
  for (let i = 0; i < LIBRARY_LIMITS.pins + 5; i++) s = pinBook(s, `b${i}`);
  assert.equal(pinnedBooks(s).length, LIBRARY_LIMITS.pins);
});

test('collections: create, rename, add, remove, delete', () => {
  const s0 = frozen(emptyWorkspace());
  const s1 = createCollection(s0, '  Series I love ', 'c1');
  assert.deepEqual(collectionsOf(s1), [{ id: 'c1', name: 'Series I love', books: [] }]);
  assert.equal(createCollection(s1, '   '), s1);
  assert.equal(createCollection(s1, 'x'.repeat(61)), s1);
  assert.equal(createCollection(s1, 'Dup id', 'c1'), s1);
  const generated = createCollection(s1, 'Second');
  assert.equal(collectionsOf(generated).length, 2);
  assert.match(collectionsOf(generated)[1].id, /^c-[a-z0-9]+$/);

  const s2 = addToCollection(frozen(s1), 'c1', 'a');
  assert.deepEqual(collectionsOf(s2)[0].books, ['a']);
  assert.equal(addToCollection(s2, 'c1', 'a'), s2);
  assert.equal(addToCollection(s2, 'nope', 'b'), s2);
  assert.equal(addToCollection(s2, 'c1', 'bad id'), s2);
  assert.equal(removeFromCollection(s2, 'c1', 'zzz'), s2);
  assert.deepEqual(collectionsOf(removeFromCollection(frozen(s2), 'c1', 'a'))[0].books, []);

  assert.equal(collectionsOf(renameCollection(frozen(s2), 'c1', 'New name'))[0].name, 'New name');
  assert.equal(renameCollection(s2, 'c1', ''), s2);
  assert.equal(renameCollection(s2, 'nope', 'X'), s2);
  assert.deepEqual(collectionsOf(deleteCollection(frozen(s2), 'c1')), []);
  assert.equal(deleteCollection(s2, 'nope'), s2);
});

test('collections stop at their limits', () => {
  let s = emptyWorkspace();
  for (let i = 0; i < LIBRARY_LIMITS.collections + 3; i++) s = createCollection(s, `C${i}`, `c${i}`);
  assert.equal(collectionsOf(s).length, LIBRARY_LIMITS.collections);
  let t = createCollection(emptyWorkspace(), 'Big', 'big');
  for (let i = 0; i < LIBRARY_LIMITS.booksPerCollection + 3; i++) t = addToCollection(t, 'big', `b${i}`);
  assert.equal(collectionsOf(t)[0].books.length, LIBRARY_LIMITS.booksPerCollection);
  assert.ok(fitsSize(t));
});

test('an update that would pass the size limit changes nothing', () => {
  let s = createCollection(emptyWorkspace(), 'Big', 'big');
  const long = 'b'.repeat(80);
  let n = 0;
  while (fitsSize(s) && n < 2000) {
    const next = addToCollection(s, 'big', `${long.slice(0, 70)}${String(n).padStart(10, '0')}`);
    if (next === s) break;
    s = next;
    n += 1;
  }
  assert.ok(fitsSize(s));
  const again = addToCollection(s, 'big', `${long.slice(0, 70)}zzzzzzzzzz`);
  assert.ok(fitsSize(again));
});

test('presets: save, replace by name, delete, limits', () => {
  const s0 = frozen(emptyWorkspace());
  const s1 = savePreset(s0, ' Pocket ', { ...INTERIOR, extra: 'ignored', frontMatter: { copyright: 'x' } }, 'p1');
  assert.deepEqual(presetsOf(s1), [{ id: 'p1', name: 'Pocket', interior: INTERIOR }]);
  assert.equal(savePreset(s1, '', INTERIOR), s1);
  assert.equal(savePreset(s1, 'Bad', { ...INTERIOR, fontSize: 99 }), s1);
  const s2 = savePreset(frozen(s1), 'pocket', { ...INTERIOR, font: 'inter' });
  assert.equal(presetsOf(s2).length, 1);
  assert.equal(presetsOf(s2)[0].id, 'p1');
  assert.equal(presetsOf(s2)[0].interior.font, 'inter');
  assert.deepEqual(presetsOf(deletePreset(frozen(s2), 'p1')), []);
  assert.equal(deletePreset(s2, 'nope'), s2);
  let s = emptyWorkspace();
  for (let i = 0; i < LIBRARY_LIMITS.presets + 4; i++) s = savePreset(s, `P${i}`, INTERIOR);
  assert.equal(presetsOf(s).length, LIBRARY_LIMITS.presets);
});

test('a normalised document keeps its library and presets through another normalisation', () => {
  let s = pinBook(emptyWorkspace(), 'a');
  s = createCollection(s, 'Mine', 'c1');
  s = addToCollection(s, 'c1', 'a');
  s = savePreset(s, 'Pocket', INTERIOR, 'p1');
  const { value, problems } = normalizeWorkspace(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(problems, []);
  assert.deepEqual(value, s);
});
