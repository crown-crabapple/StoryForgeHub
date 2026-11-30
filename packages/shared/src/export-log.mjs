// Export history (Phase 9 plan): one small row per export, kept in export-log.json beside ai-runs.json (shared-data folder in shared mode, user
// config folder in personal mode). A row never holds file content: the shape check below refuses unknown keys, so a content field cannot be stored.
// A damaged file is handled like ai-runs.json: EXPORT_LOG_DAMAGED, left alone.
import { randomBytes } from 'node:crypto';
import { readSharedJson, writeSharedJson } from '@storyforge/store';

const FILE = 'export-log.json';
/** The most rows kept for one book (the oldest are dropped). */
export const EXPORT_LOG_MAX_PER_BOOK = 200;
/** The most books one file holds (it bounds the file). */
const MAX_BOOKS = 1000;
/** Every export format name a row may carry. It must cover every format the export route can produce (packages/export FORMATS). */
export const EXPORT_LOG_FORMATS = ['markdown', 'docx', 'epub', 'pdf'];
/** The export's include mode (evidence exports produce a .zip). */
export const EXPORT_LOG_INCLUDES = ['manuscript', 'summary', 'evidence'];
const OWNER_RE = /^(usr_[0-9A-HJKMNP-TV-Z]{26}|local)$/;
const ROW_ID_RE = /^exp_[0-9a-f]{12}$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const OUTCOMES = ['completed', 'failed', 'cancelled'];
const KEYS = ['id', 'at', 'owner', 'book', 'edition', 'format', 'include', 'filename', 'bytes', 'outcome'];

/** @param {unknown} v */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
/** @param {unknown} v @param {number} max */
const isSlug = (v, max) => typeof v === 'string' && v.length <= max && SLUG_RE.test(v);
// eslint-disable-next-line no-control-regex
const CONTROL_RE = new RegExp('[\u0000-\u001f\u007f-\u009f\u2028\u2029]');

/**
 * What a row must look like; returns the problem, or null. Unknown keys are refused, which is what keeps file content out of the log.
 * @param {unknown} row
 */
export function exportRowProblem(row) {
  if (!isObj(row)) return 'row must be an object';
  const r = /** @type {Record<string, any>} */ (row);
  for (const k of Object.keys(r)) if (!KEYS.includes(k)) return `row.${k} is not allowed`;
  for (const k of KEYS) if (r[k] === undefined) return `row.${k} is required`;
  if (typeof r.id !== 'string' || !ROW_ID_RE.test(r.id)) return 'row.id must be exp_ and 12 hex characters';
  if (typeof r.at !== 'string' || Number.isNaN(Date.parse(r.at)) || new Date(r.at).toISOString() !== r.at) return 'row.at must be an ISO time';
  if (typeof r.owner !== 'string' || !OWNER_RE.test(r.owner)) return 'row.owner is not a valid owner';
  if (!isSlug(r.book, 100)) return 'row.book must be a book slug';
  if (r.edition !== null && !isSlug(r.edition, 60)) return 'row.edition must be a slug or null';
  if (!EXPORT_LOG_FORMATS.includes(r.format)) return `row.format must be one of ${EXPORT_LOG_FORMATS.join(', ')}`;
  if (!EXPORT_LOG_INCLUDES.includes(r.include)) return `row.include must be one of ${EXPORT_LOG_INCLUDES.join(', ')}`;
  if (typeof r.filename !== 'string' || r.filename.length < 1 || r.filename.length > 255 || /[/\\]/.test(r.filename) || CONTROL_RE.test(r.filename)) {
    return 'row.filename must be a one-line file name of 1 to 255 characters';
  }
  if (r.bytes !== null && !(Number.isInteger(r.bytes) && r.bytes >= 0)) return 'row.bytes must be a whole number or null';
  if (!OUTCOMES.includes(r.outcome)) return 'row.outcome must be completed, failed or cancelled';
  return null;
}

/** @param {unknown} v */
function fileProblem(v) {
  if (!isObj(v) || /** @type {any} */ (v).version !== 1 || !isObj(/** @type {any} */ (v).books)) return 'unexpected top level';
  const entries = Object.entries(/** @type {any} */ (v).books);
  if (entries.length > MAX_BOOKS) return 'too many books';
  for (const [book, rows] of entries) {
    if (!Array.isArray(rows) || rows.length > EXPORT_LOG_MAX_PER_BOOK) return `unexpected rows for ${book}`;
    for (const row of rows) if (exportRowProblem(row)) return `unexpected row in ${book}`;
  }
  return null;
}

/** A new row id. */
const newRowId = () => `exp_${randomBytes(6).toString('hex')}`;

/**
 * Open export-log.json in `dir`. Never throws for a damaged file (see the header).
 * @param {string} dir
 */
export async function openExportLog(dir) {
  const r = await readSharedJson(dir, FILE);
  /** @type {string | null} */
  let damaged = null;
  /** @type {Map<string, any[]>} newest first */
  const byBook = new Map();
  if (r.state === 'corrupt') damaged = r.message;
  else if (r.state === 'ok') {
    damaged = fileProblem(r.value);
    if (!damaged) for (const [book, rows] of Object.entries(r.value.books)) byBook.set(book, /** @type {any[]} */ (rows));
  }

  let queue = Promise.resolve();
  function save() {
    const value = { version: 1, books: Object.fromEntries(byBook) };
    const p = queue.then(() => writeSharedJson(dir, FILE, value));
    queue = p.catch(() => {});
    return p;
  }
  const refused = () => ({ ok: /** @type {const} */ (false), code: 'EXPORT_LOG_DAMAGED', message: `${FILE} cannot be read (${damaged}); it was left as it is` });

  return {
    /**
     * A book's export rows, newest first.
     * @param {string} bookId @param {{ owner?: string, limit?: number }} [opts]
     * @returns {{ ok: true, rows: any[] } | { ok: false, code: string, message: string }}
     */
    list(bookId, { owner, limit } = {}) {
      if (damaged) return refused();
      let rows = byBook.get(bookId) ?? [];
      if (owner !== undefined) rows = rows.filter((x) => x.owner === owner);
      if (limit !== undefined && Number.isInteger(limit) && limit >= 0) rows = rows.slice(0, limit);
      return { ok: true, rows: structuredClone(rows) };
    },

    /**
     * Record one export (it goes first). `row.id` and `row.at` are filled in when missing. A row with an unknown key is refused.
     * @param {string} bookId @param {Record<string, any>} row
     * @returns {Promise<{ ok: true, row: any } | { ok: false, code: string, message: string }>}
     */
    async add(bookId, row) {
      if (damaged) return refused();
      if (typeof bookId !== 'string' || bookId === '') return { ok: false, code: 'BAD_ARGS', message: 'bookId is required' };
      const full = isObj(row) ? { id: newRowId(), at: new Date().toISOString(), ...row } : row;
      const problem = exportRowProblem(full);
      if (problem) return { ok: false, code: 'BAD_ARGS', message: problem };
      if (!byBook.has(bookId) && byBook.size >= MAX_BOOKS) return { ok: false, code: 'FULL', message: 'too many books have exports stored' };
      const before = byBook.get(bookId);
      byBook.set(bookId, [structuredClone(full), ...(before ?? [])].slice(0, EXPORT_LOG_MAX_PER_BOOK));
      try {
        await save();
      } catch (e) {
        if (before) byBook.set(bookId, before);
        else byBook.delete(bookId);
        throw e;
      }
      return { ok: true, row: structuredClone(full) };
    },

    /**
     * Forget every row a person made (their membership ended). Missing is fine.
     * @param {string} owner @returns {Promise<{ ok: boolean }>}
     */
    async removeOwner(owner) {
      if (damaged) return { ok: false };
      let changed = false;
      for (const [book, rows] of [...byBook]) {
        const kept = rows.filter((x) => x.owner !== owner);
        if (kept.length === rows.length) continue;
        changed = true;
        if (kept.length === 0) byBook.delete(book);
        else byBook.set(book, kept);
      }
      if (changed) await save();
      return { ok: true };
    },
  };
}
