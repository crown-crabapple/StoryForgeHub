// Workspace shell: the command registry (pure; no browser).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCommandRegistry } from '../src/platform/command-registry.js';

const cmd = (id, label, extra = {}) => ({ id, label, group: 'Go', run: () => {}, ...extra });

test('register validates id, label, run; duplicates throw', () => {
  const r = createCommandRegistry();
  for (const bad of ['write', 'Core.x', '1a.b', 'core.', 'core. x', '.core.x', 'core.x_y']) {
    assert.throws(() => r.register(cmd(bad, 'X')), /invalid command id/, bad);
  }
  assert.throws(() => r.register(cmd('core.a', '')), /label/);
  assert.throws(() => r.register(cmd('core.a', '   ')), /label/);
  assert.throws(() => r.register(cmd('core.a', 'x'.repeat(81))), /label/);
  assert.throws(() => r.register({ id: 'core.a', label: 'A', group: 'g' }), /run/);
  assert.throws(() => r.register(null));
  r.register(cmd('core.mode.write', 'Write', { id: 'core.mode.write' }));
  r.register(cmd('a-b.c-d.e1', 'x'.repeat(80)));
  assert.throws(() => r.register(cmd('core.mode.write', 'Again')), /duplicate/);
});

test('unregister removes the command and frees the id', () => {
  const r = createCommandRegistry();
  const off = r.register(cmd('core.a', 'A'));
  assert.ok(r.get('core.a'));
  off();
  assert.equal(r.get('core.a'), null);
  assert.equal(r.run('core.a', {}).ok, false);
  r.register(cmd('core.a', 'A2'));
  off(); // a stale unregister must not remove the new one
  assert.equal(r.get('core.a').label, 'A2');
});

test('list sorts by group, then order, then label', () => {
  const r = createCommandRegistry();
  r.register(cmd('x.b', 'Beta', { group: 'Z' }));
  r.register(cmd('x.c', 'Charlie', { group: 'A', order: 2 }));
  r.register(cmd('x.d', 'Delta', { group: 'A', order: 1 }));
  r.register(cmd('x.e', 'Alpha', { group: 'A', order: 2 }));
  assert.deepEqual(r.list({}).map((e) => e.cmd.id), ['x.d', 'x.e', 'x.c', 'x.b']);
});

test('list reports enabled, disabled reasons, and throwing isEnabled as unavailable', () => {
  const r = createCommandRegistry();
  r.register(cmd('x.on', 'On'));
  r.register(cmd('x.bool', 'Bool', { isEnabled: () => false }));
  r.register(cmd('x.reason', 'Reason', { isEnabled: (c) => (c.book ? true : { ok: false, reason: 'Open a book first' }) }));
  r.register(cmd('x.throws', 'Throws', { isEnabled: () => { throw new Error('boom'); } }));
  const by = (ctx) => Object.fromEntries(r.list(ctx).map((e) => [e.cmd.id, e]));
  const none = by({});
  assert.deepEqual([none['x.on'].enabled, none['x.on'].reason], [true, undefined]);
  assert.equal(none['x.bool'].enabled, false);
  assert.equal(none['x.reason'].reason, 'Open a book first');
  assert.deepEqual([none['x.throws'].enabled, none['x.throws'].reason], [false, 'unavailable']);
  assert.equal(by({ book: 1 })['x.reason'].enabled, true);
});

test('search: ranking, case, ties, empty query, limit', () => {
  const r = createCommandRegistry();
  r.register(cmd('x.1', 'Open Codex', { group: 'A', order: 1 })); // word prefix for "codex"
  r.register(cmd('x.2', 'Codex', { group: 'A', order: 2 })); // label prefix
  r.register(cmd('x.3', 'Show mycodexes', { group: 'A', order: 3 })); // contains
  r.register(cmd('x.4', 'Lore', { group: 'A', order: 4, keywords: ['Encyclopedia', 'codex'] })); // keyword
  r.register(cmd('x.5', 'Unrelated', { group: 'A', order: 5 }));
  assert.deepEqual(r.search('CODEX', {}).map((e) => e.cmd.id), ['x.2', 'x.1', 'x.3', 'x.4']);
  assert.deepEqual(r.search('  ', {}).map((e) => e.cmd.id), r.list({}).map((e) => e.cmd.id));
  assert.deepEqual(r.search('', {}).length, 5);
  assert.equal(r.search('codex', {}, 2).length, 2);
  assert.deepEqual(r.search('zzz', {}), []);
  assert.deepEqual(r.search('ency', {}).map((e) => e.cmd.id), ['x.4']);
  // ties keep list order
  const t = createCommandRegistry();
  t.register(cmd('t.b', 'Go b', { order: 2 }));
  t.register(cmd('t.a', 'Go a', { order: 1 }));
  assert.deepEqual(t.search('go', {}).map((e) => e.cmd.id), ['t.a', 't.b']);
});

test('search: every term must match somewhere (label or keywords)', () => {
  const r = createCommandRegistry();
  r.register(cmd('x.1', 'Go to Plan', { keywords: ['outline'] }));
  r.register(cmd('x.2', 'Go to Timeline'));
  r.register(cmd('x.3', 'Open settings', { keywords: ['plan'] }));
  assert.deepEqual(r.search('go plan', {}).map((e) => e.cmd.id), ['x.1']);
  assert.deepEqual(r.search('plan outline', {}).map((e) => e.cmd.id), ['x.1']);
  assert.deepEqual(r.search('go outline', {}).map((e) => e.cmd.id), ['x.1']);
  assert.deepEqual(r.search('go zzz', {}), []);
  assert.deepEqual(r.search('open plan', {}).map((e) => e.cmd.id), ['x.3']);
});

test('search includes disabled commands with their reason', () => {
  const r = createCommandRegistry();
  r.register(cmd('x.1', 'Export', { isEnabled: () => ({ ok: false, reason: 'No book' }) }));
  const [e] = r.search('exp', {});
  assert.equal(e.enabled, false);
  assert.equal(e.reason, 'No book');
});

test('run: ok, passes ctx, unknown, disabled, and a throwing run never throws', () => {
  const r = createCommandRegistry();
  const seen = [];
  r.register(cmd('x.ok', 'Ok', { run: (c) => seen.push(c) }));
  r.register(cmd('x.off', 'Off', { isEnabled: () => ({ ok: false, reason: 'Nope' }), run: () => seen.push('bad') }));
  r.register(cmd('x.false', 'False', { isEnabled: () => false, run: () => seen.push('bad') }));
  r.register(cmd('x.boomenabled', 'BE', { isEnabled: () => { throw new Error('x'); }, run: () => seen.push('bad') }));
  r.register(cmd('x.boom', 'Boom', { run: () => { throw new Error('kaput'); } }));
  r.register(cmd('x.boomstr', 'BoomS', { run: () => { throw 'str'; } }));
  assert.deepEqual(r.run('x.ok', { a: 1 }), { ok: true });
  assert.deepEqual(seen, [{ a: 1 }]);
  assert.deepEqual(r.run('x.off', {}), { ok: false, reason: 'Nope' });
  assert.equal(r.run('x.false', {}).ok, false);
  assert.deepEqual(r.run('x.boomenabled', {}), { ok: false, reason: 'unavailable' });
  assert.deepEqual(r.run('x.boom', {}), { ok: false, reason: 'kaput' });
  assert.equal(r.run('x.boomstr', {}).ok, false);
  assert.equal(r.run('x.missing', {}).ok, false);
  assert.equal(seen.length, 1);
});
