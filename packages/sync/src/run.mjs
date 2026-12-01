// Runs the concrete steps of one book's sync (ADR 0016): pushes first (batched, each batch atomic on the host), then one local apply for all pulls.
import { createHash } from 'node:crypto';
import { SyncError } from './client.mjs';

/**
 * @typedef {{ path: string, action: 'push' | 'pull' | 'delete-remote' | 'delete-local', local: string | null, remote: string | null }} Step
 * @typedef {{ path: string, base_sha256: string | null, bytes: Buffer | null }} ApplyFile
 * @typedef {{ read(path: string): Promise<Buffer | null>, apply(files: ApplyFile[]): Promise<{ ok: true } | { ok: false, code: string, path?: string }> }} LocalAdapter
 */

const sha = (/** @type {Buffer} */ b) => createHash('sha256').update(b).digest('hex');

/**
 * Run the steps. Stops at the first failure and reports what succeeded so far.
 * Failure codes: SERVER_CHANGED (the host moved on: a push CONFLICT, a pulled file whose sha is not the planned one, or a pulled file that is gone),
 * LOCAL_CHANGED (a file to push is missing here or no longer has the planned sha), or the local adapter's own code.
 * Other host errors (SyncError, SyncTransportError) are thrown.
 * @param {{ bookId: string, steps: Step[], client: ReturnType<import('./client.mjs').createSyncClient>, local: LocalAdapter, maxBatchBytes?: number }} input
 * @returns {Promise<{ ok: boolean, code?: string, path?: string, pushed: string[], pulled: string[], agreed: Record<string, string | null> }>}
 */
export async function runBookSync({ bookId, steps, client, local, maxBatchBytes = 24 * 1024 * 1024 }) {
  /** @type {string[]} */
  const pushed = [];
  /** @type {string[]} */
  const pulled = [];
  /** @type {Record<string, string | null>} */
  const agreed = {};
  const result = (/** @type {{ code?: string, path?: string }} */ failure = {}) => ({ ok: failure.code === undefined, ...failure, pushed, pulled, agreed });

  // ---- pushes
  /** @type {{ file: ApplyFile, size: number, agreedSha: string | null }[]} */
  const outgoing = [];
  for (const step of steps) {
    if (step.action === 'push') {
      const bytes = await local.read(step.path);
      if (bytes === null || sha(bytes) !== step.local) return result({ code: 'LOCAL_CHANGED', path: step.path });
      outgoing.push({ file: { path: step.path, base_sha256: step.remote, bytes }, size: bytes.length, agreedSha: sha(bytes) });
    } else if (step.action === 'delete-remote') {
      outgoing.push({ file: { path: step.path, base_sha256: step.remote, bytes: null }, size: 0, agreedSha: null });
    }
  }
  /** @type {typeof outgoing[]} */
  const batches = [];
  let current = /** @type {typeof outgoing} */ ([]);
  let currentSize = 0;
  for (const o of outgoing) {
    if (current.length > 0 && currentSize + o.size > maxBatchBytes) {
      batches.push(current);
      current = [];
      currentSize = 0;
    }
    current.push(o);
    currentSize += o.size;
  }
  if (current.length > 0) batches.push(current);
  for (const batch of batches) {
    const res = await client.apply(bookId, batch.map((o) => o.file));
    if (!res.ok) return result({ code: 'SERVER_CHANGED', path: res.path });
    for (const o of batch) {
      agreed[o.file.path] = o.agreedSha;
      pushed.push(o.file.path);
    }
  }

  // ---- pulls
  /** @type {ApplyFile[]} */
  const incoming = [];
  /** @type {Record<string, string | null>} */
  const incomingAgreed = {};
  for (const step of steps) {
    if (step.action === 'pull') {
      let file;
      try {
        file = await client.file(bookId, step.path);
      } catch (e) {
        if (e instanceof SyncError && e.code === 'NOT_FOUND') return result({ code: 'SERVER_CHANGED', path: step.path });
        throw e;
      }
      if (file.sha256 !== step.remote) return result({ code: 'SERVER_CHANGED', path: step.path });
      incoming.push({ path: step.path, base_sha256: step.local, bytes: file.bytes });
      incomingAgreed[step.path] = step.remote;
    } else if (step.action === 'delete-local') {
      incoming.push({ path: step.path, base_sha256: step.local, bytes: null });
      incomingAgreed[step.path] = null;
    }
  }
  if (incoming.length > 0) {
    const res = await local.apply(incoming);
    if (!res.ok) return result({ code: res.code, ...(res.path !== undefined ? { path: res.path } : {}) });
    for (const f of incoming) {
      agreed[f.path] = incomingAgreed[f.path];
      pulled.push(f.path);
    }
  }
  return result();
}

/**
 * The base to store after a sync of one book: every path in `same` at its sha, then `agreed` applied on top (a null deletes the key).
 * Every other old base entry (paths still in conflict, blocked or skipped) is kept untouched, so the next plan sees them as before.
 * `localNow` / `remoteNow` are the file lists the plan used (arrays of { path, sha256 } or path -> sha records); the sha of a `same` path is read from `localNow`, else `remoteNow`.
 * @param {{ base: Record<string, string>, same: string[], agreed: Record<string, string | null>, localNow?: { path: string, sha256: string }[] | Record<string, string>, remoteNow?: { path: string, sha256: string }[] | Record<string, string> }} input
 * @returns {Record<string, string>}
 */
export function nextBase({ base, same, agreed, localNow, remoteNow }) {
  const asRecord = (/** @type {any} */ v) => (Array.isArray(v) ? Object.fromEntries(v.map((f) => [f.path, f.sha256])) : (v ?? {}));
  const l = asRecord(localNow);
  const r = asRecord(remoteNow);
  /** @type {Record<string, string>} */
  const out = { ...(base ?? {}) };
  for (const p of same) {
    const s = l[p] ?? r[p];
    if (typeof s === 'string') out[p] = s;
  }
  for (const [p, s] of Object.entries(agreed ?? {})) {
    if (s === null) delete out[p];
    else out[p] = s;
  }
  // a path gone from both sides (and not just written by this sync) has nothing left to agree on
  for (const p of Object.keys(out)) if (!Object.hasOwn(l, p) && !Object.hasOwn(r, p) && !Object.hasOwn(agreed ?? {}, p)) delete out[p];
  return out;
}
