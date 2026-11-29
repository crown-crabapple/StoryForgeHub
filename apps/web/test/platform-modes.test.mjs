// Workspace shell: the mode registry (pure; no browser).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MORE_TABS, PROJECT_TABS, parseRoute } from '../src/routes.js';
import {
  MODES,
  modeById,
  modeForView,
  modeHref,
  modeOfRoute,
  viewHref,
  viewVisible,
  visibleModes,
  visibleViews,
} from '../src/platform/mode-registry.js';

const allOn = () => true;
const allOff = () => false;

test('MODES: order, ids, icons, frozen, home flagged', () => {
  assert.deepEqual(MODES.map((m) => m.id), ['home', 'develop', 'world', 'plan', 'write', 'revise', 'publish']);
  assert.deepEqual(MODES.map((m) => m.icon), ['home', 'bulb', 'globe', 'layers', 'pen', 'check', 'upload']);
  assert.deepEqual(MODES.map((m) => m.order), [0, 1, 2, 3, 4, 5, 6]);
  assert.equal(MODES.find((m) => m.home)?.id, 'home');
  assert.equal(MODES.filter((m) => m.home).length, 1);
  assert.ok(Object.isFrozen(MODES));
  for (const m of MODES) {
    assert.ok(Object.isFrozen(m) && Object.isFrozen(m.views));
    assert.ok(m.label.length > 0);
  }
  assert.deepEqual(modeById('revise').views.map((v) => v.key), ['continuity', 'style', 'tasks']);
});

test('every existing tab maps to exactly one mode, and interior to publish', () => {
  for (const t of [...PROJECT_TABS, ...MORE_TABS]) {
    const owners = MODES.filter((m) => m.views.some((v) => v.key === t.key));
    assert.equal(owners.length, 1, `${t.key} owned by ${owners.length} modes`);
    assert.equal(modeForView(t.key), owners[0].id);
  }
  assert.equal(modeForView('interior'), 'publish');
  assert.equal(modeForView('nope'), null);
  const keys = MODES.flatMap((m) => m.views.map((v) => v.key));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(keys.length, PROJECT_TABS.length + MORE_TABS.length + 1);
});

test('modeById', () => {
  assert.equal(modeById('write').label, 'Write');
  assert.equal(modeById('x'), null);
  assert.equal(modeById(undefined), null);
});

test('modeOfRoute', () => {
  assert.equal(modeOfRoute({ name: 'book', bookId: 'b' }), 'write');
  assert.equal(modeOfRoute({ name: 'tab', bookId: 'b', tab: 'codex' }), 'world');
  assert.equal(modeOfRoute({ name: 'tab', bookId: 'b', tab: 'zzz' }), null);
  assert.equal(modeOfRoute({ name: 'interior', bookId: 'b' }), 'publish');
  assert.equal(modeOfRoute({ name: 'mode', bookId: 'b', mode: 'plan' }), 'plan');
  assert.equal(modeOfRoute({ name: 'library' }), null);
  assert.equal(modeOfRoute(null), null);
  assert.equal(modeOfRoute(undefined), null);
  assert.equal(modeOfRoute(parseRoute('/books/b/timeline')), 'plan');
  assert.equal(modeOfRoute(parseRoute('/books/b')), 'write');
  assert.equal(modeOfRoute(parseRoute('/books/b/interior')), 'publish');
  assert.equal(modeOfRoute(parseRoute('/settings')), null);
});

test('viewVisible: interior and manuscript always, others follow their module', () => {
  assert.equal(viewVisible('interior', allOff), true);
  assert.equal(viewVisible('manuscript', allOff), true);
  assert.equal(viewVisible('codex', allOff), true); // no module
  assert.equal(viewVisible('timeline', allOff), false);
  assert.equal(viewVisible('timeline', (id) => id === 'timeline'), true);
  assert.equal(viewVisible('plan', (id) => id === 'board'), true);
});

test('visibleViews and visibleModes hide what its module hides', () => {
  assert.deepEqual(visibleViews('revise', allOn).map((v) => v.key), ['continuity', 'style', 'tasks']);
  assert.deepEqual(visibleViews('revise', allOff).map((v) => v.key), ['style']);
  assert.deepEqual(visibleViews('develop', allOff).map((v) => v.key), []);
  assert.deepEqual(visibleViews('nope', allOn), []);
  assert.deepEqual(visibleModes(allOn).map((m) => m.id), MODES.map((m) => m.id));
  // everything off: develop (notes, workspace) and plan (plan, timeline) go; world, revise (style), write, publish stay; home always
  assert.deepEqual(visibleModes(allOff).map((m) => m.id), ['home', 'world', 'write', 'revise', 'publish']);
  assert.ok(visibleModes(allOff).some((m) => m.id === 'home'));
  assert.deepEqual(visibleModes((id) => id === 'research').map((m) => m.id), ['home', 'develop', 'world', 'write', 'revise', 'publish']);
});

test('viewHref and modeHref', () => {
  assert.equal(viewHref('b1', 'manuscript'), '/books/b1');
  assert.equal(viewHref('b1', 'interior'), '/books/b1/interior');
  assert.equal(viewHref('b1', 'codex'), '/books/b1/codex');
  assert.equal(viewHref('a b', 'manuscript'), '/books/a%20b');
  assert.equal(modeHref('b1', 'write'), '/books/b1/write');
  assert.equal(modeHref('a/b', 'plan'), '/books/a%2Fb/plan');
});
