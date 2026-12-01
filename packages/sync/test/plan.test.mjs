import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planBook, planId, resolveItem, nextBase } from '../src/index.mjs';

const f = (path, sha256) => ({ path, sha256 });
const one = (L, R, B, canPush = true) => {
  const plan = planBook({ local: L === null ? [] : [f('a.md', L)], remote: R === null ? [] : [f('a.md', R)], base: B === null ? {} : { 'a.md': B }, canPush });
  return plan;
};

test('L == R is same, absent everywhere is nothing', () => {
  const p = one('x', 'x', 'y');
  assert.deepEqual(p.same, ['a.md']);
  assert.deepEqual(p.items, []);
  const none = one(null, null, 'y');
  assert.deepEqual(none.same, []);
  assert.deepEqual(none.items, []);
});

test('rule rows with a base', () => {
  assert.equal(one('b', 'r', 'b').items[0].action, 'pull');
  assert.equal(one('b', null, 'b').items[0].action, 'delete-local');
  assert.equal(one('l', 'b', 'b').items[0].action, 'push');
  assert.equal(one(null, 'b', 'b').items[0].action, 'delete-remote');
  const c = one('l', 'r', 'b').items[0];
  assert.equal(c.action, 'conflict');
  assert.equal(c.conflict, 'both-changed');
  assert.equal(one(null, 'r', 'b').items[0].conflict, 'delete-vs-edit');
  assert.equal(one('l', null, 'b').items[0].conflict, 'delete-vs-edit');
});

test('first sync with an empty base', () => {
  assert.deepEqual(one('l', null, null).items[0], { path: 'a.md', action: 'push', local: 'l', remote: null, base: null });
  assert.deepEqual(one(null, 'r', null).items[0], { path: 'a.md', action: 'pull', local: null, remote: 'r', base: null });
  const c = one('l', 'r', null).items[0];
  assert.equal(c.action, 'conflict');
  assert.equal(c.conflict, 'both-added');
  assert.deepEqual(one('x', 'x', null).same, ['a.md']);
});

test('canPush false blocks push and delete-remote, not pull or conflict', () => {
  const push = one('l', 'b', 'b', false);
  assert.equal(push.items[0].action, 'blocked');
  assert.equal(push.items[0].wanted, 'push');
  assert.equal(push.counts.blocked, 1);
  assert.equal(push.counts.push, 0);
  const del = one(null, 'b', 'b', false).items[0];
  assert.equal(del.action, 'blocked');
  assert.equal(del.wanted, 'delete-remote');
  assert.equal(one('b', 'r', 'b', false).items[0].action, 'pull');
  assert.equal(one('l', 'r', 'b', false).items[0].action, 'conflict');
});

test('items are sorted, counts add up, same is excluded from items', () => {
  const plan = planBook({
    local: [f('z.md', '1'), f('b.md', '2'), f('s.md', '5'), f('p.md', 'L')],
    remote: [f('a.md', '3'), f('s.md', '5'), f('p.md', 'R')],
    base: { 'p.md': 'B', 'q.md': 'gone' },
    canPush: true,
  });
  assert.deepEqual(plan.items.map((i) => [i.path, i.action]), [['a.md', 'pull'], ['b.md', 'push'], ['p.md', 'conflict'], ['z.md', 'push']]);
  assert.deepEqual(plan.same, ['s.md']);
  assert.deepEqual(plan.counts, { push: 2, pull: 1, delete_local: 0, delete_remote: 0, conflict: 1, blocked: 0 });
});

test('resolveItem', () => {
  assert.deepEqual(resolveItem({ path: 'a', local: 'l', remote: 'r' }, 'mine'), { path: 'a', action: 'push', local: 'l', remote: 'r' });
  assert.deepEqual(resolveItem({ path: 'a', local: null, remote: 'r' }, 'mine'), { path: 'a', action: 'delete-remote', local: null, remote: 'r' });
  assert.deepEqual(resolveItem({ path: 'a', local: 'l', remote: 'r' }, 'server'), { path: 'a', action: 'pull', local: 'l', remote: 'r' });
  assert.deepEqual(resolveItem({ path: 'a', local: 'l', remote: null }, 'server'), { path: 'a', action: 'delete-local', local: 'l', remote: null });
  assert.throws(() => resolveItem({ path: 'a', local: 'l', remote: 'r' }, 'both'));
});

test('planId is stable under key order and changes with content', () => {
  assert.equal(planId({ a: 1, b: { c: [1, { y: 1, x: 2 }], d: null } }), planId({ b: { d: null, c: [1, { x: 2, y: 1 }] }, a: 1 }));
  assert.notEqual(planId({ a: 1 }), planId({ a: 2 }));
  assert.match(planId({}), /^[0-9a-f]{64}$/);
});

test('nextBase keeps entries still on a side, applies same and agreed, drops paths gone from both sides', () => {
  const base = { keep: 'k', old: 'o', del: 'd', gone: 'g' };
  const next = nextBase({ base, same: ['s'], agreed: { old: 'n', del: null, fresh: 'f' }, localNow: [f('s', 'S'), f('keep', 'K2')], remoteNow: [f('s', 'S'), f('old', 'o')] });
  assert.deepEqual(next, { keep: 'k', old: 'n', s: 'S', fresh: 'f' });
  assert.deepEqual(base, { keep: 'k', old: 'o', del: 'd', gone: 'g' });
});
