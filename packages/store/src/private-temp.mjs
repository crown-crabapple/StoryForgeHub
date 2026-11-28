// Private temporary files (ADR 0006): a file that must exist on disk only for the length of one job, readable by this user alone, then removed. Used for
// the in-app agent's MCP config, which holds the run's short-lived token. Also a read-only existence check for callers outside the store.
import { access, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,60}$/;

/**
 * Write `text` to `<fresh private temp folder>/<name>` (folder 0700, file 0600 where the OS supports modes), run `fn` with its path, then remove the folder,
 * whatever `fn` does. Returns what `fn` returns.
 * @template T @param {string} name @param {string} text @param {(file: string) => Promise<T>} fn @returns {Promise<T>}
 */
export async function withPrivateTempFile(name, text, fn) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new TypeError(`bad temp file name: ${name}`);
  const dir = await mkdtemp(path.join(tmpdir(), 'sf-'));
  try {
    const file = path.join(dir, name);
    await writeFile(file, text, { mode: 0o600, flag: 'wx' });
    return await fn(file);
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** Does this path exist (file or folder)? Never throws. @param {string} file @returns {Promise<boolean>} */
export async function pathExists(file) {
  try {
    await access(file);
    return true;
  } catch {
    return false;
  }
}
