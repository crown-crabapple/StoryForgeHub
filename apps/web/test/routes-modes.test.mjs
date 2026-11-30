import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyNavigation } from '../src/nav-event.js';
import { MODE_ROUTE_IDS, MORE_TABS, PROJECT_TABS, modeHref, parseRoute, redirectFor } from '../src/routes.js';

test('legacy URLs parse as before', () => {
  assert.deepEqual(parseRoute('/'), { name: 'library' });
  assert.deepEqual(parseRoute('/settings'), { name: 'settings' });
  assert.deepEqual(parseRoute('/settings/ai'), { name: 'settings', section: 'ai' });
  assert.deepEqual(parseRoute('/settings/members'), { name: 'members' });
  assert.deepEqual(parseRoute('/members'), { name: 'notfound' });
  assert.deepEqual(parseRoute('/books/b'), { name: 'book', bookId: 'b', sceneId: null, file: null });
  assert.deepEqual(parseRoute('/books/b', '?scene=s'), { name: 'book', bookId: 'b', sceneId: 's', file: null });
  for (const t of [...PROJECT_TABS, ...MORE_TABS].filter((x) => x.path !== '')) {
    assert.deepEqual(parseRoute(`/books/b${t.path}`), { name: 'tab', bookId: 'b', tab: t.key });
  }
  assert.deepEqual(parseRoute('/books/b/canvas'), { name: 'tab', bookId: 'b', tab: 'plan' });
  assert.equal(redirectFor('/books/b/canvas'), '/books/b/plan');
  assert.deepEqual(parseRoute('/books/b/interior'), { name: 'interior', bookId: 'b' });
  assert.deepEqual(parseRoute('/books/b/settings'), { name: 'bookSettings', bookId: 'b', section: 'general' });
  assert.deepEqual(parseRoute('/books/b/settings/ai'), { name: 'bookSettings', bookId: 'b', section: 'ai' });
  assert.deepEqual(parseRoute('/nope'), { name: 'notfound' });
});

test('mode routes', () => {
  for (const mode of MODE_ROUTE_IDS) {
    assert.deepEqual(parseRoute(`/books/b/${mode}`), { name: 'mode', bookId: 'b', mode });
    assert.deepEqual(parseRoute(`/books/b/${mode}/`, '?x=1'), { name: 'mode', bookId: 'b', mode });
  }
  assert.deepEqual(parseRoute('/books/b/plan'), { name: 'tab', bookId: 'b', tab: 'plan' });
  assert.equal(parseRoute('/books/b/write/extra').name, 'notfound');
  assert.deepEqual(parseRoute('/books/a%20b%2Fc/write'), { name: 'mode', bookId: 'a b/c', mode: 'write' });
  assert.deepEqual(parseRoute(modeHref('a b/c', 'revise')), { name: 'mode', bookId: 'a b/c', mode: 'revise' });
});

test('redirectFor keeps search and hash', () => {
  assert.equal(redirectFor('/books/x/canvas', '?a=1', '#n'), '/books/x/plan?a=1#n');
  assert.equal(redirectFor('/books/x/canvas', '', '#n'), '/books/x/plan#n');
  assert.equal(redirectFor('/books/x/canvas', '?a=1', 'n'), '/books/x/plan?a=1');
  assert.equal(redirectFor('/books/x/plan', '', '#n'), null);
});

test('modeHref', () => {
  for (const m of [...MODE_ROUTE_IDS, 'plan']) assert.equal(modeHref('a b', m), `/books/a%20b/${m}`);
  assert.equal(modeHref('b', 'nope'), null);
});

test('applyNavigation chooses push or replace', () => {
  const calls = [];
  const h = { pushState: (...a) => calls.push(['push', ...a]), replaceState: (...a) => calls.push(['replace', ...a]) };
  applyNavigation(h, '/x');
  applyNavigation(h, '/y', false);
  applyNavigation(h, '/z', true);
  assert.deepEqual(calls, [['push', null, '', '/x'], ['push', null, '', '/y'], ['replace', null, '', '/z']]);
});
