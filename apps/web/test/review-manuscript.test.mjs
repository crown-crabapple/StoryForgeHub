// The Review queue's inline manuscript: the selected item's scene shown as text with every open item of that scene marked in place (suggestions by their hunks, findings by their
// excerpts, tasks by their quotes), margin badges, the selected item standing out, and the item's panel docked under the text. Without a scene the page keeps the old detail.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
const B = 'salt-orchard';
const SCENE = 'scene_01J0000000000000000000000A';
const OTHER = 'scene_01J0000000000000000000000B';

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/revise/model.js', '/src/revise/manuscript.js', '/src/revise/ReviewQueue.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const BODY = ['The ferry nudged the jetty.', '', 'She had green eyes.', 'Maren watched the dunes, half under water.', '', 'The ending came quickly.'].join('\n');
const finding = (over = {}) => ({
  fingerprint: 'cf1-bbb',
  rule: 'CF1',
  severity: 'error',
  title: 'Eyes differ',
  message: 'Grey versus green.',
  subject: { kind: 'entry', id: 'maren-hollis', name: 'Maren' },
  sources: [{ role: 'text', kind: 'scene', id: SCENE, file: 'manuscript/ch1/arrival.md', heading: 'Arrival', line: 9, excerpt: 'green eyes' }],
  ...over,
});
const sug = (over = {}) => ({ id: 'sug_1', target: SCENE, target_kind: 'scene', target_title: 'Arrival', target_missing: false, pending: 1, rationale: 'Tighten it', status: 'pending', created: '2026-01-02T00:00:00Z', hunks: [], ...over });
const task = { id: 'tsk_1', title: 'Fix the ending', status: 'open', created: '2026-01-01', source: { kind: 'manual' }, labels: [], targets: [{ id: SCENE, line: 6, quote: 'The ending' }] };
const marks = [
  { suggestionId: 'sug_1', hunkId: 'h1', line: 4, lines: 1, originalLines: ['Maren watched the dunes, half under water.'], newLines: ['Maren watched the drowned dunes.'] },
  { suggestionId: 'sug_2', hunkId: 'h2', line: 1, lines: 1, originalLines: ['Not what the text says now.'], newLines: ['x'] },
];
const detail = { ...sug(), hunks: [{ id: 'h1', status: 'pending', line: 4, lines: 1, originalLines: ['Maren watched the dunes, half under water.'], newLines: ['Maren watched the drowned dunes.'] }], new_file: false };
const model = () =>
  m.buildQueueModel(B, {
    continuity: { findings: [finding(), finding({ fingerprint: 'far-1', title: 'Elsewhere', sources: [{ kind: 'scene', id: OTHER, file: 'x.md', line: 1, excerpt: 'green eyes' }] })] },
    suggestions: { suggestions: [sug(), sug({ id: 'sug_2', created: '2026-01-03T00:00:00Z' })] },
    tasks: [{ tasks: [task] }],
  });
const byKey = (k) => model().all.find((i) => i.key === k);

const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();

describe('placing items in the scene', () => {
  test('the scene of an item: a suggestion on a scene, a finding’s scene source, a task’s scene target; none for a Codex entry', () => {
    assert.equal(m.itemSceneId(byKey('suggestion:sug_1')), SCENE);
    assert.equal(m.itemSceneId(byKey('continuity:cf1-bbb')), SCENE);
    assert.equal(m.itemSceneId(byKey('task:tsk_1')), SCENE);
    assert.equal(m.itemSceneId({ source: 'suggestion', raw: { target_kind: 'entry', target: 'maren' } }), null);
    assert.equal(m.itemSceneId({ source: 'suggestion', raw: { target_kind: 'scene', target: SCENE, target_missing: true } }), null);
    assert.equal(m.itemSceneId(null), null);
  });

  test('ranges: suggestions by their hunks, findings by their excerpt, tasks by their quote; stale hunks and other scenes are left out', () => {
    const r = m.manuscriptRanges({ body: BODY, sceneId: SCENE, items: model().open, selectedKey: 'suggestion:sug_1', suggestionMarks: marks });
    const got = r.map((x) => [x.key, BODY.slice(x.from, x.to), x.selected]);
    assert.deepEqual(got, [
      ['continuity:cf1-bbb', 'green eyes', false],
      ['suggestion:sug_1', 'Maren watched the dunes, half under water.', true],
      ['task:tsk_1', 'The ending', false],
    ]);
  });

  test('a quote that is there twice takes the occurrence at or before the hinted line', () => {
    const body = 'one cat\ntwo cat\nthree cat';
    const starts = m.lineStarts(body);
    assert.equal(m.locateQuote(body, starts, 'cat', 2).from, body.indexOf('cat', 5));
    assert.equal(m.locateQuote(body, starts, 'cat', null).from, 4);
    assert.equal(m.locateQuote(body, starts, 'dog', 1), null);
    assert.equal(m.locateQuote(body, starts, '  ', 1), null);
  });

  test('paragraphs split at blank lines, cut at each mark, and badge an item once where it starts', () => {
    const r = m.manuscriptRanges({ body: BODY, sceneId: SCENE, items: model().open, selectedKey: null, suggestionMarks: marks });
    const paras = m.manuscriptParagraphs(BODY, r);
    assert.equal(paras.length, 3);
    assert.deepEqual(paras[0].segments.map((s) => s.marks.length), [0]);
    assert.deepEqual(paras[1].segments.map((s) => [s.text, s.marks.map((x) => x.key)]), [
      ['She had ', []],
      ['green eyes', ['continuity:cf1-bbb']],
      ['.\n', []],
      ['Maren watched the dunes, half under water.', ['suggestion:sug_1']],
    ]);
    assert.deepEqual(paras[1].badges.map((b) => b.key), ['continuity:cf1-bbb', 'suggestion:sug_1']);
    assert.deepEqual(paras[2].badges.map((b) => b.key), ['task:tsk_1']);
  });

  test('CRLF bodies place the same text', () => {
    const crlf = BODY.replace(/\n/g, '\r\n');
    const r = m.manuscriptRanges({ body: crlf, sceneId: SCENE, items: model().open, selectedKey: null, suggestionMarks: marks });
    const paras = m.manuscriptParagraphs(crlf, r);
    assert.ok(paras[1].segments.some((s) => s.text === 'green eyes' && s.marks.length === 1));
  });
});

describe('the page', () => {
  const src = () => ({
    continuity: { on: true, loading: false, error: null, data: { findings: [finding()] } },
    suggestion: { on: true, loading: false, error: null, data: { suggestions: [sug(), sug({ id: 'sug_2', created: '2026-01-03T00:00:00Z' })] } },
    task: { on: true, loading: false, error: null, data: [{ tasks: [task] }, { tasks: [] }] },
  });
  const manuscript = (over = {}) => ({ sceneId: SCENE, scene: { loading: false, data: { id: SCENE, title: 'Arrival', body: BODY }, error: null }, suggestionMarks: marks, ...over });
  const view = (props = {}) =>
    html(h(m.ReviewQueueView, { bookId: B, sources: src(), search: '?item=suggestion%3Asug_1', suggestion: { data: detail, loading: false, error: null }, manuscript: manuscript(), ...props }));

  test('the scene is shown as text with each item marked and linked, the selected one current, and the proposal docked under it', () => {
    const markup = view();
    const all = nodes(markup);
    const card = all.find((n) => n.attrs?.['aria-label'] === 'Manuscript');
    assert.ok(card, 'manuscript card');
    assert.match(text(card), /The ferry nudged the jetty\./);
    const hits = all.filter((n) => n.tag === 'a' && /rq-ms-mark/.test(n.attrs?.class ?? ''));
    assert.deepEqual(hits.map((n) => n.attrs['aria-current'] ?? null), [null, 'true', null]);
    assert.ok(hits[1].attrs.href.includes('item=suggestion%3Asug_1'));
    assert.ok(hits[0].attrs.href.includes('item=continuity%3Acf1-bbb'));
    assert.match(text(card), /1 of 3 in this scene|2 of 3 in this scene/);
    // the docked panel: proposal and the buttons, but no second excerpt of the text
    assert.ok(all.some((n) => n.attrs?.['aria-label'] === 'Proposed revision'));
    assert.ok(all.some((n) => n.tag === 'button' && text(n) === 'Accept'));
    assert.ok(!all.some((n) => n.attrs?.['aria-label'] === 'Excerpt'));
  });

  test('it passes the accessibility audit', () => {
    assert.deepEqual(audit(view(), { landmarks: ['main'] }), []);
  });

  test('an item whose text is gone says so; a scene that cannot be read says so', () => {
    assert.match(view({ manuscript: manuscript({ suggestionMarks: [] }) }), /not in the scene as it is now/);
    assert.match(view({ manuscript: manuscript({ scene: { loading: false, data: null, error: 'Not found' } }) }), /Not found/);
    assert.match(view({ manuscript: manuscript({ scene: { loading: true, data: null, error: null } }) }), /Loading the scene/);
  });

  test('without a scene the page keeps the separate detail with its excerpt', () => {
    const markup = view({ manuscript: null });
    assert.ok(!nodes(markup).some((n) => n.attrs?.['aria-label'] === 'Manuscript'));
    assert.ok(nodes(markup).some((n) => n.attrs?.['aria-label'] === 'Excerpt'));
  });
});
