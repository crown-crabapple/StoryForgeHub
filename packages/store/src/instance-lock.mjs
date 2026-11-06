// Single-instance lock: one exclusive-create file holding { pid, hostname, started_at, port }.
// A lock whose process is gone (or, from another host, older than 24 h) is taken over. "Gone" includes a pid the OS has since given to a process
// that started after the lock was written (pid reuse).
import { execFile } from 'node:child_process';
import { readFileSync, unlinkSync } from 'node:fs';
import { open, readFile, rename, stat, unlink } from 'node:fs/promises';
import os from 'node:os';
import { promisify } from 'node:util';

const execFileP = promisify(execFile);
const STALE_OTHER_HOST_MS = 24 * 60 * 60 * 1000;
const STALE_UNREADABLE_MS = 60 * 1000;
/** A process that started more than this after the lock's `started_at` is not its holder (covers clock rounding and small clock steps). */
const PID_START_SLACK_MS = 2000;

/** @param {number} pid */
function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return /** @type {any} */ (e)?.code === 'EPERM';
  }
}

/**
 * When the OS says process `pid` started (ms since epoch), or null when that cannot be found out.
 * Only asked about a pid that is alive and named by a lock, so the cost (a child process on Windows and macOS) is paid rarely.
 * @param {number} pid
 * @returns {Promise<number | null>}
 */
async function processStartMs(pid) {
  try {
    if (process.platform === 'linux') {
      const stat = await readFile(`/proc/${pid}/stat`, 'utf8');
      const fields = stat.slice(stat.lastIndexOf(')') + 2).split(' '); // fields[0] is field 3 (state); starttime is field 22
      const ticks = Number(fields[19]);
      const btime = Number(/^btime (\d+)$/m.exec(await readFile('/proc/stat', 'utf8'))?.[1]);
      // CLK_TCK is 100 on every Linux Node supports; btime is whole seconds, so this can only come out early (the safe side).
      return Number.isFinite(ticks) && Number.isFinite(btime) ? btime * 1000 + Math.floor((ticks * 1000) / 100) : null;
    }
    if (process.platform === 'win32') {
      const { stdout } = await execFileP(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-Command', `[DateTimeOffset]::new((Get-Process -Id ${pid} -ErrorAction Stop).StartTime).ToUnixTimeMilliseconds()`],
        { timeout: 15000, windowsHide: true },
      );
      const ms = Number(stdout.trim());
      return Number.isFinite(ms) && ms > 0 ? ms : null;
    }
    const { stdout } = await execFileP('ps', ['-o', 'lstart=', '-p', String(pid)], { timeout: 15000, env: { ...process.env, LC_ALL: 'C' } });
    const ms = Date.parse(stdout.trim()); // whole seconds, truncated: can only come out early (the safe side)
    return Number.isFinite(ms) ? ms : null;
  } catch {
    return null;
  }
}

/**
 * Is the lock's holder still running? A live pid is not enough: the OS reuses pids, so a stale lock's pid can belong to an unrelated process.
 * The holder wrote `started_at` after it started, so a process that started later than that (plus clock slack) cannot be it.
 * Anything we cannot prove counts as alive: the lock is respected.
 * @param {{ pid?: unknown, started_at?: unknown }} info
 */
async function holderAlive(info) {
  const pid = Number(info.pid);
  if (!pidAlive(pid)) return false;
  const lockedAt = Date.parse(String(info.started_at));
  if (!Number.isFinite(lockedAt)) return true;
  const born = await processStartMs(pid);
  if (born === null) return true;
  return born <= lockedAt + PID_START_SLACK_MS;
}

/** @param {string} file @returns {Promise<{ text: string, info: any } | null>} null = file absent */
async function readLock(file) {
  let text;
  try {
    text = await readFile(file, 'utf8');
  } catch (e) {
    if (/** @type {any} */ (e)?.code === 'ENOENT') return null;
    throw e;
  }
  try {
    const info = JSON.parse(text);
    return { text, info: info && typeof info === 'object' ? info : undefined };
  } catch {
    return { text, info: undefined };
  }
}

/** Why an existing lock may be replaced, or null if it must be respected. */
async function takeoverReason(file, held) {
  if (held.info) {
    const info = held.info;
    if (info.hostname === os.hostname()) return (await holderAlive(info)) ? null : 'holder process is gone';
    const started = Date.parse(info.started_at);
    return Number.isFinite(started) && Date.now() - started > STALE_OTHER_HOST_MS ? 'lock from another host is older than 24 hours' : null;
  }
  try {
    return Date.now() - (await stat(file)).mtimeMs > STALE_UNREADABLE_MS ? 'lock file is unreadable and old' : null;
  } catch {
    return 'lock file vanished';
  }
}

/**
 * Take the lock at `absPath`.
 * @param {string} absPath absolute path of the lock file
 * @param {{ pid?: number, hostname?: string, started_at?: string, port?: number | null }} [info]
 * @returns {Promise<{ ok: true, lock: 'held' | 'taken-over', info: object, previous?: object } | { ok: false, code: 'LOCKED', holder: object | null }>}
 */
export async function acquireLock(absPath, info = {}) {
  const mine = {
    pid: info.pid ?? process.pid,
    hostname: info.hostname ?? os.hostname(),
    started_at: info.started_at ?? new Date().toISOString(),
    port: info.port ?? null,
  };
  let previous;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const fh = await open(absPath, 'wx');
      try {
        await fh.writeFile(`${JSON.stringify(mine)}\n`);
        await fh.sync();
      } finally {
        await fh.close();
      }
      return previous ? { ok: true, lock: 'taken-over', info: mine, previous } : { ok: true, lock: 'held', info: mine };
    } catch (e) {
      if (/** @type {any} */ (e)?.code !== 'EEXIST') throw e;
    }
    const held = await readLock(absPath);
    if (held === null) continue; // released between our create and our read
    if (!(await takeoverReason(absPath, held))) return { ok: false, code: 'LOCKED', holder: held.info ?? null };
    // Remove only the stale lock we looked at (not one somebody created in the meantime).
    const again = await readLock(absPath);
    if (again && again.text === held.text) {
      try {
        await unlink(absPath);
      } catch (e) {
        if (/** @type {any} */ (e)?.code !== 'ENOENT') throw e;
      }
      previous = held.info ?? previous;
    }
  }
  return { ok: false, code: 'LOCKED', holder: (await readLock(absPath))?.info ?? null };
}

/**
 * Remove the lock if it is ours (same pid). Never removes another instance's lock.
 * @param {string} absPath
 * @param {{ pid?: number }} [info]
 * @returns {Promise<{ ok: boolean, released: boolean }>}
 */
export async function releaseLock(absPath, info = {}) {
  const pid = info.pid ?? process.pid;
  const held = await readLock(absPath);
  if (held === null) return { ok: true, released: false };
  if (held.info?.pid !== pid) return { ok: true, released: false };
  try {
    await unlink(absPath);
  } catch (e) {
    if (/** @type {any} */ (e)?.code !== 'ENOENT') throw e;
  }
  return { ok: true, released: true };
}

/**
 * Rewrite our own lock with changed fields (the server learns its real port only after it is listening).
 * Does nothing if the lock is not ours.
 * @param {string} absPath
 * @param {{ pid?: number, port?: number | null }} patch `pid` identifies the owner (default: this process)
 */
export async function updateLock(absPath, patch = {}) {
  const held = await readLock(absPath);
  const pid = patch.pid ?? process.pid;
  if (!held?.info || held.info.pid !== pid) return { ok: false };
  const next = { ...held.info, ...(patch.port !== undefined ? { port: patch.port } : {}) };
  const tmp = `${absPath}.sf-tmp`;
  const fh = await open(tmp, 'w');
  try {
    await fh.writeFile(`${JSON.stringify(next)}
`);
    await fh.sync();
  } finally {
    await fh.close();
  }
  await rename(tmp, absPath);
  return { ok: true, info: next };
}

/** Synchronous releaseLock, for a process 'exit' handler (where nothing async can run). */
export function releaseLockSync(absPath, info = {}) {
  const pid = info.pid ?? process.pid;
  try {
    if (JSON.parse(readFileSync(absPath, 'utf8'))?.pid !== pid) return { ok: true, released: false };
    unlinkSync(absPath);
    return { ok: true, released: true };
  } catch {
    return { ok: true, released: false };
  }
}

/**
 * Who holds the lock at `absPath` (read-only; used by `storyforge mcp` to find the running server's port). Never takes, changes or removes the lock.
 * @param {string} absPath absolute path of the lock file
 * @returns {Promise<{ pid?: number, hostname?: string, started_at?: string, port?: number | null } | null>} null when there is no lock or it is unreadable
 */
export async function lockHolder(absPath) {
  const held = await readLock(absPath);
  return held && held.info ? held.info : null;
}
