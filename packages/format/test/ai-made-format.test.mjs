// ADR 0017: the optional `ai_made` mark. stamp / strip / hash / ownership are pure; validation runs on a temp copy of valid/salt-orchard.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate, parseCanvas, serializeCanvas, emptyCanvas, stampAiMade, stripAiMade, aiMadeHash, readAiMade, isAiOwned, AI_MADE_WARNING } from '../src/index.mjs';
import { VALID } from './helpers.mjs';

const MARK = { run: 'run_01', at: '2026-12-01T09:30:00Z' };
const FM = '---\nid: entry_01JABCDEFGHJKMNPQRSTVWXYZ0\nslug: pell\ntype: character\nname: Pell\nstatus: seed\n---\nPell keeps the ferry.\n';
const EMPTY_FM = '---\n---\nbody\n';
const NO_FM = 'Just prose, no front matter.\n';
const CANVAS = serializeCanvas({ ...emptyCanvas('Board'), nodes: [{ id: 'a', type: 'text', text: 'x', x: 0, y: 0, width: 10, height: 10 }] });
const BARE_CANVAS = serializeCanvas({ nodes: [], edges: [] });

test('code is W323', () => assert.equal(AI_MADE_WARNING, 'W323'));

test('stamp makes a Markdown file AI-owned; any edit ends it', () => {
  const s = stampAiMade(FM, MARK);
  assert.equal(isAiOwned(s), true);
  assert.deepEqual(readAiMade(s), { ...MARK, sha256: aiMadeHash(FM) });
  assert.equal(isAiOwned(FM), false, 'no mark, not AI-owned');
  assert.equal(isAiOwned(s.replace('ferry', 'ferrx')), false, 'a body byte');
  assert.equal(isAiOwned(s.replace('name: Pell', 'name: Pelm')), false, 'another front-matter field');
  assert.equal(isAiOwned(s.replace('run: "run_01"', 'run: "run_02"')), true, 'the mark itself is not part of the hash');
  assert.match(s, /name: Pell\nstatus: seed\nai_made:\n {2}run: "run_01"\n {2}at: "2026-12-01T09:30:00Z"\n {2}sha256: [0-9a-f]{64}\n---\n/, 'last front-matter key');
});

test('stripAiMade(stampAiMade(x)) === x, with and without front matter fields', () => {
  for (const x of [FM, NO_FM, FM.replaceAll('\n', '\r\n'), '﻿' + FM]) {
    const s = stampAiMade(x, MARK);
    assert.equal(stripAiMade(s), x);
    assert.equal(isAiOwned(s), true);
  }
  assert.equal(stripAiMade(FM), FM, 'nothing to strip leaves every byte');
  // a front matter holding only `---` twice still round-trips as owned (its strip drops the empty pair)
  assert.equal(isAiOwned(stampAiMade(EMPTY_FM, MARK)), true);
});

test('stamping again replaces the mark', () => {
  const s = stampAiMade(FM, MARK);
  const again = stampAiMade(s, { run: 'run_02', at: '2026-12-02T00:00:00Z' });
  assert.equal(again.match(/^ai_made:/gm).length, 1);
  assert.equal(readAiMade(again).run, 'run_02');
  assert.equal(stripAiMade(again), FM);
  assert.equal(isAiOwned(again), true);
});

test('canvas: stamp, strip, ownership', () => {
  for (const x of [CANVAS, BARE_CANVAS]) {
    for (const kind of ['canvas', undefined]) {
      const s = stampAiMade(x, MARK, kind);
      assert.equal(JSON.parse(s).storyforge.ai_made.run, 'run_01');
      assert.equal(s.endsWith('\n'), true);
      assert.equal(isAiOwned(s, kind), true);
      assert.equal(stripAiMade(s, kind), x, 'written the way serializeCanvas writes');
      const edited = JSON.parse(s);
      edited.nodes.push({ id: "z", type: "text", text: "", x: 0, y: 0, width: 1, height: 1 });
      assert.equal(isAiOwned(`${JSON.stringify(edited, null, 2)}\n`, kind), false);
    }
  }
  assert.equal(JSON.parse(stripAiMade(stampAiMade(BARE_CANVAS, MARK))).storyforge, undefined, 'an empty storyforge key goes');
  assert.equal(JSON.parse(stripAiMade(stampAiMade(CANVAS, MARK))).storyforge.title, 'Board');
  const r = parseCanvas(stampAiMade(CANVAS, MARK));
  assert.equal(r.ok, true);
  assert.equal(r.warnings, undefined, 'a valid mark is clean');
  assert.equal(serializeCanvas(r.canvas), stampAiMade(CANVAS, MARK), 'the parser keeps the key on a round trip');
  assert.equal(readAiMade('{ not json', 'canvas'), null);
});

test('canvas: a malformed mark is the warning, not a refusal, and survives a round trip', () => {
  const doc = { nodes: [], edges: [], storyforge: { title: 'B', ai_made: { run: '', at: 'yesterday', sha256: 'nope' } } };
  const r = parseCanvas(doc);
  assert.equal(r.ok, true);
  assert.deepEqual(r.warnings.map((w) => [w.code, w.location]), [[AI_MADE_WARNING, 'storyforge.ai_made']]);
  assert.deepEqual(r.canvas.storyforge.ai_made, doc.storyforge.ai_made);
  assert.equal(parseCanvas({ nodes: [], edges: [], storyforge: { ai_made: 'x' } }).warnings.length, 1);
  assert.equal(isAiOwned(JSON.stringify(doc), 'canvas'), false);
});

// ---- validation ----
const keys = (r) => r.diagnostics.map((d) => `${d.code} | ${d.file} | ${d.location}`).sort();
const SCENE = 'manuscript/act-01-low-water/ch-001-the-drowned-rows/0010-arrival.md';
/** The diagnostics added by editing the scene's text with `edit`. */
async function added(edit) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fmt-aimade-'));
  const root = path.join(base, 'salt-orchard');
  fs.cpSync(path.join(VALID, 'salt-orchard'), root, { recursive: true });
  const before = keys(await validate(root));
  const file = path.join(root, ...SCENE.split('/'));
  fs.writeFileSync(file, edit(fs.readFileSync(file, 'utf8')));
  const r = await validate(root);
  return { keys: keys(r).filter((k) => !before.includes(k)), r };
}
const withBlock = (block) => (t) => t.replace(/\n---\n/, `\n${block}\n---\n`);

test('a valid mark on a scene adds no diagnostics; a stamped one neither', async () => {
  assert.deepEqual((await added((t) => stampAiMade(t, MARK))).keys, []);
  assert.deepEqual((await added(withBlock('ai_made:\n  run: r1\n  at: 2026-12-01T09:30:00.000+01:00\n  sha256: ' + 'a'.repeat(64)))).keys, []);
});

test('a malformed mark is W323 at ai_made and never an error', async () => {
  const bad = [
    'ai_made: yes', 'ai_made: [1, 2]', 'ai_made:\n  run: ""\n  at: 2026-12-01T09:30:00Z\n  sha256: ' + 'a'.repeat(64),
    'ai_made:\n  run: r1\n  at: tomorrow\n  sha256: ' + 'a'.repeat(64), 'ai_made:\n  run: r1\n  at: 2026-12-01T09:30:00Z\n  sha256: ' + 'A'.repeat(64),
    'ai_made:\n  run: r1\n  at: 2026-12-01T09:30:00Z',
  ];
  for (const block of bad) {
    const { keys: k, r } = await added(withBlock(block));
    assert.deepEqual(k, [`${AI_MADE_WARNING} | ${SCENE} | ai_made`], block);
    assert.equal(r.diagnostics.find((d) => d.code === AI_MADE_WARNING).severity, 'warning');
  }
});
