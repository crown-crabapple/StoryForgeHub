// V3 Phase 9: canon level, canonical facts and character states on the World entry page: the pure helpers, the two cards, the chip, the arc stepper and the Rule type's summary.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of [
    '/src/world/entry/canon-model.js',
    '/src/world/entry/CanonCard.jsx',
    '/src/world/entry/TimelineCard.jsx',
    '/src/world/entry/CanonChip.jsx',
    '/src/world/entry/EntryHeader.jsx',
    '/src/world/entry/NarrativeInspector.jsx',
    '/src/codex/CodexCard.jsx',
  ]) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const BOOK = 'book_1';
const OUTLINE = {
  acts: [
    {
      act: 1,
      chapters: [
        { chapter: 1, id: 'ch_1', label: 'Chapter 1', title: 'Arrival', scenes: [{ id: 's1', title: 'Landing' }] },
        { chapter: 2, label: 'Chapter 2', title: 'No file', scenes: [{ id: 's2', title: 'Quiet' }] },
        { chapter: 6, id: 'ch_6', label: 'Chapter 6', title: 'Storm', scenes: [{ id: 's6', title: 'The Storm' }] },
        { chapter: 12, id: 'ch_12', label: 'Chapter 12', title: 'Calm', scenes: [] },
      ],
    },
  ],
};
const text = (html) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

describe('canon helpers', () => {
  test('outline chapters keep only chapters with an id; scenes carry their chapter', () => {
    assert.deepEqual(m.outlineChapters(OUTLINE).map((c) => c.id), ['ch_1', 'ch_6', 'ch_12']);
    assert.deepEqual(m.outlineScenes(OUTLINE).map((s) => [s.id, s.chapter]), [['s1', 1], ['s2', 2], ['s6', 6]]);
    assert.deepEqual(m.outlineChapters(null), []);
  });

  test('range labels', () => {
    const cs = m.outlineChapters(OUTLINE);
    assert.equal(m.rangeLabel({ from: 'ch_6', to: 'ch_12' }, cs), 'Ch 6–12');
    assert.equal(m.rangeLabel({ from: 'ch_6', to: 'ch_6' }, cs), 'Ch 6');
    assert.equal(m.rangeLabel({ from: 'ch_6' }, cs), 'From Ch 6');
    assert.equal(m.rangeLabel({ to: 'ch_12' }, cs), 'Until Ch 12');
    assert.equal(m.rangeLabel({ from: 'gone' }, cs), '');
  });

  test('states are ordered by chapter, unplaced ones first, ties keep the file order', () => {
    const cs = m.outlineChapters(OUTLINE);
    const states = [{ name: 'late', from: 'ch_12' }, { name: 'mid', from: 'ch_6' }, { name: 'none' }, { name: 'mid2', from: 'ch_6' }, { name: 'early', to: 'ch_1' }];
    assert.deepEqual(m.orderStates(states, cs).map((s) => s.name), ['none', 'early', 'mid', 'mid2', 'late']);
  });

  test('the arc stepper marks the state the chapter falls in', () => {
    const cs = m.outlineChapters(OUTLINE);
    const states = [{ name: 'Hopeful', from: 'ch_1', to: 'ch_6' }, { name: 'Broken', from: 'ch_12' }];
    assert.deepEqual(m.arcSteps(states, cs, 'ch_6').map((s) => s.current), [true, false]);
    assert.deepEqual(m.arcSteps(states, cs, 'ch_12').map((s) => s.current), [false, true]);
    assert.deepEqual(m.arcSteps(states, cs, null).map((s) => s.current), [false, false]);
  });

  test('the chapter of a selection: a chapter, or the chapter of a scene', () => {
    assert.equal(m.chapterIdOfSelection({ kind: 'scene', id: 's6' }, OUTLINE), 'ch_6');
    assert.equal(m.chapterIdOfSelection({ kind: 'chapter', id: 'ch_1' }, OUTLINE), 'ch_1');
    assert.equal(m.chapterIdOfSelection({ kind: 'entry', id: 'e1' }, OUTLINE), null);
    assert.equal(m.chapterIdOfSelection(null, OUTLINE), null);
  });

  test('facts and states are checked and trimmed; the limits and the order of chapters are enforced', () => {
    assert.deepEqual(m.checkFact({ text: '  Maren  fears\nwater ', scene: 's1' }), { fact: { text: 'Maren fears water', scene: 's1' } });
    assert.deepEqual(m.checkFact({ text: 'x', scene: '' }), { fact: { text: 'x' } });
    assert.ok(m.checkFact({ text: '   ' }).error);
    assert.ok(m.checkFact({ text: 'x'.repeat(501) }).error);
    const cs = m.outlineChapters(OUTLINE);
    assert.deepEqual(m.checkState({ name: 'Grieving', from: 'ch_1', to: '', note: ' ' }, cs), { state: { name: 'Grieving', from: 'ch_1' } });
    assert.ok(m.checkState({ name: '' }, cs).error);
    assert.ok(m.checkState({ name: 'a'.repeat(81) }, cs).error);
    assert.ok(m.checkState({ name: 'a', note: 'n'.repeat(501) }, cs).error);
    assert.ok(m.checkState({ name: 'a', from: 'ch_12', to: 'ch_6' }, cs).error);
  });

  test('list edits do not change the original and respect the limit', () => {
    const list = [1, 2, 3];
    assert.deepEqual(m.addItem(list, 4, 10), [1, 2, 3, 4]);
    assert.equal(m.addItem(list, 4, 3), null);
    assert.deepEqual(m.replaceItem(list, 1, 9), [1, 9, 3]);
    assert.deepEqual(m.removeItem(list, 0), [2, 3]);
    assert.deepEqual(list, [1, 2, 3]);
    assert.deepEqual(m.addItem(undefined, 1, 5), [1]);
  });

  test('canon labels and the Statement of a rule', () => {
    assert.equal(m.canonLabel('tentative'), 'Tentative');
    assert.equal(m.canonLabel(null), '');
    assert.equal(m.statementOf({ fields: { Statement: 'Magic  costs\nmemory.', Scope: 'Whole world' } }), 'Magic costs memory.');
    assert.equal(m.statementOf({ fields: {} }), '');
  });
});

const entry = {
  id: 'e1',
  slug: 'maren',
  name: 'Maren Hollis',
  type: 'character',
  status: 'canon',
  canon_level: 'primary',
  fields: {},
  facts: [{ text: 'Maren fears deep water', scene: 's1' }, { text: 'She keeps a brass key' }],
  states: [{ name: 'Defiant', from: 'ch_6', to: 'ch_12', note: 'After the storm' }, { name: 'Hopeful', from: 'ch_1' }],
};

describe('cards', () => {
  const cs = () => m.outlineChapters(OUTLINE);

  test('the canon card shows the level, each fact with a check, the source scene link and the actions', () => {
    const html = renderToStaticMarkup(h(m.CanonCard, { bookId: BOOK, entry, scenes: m.outlineScenes(OUTLINE), onSave: async () => null }));
    assert.match(html, /Canon &amp; world integration/);
    assert.match(html, /<option value="primary" selected="">Primary<\/option>/);
    assert.match(html, /Not set/);
    assert.equal([...html.matchAll(/class="canon-check"/g)].length, 2);
    assert.match(html, /href="\/books\/book_1\?scene=s1"[^>]*>Landing</);
    assert.match(html, /\+ Add fact/);
    assert.match(html, /aria-label="Edit fact: Maren fears deep water"/);
    assert.match(html, /aria-label="Remove fact: She keeps a brass key"/);
  });

  test('without a save handler the canon card only reads', () => {
    const html = renderToStaticMarkup(h(m.CanonCard, { bookId: BOOK, entry, scenes: [] }));
    assert.doesNotMatch(html, /\+ Add fact/);
    assert.doesNotMatch(html, />Edit</);
    assert.match(html, /<select[^>]*disabled/);
  });

  test('an entry with no facts says so', () => {
    const html = renderToStaticMarkup(h(m.CanonCard, { bookId: BOOK, entry: { id: 'x', name: 'X' }, onSave: async () => null }));
    assert.match(html, /No canonical facts yet/);
    assert.match(html, /<option value="" selected="">Not set<\/option>/);
  });

  test('the timeline card lists the states in chapter order with their range and note', () => {
    const html = renderToStaticMarkup(h(m.TimelineCard, { entry, chapters: cs(), onSave: async () => null }));
    const t = text(html);
    assert.match(t, /Timeline &amp; states/);
    assert.ok(t.indexOf('Hopeful') < t.indexOf('Defiant'));
    assert.match(t, /Defiant Ch 6–12 After the storm/);
    assert.match(t, /From Ch 1/);
    assert.match(t, /\+ Add state/);
  });

  test('the chip shows the canon level, and nothing when there is none', () => {
    assert.match(renderToStaticMarkup(h(m.CanonChip, { level: 'tentative' })), /Canon: Tentative/);
    assert.equal(renderToStaticMarkup(h(m.CanonChip, { level: null })), '');
  });

  test('the header and the narrative inspector carry the chip; the header has the arc stepper with the current step marked', () => {
    const header = renderToStaticMarkup(h(m.EntryHeader, { bookId: BOOK, entry, stateChapters: cs(), currentChapterId: 'ch_6' }));
    assert.match(header, /Canon: Primary/);
    assert.match(header, /aria-label="Arc"/);
    assert.match(header, /aria-current="step"[^>]*><span class="arc-step-name">Defiant/);
    const mini = renderToStaticMarkup(h(m.NarrativeInspectorView, { bookId: BOOK, entry }));
    assert.match(mini, /Canon: Primary/);
    const bare = renderToStaticMarkup(h(m.EntryHeader, { bookId: BOOK, entry: { ...entry, canon_level: null, states: [] } }));
    assert.doesNotMatch(bare, /Canon:|aria-label="Arc"/);
  });

  test('a rule card shows its Statement as the one-line summary', () => {
    const rule = { id: 'r1', name: 'No magic at sea', type: 'rule', status: 'canon', fields: { Statement: 'Magic fails over open water.', Scope: 'Whole world' }, sections: [{ text: 'Long text. More.' }] };
    const html = renderToStaticMarkup(h(m.CodexCard, { entry: rule, types: [{ type: 'rule', name: 'Rule', plural: 'Rules' }] }));
    assert.match(html, /codex-card-blurb">Magic fails over open water\.</);
    const plain = renderToStaticMarkup(h(m.CodexCard, { entry: { ...rule, fields: {} } }));
    assert.match(plain, /codex-card-blurb">Long text\.</);
  });
});
