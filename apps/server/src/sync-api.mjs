// ADR 0016: the host side of library sync. A shared-mode server answers /api/sync/v1 for a device sync key (Authorization: Bearer sfs_...). The key acts as
// the member who made it: their CURRENT role and book list are read on every request, and the shared-mode policy (policy.mjs `allowed`) decides. Cookies are
// never read here, and this path family never reaches the member routes. Every write is one store batch ('syncApply') run as actor { kind: 'sync' }, so it
// is journaled, written through to the database in database mode, listed in activity and undoable as one step.
import { createHash } from 'node:crypto';
import { bookManifest, isSyncablePath, openStore, runAsActor } from '@storyforge/store';
import { allowed, roleOnBook } from './policy.mjs';

/** The most files one apply or create may carry. */
const MAX_FILES = 5000;
const SHA_RE = /^[0-9a-f]{64}$/;
const B64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const BOOK_ID_RE = /^book_[0-9A-HJKMNP-TV-Z]{26}$/;
const FOLDER_RE = /^[A-Za-z0-9_][A-Za-z0-9 ._-]{0,99}$/;

/** @param {number} status @param {Record<string, any>} body */
const reply = (status, body) => ({ status, body });
const tokenRefused = () => reply(401, { error: 'unauthorized', code: 'TOKEN', message: 'sync needs a live device sync key (Authorization: Bearer sfs_...)' });
const forbidden = (/** @type {string} */ message) => reply(403, { error: 'forbidden', code: 'ROLE', message });
const badPath = (/** @type {unknown} */ p) => reply(400, { error: 'bad_request', code: 'BAD_PATH', message: `not a path sync may touch: ${typeof p === 'string' ? p.slice(0, 200) : typeof p}` });
const badArgs = (/** @type {string} */ message) => reply(400, { error: 'bad_request', code: 'BAD_ARGS', message });

/** @param {unknown} v */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Decode base64 strictly (the alphabet and padding only); null when it is not base64. @param {unknown} s */
function decodeB64(s) {
  if (typeof s !== 'string' || s.length % 4 !== 0 || !B64_RE.test(s)) return null;
  return Buffer.from(s, 'base64');
}

/** @param {Buffer} bytes */
const sha256Of = (bytes) => createHash('sha256').update(bytes).digest('hex');

/**
 * Answer one /api/sync/v1 request.
 * @param {{ method: string, pathname: string, params: URLSearchParams, bearer: string, repository: any, keys: () => Promise<any>, data: any,
 *           readJson: () => Promise<{ ok: true, value: any } | { ok: false, status: number, body: any }>, version: string }} input
 * @returns {Promise<{ status: number, body: any, event: { actor: string, event: string, target?: string } }>}
 */
export async function handleSyncRequest({ method, pathname, params, bearer, repository, keys, data, readJson, version }) {
  const parts = pathname.split('/').filter(Boolean).slice(3); // after api / sync / v1
  const route = routeOf(method, parts);
  const event = { actor: 'unknown', event: `sync.${route?.name ?? 'unknown'}`, ...(route?.book ? { target: route.book } : {}) };
  const done = (/** @type {{ status: number, body: any }} */ r) => ({ ...r, event });

  const store = await keys();
  const key = await store.resolve(bearer);
  if (!key) return done(tokenRefused());
  event.actor = key.id;
  const principal = data.principalById(key.owner);
  if (!principal) return done(tokenRefused()); // the member was removed or disabled: their keys stop at once
  if (!route) return done(reply(404, { error: 'not_found', message: 'no such sync route' }));

  if (route.name === 'me') {
    return done(reply(200, { user: { id: principal.id, username: principal.username, display_name: principal.display_name }, key: { id: key.id, name: key.name }, server: { version } }));
  }

  if (route.name === 'books') {
    const books = await repository.listBooks();
    const out = books
      .map((/** @type {any} */ b) => ({ id: b.id, slug: b.slug, title: b.title, role: roleOnBook(principal, b.id) }))
      .filter((/** @type {any} */ b) => typeof b.id === 'string' && b.role !== null);
    return done(reply(200, { books: out }));
  }

  if (route.name === 'book-create') {
    if (!allowed(principal, 'admin', {})) return done(forbidden('only the owner can upload a book the server does not have'));
    const body = await readJson();
    if (!body.ok) return done(body);
    const v = body.value;
    if (!isObj(v) || typeof v.folder !== 'string' || !FOLDER_RE.test(v.folder) || v.folder.endsWith('.') || v.folder.endsWith(' ')) return done(badArgs('folder must be one folder name of 1 to 100 characters'));
    if (!Array.isArray(v.files) || v.files.length < 1 || v.files.length > MAX_FILES) return done(badArgs(`files must be a list of 1 to ${MAX_FILES} files`));
    /** @type {Map<string, Buffer>} */
    const files = new Map();
    for (const f of v.files) {
      if (!isObj(f) || !isSyncablePath(f.path)) return done(badPath(f?.path));
      if (files.has(f.path)) return done(badArgs(`${f.path} is listed twice`));
      const bytes = decodeB64(f.bytes_b64);
      if (!bytes) return done(badArgs(`${f.path}: bytes_b64 is not base64`));
      files.set(f.path, bytes);
    }
    const bookId = /^id: (book_[0-9A-HJKMNP-TV-Z]{26})$/m.exec(files.get('book.md')?.toString('utf8') ?? '')?.[1];
    if (!bookId) return done(badArgs('the files must include a book.md with a book id'));
    event.target = bookId;
    if (await repository.bookRoot(bookId)) return done(reply(409, { error: 'conflict', code: 'EXISTS', message: 'the server already has this book' }));
    const made = await runAsActor({ kind: 'sync', id: key.id, name: key.name }, () => repository.createBookFromFiles(v.folder, files));
    if (!made.ok) {
      const status = made.code === 'FOLDER_EXISTS' || made.code === 'LIBRARY_IS_BOOK' ? 409 : made.code === 'TEMPLATE_INVALID' || made.code === 'BAD_ARGS' || made.code === 'OUTSIDE_ROOT' ? 400 : 500;
      return done(reply(status, { error: status === 409 ? 'conflict' : status === 400 ? 'bad_request' : 'failed', code: made.code, message: made.message ?? 'the book could not be created', ...(made.diagnostics ? { diagnostics: made.diagnostics } : {}) }));
    }
    const book = (await repository.listBooks()).find((/** @type {any} */ b) => b.id === bookId);
    return done(reply(201, { ok: true, book: { id: bookId, slug: book?.slug ?? null, title: book?.title ?? null } }));
  }

  // the routes about one book: the member's role on THAT book decides (a limited member with no role on it is refused whether or not it exists)
  const bookId = /** @type {string} */ (route.book);
  const cls = route.name === 'apply' ? 'write' : 'read';
  if (!BOOK_ID_RE.test(bookId) || !allowed(principal, cls, { book: bookId })) {
    return done(forbidden(cls === 'write' ? 'your role on this book does not allow changing it' : 'you do not have access to that book'));
  }
  const root = await repository.bookRoot(bookId);
  if (!root) return done(reply(404, { error: 'not_found', code: 'NOT_FOUND', message: 'no such book' }));

  if (route.name === 'manifest') {
    const book = (await repository.listBooks()).find((/** @type {any} */ b) => b.id === bookId);
    const files = await bookManifest(root);
    return done(reply(200, { book: { id: bookId, slug: book?.slug ?? null, title: book?.title ?? null }, role: roleOnBook(principal, bookId), files }));
  }

  if (route.name === 'file') {
    const rel = params.get('path');
    if (!isSyncablePath(rel)) return done(badPath(rel));
    const got = await (await openStore(root)).read(/** @type {string} */ (rel));
    if (!got) return done(reply(404, { error: 'not_found', code: 'NOT_FOUND', message: 'no such file' }));
    return done(reply(200, { path: rel, sha256: got.sha256, bytes_b64: got.bytes.toString('base64') }));
  }

  // apply: one atomic batch; any file that moved on since the client read the manifest refuses the whole batch
  const body = await readJson();
  if (!body.ok) return done(body);
  const v = body.value;
  if (!isObj(v) || !Array.isArray(v.files) || v.files.length < 1 || v.files.length > MAX_FILES) return done(badArgs(`expected { files: [...] } with 1 to ${MAX_FILES} files`));
  /** @type {{ path: string, base: string | null, bytes: Buffer | null }[]} */
  const steps = [];
  const seen = new Set();
  for (const f of v.files) {
    if (!isObj(f) || !isSyncablePath(f.path)) return done(badPath(f?.path));
    if (seen.has(f.path)) return done(badArgs(`${f.path} is listed twice`));
    seen.add(f.path);
    if (f.base_sha256 !== null && !(typeof f.base_sha256 === 'string' && SHA_RE.test(f.base_sha256))) return done(badArgs(`${f.path}: base_sha256 must be a sha256 or null`));
    let bytes = null;
    if (f.bytes_b64 !== null) {
      bytes = decodeB64(f.bytes_b64);
      if (!bytes) return done(badArgs(`${f.path}: bytes_b64 must be base64 or null`));
    }
    if (bytes === null && f.base_sha256 === null) return done(badArgs(`${f.path}: removing a file needs its base_sha256`));
    steps.push({ path: f.path, base: f.base_sha256, bytes });
  }
  /** @type {string | null} */
  let failedPath = null;
  const result = await runAsActor({ kind: 'sync', id: key.id, name: key.name }, () =>
    openStore(root).then((st) => st.batch('syncApply', { files: steps.map((s) => s.path) }, async (/** @type {any} */ tx) => {
      for (const s of steps) {
        const r = s.bytes === null ? await tx.remove(s.path, { baseSha256: s.base }) : s.base === null ? await tx.create(s.path, s.bytes) : await tx.write(s.path, s.bytes, { baseSha256: s.base });
        if (!r?.ok) {
          failedPath = s.path;
          return r;
        }
      }
      return null;
    })),
  );
  if (!result.ok) {
    if (failedPath !== null && ['CONFLICT', 'NOT_FOUND', 'EXISTS'].includes(result.code)) {
      const now = await (await openStore(root)).read(failedPath);
      return done(reply(409, { error: 'conflict', code: 'CONFLICT', path: failedPath, current_sha256: now?.sha256 ?? null, message: `${failedPath} changed on the server since it was read; nothing was written` }));
    }
    if (result.code === 'OUTSIDE_ROOT' || result.code === 'BAD_ARGS') return done(reply(400, { error: 'bad_request', code: result.code, message: result.message ?? 'refused' }));
    return done(reply(500, { error: 'failed', code: result.code, message: result.message ?? 'the sync write failed and was rolled back' }));
  }
  const files = steps.map((s) => ({ path: s.path, sha256: s.bytes === null ? null : sha256Of(s.bytes) }));
  return done(reply(200, { ok: true, op_id: result.opId, files }));
}

/**
 * Which sync route a method and the path parts after /api/sync/v1 name, or null.
 * @param {string} method @param {string[]} parts
 * @returns {{ name: string, book?: string } | null}
 */
export function routeOf(method, parts) {
  const [a, b, c, ...rest] = parts;
  if (rest.length > 0) return null;
  if (method === 'GET' && a === 'me' && b === undefined) return { name: 'me' };
  if (a === 'books' && b === undefined) return method === 'GET' ? { name: 'books' } : method === 'POST' ? { name: 'book-create' } : null;
  if (a === 'books' && b !== undefined) {
    if (method === 'GET' && c === 'manifest') return { name: 'manifest', book: b };
    if (method === 'GET' && c === 'file') return { name: 'file', book: b };
    if (method === 'POST' && c === 'apply') return { name: 'apply', book: b };
  }
  return null;
}

/** The largest body a sync request may send (a batch of files, base64). */
export const SYNC_MAX_BODY_BYTES = 32 * 1024 * 1024;
