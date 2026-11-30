// V3 Phase 5, section 6: batch review in the Review queue. toProposal, the result summary words, and the page's checkboxes and toolbar (server-rendered).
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

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/revise/model.js', '/src/revise/proposal.js', '/src/revise/ReviewQueue.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const SCENE = 'scene_01J0000000000000000000000A';
const sug = (over = {}) => ({ id: 'sug_1', target: SCENE, target_kind: 'scene', target_title: 'Arrival', base_sha256: 'abc123', source: 'author', plugin: null, ai: null, status: 'pending', rationale: 'Tighten it', pending: 1, hunks: [], ...over });
const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const list = (markup) => nodes(markup).find((n) => n.tag === 'ul' && n.attrs['aria-label'] === 'Items to review');
const text = (n) => (n.tag ? n.children.map(text).join(' ') : n.text).replace(/\s+/g, ' ').trim();

describe('toProposal', () => {
  const cases = [
    ['scene target is a text edit', sug(), { kind: 'text-edit', status: 'pending', generatedBy: { kind: 'person', source: 'author' } }],
    ['entry target is a metadata edit', sug({ target_kind: 'entry', target: 'maren-hollis' }), { kind: 'metadata-edit' }],
    ['thread target is a metadata edit', sug({ target_kind: 'thread', target: 'thr_1' }), { kind: 'metadata-edit' }],
    ['event target is a metadata edit', sug({ target_kind: 'event', target: 'evt_1' }), { kind: 'metadata-edit' }],
    ['AI source carries the model', sug({ source: 'ai', ai: { model: 'qwen3' } }), { generatedBy: { kind: 'ai', model: 'qwen3', source: 'ai' } }],
    ['plugin source carries the plugin', sug({ source: 'claude-book', plugin: 'claude-book' }), { generatedBy: { kind: 'plugin', plugin: 'claude-book', source: 'claude-book' } }],
    ['partial reads as pending', sug({ status: 'partial' }), { status: 'pending' }],
    ['accepted stays accepted', sug({ status: 'accepted' }), { status: 'accepted' }],
    ['declined reads as rejected', sug({ status: 'declined' }), { status: 'rejected' }],
    ['a stale pending hunk makes it stale', sug({ hunks: [{ id: 'h1', status: 'pending', stale: true }] }), { status: 'stale' }],
    ['a stale flag makes a partial one stale', sug({ status: 'partial', stale: true }), { status: 'stale' }],
    ['a decided one is never stale', sug({ status: 'accepted', stale: true }), { status: 'accepted' }],
  ];
  for (const [name, input, want] of cases) {
    test(name, () => {
      const got = m.toProposal(input, B);
      for (const [k, v] of Object.entries(want)) assert.deepEqual(got[k], v, k);
    });
  }
  test('id, baseRevision, rationale and targetRefs', () => {
    const p = m.toProposal(sug(), B);
    assert.equal(p.id, 'sug_1');
    assert.equal(p.baseRevision, 'abc123');
    assert.equal(p.rationale, 'Tighten it');
    assert.deepEqual(p.targetRefs, [{ kind: 'scene', bookId: B, id: SCENE }]);
    assert.deepEqual(m.toProposal(sug({ target_kind: null }), B).targetRefs, [], 'a missing target has no ref');
  });
  test('badges: From AI (model), From AI, From plugin, none for a person', () => {
    assert.equal(m.sourceBadge(m.toProposal(sug({ source: 'ai', ai: { model: 'qwen3' } }), B)), 'From AI (qwen3)');
    assert.equal(m.sourceBadge(m.toProposal(sug({ source: 'ai' }), B)), 'From AI');
    assert.equal(m.sourceBadge(m.toProposal(sug({ source: 'claude-book', plugin: 'claude-book' }), B)), 'From plugin');
    assert.equal(m.sourceBadge(m.toProposal(sug(), B)), '');
  });
});

describe('batch result summary', () => {
  test('plain words for each known code, else the message', () => {
    assert.equal(m.batchReason({ code: 'SUGGESTION_STALE' }), 'The text changed since this was suggested');
    assert.equal(m.batchReason({ code: 'ALREADY_DECIDED' }), 'It was already decided');
    assert.equal(m.batchReason({ code: 'TARGET_MISSING' }), 'The text it was for is no longer in the book');
    assert.equal(m.batchReason({ code: 'NOT_FOUND' }), 'It could not be found any more');
    assert.equal(m.batchReason({ code: 'WEIRD', message: 'Something odd' }), 'Something odd');
    assert.equal(m.batchReason({ code: 'WEIRD' }), 'It could not be decided');
  });
  test('headline counts and one line per failure', () => {
    const s = m.batchSummary('accept', [{ id: 'a', ok: true }, { id: 'b', ok: false, code: 'SUGGESTION_STALE' }, { id: 'c', ok: false, code: 'NOT_FOUND' }], { b: 'Suggestion for Arrival' });
    assert.equal(s.headline, 'Accepted 1 of 3 suggestions. 2 could not be accepted:');
    assert.deepEqual(s.failed, [
      { id: 'b', title: 'Suggestion for Arrival', reason: 'The text changed since this was suggested' },
      { id: 'c', title: 'c', reason: 'It could not be found any more' },
    ]);
    assert.equal(m.batchSummary('decline', [{ id: 'a', ok: true }]).headline, 'Declined 1 of 1 suggestion.');
  });
  test('the request', () => {
    assert.deepEqual(m.batchRequest(B, ['a', 'b'], 'decline'), { method: 'POST', url: `/api/books/${B}/suggestions/batch`, body: { ids: ['a', 'b'], decision: 'decline' } });
  });
});

describe('Review queue batch page', () => {
  const sources = {
    continuity: { on: false, loading: false, error: null, data: null },
    suggestion: {
      on: true,
      loading: false,
      error: null,
      data: {
        suggestions: [
          sug({ id: 'sug_1' }),
          sug({ id: 'sug_2', source: 'ai', ai: { model: 'qwen3' }, target_title: 'The Key', target: 'scene_01J0000000000000000000000B' }),
          sug({ id: 'sug_3', source: 'claude-book', plugin: 'claude-book', target_title: 'Wall', target: 'scene_01J0000000000000000000000C' }),
        ],
      },
    },
    task: { on: false, loading: false, error: null, data: null },
  };
  test('each suggestion has a checkbox labelled with its title; buttons are disabled with nothing selected; badges show', () => {
    const markup = html(h(m.ReviewQueueView, { bookId: B, sources }));
    const all = nodes(markup);
    const boxes = [...walk(list(markup))].filter((n) => n.tag === 'input' && n.attrs.type === 'checkbox');
    assert.deepEqual(boxes.map((b) => b.attrs['aria-label']).sort(), ['Select Suggestion for Arrival', 'Select Suggestion for The Key', 'Select Suggestion for Wall']);
    const buttons = all.filter((n) => n.tag === 'button');
    assert.deepEqual(buttons.map(text), ['+ New pass', 'Accept selected', 'Decline selected', 'Defer selected']);
    assert.ok(buttons.filter((b) => text(b).endsWith('selected')).every((b) => 'disabled' in b.attrs), 'all disabled');
    assert.match(markup, /From AI \(qwen3\)/);
    assert.match(markup, /From plugin/);
    assert.match(markup, /0 selected/);
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('with a selection the buttons are enabled and the box is checked', () => {
    const markup = html(h(m.ReviewQueueView, { bookId: B, sources, selected: ['sug_2'] }));
    const all = nodes(markup);
    assert.ok(all.filter((n) => n.tag === 'button').every((b) => !('disabled' in b.attrs)));
    assert.equal([...walk(list(markup))].filter((n) => n.tag === 'input' && n.attrs.type === 'checkbox' && 'checked' in n.attrs).length, 1);
    assert.match(markup, /1 selected/);
  });
  test('the result summary is role="status" and lists what failed in plain words', () => {
    const summary = m.batchSummary('accept', [{ id: 'sug_1', ok: true }, { id: 'sug_2', ok: false, code: 'SUGGESTION_STALE' }], { sug_2: 'Suggestion for The Key' });
    const markup = html(h(m.ReviewQueueView, { bookId: B, sources, batch: { busy: false, summary } }));
    const status = nodes(markup).filter((n) => n.tag === 'div' && n.attrs.role === 'status');
    assert.equal(status.length, 1);
    assert.match(text(status[0]), /Accepted 1 of 2 suggestions\. 1 could not be accepted:/);
    assert.match(text(status[0]), /Suggestion for The Key: The text changed since this was suggested\./);
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('no suggestions: no toolbar', () => {
    const none = { ...sources, suggestion: { on: true, loading: false, error: null, data: { suggestions: [] } } };
    assert.ok(!html(h(m.ReviewQueueView, { bookId: B, sources: none })).includes('Accept selected'));
  });
});
