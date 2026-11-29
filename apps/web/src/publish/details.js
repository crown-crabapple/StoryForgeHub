// Preflight, "Book details & edition" (v3 Phase 4): the six fields of book.md the form edits, how their values are read from the file, the checks that mirror the server's rules
// (PUT /api/books/:b/metadata), the patch that is sent and the words for a refusal. Pure, or taking `fetchImpl`, so tests run them without a server or a browser.

const enc = encodeURIComponent;

export const SUBTITLE_MAX = 200;
export const PEN_NAME_MAX = 80;
export const EDITION_MAX = 80;
export const GENRE_MAX = 10;
export const GENRE_ITEM_MAX = 40;
/** A BCP-47-like tag: a 2 or 3 letter language, then subtags of 2 to 8 letters or digits. The same rule the server applies. */
export const LANGUAGE_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;

/** The fields, in the order the form shows them. `help` is the text under each label. */
export const FIELDS = [
  { key: 'subtitle', label: 'Subtitle', help: `Shown under the title on the title page. Up to ${SUBTITLE_MAX} characters. Leave empty for none.` },
  { key: 'pen_name', label: 'Pen name', help: 'The author name for the title page. If your library lists pen names, use the short name (slug) from there.' },
  { key: 'genre', label: 'Genre', help: `One or more, separated by commas, for example "literary, coastal gothic". Up to ${GENRE_MAX}.` },
  { key: 'language', label: 'Language', help: 'A language tag such as en, en-GB or fr. E-readers use it to choose hyphenation and reading voice.' },
  { key: 'edition', label: 'Edition', help: `For example "First edition". Printed on the copyright page. Up to ${EDITION_MAX} characters.` },
  { key: 'isbn', label: 'ISBN', help: 'An ISBN-10 or ISBN-13, with or without hyphens. Becomes the EPUB identifier and is printed on the copyright page. Leave empty if you have none.' },
];
export const FIELD_KEYS = FIELDS.map((f) => f.key);

/** The addresses the form uses. @param {string} bookId */
export const detailsUrls = (bookId) => ({
  book: `/api/books/${enc(bookId)}`,
  raw: `/api/books/${enc(bookId)}/raw?path=book.md`,
  save: `/api/books/${enc(bookId)}/metadata`,
});

/**
 * Is `value` an ISBN-10 or ISBN-13, with or without hyphens or spaces, and is its check digit right?
 * @param {unknown} value
 */
export function isValidIsbn(value) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!/^[0-9X -]+$/i.test(s) || s.includes('--')) return false;
  const compact = s.replace(/[ -]/g, '').toUpperCase();
  if (compact.length === 10) {
    if (!/^[0-9]{9}[0-9X]$/.test(compact)) return false;
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (compact[i] === 'X' ? 10 : Number(compact[i])) * (10 - i);
    return sum % 11 === 0;
  }
  if (compact.length === 13) {
    if (!/^[0-9]{13}$/.test(compact)) return false;
    let sum = 0;
    for (let i = 0; i < 13; i++) sum += Number(compact[i]) * (i % 2 === 0 ? 1 : 3);
    return sum % 10 === 0;
  }
  return false;
}

/** Is `value` a language tag the server accepts? @param {unknown} value */
export const isValidLanguage = (value) => typeof value === 'string' && value.trim().length <= 35 && LANGUAGE_RE.test(value.trim());

/** The genres in a typed text: split at commas, trimmed, empty ones dropped. @param {string} text @returns {string[]} */
export const genreList = (text) => String(text ?? '').split(',').map((x) => x.trim()).filter((x) => x !== '');

/** Does the text hold a control character (a line break, a tab, ...)? @param {string} text */
const hasControl = (text) => [...text].some((ch) => ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127);

/** One YAML scalar as text: "double" and 'single' quotes removed, a trailing comment dropped from a plain one. @param {string} raw */
function scalar(raw) {
  const s = raw.trim();
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    try {
      return String(JSON.parse(s));
    } catch {
      return s.slice(1, -1);
    }
  }
  if (s.length >= 2 && s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s.replace(/\s+#.*$/, '').trim();
}

/** The items of a one-line YAML list, "[a, 'b, c']": commas inside quotes do not split. @param {string} inner */
function flowItems(inner) {
  const items = [];
  let cur = '';
  let quote = '';
  for (const ch of inner) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === ',') {
      items.push(cur);
      cur = '';
    } else cur += ch;
  }
  items.push(cur);
  return items.map(scalar).filter((x) => x !== '');
}

/**
 * The six details as they stand in the text of book.md (from GET /api/books/:b/raw?path=book.md): strings, '' for a key that is absent. Genre is its entries joined with ", ".
 * Only the top-level lines of the front matter are read; a value this simple reader cannot make sense of reads as ''.
 * @param {string} markdown @returns {Record<string, string>}
 */
export function parseDetails(markdown) {
  const out = Object.fromEntries(FIELD_KEYS.map((k) => [k, '']));
  const text = String(markdown ?? '');
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/);
  if (lines[0] !== '---') return out;
  const end = lines.indexOf('---', 1);
  const fm = lines.slice(1, end < 0 ? lines.length : end);
  fm.forEach((line, i) => {
    const m = /^([A-Za-z_][A-Za-z0-9_-]*):(.*)$/.exec(line);
    if (!m || !FIELD_KEYS.includes(m[1])) return;
    const key = m[1];
    const rest = m[2].trim();
    if (key === 'genre') {
      if (rest.startsWith('[') && rest.endsWith(']')) out.genre = flowItems(rest.slice(1, -1)).join(', ');
      else if (rest === '') {
        const items = [];
        for (let j = i + 1; j < fm.length; j++) {
          const item = /^\s+-\s+(.*)$/.exec(fm[j]);
          if (!item) break;
          items.push(scalar(item[1]));
        }
        out.genre = items.filter((x) => x !== '').join(', ');
      } else out.genre = scalar(rest);
      return;
    }
    out[key] = scalar(rest);
  });
  return out;
}

/** The values as the server will read them: texts trimmed, genre as "a, b". @param {Record<string, any>} values @returns {Record<string, string>} */
export function normalised(values) {
  return Object.fromEntries(FIELD_KEYS.map((k) => [k, k === 'genre' ? genreList(values?.[k]).join(', ') : String(values?.[k] ?? '').trim()]));
}

/**
 * What is wrong with the values as typed, by field: the same rules as the server (language tag, ISBN check digit, lengths, one line, genre count). Empty is always fine.
 * @param {Record<string, any>} values @returns {Record<string, string>}
 */
export function detailProblems(values) {
  /** @type {Record<string, string>} */
  const out = {};
  const v = normalised(values);
  for (const [key, max, label] of /** @type {const} */ ([['subtitle', SUBTITLE_MAX, 'Subtitle'], ['pen_name', PEN_NAME_MAX, 'Pen name'], ['edition', EDITION_MAX, 'Edition']])) {
    if (v[key].length > max) out[key] = `${label} can be at most ${max} characters (now ${v[key].length}).`;
    else if (hasControl(v[key])) out[key] = `${label} must be one line.`;
  }
  const genres = genreList(values?.genre);
  if (genres.length > GENRE_MAX) out.genre = `Genre can list at most ${GENRE_MAX} entries (now ${genres.length}).`;
  else if (genres.some((g) => g.length > GENRE_ITEM_MAX)) out.genre = `Each genre can be at most ${GENRE_ITEM_MAX} characters.`;
  else if (genres.some((g) => hasControl(g))) out.genre = 'Genre must be one line.';
  if (v.language !== '' && !isValidLanguage(v.language)) out.language = 'Use a language tag such as en, en-GB or fr: 2 or 3 letters, then optional parts after hyphens.';
  if (v.isbn !== '' && !isValidIsbn(v.isbn)) out.isbn = 'This is not a valid ISBN: it needs 10 or 13 digits and a correct check digit. Hyphens are fine.';
  return out;
}

/**
 * The body of the save request: only the fields that differ from `saved`, an emptied field as null (the server removes it), genre as a list.
 * @param {Record<string, any>} saved @param {Record<string, any>} values @returns {Record<string, string | string[] | null>}
 */
export function patchOf(saved, values) {
  const a = normalised(saved);
  const b = normalised(values);
  /** @type {Record<string, string | string[] | null>} */
  const patch = {};
  for (const k of FIELD_KEYS) {
    if (a[k] === b[k]) continue;
    patch[k] = b[k] === '' ? null : k === 'genre' ? genreList(b[k]) : b[k];
  }
  return patch;
}

/** The sentence for a refused or failed save. @param {number} status @param {any} json */
export function explainSaveFailure(status, json) {
  if (status === 0) return 'StoryForge could not be reached. Your changes are still here; try saving again in a moment.';
  if (status === 409) return 'The book details were changed somewhere else since you opened this page. Nothing was saved.';
  if (status === 403 || status === 401) return 'You are not allowed to change this book’s details. Nothing was saved.';
  if (status === 404) return 'That book is not in the library any more. Nothing was saved.';
  if (status === 400 && typeof json?.message === 'string' && json.message !== '') return `${json.message} Nothing was saved.`;
  return `The details could not be saved (${status}). Nothing was changed.`;
}

const WRITE_HEADERS = { 'content-type': 'application/json', 'x-storyforge': '1', accept: 'application/json' };
const defaultFetch = (/** @type {any[]} */ ...a) => /** @type {any} */ (globalThis.fetch)(...a);

/**
 * Save changed details with the sha256 of the book.md that was read. `conflict` is true for a 409 (the file changed meanwhile).
 * @param {string} bookId @param {Record<string, any>} patch @param {string} baseSha256 @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ ok: true, sha256: string | null, changed: string[] } | { ok: false, conflict: boolean, message: string }>}
 */
export async function saveDetails(bookId, patch, baseSha256, fetchImpl = defaultFetch) {
  let res;
  try {
    res = await fetchImpl(detailsUrls(bookId).save, { method: 'PUT', headers: WRITE_HEADERS, body: JSON.stringify({ ...patch, base_sha256: baseSha256 }) });
  } catch {
    return { ok: false, conflict: false, message: explainSaveFailure(0, null) };
  }
  const status = res.status;
  const json = await res.json().catch(() => null);
  if (status === 200) return { ok: true, sha256: typeof json?.sha256 === 'string' ? json.sha256 : null, changed: Array.isArray(json?.changed) ? json.changed : [] };
  return { ok: false, conflict: status === 409, message: explainSaveFailure(status, json) };
}
