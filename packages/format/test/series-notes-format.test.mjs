// Series notes (<series>/notes/<slug>.md): the reader and the one writer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isSeriesNoteSlug, parseSeriesNote, serializeSeriesNote } from '../src/index.mjs';

const NOTE = { id: 'note_01S5000000000000000000000M', slug: 'long-plan', title: 'The "long" plan', category: 'Plan', created: '2026-12-01T10:00:00Z', updated: '2026-12-02T10:00:00Z', body: 'Book three ends at sea.\n\n- one\n- two' };

test('a note written is read back the same', () => {
  const text = serializeSeriesNote(NOTE);
  assert.match(text, /^schema: storyforge\.series-note\/v1$/m);
  assert.deepEqual(parseSeriesNote(text, 'long-plan'), { ok: true, note: NOTE });
  const bare = serializeSeriesNote({ ...NOTE, category: null, body: '' });
  assert.doesNotMatch(bare, /category/);
  assert.equal(parseSeriesNote(bare, 'long-plan').note.body, '');
});

test('bad files are problems, not exceptions', () => {
  const text = serializeSeriesNote(NOTE);
  assert.match(parseSeriesNote(text, 'other').message, /must equal the file name/);
  assert.match(parseSeriesNote(text.replace('series-note/v1', 'x/v1'), 'long-plan').message, /schema/);
  assert.match(parseSeriesNote(text.replace(/^title: .*$/m, 'title: ""'), 'long-plan').message, /title/);
  assert.match(parseSeriesNote(text.replace(/^updated: .*$/m, 'updated: soon'), 'long-plan').message, /updated/);
  assert.match(parseSeriesNote('no front matter', 'long-plan').message, /front matter/);
  assert.throws(() => serializeSeriesNote({ ...NOTE, title: 'two\nlines' }));
  assert.equal(isSeriesNoteSlug('book'), false);
  assert.equal(isSeriesNoteSlug('Long'), false);
});
