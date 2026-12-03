// Archive and restore a book from its card, and the Status of Book details: the pure model (library/archive-model.js, publish/details.js) with a fake fetch. No browser, no network.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
let A; // library/archive-model.js
let D; // publish/details.js
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  A = await vite.ssrLoadModule('/src/library/archive-model.js');
  D = await vite.ssrLoadModule('/src/publish/details.js');
});
after(async () => {
  await vite?.close();
});

const reply = (status, json) => ({ status, ok: status >= 200 && status < 300, json: async () => json });
/** A fake server: GET raw answers `raw`, PUT metadata answers `put`; every call is recorded. */
function fake(raw, put) {
  const calls = [];
  const f = async (url, init = {}) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null, headers: init.headers });
    return init.method === 'PUT' ? put : raw;
  };
  return { f, calls };
}

test('restoreStatus: drafting when the book has words, planning when it has none', () => {
  assert.equal(A.restoreStatus({ word_count: 1200 }), 'drafting');
  assert.equal(A.restoreStatus({ word_count: 0 }), 'planning');
  assert.equal(A.restoreStatus({}), 'planning');
});

test('archiveQuestion names the book and says nothing is deleted', () => {
  assert.equal(A.archiveQuestion('Salt'), 'Archive “Salt”? It is hidden from the library until you restore it. Nothing is deleted.');
});

test('toggleArchived: an active book is archived, quoting the sha256 just read', async () => {
  const { f, calls } = fake(reply(200, { sha256: 'abc' }), reply(200, { ok: true, changed: ['status'], sha256: 'def' }));
  const r = await A.toggleArchived({ id: 'book_1', archived: false, word_count: 50 }, f);
  assert.deepEqual(r, { ok: true });
  assert.equal(calls[0].url, '/api/books/book_1/raw?path=book.md');
  assert.equal(calls[1].url, '/api/books/book_1/metadata');
  assert.equal(calls[1].method, 'PUT');
  assert.equal(calls[1].headers['x-storyforge'], '1');
  assert.deepEqual(calls[1].body, { status: 'archived', base_sha256: 'abc' });
});

test('toggleArchived: an archived book is restored to drafting with words, planning without', async () => {
  for (const [words, status] of [[300, 'drafting'], [0, 'planning']]) {
    const { f, calls } = fake(reply(200, { sha256: 'abc' }), reply(200, { ok: true }));
    await A.toggleArchived({ id: 'book_1', archived: true, word_count: words }, f);
    assert.equal(calls[1].body.status, status);
  }
});

test('toggleArchived: a failed read or save gives a message and never claims success', async () => {
  const unread = fake(reply(404, null), reply(200, {}));
  const r1 = await A.toggleArchived({ id: 'book_1', archived: false }, unread.f);
  assert.equal(r1.ok, false);
  assert.equal(unread.calls.length, 1); // no save without a sha256
  const stale = fake(reply(200, { sha256: 'abc' }), reply(409, { error: 'conflict' }));
  const r2 = await A.toggleArchived({ id: 'book_1', archived: false }, stale.f);
  assert.equal(r2.ok, false);
  assert.match(r2.message, /changed somewhere else/);
  const down = async () => {
    throw new Error('offline');
  };
  assert.equal((await A.toggleArchived({ id: 'book_1', archived: false }, down)).ok, false);
});

test('details: status is read from book.md and sent as a patch only when changed', () => {
  const md = '---\ntitle: T\nstatus: revising\n---\nBody\n';
  assert.deepEqual(D.parseDetails(md, D.STATUS_KEYS), { status: 'revising' });
  const saved = { ...D.parseDetails(md), status: 'revising' };
  assert.deepEqual(D.patchOf(saved, saved), {});
  assert.deepEqual(D.patchOf(saved, { ...saved, status: 'complete' }), { status: 'complete' });
  assert.deepEqual(D.patchOf(saved, { ...saved, status: '' }), {}); // the status cannot be removed
  assert.deepEqual(D.patchOf(D.parseDetails(md), D.parseDetails(md)), {}); // a form without a status sends none
});

test('details: the five statuses are offered and anything else is a problem', () => {
  assert.deepEqual(D.STATUS_OPTIONS.map((o) => o.value), ['planning', 'drafting', 'revising', 'complete', 'archived']);
  assert.deepEqual(D.STATUS_OPTIONS.map((o) => o.label), ['Planning', 'Drafting', 'Revising', 'Complete', 'Archived']);
  assert.equal(D.detailProblems({ status: 'complete' }).status, undefined);
  assert.ok(D.detailProblems({ status: 'finished' }).status);
});
