// V3 Phase 5, section 6: POST /api/books/:b/suggestions/batch { ids, decision } decides each suggestion on its own, in order.
// Contract: docs/contracts/V3-P5-ai-collaboration.md section 6. The suggestion files come from suggest-helpers.mjs (written from the format, not by the product).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { closeAll, freshBook, send } from './move-helpers.mjs';
import { boot, closeAll as closeShared } from './shared-helpers.mjs';
import { ARRIVAL_PATH, NEW, SUG, fmOf, readText, replaceLines, suggestionText } from './suggest-helpers.mjs';

after(async () => {
  await closeAll();
  await closeShared();
});

const ID = (n) => `note_01S50000000000000000000B0${n}`;
const FILE = (n) => `suggestions/2026/20261102-14032${n}-batch-${n}.md`;
const batch = (port, body) => send(port, 'POST', `${SUG.list()}/batch`, { body });

/** Three suggestions on Arrival: 1 (line 15) and 2 (line 17) apply; 3 (line 19) is stale because that line changes before the test starts. */
async function prep(root) {
  const file = path.join(root, ...ARRIVAL_PATH.split('/'));
  const pristine = await fs.readFile(file, 'utf8');
  const edits = [[1, 15], [2, 17], [3, 19]];
  for (const [n, line] of edits) {
    const sugFile = path.join(root, ...FILE(n).split('/'));
    await fs.mkdir(path.dirname(sugFile), { recursive: true });
    await fs.writeFile(sugFile, suggestionText(pristine, { [line]: NEW[line] }, { id: ID(n) }));
  }
  await fs.writeFile(file, replaceLines(pristine, { 19: 'Somebody else rewrote this line first.' }));
}

test('a mixed batch answers per id in order: ok, stale, missing; the ok one is applied, the others change nothing', async () => {
  const { root, port } = await freshBook('valid/salt-orchard', prep);
  const before = await readText(root, ARRIVAL_PATH);
  const r = await batch(port, { ids: [ID(1), ID(3), 'note_missing'], decision: 'accept' });
  assert.equal(r.status, 200, r.text);
  const [ok, stale, gone] = r.json.results;
  assert.deepEqual([ok.id, ok.ok, typeof ok.opId, typeof ok.status], [ID(1), true, 'string', 'string']);
  assert.deepEqual([stale.id, stale.ok, stale.code, typeof stale.message], [ID(3), false, 'SUGGESTION_STALE', 'string']);
  assert.deepEqual([gone.id, gone.ok, gone.code], ['note_missing', false, 'NOT_FOUND']);
  assert.equal(await readText(root, ARRIVAL_PATH), replaceLines(before, { 15: NEW[15] }));
  assert.equal(fmOf(await readText(root, FILE(3))).hunks[0].status, 'pending', 'the stale one stays pending');
});

test('every accept has its own opId; undoing one leaves the other applied', async () => {
  const { root, port } = await freshBook('valid/salt-orchard', prep);
  const before = await readText(root, ARRIVAL_PATH);
  const r = await batch(port, { ids: [ID(1), ID(2)], decision: 'accept' });
  assert.equal(r.status, 200, r.text);
  const [a, b] = r.json.results;
  assert.ok(a.ok && b.ok);
  assert.ok(a.opId && b.opId && a.opId !== b.opId, 'two different ops');
  assert.equal(await readText(root, ARRIVAL_PATH), replaceLines(before, { 15: NEW[15], 17: NEW[17] }));
  const u = await send(port, 'POST', SUG.restore(b.opId), { body: {} });
  assert.equal(u.status, 200, u.text);
  assert.equal(await readText(root, ARRIVAL_PATH), replaceLines(before, { 15: NEW[15] }), 'only the second was undone');
});

test('decline decides without touching the scene; an already decided one is reported, not fatal', async () => {
  const { root, port } = await freshBook('valid/salt-orchard', prep);
  const before = await readText(root, ARRIVAL_PATH);
  const first = await batch(port, { ids: [ID(1), ID(2)], decision: 'decline' });
  assert.equal(first.status, 200, first.text);
  assert.ok(first.json.results.every((x) => x.ok));
  assert.equal(await readText(root, ARRIVAL_PATH), before);
  const again = await batch(port, { ids: [ID(1), ID(2)], decision: 'decline' });
  assert.equal(again.status, 200, again.text);
  assert.deepEqual(again.json.results.map((x) => [x.ok, x.code]), [[false, 'ALREADY_DECIDED'], [false, 'ALREADY_DECIDED']]);
});

test('validation: ids 1 to 50 unique strings, decision accept or decline, otherwise 400 and nothing changes', async () => {
  const { root, port } = await freshBook('valid/salt-orchard', prep);
  const before = await readText(root, ARRIVAL_PATH);
  const many = Array.from({ length: 51 }, (_, i) => `note_${i}`);
  const bad = [
    {}, { ids: [ID(1)] }, { decision: 'accept' }, { ids: [], decision: 'accept' }, { ids: ID(1), decision: 'accept' }, { ids: [ID(1), ID(1)], decision: 'accept' },
    { ids: [ID(1), 7], decision: 'accept' }, { ids: [''], decision: 'accept' }, { ids: many, decision: 'accept' }, { ids: [ID(1)], decision: 'maybe' },
  ];
  for (const body of bad) {
    const r = await batch(port, body);
    assert.equal(r.status, 400, JSON.stringify(body));
  }
  const fifty = await batch(port, { ids: many.slice(0, 50), decision: 'decline' });
  assert.equal(fifty.status, 200, 'exactly 50 is allowed');
  assert.equal(fifty.json.results.length, 50);
  assert.equal(await readText(root, ARRIVAL_PATH), before);
});

test('shared mode: a reviewer is refused (403) and nothing changes; an editor is allowed', async () => {
  const t = await boot();
  const url = `${SUG.list()}/batch`;
  const rev = await t.call('POST', url, { cookie: t.c.reviewer, body: { ids: ['note_x'], decision: 'accept' } });
  assert.equal(rev.status, 403, rev.text);
  const view = await t.call('POST', url, { cookie: t.c.viewer, body: { ids: ['note_x'], decision: 'accept' } });
  assert.equal(view.status, 403, view.text);
  const ed = await t.call('POST', url, { cookie: t.c.editor, body: { ids: ['note_x'], decision: 'accept' } });
  assert.equal(ed.status, 200, ed.text);
  assert.equal(ed.json.results[0].code, 'NOT_FOUND');
});
