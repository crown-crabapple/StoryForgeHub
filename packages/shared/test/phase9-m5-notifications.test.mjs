// Phase 9 M5: the notifications store: per user, bounded, newest first, text-free, and never overwritten when damaged.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NOTIFICATIONS_MAX_PER_USER, NOTIFICATION_KINDS, notificationProblem, openNotifications } from '../src/index.mjs';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-notif-'));
const uid = (n) => `usr_${String(n).padStart(26, '0')}`;
const bid = (n) => `book_${String(n).padStart(26, '0')}`;
const A = uid(1);
const B = uid(2);
const BOOK = bid(1);
const file = (dir) => path.join(dir, 'notifications.json');
const item = (extra = {}) => ({ kind: 'comment', book: BOOK, ref: 'cmt_1', ...extra });

test('add then list: newest first, defaults filled in, survives a reopen', async () => {
  const dir = tmp();
  const s = await openNotifications(dir);
  assert.deepEqual(s.list(A), { ok: true, items: [], unread: 0 });
  const first = await s.add(A, item());
  assert.equal(first.ok, true, JSON.stringify(first));
  assert.match(first.item.id, /^ntf_[0-9a-f]{12}$/);
  assert.equal(new Date(first.item.at).toISOString(), first.item.at);
  assert.equal(first.item.read, false);
  assert.equal(fs.existsSync(file(dir)), true);
  const second = await s.add(A, item({ kind: 'ai-run', ref: 'run_1' }));
  const listed = s.list(A).items;
  assert.deepEqual(listed.map((x) => x.id), [second.item.id, first.item.id]);
  assert.deepEqual(s.list(A, { limit: 1 }).items.map((x) => x.id), [second.item.id]);
  assert.deepEqual((await openNotifications(dir)).list(A).items, listed);
  assert.deepEqual(s.list(B).items, []);
  s.list(A).items[0].ref = 'changed';
  assert.equal(s.list(A).items[0].ref, 'run_1', 'copies are returned');
});

test('unread count and unreadOnly', async () => {
  const s = await openNotifications(tmp());
  const a = await s.add(A, item());
  await s.add(A, item({ read: true }));
  await s.add(A, item());
  await s.add(B, item());
  assert.equal(s.list(A).unread, 2);
  assert.equal(s.list(B).unread, 1);
  assert.equal(s.list(A, { unreadOnly: true }).items.length, 2);
  const limited = s.list(A, { unreadOnly: true, limit: 1 });
  assert.equal(limited.items.length, 1);
  assert.equal(limited.unread, 2, 'unread counts all of them');
  assert.equal(s.list(A).items.at(-1).id, a.item.id);
});

test('at most 200 items per user; the oldest are dropped', async () => {
  const s = await openNotifications(tmp());
  const ids = [];
  for (let i = 0; i < NOTIFICATIONS_MAX_PER_USER + 3; i += 1) ids.push((await s.add(A, item({ ref: `c${i}` }))).item.id);
  const items = s.list(A).items;
  assert.equal(NOTIFICATIONS_MAX_PER_USER, 200);
  assert.equal(items.length, 200);
  assert.equal(items[0].id, ids.at(-1));
  assert.equal(items.at(-1).id, ids[3]);
  await s.add(B, item());
  assert.equal(s.list(A).items.length, 200, 'another user does not touch the cap');
});

test('at most 1000 users: the 1001st is FULL, existing users still work', async () => {
  const s = await openNotifications(tmp());
  const owners = Array.from({ length: 1000 }, (_, i) => uid(i + 1));
  assert.deepEqual(await s.addMany(owners, item()), { ok: true, count: 1000 });
  const extra = uid(5000);
  assert.equal((await s.add(extra, item())).code, 'FULL');
  assert.equal((await s.addMany([extra], item())).code, 'FULL');
  assert.equal((await s.addMany([owners[0], extra], item())).code, 'FULL');
  assert.equal(s.list(owners[0]).items.length, 1, 'a refused addMany stores nothing');
  assert.equal((await s.add(owners[0], item())).ok, true);
  assert.equal((await s.addMany([owners[1], owners[2]], item())).count, 2);
});

test('an item with an unknown key is refused, and nothing is stored', async () => {
  const dir = tmp();
  const s = await openNotifications(dir);
  for (const extra of [{ message: 'hi' }, { title: 'x' }, { text: 'x' }, { name: 'Ann' }, { owner: A }]) {
    const r = await s.add(A, item(extra));
    assert.equal(r.ok, false, JSON.stringify(extra));
    assert.equal(r.code, 'BAD_ARGS');
    assert.equal((await s.addMany([A], item(extra))).code, 'BAD_ARGS');
  }
  assert.deepEqual(s.list(A).items, []);
  assert.equal(fs.existsSync(file(dir)), false);
});

test('shape checks: every field refuses bad values, kind/book/ref are required', async () => {
  const dir = tmp();
  const s = await openNotifications(dir);
  const bad = [
    { id: 'ntf_1' }, { id: 'NTF_000000000001' }, { id: 'exp_000000000001' }, { id: 5 },
    { at: 'yesterday' }, { at: '2026-11-01' }, { at: 5 },
    { kind: 'email' }, { kind: 'COMMENT' }, { kind: null },
    { book: 'my-book' }, { book: 'book_short' }, { book: 'book_0000000000000000000000000a' }, { book: 'book_0000000000000000000000000U' }, { book: '' }, { book: 5 },
    { ref: '' }, { ref: 'a'.repeat(201) }, { ref: 'a\nb' }, { ref: 'a\tb' }, { ref: 'a\u0000b' }, { ref: 'a b' }, { ref: 5 },
    { read: 'no' }, { read: 0 }, { read: null },
  ];
  for (const extra of bad) assert.equal((await s.add(A, item(extra))).ok, false, JSON.stringify(extra));
  for (const k of ['kind', 'book', 'ref']) {
    const i = item();
    delete i[k];
    assert.equal((await s.add(A, i)).ok, false, `${k} is required`);
  }
  assert.equal((await s.add(A, 'text')).ok, false);
  assert.equal((await s.add('someone', item())).code, 'BAD_ARGS');
  assert.equal((await s.add('usr_short', item())).code, 'BAD_ARGS');
  assert.equal((await s.addMany(['someone'], item())).code, 'BAD_ARGS');
  assert.equal((await s.addMany('x', item())).code, 'BAD_ARGS');
  assert.deepEqual(s.list(A).items, []);
  assert.equal(fs.existsSync(file(dir)), false);
  for (const kind of NOTIFICATION_KINDS) assert.equal((await s.add(A, item({ kind }))).ok, true, kind);
  assert.equal((await s.add('local', item({ ref: 'a'.repeat(200), read: true }))).ok, true);
  assert.equal(notificationProblem({ id: 'ntf_0123456789ab', at: '2026-11-01T00:00:00.000Z', read: false, ...item() }), null);
});

test('addMany: one save, owners deduplicated, each owner gets their own id', async () => {
  const dir = tmp();
  const s = await openNotifications(dir);
  assert.deepEqual(await s.addMany([], item()), { ok: true, count: 0 });
  assert.equal(fs.existsSync(file(dir)), false);
  const r = await s.addMany([A, B, A, 'local'], item());
  assert.deepEqual(r, { ok: true, count: 3 });
  const a = s.list(A).items;
  const b = s.list(B).items;
  assert.equal(a.length, 1);
  assert.equal(b.length, 1);
  assert.notEqual(a[0].id, b[0].id);
  assert.equal(a[0].at, b[0].at);
  assert.equal(s.list('local').items.length, 1);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file(dir), 'utf8')).users).sort(), ['local', A, B].sort());
  const before = fs.readFileSync(file(dir), 'utf8');
  await s.addMany([A, B], item({ ref: 'cmt_2' }));
  assert.notEqual(fs.readFileSync(file(dir), 'utf8'), before);
  assert.equal(s.list(A).items.length, 2);
  assert.equal(s.list(B).items.length, 2);
});

test('markRead: some ids, all, and unchanged writes nothing', async () => {
  const dir = tmp();
  const s = await openNotifications(dir);
  const x = (await s.add(A, item({ ref: 'x' }))).item;
  const y = (await s.add(A, item({ ref: 'y' }))).item;
  await s.add(A, item({ ref: 'z' }));
  const other = (await s.add(B, item())).item;
  assert.deepEqual(await s.markRead(A, [x.id, 'ntf_000000000000', other.id]), { ok: true, changed: 1 });
  assert.equal(s.list(A).unread, 2);
  assert.equal(s.list(B).unread, 1, 'another user is untouched');
  const text = fs.readFileSync(file(dir), 'utf8');
  fs.rmSync(file(dir));
  assert.deepEqual(await s.markRead(A, [x.id]), { ok: true, changed: 0 }, 'already read');
  assert.deepEqual(await s.markRead(A, ['ntf_000000000000']), { ok: true, changed: 0 }, 'unknown');
  assert.deepEqual(await s.markRead(A, []), { ok: true, changed: 0 });
  assert.deepEqual(await s.markRead(uid(9), 'all'), { ok: true, changed: 0 });
  assert.equal(fs.existsSync(file(dir)), false, 'no save when nothing changed');
  fs.writeFileSync(file(dir), text);
  assert.deepEqual(await s.markRead(A, 'all'), { ok: true, changed: 2 });
  assert.equal(s.list(A).unread, 0);
  assert.equal(s.list(A).items.find((i) => i.id === y.id).read, true);
  assert.deepEqual(await s.markRead(A, 'all'), { ok: true, changed: 0 });
  assert.equal((await openNotifications(dir)).list(A).unread, 0, 'persisted');
  assert.equal((await s.markRead(A, 'some')).code, 'BAD_ARGS');
  assert.equal((await s.markRead(A, [5])).code, 'BAD_ARGS');
  assert.equal((await s.markRead('someone', 'all')).code, 'BAD_ARGS');
});

test('removeOwner drops one person; a missing owner is fine and writes nothing', async () => {
  const dir = tmp();
  const s = await openNotifications(dir);
  assert.deepEqual(await s.removeOwner(A), { ok: true });
  assert.equal(fs.existsSync(file(dir)), false);
  await s.add(A, item());
  await s.add(B, item());
  assert.deepEqual(await s.removeOwner(A), { ok: true });
  assert.deepEqual(s.list(A).items, []);
  assert.equal(s.list(B).items.length, 1);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(file(dir), 'utf8')).users), [B]);
});

test('removeBook drops every item about a book for every user, and empty users', async () => {
  const dir = tmp();
  const s = await openNotifications(dir);
  assert.deepEqual(await s.removeBook(BOOK), { ok: true });
  assert.equal(fs.existsSync(file(dir)), false);
  await s.add(A, item());
  await s.add(A, item({ book: bid(2), ref: 'keep' }));
  await s.add(B, item());
  assert.deepEqual(await s.removeBook(BOOK), { ok: true });
  assert.deepEqual(s.list(A).items.map((i) => i.ref), ['keep']);
  assert.deepEqual(s.list(B).items, []);
  const users = JSON.parse(fs.readFileSync(file(dir), 'utf8')).users;
  assert.deepEqual(Object.keys(users), [A]);
  assert.deepEqual(await s.removeBook(bid(3)), { ok: true });
});

test('a save failure rolls the in-memory lists back', async () => {
  const base = tmp();
  const dir = path.join(base, 'data');
  fs.mkdirSync(dir);
  const s = await openNotifications(dir);
  const ok = await s.add(A, item());
  const second = await s.add(A, item({ ref: 'second' }));
  assert.equal(ok.ok, true);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.writeFileSync(dir, 'a file where the folder was');
  await assert.rejects(() => s.add(A, item({ ref: 'lost' })));
  await assert.rejects(() => s.add(B, item()));
  await assert.rejects(() => s.addMany([A, B], item()));
  await assert.rejects(() => s.markRead(A, 'all'));
  await assert.rejects(() => s.removeBook(BOOK));
  await assert.rejects(() => s.removeOwner(A));
  assert.deepEqual(s.list(A).items.map((i) => i.id), [second.item.id, ok.item.id]);
  assert.equal(s.list(A).unread, 2);
  assert.deepEqual(s.list(B).items, []);
});

test('a damaged file refuses everything with NOTIFICATIONS_DAMAGED and is never rewritten', async () => {
  const one = { id: 'ntf_000000000001', at: '2026-11-01T00:00:00.000Z', read: false, ...item() };
  const users = (v) => JSON.stringify({ version: 1, users: v });
  const cases = {
    'invalid JSON': '{ not json',
    'empty file': '',
    'wrong top level': '[]',
    'wrong version': JSON.stringify({ version: 2, users: {} }),
    'a bad owner key': users({ someone: [one] }),
    'an item with text': users({ [A]: [{ ...one, message: 'secret' }] }),
    'an item with a bad kind': users({ [A]: [{ ...one, kind: 'email' }] }),
    'an item with a bad book': users({ [A]: [{ ...one, book: 'my-book' }] }),
    'too many items': users({ [A]: Array.from({ length: 201 }, () => one) }),
  };
  for (const [name, text] of Object.entries(cases)) {
    const dir = tmp();
    fs.writeFileSync(file(dir), text);
    const s = await openNotifications(dir);
    assert.equal(s.list(A).code, 'NOTIFICATIONS_DAMAGED', name);
    assert.equal((await s.add(A, item())).code, 'NOTIFICATIONS_DAMAGED', name);
    assert.equal((await s.addMany([A], item())).code, 'NOTIFICATIONS_DAMAGED', name);
    assert.equal((await s.markRead(A, 'all')).code, 'NOTIFICATIONS_DAMAGED', name);
    assert.equal((await s.removeOwner(A)).ok, false, name);
    assert.equal((await s.removeBook(BOOK)).ok, false, name);
    assert.equal(fs.readFileSync(file(dir), 'utf8'), text, `${name}: left as it is`);
  }
  const dir = tmp();
  fs.writeFileSync(file(dir), users({ [A]: [one] }));
  assert.equal((await openNotifications(dir)).list(A).items.length, 1, 'a valid file loads');
});
