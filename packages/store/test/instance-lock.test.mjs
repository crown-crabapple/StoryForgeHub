// Single-instance lock liveness. A lock names a pid; the OS reuses pids, so a stale lock's pid can belong to an unrelated live process.
// Such a lock must be taken over, while a lock whose holder really is running must still be refused.
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { acquireLock } from '../src/instance-lock.mjs';

/** @type {import('node:child_process').ChildProcess} */
let unrelated;
let dir;

before(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-lock-'));
  // An unrelated process that stays alive for the whole file (not a StoryForge server, holds no lock).
  unrelated = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {
    stdio: 'ignore',
    windowsHide: true,
  });
  await new Promise((r, j) => {
    unrelated.once('spawn', r);
    unrelated.once('error', j);
  });
});
after(async () => {
  unrelated.kill();
  await fs.rm(dir, { recursive: true, force: true });
});

let n = 0;
async function lockWith(info) {
  const file = path.join(dir, `lock-${++n}`);
  await fs.writeFile(file, `${JSON.stringify({ hostname: os.hostname(), port: 4321, ...info })}\n`);
  return file;
}

test('a stale lock whose pid now belongs to an unrelated live process (started after the lock) is taken over', async () => {
  const lockedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString(); // the dead holder locked an hour ago
  const file = await lockWith({ pid: unrelated.pid, started_at: lockedAt });
  const r = await acquireLock(file, { port: null });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.ok && r.lock, 'taken-over');
  assert.equal(JSON.parse(await fs.readFile(file, 'utf8')).pid, process.pid);
});

test('a lock whose live pid started before the lock was written is respected', async () => {
  const file = await lockWith({
    pid: unrelated.pid,
    started_at: new Date().toISOString(),
  });
  const before = await fs.readFile(file, 'utf8');
  const r = await acquireLock(file, { port: null });
  assert.equal(r.ok, false);
  assert.equal(!r.ok && r.code, 'LOCKED');
  assert.equal(await fs.readFile(file, 'utf8'), before, 'the holder lock is untouched');
});

test('a lock held by this running process is respected', async () => {
  const file = path.join(dir, 'own');
  const first = await acquireLock(file);
  assert.equal(first.ok && first.lock, 'held');
  const second = await acquireLock(file, { pid: process.pid + 1 });
  assert.equal(second.ok, false);
});

test('a lock whose pid is gone is taken over', async () => {
  const gone = spawn(process.execPath, ['-e', ''], {
    stdio: 'ignore',
    windowsHide: true,
  });
  await new Promise((r) => gone.once('exit', r));
  const file = await lockWith({
    pid: gone.pid,
    started_at: new Date().toISOString(),
  });
  const r = await acquireLock(file);
  assert.equal(r.ok && r.lock, 'taken-over');
});

test('a lock with no usable started_at falls back to the pid check (live pid -> respected)', async () => {
  const file = await lockWith({ pid: unrelated.pid, started_at: 'not a date' });
  const r = await acquireLock(file);
  assert.equal(r.ok, false);
});
