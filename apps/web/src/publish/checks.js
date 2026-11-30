// Preflight, "Checks" (v3 Phase 4): the export checks run together, and the list of pass / advisory / blocking items made from them, the book and its interior settings. Pure, or taking
// `fetchImpl`, so tests run them without a server. Nothing here writes anything; EPUBCheck is never started from here (the page has its own explicit button).
import { explainDownloadFailure, exportUrl, filenameFrom } from '../export/requests.js';
import { FONTS, TRIMS, interiorPath } from '../interior/requests.js';
import { isValidIsbn } from './details.js';

/** The formats checked on load. PDF is left out: it needs a browser to lay the pages out, which the Export dialog does on demand. */
export const EXPORT_CHECKS = [
  { key: 'markdown', label: 'Markdown' },
  { key: 'docx', label: 'Word' },
  { key: 'epub', label: 'EPUB' },
];

/** The four states of an item. `icon` is drawn next to the word, never instead of it. */
export const LEVELS = {
  pass: { icon: '✓', word: 'Passed' },
  advisory: { icon: '!', word: 'Advisory' },
  blocking: { icon: '✕', word: 'Blocking' },
  pending: { icon: '…', word: 'Checking' },
};

const defaultFetch = (/** @type {any[]} */ ...a) => /** @type {any} */ (globalThis.fetch)(...a);

/** "182 KB" for a size in bytes. @param {number} bytes */
export function sizeText(bytes) {
  if (!(bytes >= 0)) return '';
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Build one export on the server (the same read-only request the Export dialog makes; the server checks the file against the manuscript and refuses a file that does not match) and say what
 * came out. The file is not kept. `state`: pass; blocking (the file did not match the manuscript); unavailable (the check itself could not run).
 * @param {string} bookId @param {string} format @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ format: string, state: 'pass', bytes: number, filename: string } | { format: string, state: 'blocking', message: string, problems: string[] } | { format: string, state: 'unavailable', message: string }>}
 */
export async function runExportCheck(bookId, format, fetchImpl = defaultFetch) {
  let res;
  try {
    res = await fetchImpl(exportUrl(bookId, { format }), { headers: { accept: '*/*' } });
  } catch {
    return { format, state: 'unavailable', message: explainDownloadFailure(0, null) };
  }
  if (res.ok) {
    /** @type {ArrayBuffer} */
    let body;
    try {
      body = await res.arrayBuffer();
    } catch {
      return { format, state: 'unavailable', message: explainDownloadFailure(0, null) };
    }
    return { format, state: 'pass', bytes: body.byteLength, filename: filenameFrom(res.headers?.get?.('content-disposition') ?? null, `${format}`) };
  }
  const json = await res.json().catch(() => null);
  if (res.status === 500 && json?.error === 'export_failed') {
    return { format, state: 'blocking', message: explainDownloadFailure(500, json), problems: Array.isArray(json.problems) ? json.problems.map(String) : [] };
  }
  return { format, state: 'unavailable', message: explainDownloadFailure(res.status, json) };
}

/**
 * Run the export checks one after another. `onResult` sees each as it finishes; nothing more is asked once `signal` aborts.
 * @param {string} bookId @param {{ fetchImpl?: typeof fetch, signal?: { aborted: boolean }, onResult?: (r: any) => void, formats?: { key: string }[] }} [o]
 */
export async function runExportChecks(bookId, { fetchImpl = defaultFetch, signal, onResult, formats = EXPORT_CHECKS } = {}) {
  const all = [];
  for (const f of formats) {
    if (signal?.aborted) break;
    const r = await runExportCheck(bookId, f.key, fetchImpl);
    if (signal?.aborted) break;
    all.push(r);
    onResult?.(r);
  }
  return all;
}

/**
 * @typedef {{ id: string, group: 'exports' | 'book' | 'interior', level: keyof typeof LEVELS, text: string, detail?: string | null }} CheckItem
 */

/**
 * The export items: one per format, "Checking" until its answer is in.
 * @param {Record<string, any>} exports the results so far, by format key
 * @returns {CheckItem[]}
 */
export function exportItems(exports) {
  return EXPORT_CHECKS.map((f) => {
    const r = exports?.[f.key];
    if (!r) return { id: `export-${f.key}`, group: 'exports', level: 'pending', text: `${f.label} export: checking…` };
    if (r.state === 'pass') return { id: `export-${f.key}`, group: 'exports', level: 'pass', text: `${f.label} export is built and matches your manuscript (${sizeText(r.bytes)}).` };
    if (r.state === 'blocking') {
      return { id: `export-${f.key}`, group: 'exports', level: 'blocking', text: `${f.label} export: ${r.message}`, detail: r.problems?.length ? r.problems.slice(0, 3).join(' ') : null };
    }
    return { id: `export-${f.key}`, group: 'exports', level: 'advisory', text: `${f.label} export could not be checked. ${r.message}` };
  });
}

/**
 * The items about the book: the structure problems the checker found, whether there is anything to export, and the details a store or reader expects.
 * @param {{ book: any, details: Record<string, string> | null }} input `book` is GET /api/books/:b; `details` the saved values of the form
 * @returns {CheckItem[]}
 */
export function bookItems({ book, details }) {
  /** @type {CheckItem[]} */
  const out = [];
  if (book) {
    const errors = Number(book.error_count ?? 0);
    const warnings = Number(book.warning_count ?? 0);
    if (Number(book.scene_count ?? 0) === 0) out.push({ id: 'book-scenes', group: 'book', level: 'blocking', text: 'The book has no scenes yet, so there is nothing to export.' });
    if (errors > 0) out.push({ id: 'book-errors', group: 'book', level: 'blocking', text: `The book files have ${errors === 1 ? '1 error' : `${errors} errors`} that the checker found. Fix them before you publish.` });
    else if (warnings > 0) out.push({ id: 'book-warnings', group: 'book', level: 'advisory', text: `The book files have ${warnings === 1 ? '1 warning' : `${warnings} warnings`} from the checker.` });
    else out.push({ id: 'book-structure', group: 'book', level: 'pass', text: 'The checker found no problems in the book files.' });
  }
  if (details) {
    out.push(
      details.pen_name === ''
        ? { id: 'book-author', group: 'book', level: 'advisory', text: 'No pen name is set, so the title page has no author name.' }
        : { id: 'book-author', group: 'book', level: 'pass', text: `The title page names the author (${details.pen_name}).` },
    );
    out.push(
      details.language === ''
        ? { id: 'book-language', group: 'book', level: 'advisory', text: 'No language is set, so exports use "en".' }
        : { id: 'book-language', group: 'book', level: 'pass', text: `The book language is ${details.language}.` },
    );
    if (details.isbn === '') out.push({ id: 'book-isbn', group: 'book', level: 'advisory', text: 'No ISBN is set. Most stores and printers ask for one; some assign their own.' });
    else if (!isValidIsbn(details.isbn)) out.push({ id: 'book-isbn', group: 'book', level: 'advisory', text: 'The ISBN in book.md does not pass its check digit, so the EPUB does not use it.' });
    else out.push({ id: 'book-isbn', group: 'book', level: 'pass', text: `The ISBN ${details.isbn} is valid.` });
  }
  return out;
}

/**
 * The items about the interior settings (the Book interior page has the controls and the page-level report).
 * @param {Record<string, any> | null} layout the effective layout (interior/requests.js layoutOf)
 * @returns {CheckItem[]}
 */
export function interiorItems(layout) {
  if (!layout) return [];
  const trim = TRIMS.find((t) => t.key === layout.trim)?.label ?? String(layout.trim);
  const font = FONTS.find((f) => f.key === layout.font)?.label ?? String(layout.font);
  /** @type {CheckItem[]} */
  const out = [{ id: 'interior-trim', group: 'interior', level: 'pass', text: `The interior is set for ${trim}, in ${font}.` }];
  const copyright = String(layout.frontMatter?.copyright ?? '').trim();
  out.push(
    copyright === ''
      ? { id: 'interior-copyright', group: 'interior', level: 'advisory', text: 'No copyright text is set. The interior prints a default line with the year and the author.' }
      : { id: 'interior-copyright', group: 'interior', level: 'pass', text: 'The copyright page has your own text.' },
  );
  if (String(layout.backMatter?.aboutAuthor ?? '').trim() === '') out.push({ id: 'interior-about', group: 'interior', level: 'advisory', text: 'No "About the author" text is set, so the interior has no such page.' });
  return out;
}

/** Counts by level. @param {CheckItem[]} items */
export function summaryOf(items) {
  const n = { pass: 0, advisory: 0, blocking: 0, pending: 0 };
  for (const i of items) n[i.level] += 1;
  return n;
}

/** One sentence for the whole list. @param {CheckItem[]} items */
export function summaryText(items) {
  const n = summaryOf(items);
  if (n.pending > 0) return `Checking… ${n.pending === 1 ? '1 check is' : `${n.pending} checks are`} still running.`;
  const parts = [];
  if (n.blocking > 0) parts.push(`${n.blocking} blocking`);
  if (n.advisory > 0) parts.push(`${n.advisory} advisory`);
  parts.push(`${n.pass} passed`);
  return `${parts.join(', ')}.`;
}

export const CHECK_GROUPS = [
  { key: 'exports', label: 'Exports' },
  { key: 'book', label: 'Book' },
  { key: 'interior', label: 'Interior' },
];

/** The address of the Book interior page. @param {string} bookId */
export const interiorLink = (bookId) => interiorPath(bookId);
