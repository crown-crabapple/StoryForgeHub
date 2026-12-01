// A tiny in-memory host for the sync tests: the /api/sync/v1 routes of ADR 0016 on 127.0.0.1, one book.
import http from 'node:http';
import { createHash } from 'node:crypto';

export const sha = (data) => createHash('sha256').update(data).digest('hex');
export const KEY = 'sfs_testkey';

/** @param {{ files?: Record<string, string>, bookId?: string }} [options] */
export async function startFakeHost({ files = {}, bookId = 'book-1' } = {}) {
  /** @type {Map<string, Buffer>} */
  const store = new Map(Object.entries(files).map(([p, t]) => [p, Buffer.from(t)]));
  const state = { applies: /** @type {any[]} */ ([]), requests: /** @type {string[]} */ ([]), corrupt: new Set(), created: /** @type {any[]} */ ([]) };
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    state.requests.push(`${req.method} ${url.pathname}`);
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    if (req.headers.authorization !== `Bearer ${KEY}`) return send(401, { code: 'TOKEN' });
    let raw = '';
    for await (const c of req) raw += c;
    const body = raw ? JSON.parse(raw) : null;
    if (req.method === 'GET' && url.pathname === '/api/sync/v1/me') return send(200, { user: { id: 'u1' }, key: { id: 'k1', name: 'test' }, server: { version: '0' } });
    if (req.method === 'GET' && url.pathname === '/api/sync/v1/books') return send(200, { books: [{ id: bookId, slug: 'b', title: 'B', role: 'owner' }] });
    if (req.method === 'POST' && url.pathname === '/api/sync/v1/books') {
      state.created.push(body);
      return body.folder === 'exists' ? send(409, { code: 'EXISTS' }) : send(201, { ok: true, book: { id: 'new', slug: body.folder, title: body.folder } });
    }
    const m = url.pathname.match(/^\/api\/sync\/v1\/books\/([^/]+)\/(manifest|file|apply)$/);
    if (!m || decodeURIComponent(m[1]) !== bookId) return send(404, { code: 'NOT_FOUND' });
    if (m[2] === 'manifest') {
      const list = [...store.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([path, b]) => ({ path, sha256: sha(b), size: b.length }));
      return send(200, { book: { id: bookId, slug: 'b', title: 'B' }, role: 'owner', files: list });
    }
    if (m[2] === 'file') {
      const p = url.searchParams.get('path');
      const b = store.get(p);
      if (!b) return send(404, { code: 'NOT_FOUND' });
      return send(200, { path: p, sha256: state.corrupt.has(p) ? sha(Buffer.from('other')) : sha(b), bytes_b64: b.toString('base64') });
    }
    state.applies.push(body);
    for (const f of body.files) {
      const cur = store.has(f.path) ? sha(store.get(f.path)) : null;
      if (cur !== f.base_sha256) return send(409, { code: 'CONFLICT', path: f.path, current_sha256: cur });
    }
    const out = [];
    for (const f of body.files) {
      if (f.bytes_b64 === null) {
        store.delete(f.path);
        out.push({ path: f.path, sha256: null });
      } else {
        const b = Buffer.from(f.bytes_b64, 'base64');
        store.set(f.path, b);
        out.push({ path: f.path, sha256: sha(b) });
      }
    }
    return send(200, { ok: true, op_id: `op-${state.applies.length}`, files: out });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, store, state, close: () => new Promise((resolve) => { server.closeAllConnections?.(); server.close(resolve); }) };
}
