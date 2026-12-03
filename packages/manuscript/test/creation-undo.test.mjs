// ADR 0017: the creation of a Codex entry, thread, canvas, timeline event or workspace doc is undoable (undo moves the new file to the trash).
import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import { createCanvas, createEntry, createEvent, createThread, opUndoable, restoreOp, saveWorkspaceDoc } from '../src/index.mjs';
import { NO_DIFF, SALT, cleanup, copyFixture, diffSnap, snapshot } from './helpers.mjs';

after(cleanup);

const CASES = [
  ['createEntry', (dir) => createEntry(dir, { type: 'character', name: 'Ada Quill' })],
  ['createThread', (dir) => createThread(dir, { title: 'The Missing Ferry' })],
  ['createCanvas', (dir) => createCanvas(dir, { title: 'Harbour Map' })],
  ['createEvent', (dir) => createEvent(dir, { title: 'The Great Gale', order: 5 })],
  ['saveWorkspaceDoc', (dir) => saveWorkspaceDoc(dir, { path: 'workspace/style', body: '# Style\n\nShort.\n' })],
];

describe('creation undo (ADR 0017)', () => {
  for (const [op, make] of CASES) {
    it(`${op}: undo removes the new file again`, async () => {
      const dir = copyFixture(SALT);
      const before = snapshot(dir);
      const r = await make(dir);
      assert.equal(r.ok, true, JSON.stringify(r));
      const u = await restoreOp(dir, r.opId);
      assert.equal(u.ok, true, JSON.stringify(u));
      assert.deepEqual(diffSnap(before, snapshot(dir)), NO_DIFF);
    });
  }

  it('opUndoable accepts a record that created a file for these ops and still refuses an unlisted op', () => {
    const rec = (op) => ({ op, changes: [{ from: null, to: 'x.md', after_sha256: 'a' }] });
    for (const [op] of CASES) assert.equal(opUndoable(rec(op)), true, op);
    assert.equal(opUndoable(rec('createChapter')), false);
  });
});
