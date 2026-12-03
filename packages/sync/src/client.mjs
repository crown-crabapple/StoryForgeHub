// The HTTP client for the host's /api/sync/v1 routes (ADR 0016). Every request goes through `request` (default: syncRequest, the one transport).
import { createHash } from 'node:crypto';
import { syncRequest } from './sync-transport.mjs';

export class SyncError extends Error {
  /** @param {string} code @param {string} message @param {any[]} [diagnostics] the host's validation findings, when it sent any */
  constructor(code, message, diagnostics = []) {
    super(message);
    this.name = 'SyncError';
    this.code = code;
    this.diagnostics = diagnostics;
  }
}

/**
 * @param {{ url: string, key: string, request?: typeof syncRequest }} options
 */
export function createSyncClient({ url, key, request = syncRequest }) {
  const base = String(url).replace(/\/+$/, '');
  const headers = { authorization: `Bearer ${key}` };
  const enc = encodeURIComponent;

  /** @param {{ status: number, ok: boolean, json: any }} res @returns {never} */
  function fail(res) {
    if (res.status === 401) throw new SyncError('TOKEN', 'the server did not accept the sync key');
    const code = typeof res.json?.code === 'string' ? res.json.code : `HTTP_${res.status}`;
    const message = typeof res.json?.message === 'string' ? res.json.message : typeof res.json?.error === 'string' ? res.json.error : `the server answered ${res.status}`;
    throw new SyncError(code, message, Array.isArray(res.json?.diagnostics) ? res.json.diagnostics : []);
  }

  /** @param {string} route @param {{ method?: string, body?: unknown }} [init] */
  async function call(route, init = {}) {
    const res = await request(`${base}${route}`, { method: init.method ?? 'GET', headers, ...(init.body !== undefined ? { body: init.body } : {}) });
    if (res.status === 401) fail(res);
    return res;
  }

  return {
    async me() {
      const res = await call('/api/sync/v1/me');
      if (!res.ok) fail(res);
      return res.json;
    },
    async books() {
      const res = await call('/api/sync/v1/books');
      if (!res.ok) fail(res);
      return res.json;
    },
    /** @param {string} bookId */
    async manifest(bookId) {
      const res = await call(`/api/sync/v1/books/${enc(bookId)}/manifest`);
      if (!res.ok) fail(res);
      return res.json;
    },
    /** @param {string} bookId @param {string} path @returns {Promise<{ path: string, sha256: string, bytes: Buffer }>} */
    async file(bookId, path) {
      const res = await call(`/api/sync/v1/books/${enc(bookId)}/file?path=${enc(path)}`);
      if (!res.ok) fail(res);
      const j = res.json;
      if (typeof j?.bytes_b64 !== 'string' || typeof j?.sha256 !== 'string') throw new SyncError('BAD_FILE', `the server sent an unreadable answer for ${path}`);
      const bytes = Buffer.from(j.bytes_b64, 'base64');
      if (createHash('sha256').update(bytes).digest('hex') !== j.sha256) throw new SyncError('BAD_FILE', `the file ${path} did not match its checksum`);
      return { path: typeof j.path === 'string' ? j.path : path, sha256: j.sha256, bytes };
    },
    /**
     * @param {string} bookId
     * @param {{ path: string, base_sha256: string | null, bytes: Buffer | null }[]} files
     * @returns {Promise<{ ok: true, op_id: string, files: { path: string, sha256: string | null }[] } | { ok: false, code: 'CONFLICT', path: string, current_sha256: string | null }>}
     */
    async apply(bookId, files) {
      const body = { files: files.map((f) => ({ path: f.path, base_sha256: f.base_sha256, bytes_b64: f.bytes === null ? null : Buffer.from(f.bytes).toString('base64') })) };
      const res = await call(`/api/sync/v1/books/${enc(bookId)}/apply`, { method: 'POST', body });
      if (res.status === 409 && res.json?.code === 'CONFLICT') return { ok: false, code: 'CONFLICT', path: res.json.path, current_sha256: res.json.current_sha256 ?? null };
      if (!res.ok) fail(res);
      return { ok: true, op_id: res.json?.op_id, files: res.json?.files ?? [] };
    },
    /** @param {string} folder @param {{ path: string, bytes: Buffer }[]} files */
    async createBook(folder, files) {
      const body = { folder, files: files.map((f) => ({ path: f.path, bytes_b64: Buffer.from(f.bytes).toString('base64') })) };
      const res = await call('/api/sync/v1/books', { method: 'POST', body });
      if (!res.ok) fail(res);
      return res.json;
    },
  };
}
