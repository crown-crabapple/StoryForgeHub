// The editions requests of the Publishing studio (ADR 0012): list, make the first edition files, create, change, make primary, archive, and the export history. Every helper
// answers in plain objects and never throws; a network failure is status 0. `fetchImpl` lets tests run them without a server.

const enc = encodeURIComponent;

/** The addresses of one book's editions. @param {string} bookId */
export const editionUrls = (bookId) => {
  const base = `/api/books/${enc(bookId)}`;
  return {
    list: `${base}/editions`,
    init: `${base}/editions/init`,
    create: `${base}/editions`,
    edition: (/** @type {string} */ slug) => `${base}/editions/${enc(slug)}`,
    primary: (/** @type {string} */ slug) => `${base}/editions/${enc(slug)}/primary`,
    archive: (/** @type {string} */ slug) => `${base}/editions/${enc(slug)}/archive`,
    log: (/** @type {number} */ limit) => `${base}/exports/log?limit=${enc(String(limit))}`,
    assets: `${base}/assets`,
  };
};

/** How many export history rows the card shows. */
export const LOG_LIMIT = 20;

/** Shown when another writer changed the edition first. */
export const CONFLICT_MESSAGE = 'Someone else changed this edition; reloaded';

/** A sentence for a failed read or write. @param {number} status @param {any} json */
export function explainEditionFailure(status, json) {
  if (status === 0) return 'The server could not be reached. Nothing was changed.';
  if (status === 403) return 'The server refused the change.';
  if (json?.code === 'REFUSED_PRIMARY') return typeof json?.message === 'string' && json.message !== '' ? json.message : 'The primary edition cannot be archived while other editions exist. Make another edition primary first.';
  if (status === 409 || json?.code === 'CONFLICT') return CONFLICT_MESSAGE;
  if (status === 404) return 'That edition is not there any more. The list was reloaded.';
  return typeof json?.message === 'string' && json.message !== '' ? json.message : `The edition was not saved (${json?.code ?? status}).`;
}

/** @param {typeof fetch | undefined} f */
const doFetch = (f) => f ?? ((/** @type {any} */ url, /** @type {any} */ init) => globalThis.fetch(url, init));

/**
 * The editions of a book.
 * @param {string} bookId @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ ok: true, editions: any[], virtual: boolean } | { ok: false, status: number, message: string }>}
 */
export async function fetchEditions(bookId, fetchImpl) {
  let status = 0;
  let json = null;
  try {
    const res = await doFetch(fetchImpl)(editionUrls(bookId).list, { headers: { accept: 'application/json' } });
    status = res.status;
    json = await res.json().catch(() => null);
  } catch {
    // no answer at all: status stays 0
  }
  if (status === 200 && json && Array.isArray(json.editions)) return { ok: true, editions: json.editions, virtual: json.virtual === true };
  return { ok: false, status, message: status === 0 ? explainEditionFailure(0, null) : 'The editions could not be read. Reload the page to try again.' };
}

/**
 * POST JSON; never throws.
 * @param {string} url @param {Record<string, unknown>} body @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ ok: boolean, status: number, json: any, conflict: boolean, message: string | null }>}
 */
async function post(url, body, fetchImpl) {
  let status = 0;
  let json = null;
  try {
    const res = await doFetch(fetchImpl)(url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-storyforge': '1', accept: 'application/json' }, body: JSON.stringify(body) });
    status = res.status;
    json = await res.json().catch(() => null);
  } catch {
    // no answer at all: status stays 0
  }
  const ok = status >= 200 && status < 300;
  return { ok, status, json, conflict: status === 409 || json?.code === 'CONFLICT', message: ok ? null : explainEditionFailure(status, json) };
}

/** Write the primary edition file from the virtual one. @param {string} bookId @param {typeof fetch} [fetchImpl] */
export const initEditions = (bookId, fetchImpl) => post(editionUrls(bookId).init, {}, fetchImpl);

/** Make a new edition. @param {string} bookId @param {{ name: string, format: string } & Record<string, unknown>} body @param {typeof fetch} [fetchImpl] */
export const createEdition = (bookId, body, fetchImpl) => post(editionUrls(bookId).create, body, fetchImpl);

/** Change an edition: `patch` holds only the changed keys (null removes), `sha256` is the hash the edition was read at. @param {string} bookId @param {string} slug @param {Record<string, unknown>} patch @param {string} sha256 @param {typeof fetch} [fetchImpl] */
export const updateEdition = (bookId, slug, patch, sha256, fetchImpl) => post(editionUrls(bookId).edition(slug), { ...patch, base_sha256: sha256 }, fetchImpl);

/** @param {string} bookId @param {string} slug @param {typeof fetch} [fetchImpl] */
export const makePrimary = (bookId, slug, fetchImpl) => post(editionUrls(bookId).primary(slug), {}, fetchImpl);

/** @param {string} bookId @param {string} slug @param {typeof fetch} [fetchImpl] */
export const archiveEdition = (bookId, slug, fetchImpl) => post(editionUrls(bookId).archive(slug), {}, fetchImpl);

/**
 * The newest export history rows. A damaged log file answers 503.
 * @param {string} bookId @param {number} [limit] @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ ok: true, rows: any[] } | { ok: false, damaged: boolean, message: string }>}
 */
export async function fetchExportLog(bookId, limit = LOG_LIMIT, fetchImpl) {
  let status = 0;
  let json = null;
  try {
    const res = await doFetch(fetchImpl)(editionUrls(bookId).log(limit), { headers: { accept: 'application/json' } });
    status = res.status;
    json = await res.json().catch(() => null);
  } catch {
    // no answer at all: status stays 0
  }
  if (status === 200 && json && Array.isArray(json.rows)) return { ok: true, rows: json.rows };
  if (status === 503) return { ok: false, damaged: true, message: 'Export history cannot be read' };
  return { ok: false, damaged: false, message: 'The export history could not be loaded.' };
}
