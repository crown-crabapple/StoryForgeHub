// ADR 0017: the read paths report `ai_owned` (and `ai_made`) for entries, threads, events and canvases: true only while the file still matches its mark.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { stampAiMade } from '@storyforge/format';
import { createFsRepository } from '../src/index.mjs';
import { copyFixture } from './helpers.mjs';

const BOOK = 'book_01S5000000000000000000000A';
const ENTRY = 'codex/characters/pell.md';
const THREAD = 'planning/threads/brass-key.md';
const EVENT = 'planning/timeline/the-flood.md';
const CANVAS = 'planning/canvases/world-map.canvas';
const MARK = { run: 'run-1', at: '2026-12-01T09:30:00Z' };

const repos = [];
after(async () => {
  for (const r of repos) await r.close();
});

async function setup() {
  const root = await copyFixture('valid/salt-orchard');
  const repo = createFsRepository(root, { watch: false, pollMs: 0 });
  repos.push(repo);
  const stamp = async (rel, kind) => {
    const file = path.join(root, ...rel.split('/'));
    await fs.mkdir(path.dirname(file), { recursive: true });
    const text = await fs.readFile(file, 'utf8').catch(() => `${JSON.stringify({ nodes: [], edges: [] }, null, '\t')}\n`);
    await fs.writeFile(file, stampAiMade(text, MARK, kind));
  };
  return { root, repo, stamp };
}

test('items with a mark that still matches are AI-owned; items without one are not', async () => {
  const { repo, stamp } = await setup();
  await stamp(ENTRY);
  await stamp(THREAD);
  await stamp(EVENT);
  await stamp(CANVAS, 'canvas');
  const entries = (await repo.listCodexEntries(BOOK)).entries;
  assert.equal(entries.find((e) => e.path.endsWith('pell.md')).ai_owned, true);
  assert.equal(entries.find((e) => e.path.endsWith('pell.md')).ai_made.run, 'run-1');
  assert.equal(entries.find((e) => e.path.endsWith('maren-hollis.md')).ai_owned, false);
  assert.equal(entries.find((e) => e.path.endsWith('maren-hollis.md')).ai_made, null);
  const threads = (await repo.listThreads(BOOK)).threads;
  assert.equal(threads[0].ai_owned, true);
  assert.equal((await repo.getThread(BOOK, threads[0].id)).ai_owned, true);
  const events = (await repo.getTimeline(BOOK)).events;
  assert.deepEqual(events.filter((e) => e.ai_owned).map((e) => e.path.split('/').pop()), ['the-flood.md']);
  const canvases = (await repo.listCanvases(BOOK)).canvases;
  assert.equal(canvases[0].ai_owned, true);
  assert.equal(canvases[0].file, CANVAS);
  assert.equal((await repo.getCanvas(BOOK, 'world-map')).ai_owned, true);
});

test('after an edit the item is no longer AI-owned', async () => {
  const { root, repo, stamp } = await setup();
  await stamp(THREAD);
  const file = path.join(root, ...THREAD.split('/'));
  await fs.writeFile(file, `${await fs.readFile(file, 'utf8')}An edit by the author.\n`);
  const [t] = (await repo.listThreads(BOOK)).threads;
  assert.equal(t.ai_owned, false);
  assert.equal(t.ai_made, null);
});

test('planner items (structure, clue, synopsis) and scenes report ownership; `file` is the library path', async () => {
  const { root, repo } = await setup();
  const mark = async (rel) => {
    const file = path.join(root, ...rel.split('/'));
    await fs.writeFile(file, stampAiMade(await fs.readFile(file, 'utf8'), MARK));
  };
  const s = await repo.createStructure(BOOK, { template: 'three-act', name: 'Main structure' });
  const c = await repo.createClue(BOOK, { fact: 'The harbour key opens the sea gate' });
  const y = await repo.createSynopsis(BOOK, { type: 'logline' });
  assert.ok(s.ok && c.ok && y.ok, JSON.stringify([s, c, y]));
  await mark(`planning/structures/${s.slug}.md`);
  await mark(`planning/clues/${c.slug}.md`);
  const [st] = (await repo.listStructures(BOOK)).structures;
  assert.equal(st.ai_owned, true);
  assert.equal(st.file, `planning/structures/${s.slug}.md`);
  assert.equal((await repo.getStructure(BOOK, s.slug)).ai_owned, true);
  assert.equal((await repo.listClues(BOOK)).clues[0].ai_owned, true);
  assert.equal((await repo.getClue(BOOK, c.slug)).ai_made.run, 'run-1');
  const [syn] = (await repo.listSynopses(BOOK)).synopses;
  assert.equal(syn.ai_owned, false, 'an item without a mark is not owned');
  assert.equal(syn.ai_made, null);
  // a stamped scene file is AI-owned in the book tree; the others carry no fields
  const scenePath = (await repo.getBook(BOOK)).acts[0].chapters[0].scenes[0].path;
  await mark(scenePath);
  const flat = (await repo.getBook(BOOK)).acts.flatMap((a) => a.chapters.flatMap((ch) => ch.scenes));
  assert.deepEqual(flat.filter((x) => x.ai_owned).map((x) => x.path), [scenePath]);
});
