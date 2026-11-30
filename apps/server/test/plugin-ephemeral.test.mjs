// issueEphemeral: the short-lived, one-book grants the server gives its own agent. In memory only; the bearer resolves, expires and is revoked.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createPluginService } from '../src/plugin-service.mjs';

const PERMS = ['read', 'propose'];

test('issueEphemeral: the token resolves to a grant for exactly the one book, with the permissions given', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-eph-'));
  const service = createPluginService({ shared: { dir } });
  const g = service.issueEphemeral({ plugin: 'story-engine', permissions: PERMS, book: 'salt-orchard', ttlMs: 60_000 });
  assert.match(g.token, /^[A-Za-z0-9_-]{43}$/);
  const grant = await service.resolveBearer(g.token);
  assert.equal(grant.id, g.id);
  assert.equal(grant.plugin, 'story-engine');
  assert.deepEqual(grant.permissions, PERMS);
  assert.deepEqual(grant.books, ['salt-orchard']);
  // what the caller gets is a copy: changing it changes nothing in the store
  grant.permissions.push('draft');
  grant.books.push('other');
  assert.deepEqual((await service.resolveBearer(g.token)).permissions, PERMS);
  assert.deepEqual((await service.resolveBearer(g.token)).books, ['salt-orchard']);
  // never written to disk
  assert.deepEqual(await fs.readdir(dir), []);
  // another token is not this one
  assert.equal(await service.resolveBearer(service.issueEphemeral({ plugin: 'p', permissions: PERMS, book: 'b', ttlMs: 1000 }).token).then((x) => x.books[0]), 'b');
});

test('issueEphemeral: expires at its time to live, and the ttl is capped at two hours', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-eph-'));
  let t = 1_000_000;
  const service = createPluginService({ shared: { dir }, now: () => t });
  const g = service.issueEphemeral({ plugin: 'story-engine', permissions: PERMS, book: 'salt-orchard', ttlMs: 5000 });
  t += 4999;
  assert.ok(await service.resolveBearer(g.token));
  t += 1;
  assert.equal(await service.resolveBearer(g.token), null, 'expired');
  const long = service.issueEphemeral({ plugin: 'story-engine', permissions: PERMS, book: 'salt-orchard', ttlMs: 10 * 24 * 60 * 60 * 1000 });
  t += 2 * 60 * 60 * 1000 - 1;
  assert.ok(await service.resolveBearer(long.token));
  t += 1;
  assert.equal(await service.resolveBearer(long.token), null, 'capped at two hours');
});

test('issueEphemeral: revoke() kills the token at once; bad arguments are refused', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-eph-'));
  const service = createPluginService({ shared: { dir } });
  const g = service.issueEphemeral({ plugin: 'story-engine', permissions: PERMS, book: 'salt-orchard', ttlMs: 60_000 });
  assert.ok(await service.resolveBearer(g.token));
  g.revoke();
  assert.equal(await service.resolveBearer(g.token), null);
  g.revoke(); // twice is harmless
  assert.throws(() => service.issueEphemeral({ plugin: 'p', permissions: PERMS, book: '', ttlMs: 1 }), /exactly one book/);
  assert.throws(() => service.issueEphemeral({ plugin: 'p', permissions: [], book: 'b', ttlMs: 1 }), /needs permissions/);
});
