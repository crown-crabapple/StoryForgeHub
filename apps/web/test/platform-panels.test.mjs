// Workspace shell: the panel registry (pure; no browser).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPanelRegistry } from '../src/platform/panel-registry.js';

const panel = (id, region, extra = {}) => ({ id, region, title: id, render: () => id, ...extra });
const ids = (list) => list.map((c) => c.id);

test('register validates region and duplicates', () => {
  const r = createPanelRegistry();
  assert.throws(() => r.register(panel('a', 'sidebar')), /region/);
  assert.throws(() => r.register(panel('', 'explorer')), /id/);
  assert.throws(() => r.register({ id: 'a', region: 'explorer', title: 'a' }), /render/);
  r.register(panel('a', 'explorer'));
  assert.throws(() => r.register(panel('a', 'inspector')), /duplicate/);
});

test('contributionsFor filters by region, sorts by priority desc then id', () => {
  const r = createPanelRegistry();
  r.register(panel('c', 'explorer', { priority: 1 }));
  r.register(panel('b', 'explorer'));
  r.register(panel('a', 'explorer'));
  r.register(panel('z', 'explorer', { priority: 5 }));
  r.register(panel('i', 'inspector'));
  assert.deepEqual(ids(r.contributionsFor('explorer', null, {})), ['z', 'c', 'a', 'b']);
  assert.deepEqual(ids(r.contributionsFor('inspector', null, {})), ['i']);
  assert.deepEqual(r.contributionsFor('nope', null, {}), []);
});

test('when gets selection and ctx', () => {
  const r = createPanelRegistry();
  r.register(panel('scene', 'inspector', { when: (sel, ctx) => sel?.kind === 'scene' && ctx.ok }));
  r.register(panel('any', 'inspector'));
  assert.deepEqual(ids(r.contributionsFor('inspector', { kind: 'scene' }, { ok: true })), ['any', 'scene']);
  assert.deepEqual(ids(r.contributionsFor('inspector', { kind: 'scene' }, { ok: false })), ['any']);
  assert.deepEqual(ids(r.contributionsFor('inspector', null, { ok: true })), ['any']);
});

test('a throwing when is skipped and reported through onError', () => {
  const errors = [];
  const r = createPanelRegistry({ onError: (id, e) => errors.push([id, e.message]) });
  r.register(panel('bad', 'explorer', { when: () => { throw new Error('boom'); } }));
  r.register(panel('good', 'explorer'));
  assert.deepEqual(ids(r.contributionsFor('explorer', null, {})), ['good']);
  assert.deepEqual(errors, [['bad', 'boom']]);
  // no onError: still never throws
  const q = createPanelRegistry();
  q.register(panel('bad', 'explorer', { when: () => { throw new Error('x'); } }));
  assert.deepEqual(q.contributionsFor('explorer', null, {}), []);
});

test('unregister removes the contribution and frees the id', () => {
  const r = createPanelRegistry();
  const off = r.register(panel('a', 'explorer'));
  off();
  assert.deepEqual(r.contributionsFor('explorer', null, {}), []);
  r.register(panel('a', 'explorer'));
  off(); // stale unregister is harmless
  assert.deepEqual(ids(r.contributionsFor('explorer', null, {})), ['a']);
});
