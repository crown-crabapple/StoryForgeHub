import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncClient, runBookSync, planBook, nextBase } from '../src/index.mjs';
import { startFakeHost, sha, KEY } from './fake-host.mjs';

/** An in-memory local adapter. */
function localFolder(files) {
  const store = new Map(Object.entries(files).map(([p, t]) => [p, Buffer.from(t)]));
  const applied = [];
  return {
    store,
    applied,
    read: async (p) => store.get(p) ?? null,
    apply: async (list) => {
      applied.push(list);
      for (const f of list) {
        const cur = store.has(f.path) ? sha(store.get(f.path)) : null;
        if (cur !== f.base_sha256) return { ok: false, code: 'CONFLICT', path: f.path };
      }
      for (const f of list) {
        if (f.bytes === null) store.delete(f.path);
        else store.set(f.path, f.bytes);
      }
      return { ok: true };
    },
  };
}
const shaOrNull = (b) => (b === undefined ? null : sha(b));
const step = (action, path, local, remote) => ({ path, action, local: shaOrNull(local), remote: shaOrNull(remote) });

async function setup(hostFiles, localFiles) {
  const host = await startFakeHost({ files: hostFiles });
  const client = createSyncClient({ url: host.url, key: KEY });
  return { host, client, local: localFolder(localFiles) };
}

test('push, delete-remote, pull and delete-local in one run', async () => {
  const { host, client, local } = await setup({ 'edit.md': 'h0', 'rm.md': 'r', 'pull.md': 'P', 'dl.md': 'd' }, { 'edit.md': 'L1', 'new.md': 'n', 'pull.md': 'p0', 'dl.md': 'd' });
  try {
    const steps = [
      step('push', 'edit.md', local.store.get('edit.md'), host.store.get('edit.md')),
      step('push', 'new.md', local.store.get('new.md'), undefined),
      step('delete-remote', 'rm.md', undefined, host.store.get('rm.md')),
      step('pull', 'pull.md', local.store.get('pull.md'), host.store.get('pull.md')),
      step('delete-local', 'dl.md', local.store.get('dl.md'), undefined),
    ];
    const res = await runBookSync({ bookId: 'book-1', steps, client, local });
    assert.equal(res.ok, true);
    assert.deepEqual(res.pushed, ['edit.md', 'new.md', 'rm.md']);
    assert.deepEqual(res.pulled, ['pull.md', 'dl.md']);
    assert.deepEqual(res.agreed, { 'edit.md': sha('L1'), 'new.md': sha('n'), 'rm.md': null, 'pull.md': sha('P'), 'dl.md': null });
    assert.equal(host.store.get('edit.md').toString(), 'L1');
    assert.equal(host.store.get('new.md').toString(), 'n');
    assert.equal(host.store.has('rm.md'), false);
    assert.equal(local.store.get('pull.md').toString(), 'P');
    assert.equal(local.store.has('dl.md'), false);
    assert.equal(local.applied.length, 1);
    assert.equal(local.applied[0].find((f) => f.path === 'pull.md').base_sha256, sha('p0'));
  } finally {
    await host.close();
  }
});

test('a plan, a run and nextBase make the second plan empty', async () => {
  const { host, client, local } = await setup({ 'a.md': 'A', 'h.md': 'H' }, { 'a.md': 'A', 'l.md': 'L' });
  try {
    const list = async () => ({
      local: [...local.store].map(([path, b]) => ({ path, sha256: sha(b) })),
      remote: (await client.manifest('book-1')).files,
    });
    const first = await list();
    const plan = planBook({ ...first, base: {}, canPush: true });
    const res = await runBookSync({ bookId: 'book-1', steps: plan.items, client, local });
    assert.equal(res.ok, true);
    const base = nextBase({ base: {}, same: plan.same, agreed: res.agreed, localNow: first.local, remoteNow: first.remote });
    assert.deepEqual(base, { 'a.md': sha('A'), 'h.md': sha('H'), 'l.md': sha('L') });
    const second = planBook({ ...(await list()), base, canPush: true });
    assert.deepEqual(second.items, []);
    assert.deepEqual(second.same, ['a.md', 'h.md', 'l.md']);
  } finally {
    await host.close();
  }
});

test('pushes are split into batches by byte size; an oversized file gets its own batch', async () => {
  const { host, client, local } = await setup({}, { 'a.md': 'aaaa', 'b.md': 'bbbb', 'c.md': 'cc', 'big.md': 'x'.repeat(50), 'd.md': 'd' });
  try {
    const steps = ['a.md', 'b.md', 'c.md', 'big.md', 'd.md'].map((p) => step('push', p, local.store.get(p), undefined));
    const res = await runBookSync({ bookId: 'book-1', steps, client, local, maxBatchBytes: 8 });
    assert.equal(res.ok, true);
    assert.deepEqual(host.state.applies.map((a) => a.files.map((f) => f.path)), [['a.md', 'b.md'], ['c.md'], ['big.md'], ['d.md']]);
    assert.equal(res.pushed.length, 5);
    assert.equal(host.store.size, 5);
  } finally {
    await host.close();
  }
});

test('a host CONFLICT stops with SERVER_CHANGED and reports what succeeded so far; pulls do not run', async () => {
  const { host, client, local } = await setup({ 'b.md': 'moved', 'p.md': 'P' }, { 'a.md': 'aaaa', 'b.md': 'bbbb', 'p.md': 'old' });
  try {
    const steps = [
      step('push', 'a.md', local.store.get('a.md'), undefined),
      step('push', 'b.md', local.store.get('b.md'), Buffer.from('stale-view')), // the host has since moved on
      step('pull', 'p.md', local.store.get('p.md'), host.store.get('p.md')),
    ];
    const res = await runBookSync({ bookId: 'book-1', steps, client, local, maxBatchBytes: 4 });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'SERVER_CHANGED');
    assert.equal(res.path, 'b.md');
    assert.deepEqual(res.pushed, ['a.md']);
    assert.deepEqual(res.agreed, { 'a.md': sha('aaaa') });
    assert.equal(host.store.get('b.md').toString(), 'moved');
    assert.equal(local.applied.length, 0);
    assert.deepEqual(res.pulled, []);
  } finally {
    await host.close();
  }
});

test('a pulled file whose sha is not the planned one is SERVER_CHANGED and nothing is written locally', async () => {
  const { host, client, local } = await setup({ 'p.md': 'now' }, { 'p.md': 'old' });
  try {
    const res = await runBookSync({ bookId: 'book-1', steps: [step('pull', 'p.md', local.store.get('p.md'), Buffer.from('planned'))], client, local });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'SERVER_CHANGED');
    assert.equal(res.path, 'p.md');
    assert.equal(local.applied.length, 0);
    assert.equal(local.store.get('p.md').toString(), 'old');
  } finally {
    await host.close();
  }
});

test('a pulled file that is gone is SERVER_CHANGED; a corrupt one throws BAD_FILE', async () => {
  const { host, client, local } = await setup({ 'c.md': 'C' }, {});
  try {
    const gone = await runBookSync({ bookId: 'book-1', steps: [step('pull', 'gone.md', undefined, Buffer.from('g'))], client, local });
    assert.equal(gone.code, 'SERVER_CHANGED');
    host.state.corrupt.add('c.md');
    await assert.rejects(() => runBookSync({ bookId: 'book-1', steps: [step('pull', 'c.md', undefined, host.store.get('c.md'))], client, local }), (e) => e.code === 'BAD_FILE');
  } finally {
    await host.close();
  }
});

test('a file that changed locally since the plan is LOCAL_CHANGED and nothing is sent', async () => {
  const { host, client, local } = await setup({}, { 'a.md': 'now' });
  try {
    const res = await runBookSync({ bookId: 'book-1', steps: [step('push', 'a.md', Buffer.from('planned'), undefined)], client, local });
    assert.equal(res.code, 'LOCAL_CHANGED');
    assert.equal(host.state.applies.length, 0);
  } finally {
    await host.close();
  }
});

test('a local adapter refusal is returned with pushes kept in agreed', async () => {
  const { host, client, local } = await setup({ 'p.md': 'P' }, { 'a.md': 'A', 'p.md': 'old' });
  try {
    const refuse = { ...local, apply: async () => ({ ok: false, code: 'CONFLICT', path: 'p.md' }) };
    const res = await runBookSync({
      bookId: 'book-1',
      steps: [step('push', 'a.md', local.store.get('a.md'), undefined), step('pull', 'p.md', local.store.get('p.md'), host.store.get('p.md'))],
      client,
      local: refuse,
    });
    assert.deepEqual({ ok: res.ok, code: res.code, path: res.path, pushed: res.pushed, pulled: res.pulled }, { ok: false, code: 'CONFLICT', path: 'p.md', pushed: ['a.md'], pulled: [] });
    assert.deepEqual(res.agreed, { 'a.md': sha('A') });
  } finally {
    await host.close();
  }
});

test('no steps does nothing', async () => {
  const { host, client, local } = await setup({}, {});
  try {
    const res = await runBookSync({ bookId: 'book-1', steps: [], client, local });
    assert.deepEqual(res, { ok: true, pushed: [], pulled: [], agreed: {} });
    assert.deepEqual(host.state.requests, []);
  } finally {
    await host.close();
  }
});
