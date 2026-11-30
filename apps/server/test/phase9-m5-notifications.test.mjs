// v3 Phase 9 M5 (ADR 0013): the activity feed route (GET /api/books/:b/activity/feed) and the notifications (GET /api/me/notifications,
// POST /api/me/notifications/read), against real servers: shared mode (boot from shared-helpers) and personal mode (a spawned server, like the AI tests).
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AI, BOOK as AI_BOOK, freshLibrary, makeHome, setupProvider, startApp, stopAll } from './ai-helpers.mjs';
import { closeMocks, startProvider, until } from './j03-helpers.mjs';
import { BOOK, OTHER_BOOK, SCENE, boot, closeAll, loadScene } from './shared-helpers.mjs';

after(async () => {
  await stopAll();
  await closeMocks();
  await closeAll();
});

const FEED = `/api/books/${BOOK}/activity/feed`;
const ME = '/api/me/notifications';
const READ = '/api/me/notifications/read';
const COMMENT_TEXT = 'Quince-lantern comment text that must never reach notifications.json.';
const SUGGEST_TEXT = 'Marmot-quartz replacement text that must never reach notifications.json.';
const GHOST = 'book_01S5ZZZZZZZZZZZZZZZZZZZZZZ';

const listOf = async (t, who, q = '') => (await t.call('GET', `${ME}${q}`, { cookie: t.c[who] })).json;
const ofKind = (list, kind) => list.items.filter((i) => i.kind === kind);
const storedFile = async (t) => JSON.parse(await fs.readFile(path.join(t.dir, 'notifications.json'), 'utf8'));
const comment = (t, who, text = COMMENT_TEXT) => t.call('POST', `/api/books/${BOOK}/comments`, { cookie: t.c[who], body: { target: SCENE, line: 15, text } });
/** An author save as `who` followed by a flush, so a receipt with `by` exists. */
async function saveAs(t, who, line) {
  const scene = await loadScene(t, who);
  const r = await t.call('PUT', `/api/books/${BOOK}/scenes/${SCENE}/body`, { cookie: t.c[who], body: { body: `${scene.body}\n${line}\n`, base_sha256: scene.sha256 } });
  assert.equal(r.status, 200, r.text);
  assert.equal((await t.call('POST', `/api/books/${BOOK}/receipts/flush`, { cookie: t.c[who], body: { sceneId: SCENE } })).status, 200);
}

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// the feed
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

describe('shared mode: the activity feed', () => {
  test('members see the same rows (who, action, target, no text); a share link, no session, a bad limit and an unknown book are refused', async () => {
    const t = await boot();
    await saveAs(t, 'editor', 'Quasar-pepper line that is only in the scene.');
    const seen = {};
    for (const who of ['owner', 'editor', 'reviewer', 'viewer']) {
      const r = await t.call('GET', FEED, { cookie: t.c[who] });
      assert.equal(r.status, 200, `${who}: ${r.text}`);
      assert.equal(r.json.enabled, true);
      seen[who] = r.json.rows;
    }
    assert.deepEqual(seen.viewer, seen.owner);
    assert.deepEqual(seen.reviewer, seen.editor);
    const rows = seen.owner;
    assert.ok(rows.length >= 1);
    const row = rows.find((x) => x.who.name === 'The editor');
    assert.ok(row, JSON.stringify(rows));
    assert.equal(row.who.id, t.users.editor.id);
    assert.equal(row.target.kind, 'scene');
    assert.equal(row.target.id, SCENE);
    assert.equal(typeof row.target.label, 'string');
    assert.equal(JSON.stringify(rows).includes('Quasar-pepper'), false, 'no text of the change');
    for (const who of ['share', 'exportShare']) assert.equal((await t.call('GET', FEED, { cookie: t.c[who] })).status, 403, who);
    assert.equal((await t.call('GET', FEED)).status, 401);
    for (const bad of ['0', '201', 'abc', '-1', '1.5', '']) assert.equal((await t.call('GET', `${FEED}?limit=${bad}`, { cookie: t.c.owner })).status, 400, `limit=${bad}`);
    assert.equal((await t.call('GET', `${FEED}?limit=1`, { cookie: t.c.owner })).json.rows.length, 1);
    assert.equal((await t.call('GET', `/api/books/${GHOST}/activity/feed`, { cookie: t.c.owner })).status, 404);
  });

  test('a member limited to other books cannot read the feed of this one', async () => {
    const t = await boot();
    assert.equal((await t.call('PUT', `/api/shared/members/${t.users.editor2.id}`, { cookie: t.c.owner, body: { books: { [OTHER_BOOK]: 'editor' } } })).status, 200);
    assert.equal((await t.call('GET', FEED, { cookie: t.c.editor2 })).status, 403);
  });

  test('with the receipts module off the feed is empty and says so; back on, the rows are there again', async () => {
    const t = await boot();
    await saveAs(t, 'editor', 'Before it is switched off.');
    assert.equal((await t.call('PUT', '/api/profile', { cookie: t.c.owner, body: { modules: { receipts: false } } })).status, 200);
    const off = await t.call('GET', FEED, { cookie: t.c.viewer });
    assert.equal(off.status, 200, off.text);
    assert.deepEqual(off.json, { enabled: false, rows: [] });
    assert.equal((await t.call('GET', `/api/books/${GHOST}/activity/feed`, { cookie: t.c.owner })).status, 404);
    assert.equal((await t.call('PUT', '/api/profile', { cookie: t.c.owner, body: { modules: { receipts: true } } })).status, 200);
    const on = await t.call('GET', FEED, { cookie: t.c.viewer });
    assert.equal(on.json.enabled, true);
    assert.ok(on.json.rows.length >= 1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// notifications written on events (shared mode)
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

describe('shared mode: notifications', () => {
  test('a comment by a reviewer notifies the owner and both editors, not the viewer and not the reviewer; a reply notifies the others, not its writer', async () => {
    const t = await boot();
    const made = await comment(t, 'reviewer');
    assert.equal(made.status, 201, made.text);
    const owner = await until(async () => {
      const l = await listOf(t, 'owner');
      return ofKind(l, 'comment').length === 1 ? l : null;
    }, 'the owner notification');
    assert.deepEqual([owner.items[0].book, owner.items[0].ref, owner.items[0].read], [BOOK, made.json.id, false]);
    for (const who of ['editor', 'editor2']) assert.equal(ofKind(await listOf(t, who), 'comment').length, 1, who);
    for (const who of ['viewer', 'reviewer']) assert.equal((await listOf(t, who)).items.length, 0, `${who} is not told`);

    const reply = await t.call('POST', `/api/books/${BOOK}/comments/${made.json.id}/replies`, { cookie: t.c.editor, body: { text: 'A reply.' } });
    assert.equal(reply.status, 200, reply.text);
    await until(async () => ofKind(await listOf(t, 'owner'), 'comment').length === 2, 'the reply notification');
    assert.equal(ofKind(await listOf(t, 'editor2'), 'comment').length, 2);
    assert.equal(ofKind(await listOf(t, 'editor'), 'comment').length, 1, 'the one who replied is not told of their own reply');
    assert.equal((await listOf(t, 'reviewer')).items.length, 0);
  });

  test('a comment by an editor notifies the owner and the other editor, never the editor who wrote it', async () => {
    const t = await boot();
    assert.equal((await comment(t, 'editor')).status, 201);
    await until(async () => ofKind(await listOf(t, 'owner'), 'comment').length === 1, 'the owner notification');
    assert.equal(ofKind(await listOf(t, 'editor2'), 'comment').length, 1);
    assert.equal((await listOf(t, 'editor')).items.length, 0);
  });

  test('a suggestion notifies owners and editors with kind suggestion and its id', async () => {
    const t = await boot();
    const scene = await loadScene(t, 'reviewer');
    const at = scene.body.indexOf('ferry');
    assert.ok(at >= 0);
    const made = await t.call('POST', `/api/books/${BOOK}/suggestions`, { cookie: t.c.reviewer, body: { target: SCENE, proposedText: scene.body.replace('ferry', SUGGEST_TEXT), rationale: 'Because.' } });
    assert.equal(made.status, 201, made.text);
    const l = await until(async () => {
      const x = await listOf(t, 'owner');
      return ofKind(x, 'suggestion').length === 1 ? x : null;
    }, 'the suggestion notification');
    assert.equal(ofKind(l, 'suggestion')[0].ref, made.json.id);
    assert.equal(ofKind(await listOf(t, 'editor'), 'suggestion').length, 1);
    assert.equal(ofKind(await listOf(t, 'viewer'), 'suggestion').length, 0);
  });

  test('a member limited to other books, or only a viewer of this one, is not notified', async () => {
    const t = await boot();
    assert.equal((await t.call('PUT', `/api/shared/members/${t.users.editor2.id}`, { cookie: t.c.owner, body: { books: { [OTHER_BOOK]: 'editor' } } })).status, 200);
    assert.equal((await comment(t, 'reviewer')).status, 201);
    await until(async () => ofKind(await listOf(t, 'owner'), 'comment').length === 1, 'the owner notification');
    assert.equal(ofKind(await listOf(t, 'editor'), 'comment').length, 1);
    assert.equal((await listOf(t, 'editor2')).items.length, 0, 'no role on this book: nothing');
    // a limited member with a viewer role on the book is not an owner or editor of it either
    assert.equal((await t.call('PUT', `/api/shared/members/${t.users.editor2.id}`, { cookie: t.c.owner, body: { books: { [BOOK]: 'viewer' } } })).status, 200);
    assert.equal((await comment(t, 'reviewer')).status, 201);
    await until(async () => ofKind(await listOf(t, 'owner'), 'comment').length === 2, 'the second notification');
    assert.equal((await listOf(t, 'editor2')).items.length, 0, 'a viewer of the book is not told');
  });

  test('a refused write (a viewer commenting) notifies nobody', async () => {
    const t = await boot();
    assert.equal((await comment(t, 'viewer')).status, 403);
    assert.equal((await t.call('POST', `/api/books/${BOOK}/comments`, { cookie: t.c.reviewer, body: { target: SCENE, text: 'no line' } })).status < 300, false);
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(ofKind(await listOf(t, 'owner'), 'comment').length, 0);
  });

  test('a share link being opened notifies every owner (not the editors), with the share id and the book', async () => {
    const t = await boot();
    const before = ofKind(await listOf(t, 'owner'), 'share-opened').length; // the two shares boot() opened
    assert.equal(before, 2);
    const sh = await t.call('POST', '/api/shared/shares', { cookie: t.c.owner, body: { book: BOOK, scope: 'read', expires_days: 7 } });
    assert.equal(sh.status, 201, sh.text);
    const token = sh.json.link.split('#token=')[1];
    assert.equal((await t.call('POST', '/api/auth/share', { body: { token: 'x'.repeat(43) } })).status, 410);
    assert.equal((await listOf(t, 'owner')).items.length, 2, 'a bad link notifies nobody');
    assert.equal((await t.call('POST', '/api/auth/share', { body: { token } })).status, 200);
    const l = await until(async () => {
      const x = await listOf(t, 'owner');
      return ofKind(x, 'share-opened').length === 3 ? x : null;
    }, 'the share-opened notification');
    assert.deepEqual([l.items[0].kind, l.items[0].book, l.items[0].ref], ['share-opened', BOOK, sh.json.share.id]);
    assert.equal((await listOf(t, 'editor')).items.length, 0);
  });

  test('notifications.json holds ids only: the closed key list, and none of the comment or suggestion text', async () => {
    const t = await boot();
    await comment(t, 'reviewer');
    await until(async () => ofKind(await listOf(t, 'owner'), 'comment').length === 1, 'the owner notification');
    const raw = await fs.readFile(path.join(t.dir, 'notifications.json'), 'utf8');
    assert.equal(raw.includes('Quince-lantern'), false);
    const file = JSON.parse(raw);
    for (const items of Object.values(file.users)) for (const item of items) assert.deepEqual(Object.keys(item).sort(), ['at', 'book', 'id', 'kind', 'read', 'ref']);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// the routes (shared mode)
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

describe('shared mode: GET /api/me/notifications and POST /api/me/notifications/read', () => {
  test('GET returns the caller\'s own items with the book title and the unread count; limit and unread filter; bad parameters are 400', async () => {
    const t = await boot();
    assert.deepEqual(await listOf(t, 'viewer'), { items: [], unread: 0 });
    for (let i = 0; i < 3; i += 1) assert.equal((await comment(t, 'reviewer', `${COMMENT_TEXT} ${i}`)).status, 201);
    await until(async () => ofKind(await listOf(t, 'editor'), 'comment').length === 3, 'three notifications');
    const all = await listOf(t, 'editor');
    assert.equal(all.unread, 3);
    assert.ok(all.items.every((i) => i.book_title === 'The Salt Orchard' && i.book === BOOK));
    assert.deepEqual(Object.keys(all.items[0]).sort(), ['at', 'book', 'book_title', 'id', 'kind', 'read', 'ref']);
    assert.equal((await listOf(t, 'editor', '?limit=2')).items.length, 2);
    assert.equal((await listOf(t, 'editor', '?limit=2')).unread, 3, 'unread counts all of them');
    for (const q of ['?limit=0', '?limit=201', '?limit=x', '?unread=2', '?unread=yes']) assert.equal((await t.call('GET', `${ME}${q}`, { cookie: t.c.editor })).status, 400, q);
    // each member sees only their own
    assert.equal((await listOf(t, 'owner', '?unread=1')).items.every((i) => i.read === false), true);
    assert.equal((await listOf(t, 'reviewer')).items.length, 0);
  });

  test('a share link and a signed-out caller are refused on GET and POST', async () => {
    const t = await boot();
    for (const who of ['share', 'exportShare']) {
      assert.equal((await t.call('GET', ME, { cookie: t.c[who] })).status, 403, who);
      assert.equal((await t.call('POST', READ, { cookie: t.c[who], body: { all: true } })).status, 403, who);
    }
    assert.equal((await t.call('GET', ME)).status, 401);
    assert.equal((await t.call('POST', READ, { body: { all: true } })).status, 401);
  });

  test('POST read: ids marks those, all marks everything, the answer counts what changed; bad bodies and missing write headers are refused', async () => {
    const t = await boot();
    for (let i = 0; i < 3; i += 1) await comment(t, 'reviewer');
    await until(async () => ofKind(await listOf(t, 'editor'), 'comment').length === 3, 'three notifications');
    const [a, b, c] = (await listOf(t, 'editor')).items.map((i) => i.id);
    const one = await t.call('POST', READ, { cookie: t.c.editor, body: { ids: [a] } });
    assert.deepEqual([one.status, one.json], [200, { ok: true, changed: 1 }]);
    assert.equal((await listOf(t, 'editor')).unread, 2);
    assert.deepEqual((await t.call('POST', READ, { cookie: t.c.editor, body: { ids: [a, 'ntf_000000000000'] } })).json, { ok: true, changed: 0 }, 'already read and unknown ids change nothing');
    assert.equal((await listOf(t, 'owner')).unread, 3 + 2, 'the owner is not affected (3 comments and the 2 share links of boot)');
    const own = await t.call('POST', READ, { cookie: t.c.owner, body: { ids: [b, c] } });
    assert.equal(own.json.changed, 0, 'another member\'s ids are not theirs to mark');
    assert.equal((await listOf(t, 'editor')).unread, 2);
    const every = await t.call('POST', READ, { cookie: t.c.editor, body: { all: true } });
    assert.deepEqual(every.json, { ok: true, changed: 2 });
    assert.deepEqual([(await listOf(t, 'editor')).unread, (await listOf(t, 'editor', '?unread=1')).items.length], [0, 0]);
    for (const bad of [{}, { ids: 'a' }, { ids: [1] }, { all: false }, { ids: Array.from({ length: 201 }, (_, i) => `ntf_${i}`) }, []]) {
      assert.equal((await t.call('POST', READ, { cookie: t.c.editor, body: bad })).status, 400, JSON.stringify(bad).slice(0, 40));
    }
    assert.equal((await t.call('POST', READ, { cookie: t.c.editor, body: '{ nope' })).status, 400);
    assert.equal((await t.call('POST', READ, { cookie: t.c.editor, body: { all: true }, guard: false })).status, 403);
  });

  test('items about a book the member can no longer reach are left out of the list', async () => {
    const t = await boot();
    await comment(t, 'reviewer');
    await until(async () => ofKind(await listOf(t, 'editor2'), 'comment').length === 1, 'the notification');
    assert.equal((await t.call('PUT', `/api/shared/members/${t.users.editor2.id}`, { cookie: t.c.owner, body: { books: { [OTHER_BOOK]: 'editor' } } })).status, 200);
    assert.deepEqual(await listOf(t, 'editor2'), { items: [], unread: 0 }, 'left out of the list and of the unread count');
    assert.equal((await listOf(t, 'editor')).items.length, 1, 'others still see it');
  });

  test('removing a member deletes their notifications and leaves the others\'', async () => {
    const t = await boot();
    await comment(t, 'reviewer');
    await until(async () => ofKind(await listOf(t, 'editor2'), 'comment').length === 1, 'the notification');
    // the notification is saved in the background: wait for the file, not just the in-memory list
    await until(async () => Boolean((await storedFile(t).catch(() => null))?.users?.[t.users.editor2.id]), 'stored for editor2');
    assert.equal((await t.call('DELETE', `/api/shared/members/${t.users.editor2.id}`, { cookie: t.c.editor, body: {} })).status, 403, 'an editor cannot remove anyone');
    assert.ok((await storedFile(t)).users[t.users.editor2.id], 'a refused removal deletes nothing');
    assert.equal((await t.call('DELETE', `/api/shared/members/${t.users.editor2.id}`, { cookie: t.c.owner })).status, 200);
    const after = await storedFile(t);
    assert.equal(after.users[t.users.editor2.id], undefined);
    assert.ok(after.users[t.users.owner.id].length >= 1);
    assert.ok(after.users[t.users.editor.id].length >= 1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// personal mode
// ---------------------------------------------------------------------------------------------------------------------------------------------------------

const REPLY = 'Kestrel-lantern reply text that must never be stored in notifications.json.';

describe('personal mode', () => {
  test('a finished AI run makes one "ai-run" notification for "local"; the file holds ids only; mark read works', async () => {
    const mock = await startProvider({ reply: REPLY });
    const library = await freshLibrary();
    const home = await makeHome();
    const app = await startApp({ library, home });
    await setupProvider(app, { baseUrl: mock.baseUrl, model: 'llama3' });
    assert.deepEqual((await app.get(ME)).json, { items: [], unread: 0 });
    const pv = (await app.post(AI.context(), { task: 'chat', files: [], instruction: 'Zebra-quartz instruction.' })).json;
    const sent = await app.post(AI.send(), { contextId: pv.contextId });
    assert.equal(sent.status, 200, sent.text);
    const list = await until(async () => {
      const r = (await app.get(ME)).json;
      return r.items.length === 1 ? r : null;
    }, 'the ai-run notification');
    const run = (await app.get(`/api/books/${AI_BOOK}/ai/runs`)).json.runs[0];
    assert.deepEqual([list.items[0].kind, list.items[0].book, list.items[0].ref, list.items[0].read, list.unread], ['ai-run', AI_BOOK, run.id, false, 1]);
    assert.equal(list.items[0].book_title, 'The Salt Orchard');
    const file = path.join(home.configDir, 'notifications.json');
    const raw = await fs.readFile(file, 'utf8');
    assert.equal(raw.includes('Kestrel-lantern'), false);
    assert.equal(raw.includes('Zebra-quartz'), false);
    assert.deepEqual(Object.keys(JSON.parse(raw).users), ['local']);
    const marked = await app.post(READ, { ids: [list.items[0].id] });
    assert.deepEqual([marked.status, marked.json], [200, { ok: true, changed: 1 }]);
    assert.deepEqual((await app.get(`${ME}?unread=1`)).json, { items: [], unread: 0 });
    assert.equal((await app.get(`${ME}?limit=0`)).status, 400);
    assert.equal((await app.post(READ, {})).status, 400);
    await app.stop();
  });

  test('a failed run makes no notification; the feed route answers in personal mode', async () => {
    const library = await freshLibrary();
    const app = await startApp({ library, home: await makeHome() });
    await setupProvider(app, { baseUrl: 'http://127.0.0.1:1', model: 'llama3' }); // nothing listens there
    const pv = (await app.post(AI.context(), { task: 'chat', files: [], instruction: 'Hello.' })).json;
    const sent = await app.post(AI.send(), { contextId: pv.contextId });
    assert.notEqual(sent.status, 200, 'the provider is gone, so the send fails');
    assert.deepEqual((await app.get(ME)).json, { items: [], unread: 0 });
    const feed = await app.get(`/api/books/${AI_BOOK}/activity/feed`);
    assert.equal(feed.status, 200, feed.text);
    assert.equal(feed.json.enabled, true);
    assert.ok(Array.isArray(feed.json.rows));
    await app.stop();
  });

  test('a damaged notifications.json is 503 NOTIFICATIONS_DAMAGED on GET and POST, and is left as it is', async () => {
    const library = await freshLibrary();
    const home = await makeHome();
    await fs.mkdir(home.configDir, { recursive: true });
    const file = path.join(home.configDir, 'notifications.json');
    await fs.writeFile(file, '{ this is not json');
    const app = await startApp({ library, home });
    const got = await app.get(ME);
    assert.equal(got.status, 503, got.text);
    assert.equal(got.json.code, 'NOTIFICATIONS_DAMAGED');
    const posted = await app.post(READ, { all: true });
    assert.equal(posted.status, 503, posted.text);
    assert.equal(posted.json.code, 'NOTIFICATIONS_DAMAGED');
    assert.equal(await fs.readFile(file, 'utf8'), '{ this is not json');
    await app.stop();
  });
});
