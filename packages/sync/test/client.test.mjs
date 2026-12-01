import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSyncClient, SyncError } from '../src/index.mjs';
import { startFakeHost, sha, KEY } from './fake-host.mjs';

test('me, books, manifest and file', async () => {
  const host = await startFakeHost({ files: { 'book.md': 'hello', 'a/b.md': 'bee' } });
  try {
    const client = createSyncClient({ url: `${host.url}/`, key: KEY });
    assert.equal((await client.me()).key.id, 'k1');
    assert.equal((await client.books()).books[0].id, 'book-1');
    const m = await client.manifest('book-1');
    assert.deepEqual(m.files.map((f) => f.path), ['a/b.md', 'book.md']);
    const file = await client.file('book-1', 'a/b.md');
    assert.equal(file.path, 'a/b.md');
    assert.equal(file.sha256, sha(Buffer.from('bee')));
    assert.equal(file.bytes.toString(), 'bee');
  } finally {
    await host.close();
  }
});

test('a wrong key is TOKEN', async () => {
  const host = await startFakeHost();
  try {
    const client = createSyncClient({ url: host.url, key: 'sfs_wrong' });
    await assert.rejects(() => client.me(), (e) => e instanceof SyncError && e.code === 'TOKEN');
    await assert.rejects(() => client.apply('book-1', []), (e) => e.code === 'TOKEN');
  } finally {
    await host.close();
  }
});

test('file with a sha mismatch is BAD_FILE; missing is NOT_FOUND', async () => {
  const host = await startFakeHost({ files: { 'a.md': 'a' } });
  try {
    host.state.corrupt.add('a.md');
    const client = createSyncClient({ url: host.url, key: KEY });
    await assert.rejects(() => client.file('book-1', 'a.md'), (e) => e instanceof SyncError && e.code === 'BAD_FILE');
    await assert.rejects(() => client.file('book-1', 'nope.md'), (e) => e.code === 'NOT_FOUND');
    await assert.rejects(() => client.manifest('other'), (e) => e.code === 'NOT_FOUND');
  } finally {
    await host.close();
  }
});

test('apply writes, deletes and reports CONFLICT without throwing', async () => {
  const host = await startFakeHost({ files: { 'a.md': 'old', 'gone.md': 'x' } });
  try {
    const client = createSyncClient({ url: host.url, key: KEY });
    const ok = await client.apply('book-1', [
      { path: 'a.md', base_sha256: sha('old'), bytes: Buffer.from('new') },
      { path: 'new.md', base_sha256: null, bytes: Buffer.from('n') },
      { path: 'gone.md', base_sha256: sha('x'), bytes: null },
    ]);
    assert.equal(ok.ok, true);
    assert.equal(typeof ok.op_id, 'string');
    assert.deepEqual(ok.files.map((f) => f.sha256), [sha('new'), sha('n'), null]);
    assert.equal(host.store.get('a.md').toString(), 'new');
    assert.equal(host.store.has('gone.md'), false);
    const bad = await client.apply('book-1', [{ path: 'a.md', base_sha256: sha('old'), bytes: Buffer.from('zzz') }]);
    assert.deepEqual(bad, { ok: false, code: 'CONFLICT', path: 'a.md', current_sha256: sha('new') });
    assert.equal(host.store.get('a.md').toString(), 'new');
  } finally {
    await host.close();
  }
});

test('createBook and other errors', async () => {
  const host = await startFakeHost();
  try {
    const client = createSyncClient({ url: host.url, key: KEY });
    const made = await client.createBook('my-book', [{ path: 'book.md', bytes: Buffer.from('b') }]);
    assert.equal(made.ok, true);
    assert.equal(host.state.created[0].files[0].bytes_b64, Buffer.from('b').toString('base64'));
    await assert.rejects(() => client.createBook('exists', []), (e) => e.code === 'EXISTS');
  } finally {
    await host.close();
  }
});

test('an answer without a code becomes HTTP_<status>', async () => {
  const client = createSyncClient({ url: 'http://x', key: 'k', request: async () => ({ status: 503, ok: false, json: null }) });
  await assert.rejects(() => client.books(), (e) => e instanceof SyncError && e.code === 'HTTP_503');
});
