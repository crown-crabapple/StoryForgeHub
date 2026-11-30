// V3 World mode: the entry page helpers (facts strip, relations of one entry, appears-in grouping, explorer groups, outlinks) and the studio markup:
// explorer lists the types and opens the active one, the entry header, the relationships card, and the narrative inspector omits sections without data.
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
  for (const p of ['/src/world/entry/entry-model.js', '/src/world/entry/WorldExplorer.jsx', '/src/world/entry/EntryHeader.jsx', '/src/world/entry/RelationshipsCard.jsx', '/src/world/entry/NarrativeInspector.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const BOOK = 'book_1';
const types = [
  { type: 'character', name: 'Character', plural: 'Characters', builtin: true },
  { type: 'location', name: 'Location', plural: 'Locations', builtin: true },
];
const mk = (id, name, type, extra = {}) => ({ id, slug: id, name, type, archived: false, fields: {}, appears_in: [], related: [], ...extra });
const maren = mk('e1', 'Maren Hollis', 'character', {
  status: 'canon',
  labels: ['Protagonist'],
  fields: { Role: 'Lighthouse keeper', Age: 34, Eyes: 'grey', Home: 'Salt Orchard', Hair: '', Gait: 'slow', Voice: 'low', Scar: 'left hand' },
  appears_in: [
    { scene_id: 's1', title: 'Arrival', position: 1, kind: 'explicit' },
    { scene_id: 's2', title: 'The Orchard', position: 2, kind: 'inferred' },
    { scene_id: 's3', title: 'Night Watch', position: 3, kind: 'explicit' },
  ],
  related: [
    { id: 'e2', name: 'Tobin Reyes', as: 'childhood friend', direction: 'out' },
    { id: 'e3', name: 'Brass Key', as: 'carried by', direction: 'in' },
  ],
});
const tobin = mk('e2', 'Tobin Reyes', 'character');
const key = mk('e3', 'Brass Key', 'object');
const port = mk('e4', 'Port Aldine', 'location');
const lone = mk('e5', 'Lone Stranger', 'character');
const chapters = [
  { chapter: 1, scene_ids: ['s1', 's2'] },
  { chapter: 2, scene_ids: ['s3'] },
];

describe('entry-model helpers', () => {
  test('roleOf reads role, else a typed Role field', () => {
    assert.equal(m.roleOf({ role: 'Spy', fields: {} }), 'Spy');
    assert.equal(m.roleOf(maren), 'Lighthouse keeper');
    assert.equal(m.roleOf(lone), '');
    assert.equal(m.typeLine(maren, types), 'Character · Lighthouse keeper');
    assert.equal(m.typeLine(lone, types), 'Character');
  });
  test('factsStrip: at most five fields with a value, no empty ones and no role', () => {
    const facts = m.factsStrip(maren);
    assert.equal(facts.length, 5);
    assert.deepEqual(facts.map((f) => f.label), ['Age', 'Eyes', 'Home', 'Gait', 'Voice']);
    assert.equal(facts[0].value, '34');
    assert.deepEqual(m.factsStrip(lone), []);
    assert.equal(m.factsStrip(maren, 2).length, 2);
  });
  test('capItems: the first n, "more" counts the rest, expanded shows all', () => {
    const items = [1, 2, 3, 4, 5, 6];
    assert.deepEqual(m.capItems(items, false, 4), { shown: [1, 2, 3, 4], more: 2 });
    assert.deepEqual(m.capItems(items, true, 4), { shown: items, more: 0 });
    assert.deepEqual(m.capItems([1], false, 4), { shown: [1], more: 0 });
    assert.deepEqual(m.capItems(items, false, 2, (n) => n === 5), { shown: [1, 2, 5], more: 3 });
    assert.deepEqual(m.capItems(items, false, 2, (n) => n === 1), { shown: [1, 2], more: 4 });
  });
  test('explorerGroups: a group per type with counts, names by name, active and selected marked; Archived only when something is archived', () => {
    const entries = [tobin, maren, key, port, { ...lone, archived: true }];
    const groups = m.explorerGroups(types, entries, 'character', 'e1');
    assert.deepEqual(groups.map((g) => [g.key, g.count, g.active]), [['character', 2, true], ['location', 1, false], ['archived', 1, false]]);
    assert.deepEqual(groups[0].entries.map((e) => e.name), ['Maren Hollis', 'Tobin Reyes']);
    assert.equal(groups[0].entries[0].selected, true);
    const withArchived = m.explorerGroups(types, [{ ...lone, archived: true }], 'archived', null);
    assert.equal(withArchived.at(-1).key, 'archived');
  });
  test('relationsOfEntry: from the entry related list without a graph, from the graph neighbourhood with one', () => {
    const rels = m.relationsOfEntry(maren, null, [tobin, key]);
    assert.deepEqual(rels.map((r) => [r.id, r.label, r.kind]), [['e2', 'childhood friend', 'explicit'], ['e3', '← carried by', 'explicit']]);
    assert.equal(rels[0].entry, tobin);
    const graph = {
      nodes: [{ id: 'e1', kind: 'entry', name: 'Maren Hollis' }, { id: 'e2', kind: 'entry', name: 'Tobin Reyes' }, { id: 's1', kind: 'scene', name: 'Arrival' }, { id: 'e4', kind: 'entry', name: 'Port Aldine' }],
      edges: [
        { from: 'e1', to: 'e2', kind: 'explicit', rel: 'related', label: 'childhood friend' },
        { from: 'e1', to: 's1', kind: 'inferred', rel: 'mention' },
        { from: 'e4', to: 'e1', kind: 'inferred', rel: 'mention', count: 2 },
      ],
    };
    const fromGraph = m.relationsOfEntry(maren, graph, [tobin, port]);
    assert.deepEqual(fromGraph.map((r) => [r.id, r.label, r.kind]).sort(), [['e2', 'childhood friend', 'explicit'], ['e4', 'mentioned 2 times', 'inferred']]);
    assert.ok(!fromGraph.some((r) => r.id === 's1'), 'scenes are not relations');
    assert.deepEqual(m.relationsOfEntry(lone, null, []), []);
  });
  test('legendOf lists only the kinds that occur', () => {
    assert.deepEqual(m.legendOf([{ kind: 'explicit' }]).map((l) => l.kind), ['explicit']);
    assert.deepEqual(m.legendOf([]), []);
    assert.deepEqual(m.legendOf([{ kind: 'explicit' }, { kind: 'inferred' }]).map((l) => l.kind), ['explicit', 'inferred']);
  });
  test('appearsIn: explicit scenes first with their chapter, then mentions; relatedScenes keeps explicit ones and marks the current', () => {
    const rows = m.appearsIn(maren, chapters);
    assert.deepEqual(rows.map((r) => [r.scene_id, r.chapterLabel, r.explicit]), [['s1', 'Ch 1', true], ['s3', 'Ch 2', true], ['s2', 'Ch 1', false]]);
    const scenes = m.relatedScenes(rows, 's3');
    assert.deepEqual(scenes.map((s) => [s.scene_id, s.current]), [['s1', false], ['s3', true]]);
    assert.deepEqual(m.appearsIn(lone, chapters), []);
  });
  test('findingsForEntry: by subject or by an entry source', () => {
    const result = { findings: [{ fingerprint: 'a', subject: { kind: 'entry', id: 'e1' }, sources: [] }, { fingerprint: 'b', subject: { kind: 'entry', id: 'e9' }, sources: [{ kind: 'entry', id: 'e1' }] }, { fingerprint: 'c', subject: { kind: 'entry', id: 'e9' }, sources: [{ kind: 'scene', id: 'e1' }] }] };
    assert.deepEqual(m.findingsForEntry(result, 'e1').map((f) => f.fingerprint), ['a', 'b']);
    assert.deepEqual(m.findingsForEntry(null, 'e1'), []);
  });
  test('outlinkGroups: entries by type, other kinds by kind, no broken or repeated rows', () => {
    const rows = [
      { target_id: 'e2', target_kind: 'entry', resolution: 'resolved' },
      { target_id: 'e2', target_kind: 'entry', resolution: 'resolved' },
      { target_id: 'e4', target_kind: 'entry', resolution: 'resolved' },
      { target_id: 'th1', target_kind: 'thread', target_title: 'The key', resolution: 'resolved' },
      { target_id: 'x', target_kind: 'entry', resolution: 'broken', raw: '[[x]]' },
    ];
    const groups = m.outlinkGroups(rows, [tobin, port], types);
    assert.deepEqual(groups.map((g) => [g.label, g.items.map((i) => i.title)]), [['Characters', ['Tobin Reyes']], ['Locations', ['Port Aldine']], ['Plot threads', ['The key']]]);
    assert.deepEqual(m.outlinkGroups(null, [], types), []);
  });
  test('ringLayout: the first node at the top, evenly spaced', () => {
    const spots = m.ringLayout(4, 40);
    assert.deepEqual(spots[0], { x: 50, y: 10 });
    assert.equal(spots.length, 4);
    assert.deepEqual(m.ringLayout(0), []);
  });
});

const render = (el) => renderToStaticMarkup(el);

describe('World explorer', () => {
  const entries = [maren, tobin, key, port, ...Array.from({ length: 9 }, (_, i) => mk(`c${i}`, `Crew ${i}`, 'character'))];
  const html = () => render(h(m.WorldExplorer, { bookId: BOOK, bookTitle: 'Salt Orchard', types, entries, typeKey: 'character', selectedId: 'e1' }));
  test('heading names the book; each type is a group with its count', () => {
    const out = html();
    assert.match(out, /World \(Salt Orchard\)/);
    assert.match(out, /Characters<\/span><span class="sf-count">11<\/span>/);
    assert.match(out, /Locations<\/span><span class="sf-count">1<\/span>/);
  });
  test('the active type is expanded with the first eight names (and the open entry) and "… N more"; the others are collapsed', () => {
    const out = html();
    assert.match(out, /aria-expanded="true"[^>]*aria-controls="world-explorer-character"/);
    assert.match(out, /aria-expanded="false"[^>]*aria-controls="world-explorer-location"/);
    assert.equal((out.match(/world-explorer-entry/g) ?? []).length, 9, 'the first eight and the open entry');
    assert.match(out, /… 2 more/);
    assert.ok(!out.includes('Port Aldine'));
  });
  test('the open entry is highlighted; World tools link the graph and Places', () => {
    const out = html();
    assert.match(out, /<button[^>]*class="world-explorer-entry sf-active"[^>]*aria-current="true"[^>]*>Maren Hollis/);
    assert.match(out, /href="\/books\/book_1\/graph"[^>]*>Relationship graph/);
    assert.match(out, /href="\/books\/book_1\/places"[^>]*>Places/);
    assert.match(out, />Timeline</);
  });
});

describe('Entry header', () => {
  test('portrait, type line, name, status and label chips, five facts, Edit and the menu', () => {
    const html = render(h(m.EntryHeader, { bookId: BOOK, entry: maren, types, onEdit: () => {}, onArchive: () => {} }));
    assert.match(html, /entry-portrait-rounded/);
    assert.match(html, /width:150px/);
    assert.match(html, /Character · Lighthouse keeper/);
    assert.match(html, /<h1[^>]*>Maren Hollis<\/h1>/);
    assert.match(html, /Canon/);
    assert.match(html, /Protagonist/);
    assert.equal((html.match(/class="entry-fact"/g) ?? []).length, 5);
    assert.match(html, />Edit</);
    assert.match(html, /aria-label="More actions"/);
    assert.match(html, /Archive…/);
    assert.match(html, /Open in manuscript/);
  });
  test('an entry with no fields, status or labels has no facts strip, no status chip and no label list', () => {
    const html = render(h(m.EntryHeader, { bookId: BOOK, entry: lone, types }));
    assert.ok(!html.includes('entry-facts'));
    assert.ok(!html.includes('codex-status'));
    assert.ok(!html.includes('label-chips'));
    assert.ok(!html.includes('More actions'));
  });
});

describe('Relationships card', () => {
  test('relations as portrait nodes with the relation on each line, a legend, and the full graph link', () => {
    const relations = m.relationsOfEntry(maren, null, [tobin, key]);
    const html = render(h(m.RelationshipsCardView, { bookId: BOOK, entry: maren, relations }));
    assert.match(html, /Relationships/);
    assert.match(html, /childhood friend/);
    assert.match(html, /← carried by/);
    assert.equal((html.match(/entry-relations-node/g) ?? []).length, 3);
    assert.match(html, /Written link/);
    assert.ok(!html.includes('Mentioned'));
    assert.match(html, /href="\/books\/book_1\/graph\?node=e1"[^>]*>Open full graph/);
  });
  test('no relations: one line and an add button only when it can be added', () => {
    const none = render(h(m.RelationshipsCardView, { bookId: BOOK, entry: lone, relations: [], onAdd: () => {} }));
    assert.match(none, /has no relationships yet/);
    assert.match(none, />Add one</);
    assert.ok(!none.includes('entry-relations-map'));
    assert.ok(!render(h(m.RelationshipsCardView, { bookId: BOOK, entry: lone, relations: [] })).includes('Add one'));
  });
});

describe('Narrative inspector', () => {
  test('with data: the mini header and every section, the first four appearances then "Show all"', () => {
    const many = { ...maren, appears_in: Array.from({ length: 6 }, (_, i) => ({ scene_id: `s${i}`, title: `Scene ${i}`, position: i, kind: 'explicit' })) };
    const html = render(
      h(m.NarrativeInspectorView, {
        bookId: BOOK,
        entry: many,
        types,
        chapters: [],
        entries: [tobin],
        findings: [{ fingerprint: 'f1', title: 'Eyes changed colour', severity: 'warning' }],
        outlinks: [{ target_id: 'e2', target_kind: 'entry', resolution: 'resolved' }],
        currentSceneId: 's1',
        onEdit: () => {},
      }),
    );
    for (const t of ['Appears in', 'Continuity concerns', 'Related world objects', 'Related scenes']) assert.match(html, new RegExp(`>${t}<`));
    assert.match(html, /Show all \(6\)/);
    assert.match(html, /Eyes changed colour/);
    assert.match(html, /Tobin Reyes/);
    assert.match(html, /narrative-scene"/);
    assert.match(html, /class="sf-active narrative-scene" aria-current="true"><span aria-hidden="true">✓ <\/span><a[^>]*>Scene 1</);
    assert.ok(!html.includes('>Scene 4<') || html.indexOf('Related scenes') < html.indexOf('>Scene 4<'), 'Appears in lists only four rows');
  });
  test('sections without data are omitted: no scenes, no findings, no outlinks', () => {
    const html = render(h(m.NarrativeInspectorView, { bookId: BOOK, entry: lone, types, chapters, entries: [], findings: null, outlinks: null }));
    assert.match(html, /Lone Stranger/);
    for (const t of ['Appears in', 'Continuity concerns', 'Related world objects', 'Related scenes']) assert.ok(!html.includes(t), `${t} is omitted`);
  });
  test('findings that is an empty list (module on, nothing found) leaves out Continuity concerns', () => {
    const html = render(h(m.NarrativeInspectorView, { bookId: BOOK, entry: maren, types, chapters, entries: [], findings: [], outlinks: [] }));
    assert.ok(!html.includes('Continuity concerns'));
    assert.ok(!html.includes('Related world objects'));
    assert.match(html, /Appears in/);
  });
});
