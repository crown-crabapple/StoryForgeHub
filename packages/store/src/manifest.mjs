// The list of a book's syncable files (ADR 0016): book-relative path, sha256 and size, sorted by path.
// Never listed: top-level .storyforge/ and .storyforge-lock, top-level provenance/, dot-entries, *.sf-tmp temp files, symbolic links.
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * True when `rel` is a book-relative, `/`-separated path that sync may carry.
 * @param {unknown} rel
 * @returns {boolean}
 */
export function isSyncablePath(rel) {
  if (typeof rel !== 'string' || rel === '') return false;
  if (rel.startsWith('/') || rel.includes('\\') || /^[A-Za-z]:/.test(rel)) return false;
  const segments = rel.split('/');
  for (const s of segments) {
    if (s === '' || s === '.' || s === '..') return false;
    if (s.startsWith('.')) return false;
  }
  if (segments[0] === 'provenance') return false;
  if (segments[segments.length - 1].endsWith('.sf-tmp')) return false;
  return true;
}

/**
 * @param {string} dir absolute folder @param {string} rel book-relative folder ('' for the root) @param {{ path: string, sha256: string, size: number }[]} out
 */
async function walk(dir, rel, out) {
  const entries = await readdir(path.join(dir, rel), { withFileTypes: true });
  for (const e of entries) {
    const childRel = rel ? `${rel}/${e.name}` : e.name;
    if (e.name.startsWith('.') || e.name.endsWith('.sf-tmp')) continue;
    if (rel === '' && e.name === 'provenance') continue;
    const abs = path.join(dir, ...childRel.split('/'));
    const st = await lstat(abs);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) await walk(dir, childRel, out);
    else if (st.isFile()) {
      const bytes = await readFile(abs);
      out.push({ path: childRel, sha256: createHash('sha256').update(bytes).digest('hex'), size: bytes.length });
    }
  }
}

/**
 * Every syncable regular file under `root`, sorted by path.
 * @param {string} root
 * @returns {Promise<{ path: string, sha256: string, size: number }[]>}
 */
export async function bookManifest(root) {
  /** @type {{ path: string, sha256: string, size: number }[]} */
  const out = [];
  await walk(path.resolve(root), '', out);
  out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return out;
}
