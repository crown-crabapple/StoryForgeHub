// changesSince / formatDigest: what the author changed since a time, read from the op journal.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stampAiMade, stripAiMade } from '@storyforge/format';
import { openStore, runAsActor } from '@storyforge/store';
import { changesSince, formatDigest } from '../src/index.mjs';
import { copyFixture } from './helpers.mjs';

const LONG_AGO = '2000-01-01T00:00:00Z';
const THREAD = 'planning/threads/brass-key.md';
const EVENT = 'planning/timeline/the-flood.md';
const ENTRY = 'codex/characters/pell.md';
const NEW_ENTRY = 'codex/characters/new-one.md';

async function setup() {
  const root = await copyFixture('valid/salt-orchard');
  return { root, store: await openStore(root, { recover: false }) };
}

/** Append a line to a file through the store (one journaled `write`). */
async function touch(store, rel, extra) {
  const cur = await store.read(rel);
  const r = await store.write(rel, Buffer.concat([cur.bytes, Buffer.from(`\n${extra}\n`)]), { baseSha256: cur.sha256 });
  assert.equal(r.ok, true, JSON.stringify(r));
}

test('no changes: [] and an empty digest', async () => {
  const { store } = await setup();
  const changes = await changesSince({ store, since: LONG_AGO });
  assert.deepEqual(changes, []);
  assert.equal(formatDigest(changes), '');
});

test('create an entry, edit a thread, archive an event: three lines in order', async () => {
  const { root, store } = await setup();
  const entry = '---\nschema: storyforge.entry/v1\nid: entry_01S5000000000000000000009Z\nslug: new-one\ntype: character\nname: New One\n---\nHello.\n';
  assert.equal((await store.create(NEW_ENTRY, Buffer.from(entry))).ok, true);
  await touch(store, THREAD, 'a note');
  const ev = await store.read(EVENT);
  assert.equal((await store.archive(EVENT, { baseSha256: ev.sha256 })).ok, true);

  const changes = await changesSince({ root, since: LONG_AGO });
  assert.deepEqual(
    changes.map((c) => [c.what, c.kind]),
    [['created', 'entry'], ['edited', 'thread'], ['archived', 'event']],
  );
  assert.equal(changes[0].id, 'entry_01S5000000000000000000009Z');
  assert.equal(changes[0].title, 'New One');
  const digest = formatDigest(changes);
  const rows = digest.split('\n');
  assert.equal(rows[0], 'Author changes since the last run (3):');
  assert.equal(rows[1], '- created entry entry_01S5000000000000000000009Z "New One"');
  assert.equal(rows.length, 4);
});

test('a time after the change leaves it out (since is exclusive)', async () => {
  const { store } = await setup();
  await touch(store, THREAD, 'a note');
  const [only] = await changesSince({ store, since: LONG_AGO });
  assert.deepEqual(await changesSince({ store, since: only.at }), []);
});

test('a plugin-actor write is not listed', async () => {
  const { store } = await setup();
  await runAsActor({ kind: 'plugin', id: 'plug_1', name: 'Helper' }, () => touch(store, THREAD, 'by the plugin'));
  assert.deepEqual(await changesSince({ store, since: LONG_AGO }), []);
});

test('undoing a plugin op is listed as undone', async () => {
  const { store } = await setup();
  let opId;
  await runAsActor({ kind: 'plugin', id: 'plug_1', name: 'Helper' }, async () => {
    const cur = await store.read(THREAD);
    opId = (await store.write(THREAD, Buffer.concat([cur.bytes, Buffer.from('\nx\n')]), { baseSha256: cur.sha256 })).opId;
  });
  const cur = await store.read(THREAD);
  const r = await store.batch('restoreOp', { opId }, async (tx) => {
    await tx.write(THREAD, Buffer.from(cur.bytes.toString('utf8').replace('\nx\n', '')), { baseSha256: cur.sha256 });
  });
  assert.equal(r.ok, true);
  const changes = await changesSince({ store, since: LONG_AGO });
  assert.deepEqual(changes.map((c) => [c.what, c.kind]), [['undone', 'thread']]);
});

test('three edits to one entry: one line', async () => {
  const { store } = await setup();
  for (const n of ['one', 'two', 'three']) await touch(store, ENTRY, n);
  const changes = await changesSince({ store, since: LONG_AGO });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].what, 'edited');
  assert.equal(changes[0].kind, 'entry');
});

test('an author edit of a file that carried ai_made is "took over"', async () => {
  const { store } = await setup();
  await runAsActor({ kind: 'plugin', id: 'plug_1', name: 'Helper' }, async () => {
    const cur = await store.read(ENTRY);
    const text = stampAiMade(cur.bytes.toString('utf8'), { run: 'run-1', at: '2026-12-01T10:00:00Z' });
    assert.equal((await store.write(ENTRY, Buffer.from(text), { baseSha256: cur.sha256 })).ok, true);
  });
  const cur = await store.read(ENTRY);
  const text = `${stripAiMade(cur.bytes.toString('utf8'))}\nAuthor rewrote this.\n`;
  assert.equal((await store.write(ENTRY, Buffer.from(text), { baseSha256: cur.sha256 })).ok, true);
  const changes = await changesSince({ store, since: LONG_AGO });
  assert.deepEqual(changes.map((c) => [c.what, c.kind]), [['took over', 'entry']]);
});

test('a decided suggestion is accepted or declined', async () => {
  const { store } = await setup();
  const mk = async (name, decision) => {
    const rel = `suggestions/${name}.md`;
    assert.equal((await store.create(rel, Buffer.from(`---\nid: sug_${name}\ntitle: ${name}\n---\n`))).ok, true);
    const cur = await store.read(rel);
    const r = await store.batch('decideSuggestion', { suggestionId: `sug_${name}`, decision, path: rel }, async (tx) => {
      await tx.write(rel, Buffer.concat([cur.bytes, Buffer.from('decided\n')]), { baseSha256: cur.sha256 });
    });
    assert.equal(r.ok, true);
  };
  await mk('aaa', 'accept');
  await mk('bbb', 'decline');
  const changes = await changesSince({ store, since: LONG_AGO });
  assert.deepEqual(
    changes.map((c) => [c.what, c.id]),
    [['accepted', 'sug_aaa'], ['declined', 'sug_bbb']],
  );
});

test('external edits are added as edited lines', async () => {
  const { store } = await setup();
  const at = new Date().toISOString();
  const changes = await changesSince({ store, since: LONG_AGO, external: [{ path: ENTRY, at }, { path: THREAD, at: LONG_AGO }] });
  assert.deepEqual(changes.map((c) => [c.what, c.kind, c.at]), [['edited', 'entry', at]]);
});

test('100 changes: 60 lines plus the "and 40 more" line', async () => {
  const { store } = await setup();
  const at = '2030-01-01T00:00:00.000Z';
  const external = Array.from({ length: 100 }, (_, i) => ({ path: `codex/characters/c-${i}.md`, at }));
  const changes = await changesSince({ store, since: LONG_AGO, external });
  assert.equal(changes.length, 100);
  const rows = formatDigest(changes).split('\n');
  assert.equal(rows[0], 'Author changes since the last run (100):');
  assert.equal(rows.length, 1 + 60 + 1);
  assert.equal(rows.at(-1), '- and 40 more; call codex_get_changes for the full list');
});
