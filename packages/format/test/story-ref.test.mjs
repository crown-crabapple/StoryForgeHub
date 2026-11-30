// StoryRef (ADR 0008): the pure module at src/story-ref.mjs, imported the way the web app imports it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { REF_KINDS, formatRef, isRef, makeRef, parseRef, refKey, sameRef, validRefId } from '@storyforge/format/story-ref';

const BOOK = 'book_01S5000000000000000000000A';
const ULID = '01S5000000000000000000000G';
const GOOD = {
  scene: `scene_${ULID}`,
  entry: `entry_${ULID}`,
  thread: `thread_${ULID}`,
  event: `event_${ULID}`,
  note: `note_${ULID}`,
  canvas: 'neon-shadows',
  task: `note_${ULID}`,
  suggestion: `note_${ULID}`,
};

test('REF_KINDS is the Phase 3 list and is frozen; chapter and receipt are deferred', () => {
  assert.deepEqual([...REF_KINDS], ['scene', 'entry', 'thread', 'event', 'note', 'canvas', 'task', 'suggestion']);
  assert.ok(Object.isFrozen(REF_KINDS));
  assert.equal(REF_KINDS.includes('chapter'), false);
  assert.equal(REF_KINDS.includes('receipt'), false);
});

test('every kind: a good id validates, makes a ref, formats, parses back and round-trips', () => {
  for (const kind of REF_KINDS) {
    const id = GOOD[kind];
    assert.equal(validRefId(kind, id), true, kind);
    const ref = makeRef(kind, BOOK, id);
    assert.deepEqual(ref, { kind, bookId: BOOK, id });
    assert.equal(isRef(ref), true, kind);
    const text = formatRef(ref);
    assert.equal(text, `${kind}:${id}`);
    assert.deepEqual(parseRef(text, BOOK), ref, kind);
    assert.equal(refKey(ref), `${BOOK}/${kind}:${id}`);
    assert.equal(sameRef(ref, parseRef(text, BOOK)), true);
  }
});

test('entry, thread and event also accept a slug; scene, note, task, suggestion do not; canvas is slug only', () => {
  for (const kind of ['entry', 'thread', 'event']) {
    assert.equal(validRefId(kind, 'maren-hollis'), true, kind);
    assert.deepEqual(parseRef(`${kind}:maren-hollis`, BOOK), { kind, bookId: BOOK, id: 'maren-hollis' });
  }
  for (const kind of ['scene', 'note', 'task', 'suggestion']) assert.equal(validRefId(kind, 'maren-hollis'), false, kind);
  assert.equal(validRefId('canvas', `scene_${ULID}`), false);
  assert.equal(validRefId('canvas', 'a'.repeat(60)), true);
  assert.equal(validRefId('canvas', 'a'.repeat(61)), false);
  assert.equal(validRefId('canvas', 'Bad_Slug'), false);
  assert.equal(validRefId('canvas', 'double--hyphen'), false);
});

test('an id of the wrong kind is refused: the prefix has to match the kind', () => {
  assert.equal(validRefId('scene', `entry_${ULID}`), false);
  assert.equal(validRefId('entry', `scene_${ULID}`), false);
  assert.equal(validRefId('thread', `event_${ULID}`), false);
  assert.equal(parseRef(`scene:entry_${ULID}`, BOOK), null);
  assert.equal(parseRef(`note:scene_${ULID}`, BOOK), null);
  assert.equal(validRefId('scene', `scene_${ULID.slice(0, -1)}`), false, 'ULID too short');
  assert.equal(validRefId('scene', `scene_${ULID.slice(0, -1)}u`), false, 'lowercase is not a ULID');
});

test('note_ ids need an explicit kind: the same id is a valid note, task and suggestion, and the prefix infers nothing', () => {
  const id = `note_${ULID}`;
  for (const kind of ['note', 'task', 'suggestion']) assert.deepEqual(parseRef(`${kind}:${id}`, BOOK), { kind, bookId: BOOK, id });
  assert.equal(parseRef(id, BOOK), null, 'a bare id has no kind');
  assert.equal(parseRef(`:${id}`, BOOK), null, 'an empty kind');
  assert.equal(parseRef(`ref:${id}`, BOOK), null);
  assert.equal(sameRef(makeRef('note', BOOK, id), makeRef('task', BOOK, id)), false, 'different kinds are different refs');
  assert.notEqual(refKey(makeRef('note', BOOK, id)), refKey(makeRef('suggestion', BOOK, id)));
  assert.throws(() => makeRef('', BOOK, id), TypeError);
  assert.throws(() => makeRef(undefined, BOOK, id), TypeError);
});

test('parseRef rejects bad input and never throws', () => {
  const bad = [
    undefined, null, 0, 42, {}, [], true, '', ':', 'scene', 'scene:', `scene:${GOOD.scene}x`, `chapter:chap_${ULID}`, `receipt:rcpt_${ULID}`, `Scene:${GOOD.scene}`,
    `__proto__:${GOOD.scene}`, 'constructor:x', 'toString:x', 'entry:__proto__', 'canvas:__proto__', 'canvas:%5F%5Fproto%5F%5F', 'thread:toString',
    'entry:%E0%A4%A', 'entry:%', 'canvas:../etc', 'canvas:a/b', 'canvas:a%2Fb', 'canvas:%2e%2e', 'canvas:a b', 'canvas:a\u0000b', 'canvas:%00', 'entry:<script>',
    `scene:${GOOD.scene}\n`, ` scene:${GOOD.scene}`, `scene:${'x'.repeat(300)}`, 'scene:C:\\Windows', 'canvas:/abs/path',
  ];
  for (const text of bad) assert.equal(parseRef(text, BOOK), null, JSON.stringify(text));
  assert.equal(parseRef(GOOD.scene, BOOK), null);
  for (const book of [undefined, null, '', 7, {}]) assert.equal(parseRef(`scene:${GOOD.scene}`, book), null, `book ${JSON.stringify(book)}`);
});

test('parseRef decodes a URL-encoded id, and formatRef encodes it (round trip through the URL form)', () => {
  assert.deepEqual(parseRef(`entry:${encodeURIComponent('maren-hollis')}`, BOOK), { kind: 'entry', bookId: BOOK, id: 'maren-hollis' });
  assert.deepEqual(parseRef(`scene:scene%5F${ULID}`, BOOK), { kind: 'scene', bookId: BOOK, id: GOOD.scene });
  for (const kind of REF_KINDS) {
    const text = formatRef({ kind, id: GOOD[kind] });
    assert.equal(text, encodeURI(text).replace(/%25/g, '%'), 'URL safe');
    assert.equal(formatRef(parseRef(text, BOOK)), text);
  }
});

test('makeRef: section and anchor are carried and validated; junk throws', () => {
  const r = makeRef('scene', BOOK, GOOD.scene, { section: 'ending', anchor: { anchorId: 'a1', from: 3, to: 9 } });
  assert.deepEqual(r, { kind: 'scene', bookId: BOOK, id: GOOD.scene, section: 'ending', anchor: { anchorId: 'a1', from: 3, to: 9 } });
  assert.equal(isRef(r), true);
  assert.equal(formatRef(r), `scene:${GOOD.scene}`, 'the text form is kind and id only');
  assert.equal(sameRef(r, makeRef('scene', BOOK, GOOD.scene)), true, 'section and anchor do not make a different object');
  const input = { anchorId: 'a1', from: 1 };
  assert.notEqual(makeRef('scene', BOOK, GOOD.scene, { anchor: input }).anchor, input, 'the anchor is copied');
  for (const extra of [{ section: 5 }, { anchor: 'x' }, { anchor: { line: 4 } }, { anchor: { from: -1 } }, { anchor: { from: 1.5 } }, { anchor: { anchorId: '' } }, { anchor: [] }]) {
    assert.throws(() => makeRef('scene', BOOK, GOOD.scene, extra), TypeError, JSON.stringify(extra));
  }
  assert.throws(() => makeRef('scene', '', GOOD.scene), TypeError);
  assert.throws(() => makeRef('scene', BOOK, 'nope'), TypeError);
  assert.throws(() => makeRef('chapter', BOOK, 'chap_01S5000000000000000000000G'), TypeError);
});

test('isRef, formatRef and sameRef on bad input', () => {
  for (const v of [null, undefined, 1, 'scene:x', [], {}, { kind: 'scene', id: GOOD.scene }, { kind: 'scene', bookId: BOOK, id: 'x' }, { kind: '__proto__', bookId: BOOK, id: 'x' }, { kind: 'scene', bookId: BOOK, id: GOOD.scene, anchor: { line: 1 } }]) {
    assert.equal(isRef(v), false, JSON.stringify(v));
  }
  assert.throws(() => formatRef({ kind: 'scene', id: 'x' }), TypeError);
  assert.throws(() => formatRef(null), TypeError);
  assert.equal(sameRef(null, null), false);
  assert.equal(sameRef({}, {}), false);
  assert.equal(sameRef(makeRef('scene', BOOK, GOOD.scene), makeRef('scene', `${BOOK}x`, GOOD.scene)), false, 'another book is another ref');
  assert.equal(validRefId('nope', 'x'), false);
  assert.equal(validRefId('scene', 5), false);
  assert.equal(validRefId('__proto__', 'x'), false);
});
