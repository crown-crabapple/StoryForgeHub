// Library sync UI: the pure model, the two settings sections and the Sync panel parts (render level: no browser, no network).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
const html = (el) => renderToStaticMarkup(el);
const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/sync/sync-model.js', '/src/sync/SyncSettings.jsx', '/src/sync/SyncKeysSettings.jsx', '/src/sync/SyncDialog.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
  m.settings = await vite.ssrLoadModule('/src/ai/SettingsView.jsx');
  m.routes = await vite.ssrLoadModule('/src/routes.js');
});
after(async () => {
  await vite?.close();
});

const PLAN = {
  server: { url: 'host.test', user: { username: 'ann', display_name: 'Ann' } },
  books: [
    { id: 'b1', title: 'Harbour', slug: 'harbour', role: 'owner', where: 'both', can_push: true, plan_id: 'p1', counts: { push: 3, pull: 0, delete_local: 0, delete_remote: 0, conflict: 1, blocked: 0 }, items: [{ path: 'scenes/a.md', action: 'conflict', conflict: true }, { path: 'x.md', action: 'push' }] },
    { id: 'b2', title: 'Quiet', slug: 'quiet', role: 'viewer', where: 'both', can_push: false, plan_id: 'p2', counts: { push: 0, pull: 2, delete_local: 1, delete_remote: 0, conflict: 1, blocked: 0 }, items: [{ path: 'c.md', action: 'conflict', conflict: true }] },
    { id: 'b3', title: 'Same', slug: 'same', role: 'owner', where: 'both', can_push: true, plan_id: 'p3', counts: { push: 0, pull: 0, delete_local: 0, delete_remote: 0, conflict: 0, blocked: 0 }, items: [] },
    { id: 'b4', title: 'Mine only', where: 'local-only', can_upload: true, can_push: true, counts: {}, items: [] },
    { id: 'b5', title: 'Theirs only', where: 'server-only', can_pull_new: true, counts: {}, items: [] },
  ],
};

describe('the model', () => {
  test('preview rows say what each book would send, get and need', () => {
    const rows = m.previewRows(PLAN);
    assert.deepEqual([rows[0].send, rows[0].get, rows[0].needs], ['3 files', 'none', '1 conflict']);
    assert.deepEqual([rows[1].send, rows[1].get, rows[1].needs, rows[1].pullOnly], ['pull only', '3 files', '1 conflict', true]);
    assert.deepEqual([rows[2].send, rows[2].get, rows[2].needs, rows[2].selectable], ['none', 'none', 'none', false]);
    assert.equal(rows[3].send, 'new book');
    assert.equal(rows[4].get, 'new book');
  });
  test('books on both sides with something to do are ticked; one-sided books are not', () => {
    assert.deepEqual(m.defaultSelection(PLAN), ['b1', 'b2']);
    assert.equal(m.previewRows(PLAN)[3].selected, false);
  });
  test('toggling ticks only a selectable book', () => {
    assert.deepEqual(m.toggleSelection(['b1'], 'b4', true, PLAN), ['b1', 'b4']);
    assert.deepEqual(m.toggleSelection(['b1'], 'b3', true, PLAN), ['b1']);
    assert.deepEqual(m.toggleSelection(['b1', 'b4'], 'b1', false, PLAN), ['b4']);
  });
  test('the label counts the books', () => {
    assert.equal(m.syncLabel(0), 'Sync 0 books');
    assert.equal(m.syncLabel(1), 'Sync 1 book');
    assert.equal(m.syncLabel(3), 'Sync 3 books');
    assert.equal(m.selectedCount(['b1', 'b3', 'b4'], PLAN), 2);
  });
  test('the run request carries plan ids, choices for ticked books and the one-sided books', () => {
    let res = m.resolve({}, 'b1', 'scenes/a.md', 'mine');
    res = m.resolve(res, 'b2', 'c.md', 'mine'); // not allowed: a pull-only book
    res = m.resolve(res, 'b2', 'd.md', 'server');
    res = m.resolve(res, 'b3', 'z.md', 'server'); // not ticked
    assert.deepEqual(m.buildRunRequest(PLAN, ['b1', 'b2', 'b4', 'b5'], res), {
      books: [
        { id: 'b1', plan_id: 'p1' },
        { id: 'b2', plan_id: 'p2' },
      ],
      resolutions: { b1: { 'scenes/a.md': 'mine' }, b2: { 'd.md': 'server' } },
      pull_new: ['b5'],
      push_new: ['b4'],
    });
    assert.equal(m.resolve(res, 'b1', 'scenes/a.md', 'later').b1, undefined);
  });
  test('conflicts come only from books on both sides', () => {
    assert.deepEqual(
      m.conflictsOf(PLAN).map((c) => [c.book.id, c.path]),
      [
        ['b1', 'scenes/a.md'],
        ['b2', 'c.md'],
      ],
    );
  });
  test('error and result text', () => {
    assert.equal(m.errorText(409, { code: 'PLAN_CHANGED' }), 'Something changed since the preview. Check again.');
    for (const code of ['BAD_URL', 'BAD_KEY', 'TOKEN', 'UNREACHABLE', 'KEY_LOCKED', 'NOT_CONNECTED']) assert.ok(m.errorText(400, { code }).length > 10);
    assert.equal(m.errorText(500, { message: 'Boom' }), 'Boom');
    assert.equal(m.resultLine({ title: 'A', ok: true, pushed: 2, pulled: 0, conflicts_left: 1 }).text, 'sent 2 files, got none, 1 conflict left to decide');
    assert.equal(m.resultLine({ title: 'A', ok: false, code: 'UNREACHABLE' }).ok, false);
    assert.match(m.resultLine({ title: 'A', ok: false, code: 'FOLDER_EXISTS' }).text, /folder name/);
    assert.equal(m.resultLine({ title: 'A', ok: false, code: 'ROLE' }).text, 'Your role on the server does not allow this.');
    assert.equal(m.resultLine({ title: 'A', ok: false, code: 'HTTP_500' }).text, 'Not synced (HTTP_500).');
    assert.equal(m.resultLine({ title: 'A', ok: false }).text, 'Not synced.');
    assert.equal(m.resultLine({ title: 'A', ok: false, code: 'HTTP_500', message: 'E101 book.md: bad' }).text, 'Not synced (HTTP_500). The server said: E101 book.md: bad');
    assert.equal(m.resultSummary([{ ok: true }, { ok: false }]), 'Synced 1 book; 1 book could not be synced.');
    assert.equal(m.resultSummary([{ ok: true, conflicts_left: 2 }]), 'Synced 1 book. 2 conflicts left to decide.');
  });
  test('headline and last sync', () => {
    assert.equal(m.headline(PLAN.server, { key_name: 'My laptop' }), 'host.test · signed in as Ann · key My laptop');
    assert.deepEqual(m.lastSync({ books: { a: { last_sync: '2026-11-01T10:00:00Z' }, b: { last_sync: '2026-11-03T10:00:00Z' }, c: {} } }), { count: 2, latest: '2026-11-03T10:00:00Z' });
  });
});

describe('the settings sections are visible in the right mode', () => {
  const keys = (user, mode) => m.settings.settingsSections(user, mode).map((s) => s.key);
  test('personal mode: Sync with a server, no Sync keys', () => {
    assert.ok(keys(null, 'personal').includes('sync'));
    assert.ok(!keys(null, 'personal').includes('sync-keys'));
  });
  test('shared mode: Sync keys for any signed-in member, no client section', () => {
    for (const role of ['owner', 'author', 'viewer']) {
      const k = keys({ role }, 'shared');
      assert.ok(k.includes('sync-keys'), role);
      assert.ok(!k.includes('sync'), role);
    }
    assert.ok(!keys(null, 'shared').includes('sync-keys'));
  });
  test('the routes exist', () => {
    assert.deepEqual(m.routes.parseRoute('/settings/sync'), { name: 'settings', section: 'sync' });
    assert.deepEqual(m.routes.parseRoute('/settings/sync-keys'), { name: 'settings', section: 'sync-keys' });
  });
});

describe('Sync with a server (client settings)', () => {
  test('not connected: address, key (password) and Connect', () => {
    const out = html(h(m.SyncSettingsView, { config: { connected: false, url: null, user: null, key_name: null, books: {} } }));
    assert.match(out, /Server address/);
    assert.match(out, /type="password"/);
    assert.match(text(out), /Connect/);
    assert.deepEqual(audit(out), []);
    assert.deepEqual(audit(html(h(m.SyncSettingsView, { config: { connected: false, books: {} }, error: 'The server could not be reached.' }))), []);
  });
  test('connected: server, user, key and a Disconnect with its confirmation', () => {
    const config = { connected: true, url: 'host.test', user: { username: 'ann', display_name: 'Ann' }, key_name: 'My laptop', books: { a: { last_sync: '2026-11-03T10:00:00Z' } } };
    const out = html(h(m.SyncSettingsView, { config }));
    const t = text(out);
    assert.match(t, /host\.test/);
    assert.match(t, /Ann/);
    assert.match(t, /My laptop/);
    assert.match(t, /2026-11-03/);
    assert.doesNotMatch(out, /type="password"/);
    assert.deepEqual(audit(out), []);
    const confirm = html(h(m.SyncSettingsView, { config, confirming: true }));
    assert.deepEqual(audit(confirm), []);
    assert.match(text(confirm), /Disconnect from the server\?/);
  });
});

describe('Sync keys (host settings)', () => {
  const data = {
    keys: [
      { id: 'k1', name: 'My laptop', created: '2026-11-01T09:00:00Z', last_used: null, revoked: false },
      { id: 'k2', name: 'Old', created: '2026-10-01T09:00:00Z', last_used: '2026-10-05T09:00:00Z', revoked: true },
    ],
  };
  test('lists keys with dates and a revoked badge; Revoke only on live keys', () => {
    const out = html(h(m.SyncKeysView, { data }));
    const t = text(out);
    assert.match(t, /My laptop/);
    assert.match(t, /Last used never/);
    assert.match(t, /Last used 2026-10-05/);
    assert.match(t, /Revoked/);
    assert.match(out, /aria-label="Revoke My laptop"/);
    assert.doesNotMatch(out, /aria-label="Revoke Old"/);
    assert.match(out, /value="My laptop"/);
    assert.deepEqual(audit(out), []);
  });
  test('a new key is shown once with a Copy button and the warning', () => {
    const out = html(h(m.SyncKeysView, { data, made: { key: 'sfs_abc' } }));
    assert.match(out, /value="sfs_abc"/);
    assert.match(text(out), /Copy this key now\. It is not shown again\./);
    assert.match(text(out), /Copy key/);
    assert.doesNotMatch(html(h(m.SyncKeysView, { data })), /sfs_abc/);
    assert.deepEqual(audit(out), []);
  });
  test('revoke asks first', () => {
    const out = html(h(m.SyncKeysView, { data, revoking: data.keys[0] }));
    assert.match(text(out), /Revoke My laptop\?/);
    assert.deepEqual(audit(out), []);
  });
});

describe('the Sync panel', () => {
  const noLoad = ({ book, path, choice, onChoose }) => h(m.ConflictItem, { key: `${book.id}:${path}`, book, path, choice, onChoose });
  const panel = (props) => html(h('div', null, h(m.SyncPanel, { plan: PLAN, config: { key_name: 'My laptop' }, selected: ['b1', 'b2'], renderConflict: noLoad, ...props })));
  test('preview: headline, table, checkboxes, the conflicts and the Sync button', () => {
    const out = panel({ stage: 'preview' });
    const t = text(out);
    assert.match(t, /host\.test · signed in as Ann · key My laptop/);
    for (const col of ['Book', 'Send to server', 'Get from server', 'Needs you']) assert.match(t, new RegExp(col));
    assert.match(t, /pull only/);
    assert.match(t, /Changed here and on the server since the last sync\./);
    assert.match(t, /Keep mine/);
    assert.match(t, /Keep server's/);
    assert.match(t, /Decide later/);
    assert.match(t, /The version you don't keep stays in Undo\./);
    assert.match(t, /Sync 2 books/);
    assert.equal((out.match(/type="checkbox"/g) ?? []).length, 5);
    assert.deepEqual(audit(out), []);
  });
  test('Keep mine is disabled for a book that cannot send', () => {
    const out = html(h(m.ConflictItem, { book: PLAN.books[1], path: 'c.md' }));
    assert.match(out, /disabled=""[^>]*>\s*Keep mine/);
    assert.doesNotMatch(html(h(m.ConflictItem, { book: PLAN.books[0], path: 'a.md' })), /disabled=""/);
  });
  test('the chosen side is pressed', () => {
    const out = html(h(m.ConflictItem, { book: PLAN.books[0], path: 'a.md', choice: 'server' }));
    assert.match(out, /aria-pressed="true"[^>]*>\s*Keep server/);
  });
  test('an open conflict shows both versions side by side; a non-text file says so', () => {
    const open = html(h(m.ConflictItem, { book: PLAN.books[0], path: 'a.md', open: true, detail: { text: true, mine: 'one\ntwo', server: 'one\nthree' } }));
    assert.match(text(open), /On this computer/);
    assert.match(text(open), /On the server/);
    const bin = html(h(m.ConflictItem, { book: PLAN.books[0], path: 'a.png', open: true, detail: { text: false, mine: null, server: null } }));
    assert.match(text(bin), /This file is not text; compare it outside Larry/);
    assert.match(text(bin), /Keep mine/);
    assert.deepEqual(audit(html(h('ul', null, h(m.ConflictItem, { book: PLAN.books[0], path: 'a.md', open: true, detail: { text: true, mine: 'a', server: 'b' } })))), []);
  });
  test('loading, error and done stages', () => {
    assert.match(text(panel({ stage: 'loading', plan: null })), /Checking what has changed/);
    const err = panel({ stage: 'error', plan: null, error: 'Something changed since the preview. Check again.' });
    assert.match(text(err), /Check again/);
    assert.deepEqual(audit(err), []);
    const done = panel({
      stage: 'done',
      results: [
        { id: 'b1', title: 'Harbour', ok: true, pushed: 3, pulled: 0, conflicts_left: 1 },
        { id: 'b2', title: 'Quiet', ok: false, code: 'UNREACHABLE' },
      ],
    });
    assert.match(text(done), /Synced 1 book; 1 book could not be synced\. 1 conflict left to decide\./);
    assert.match(text(done), /Harbour : sent 3 files, got none, 1 conflict left to decide/);
    assert.match(text(done), /Close/);
    assert.deepEqual(audit(done), []);
  });
  test('Sync is disabled with nothing ticked', () => {
    assert.match(panel({ stage: 'preview', selected: [] }), /disabled=""[^>]*>Sync 0 books/);
  });
});
