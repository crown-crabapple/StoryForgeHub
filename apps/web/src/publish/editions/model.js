// The editions of the Publishing studio (ADR 0012): pure helpers. Labels, the form of one edition, its checks before sending, the patch of changed keys, and the values the studio
// cards show for the selected edition. Nothing here reads or writes anything.
import { includedContent } from '../studio/model.js';

export const FORMATS = [
  { key: 'print', label: 'Print' },
  { key: 'ebook', label: 'E-book' },
  { key: 'hardcover', label: 'Hardcover' },
];
export const CURRENCIES = ['USD', 'GBP', 'EUR', 'CAD', 'AUD'];
export const FRONT_OPTIONS = [
  { key: 'title', label: 'Title page' },
  { key: 'copyright', label: 'Copyright' },
  { key: 'dedication', label: 'Dedication' },
];
export const BACK_OPTIONS = [{ key: 'about-author', label: 'About the author' }];
export const STATUS_OPTIONS = ['outline', 'drafting', 'revised', 'final'];
export const BISAC_RE = /^[A-Z]{3}[0-9]{6}$/;
export const DATE_RE = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
/** The interior settings an edition can override in this editor, as { key, label, kind, options? | min, max, step }. */
export const INTERIOR_FIELDS = [
  { key: 'trim', label: 'Trim size', kind: 'choice', options: [{ key: '6x9', label: '6 x 9 inches' }, { key: '5.5x8.5', label: '5.5 x 8.5 inches' }] },
  { key: 'font', label: 'Font', kind: 'choice', options: [{ key: 'literata', label: 'Literata (serif)' }, { key: 'inter', label: 'Inter (sans-serif)' }] },
  { key: 'fontSize', label: 'Font size (points)', kind: 'number', min: 9, max: 14, step: 0.5 },
  { key: 'lineHeight', label: 'Line height', kind: 'number', min: 1.1, max: 1.8, step: 0.05 },
  { key: 'chapterStart', label: 'Chapter start', kind: 'choice', options: [{ key: 'right', label: 'On a right-hand page' }, { key: 'any', label: 'On the next page' }] },
  { key: 'sceneBreak', label: 'Scene break', kind: 'choice', options: [{ key: 'asterisks', label: 'Asterisks' }, { key: 'ornament', label: 'Ornament' }, { key: 'blank', label: 'Blank line' }] },
];

const labelIn = (/** @type {{ key: string, label: string }[]} */ list, /** @type {string} */ key) => list.find((x) => x.key === key)?.label ?? String(key);

/** "Paperback · print · primary" @param {{ name?: string, format?: string, primary?: boolean }} e */
export function editionLabel(e) {
  const parts = [String(e?.name ?? '').trim() || 'Edition', String(e?.format ?? '')];
  if (e?.primary) parts.push('primary');
  return parts.filter((p) => p !== '').join(' · ');
}

/** The words for a format key. @param {string} format */
export const formatLabel = (format) => labelIn(FORMATS, format);

// ---- URL ----------------------------------------------------------------------------------------------------------------------------------------------------------

/** The selected edition slug of a query string (?edition=), or null. @param {string} [search] */
export function parseEditionSearch(search = '') {
  const v = new URLSearchParams(search).get('edition');
  return v && v.trim() !== '' ? v : null;
}

/** The address with ?edition= set to `slug` (removed for null), other parameters and the hash kept. @param {string} pathname @param {string} search @param {string} hash @param {string | null} slug */
export function editionHref(pathname, search, hash, slug) {
  const q = new URLSearchParams(search);
  if (slug) q.set('edition', slug);
  else q.delete('edition');
  const qs = q.toString();
  return `${pathname}${qs ? `?${qs}` : ''}${hash ?? ''}`;
}

/** The edition to show: the one named by `slug`, else the primary, else the first. @param {any[]} editions @param {string | null} slug */
export function selectedEdition(editions, slug) {
  if (!Array.isArray(editions) || editions.length === 0) return null;
  return editions.find((e) => slug !== null && e.slug === slug) ?? editions.find((e) => e.primary) ?? editions[0];
}

// ---- Field checks ---------------------------------------------------------------------------------------------------------------------------------------------------

/** ISBN-10 or ISBN-13 with a matching check digit (hyphens and spaces are fine); the same rule as the book format. @param {unknown} value */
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

/** A comma-separated field as a list: trimmed, no empties, no repeats. @param {string} text */
export const parseKeywords = (text) => [...new Set(String(text ?? '').split(',').map((t) => t.trim()).filter(Boolean))];

/** BISAC codes from comma or space separated text, upper-cased, no repeats. @param {string} text */
export const parseBisac = (text) => [...new Set(String(text ?? '').split(/[\s,]+/).map((t) => t.trim().toUpperCase()).filter(Boolean))];

/** Is this a BISAC code like FIC019000? @param {string} code */
export const isBisac = (code) => BISAC_RE.test(code);

/** A price text ("12.99", "12") as a number with at most 2 decimals, or null when it is not one. @param {string} text */
export function parsePrice(text) {
  const s = String(text ?? '').trim();
  if (!/^[0-9]{1,7}(\.[0-9]{1,2})?$/.test(s)) return null;
  return Number(s);
}

/** A real calendar date written YYYY-MM-DD. @param {string} text */
export function isDate(text) {
  if (!DATE_RE.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

// ---- The form -------------------------------------------------------------------------------------------------------------------------------------------------------

/**
 * The edit form of an edition: text fields as text, lists as lists, interior overrides as the edition holds them.
 * @param {any} e an edition
 */
export function formFromEdition(e) {
  const inc = e?.include ?? {};
  const dist = e?.distribution ?? {};
  return {
    name: String(e?.name ?? ''),
    format: String(e?.format ?? 'print'),
    isbn: String(e?.isbn ?? ''),
    version: String(e?.version ?? ''),
    front: Array.isArray(inc.front) ? [...inc.front] : [],
    back: Array.isArray(inc.back) ? [...inc.back] : [],
    excludeStatuses: Array.isArray(inc.exclude_statuses) ? [...inc.exclude_statuses] : [],
    cover: typeof e?.cover === 'string' && e.cover !== '' ? e.cover : null,
    bisac: Array.isArray(dist.bisac) ? dist.bisac.join(', ') : '',
    keywords: Array.isArray(dist.keywords) ? dist.keywords.join(', ') : '',
    price: dist.price && typeof dist.price.amount === 'number' ? dist.price.amount.toFixed(2) : '',
    currency: dist.price && typeof dist.price.currency === 'string' ? dist.price.currency : 'USD',
    publicationDate: String(dist.publication_date ?? ''),
    publisher: String(dist.publisher ?? ''),
    interior: e?.interior && typeof e.interior === 'object' && !Array.isArray(e.interior) ? structuredClone(e.interior) : {},
    notes: String(e?.notes ?? ''),
  };
}

/**
 * What is wrong with the form, by field. An empty result means it can be sent.
 * @param {ReturnType<typeof formFromEdition>} f @returns {Record<string, string>}
 */
export function validateForm(f) {
  /** @type {Record<string, string>} */
  const p = {};
  if (f.name.trim() === '') p.name = 'Give the edition a name.';
  else if (f.name.trim().length > 80) p.name = 'The name can be at most 80 characters.';
  if (!FORMATS.some((x) => x.key === f.format)) p.format = 'Choose a format.';
  if (f.isbn.trim() !== '' && !isValidIsbn(f.isbn)) p.isbn = 'This is not a valid ISBN-10 or ISBN-13 (the check digit does not match).';
  if (f.version.trim().length > 80) p.version = 'The version can be at most 80 characters.';
  const bad = parseBisac(f.bisac).filter((c) => !isBisac(c));
  if (bad.length > 0) p.bisac = `Not a BISAC code: ${bad.join(', ')}. A code is three letters and six digits, like FIC019000.`;
  if (f.price.trim() !== '' && parsePrice(f.price) === null) p.price = 'Write the price as a number with at most 2 decimals, like 12.99.';
  if (f.publicationDate.trim() !== '' && !isDate(f.publicationDate.trim())) p.publicationDate = 'Write the date as YYYY-MM-DD.';
  for (const field of INTERIOR_FIELDS) {
    if (field.kind !== 'number') continue;
    const v = f.interior[field.key];
    if (v === undefined) continue;
    if (typeof v !== 'number' || !Number.isFinite(v) || v < (field.min ?? -Infinity) || v > (field.max ?? Infinity)) p[`interior.${field.key}`] = `${field.label} must be from ${field.min} to ${field.max}.`;
  }
  return p;
}

const sameValue = (/** @type {any} */ a, /** @type {any} */ b) => JSON.stringify(sortKeys(a)) === JSON.stringify(sortKeys(b));
function sortKeys(/** @type {any} */ v) {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])]));
  return v;
}
const inOrder = (/** @type {string[]} */ list, /** @type {{ key?: string } | string[]} */ order) => {
  const keys = order.map((o) => (typeof o === 'string' ? o : /** @type {string} */ (o.key)));
  return keys.filter((k) => list.includes(k));
};

/** The `include` value of a form: null when nothing is chosen. @param {ReturnType<typeof formFromEdition>} f */
export function includeOf(f) {
  const front = inOrder(f.front, FRONT_OPTIONS);
  const back = inOrder(f.back, BACK_OPTIONS);
  const exclude = inOrder(f.excludeStatuses, STATUS_OPTIONS);
  if (front.length === 0 && back.length === 0 && exclude.length === 0) return null;
  return { front, back, exclude_statuses: exclude };
}

/** The `distribution` value of a form: only the filled keys, null when none. @param {ReturnType<typeof formFromEdition>} f */
export function distributionOf(f) {
  /** @type {Record<string, any>} */
  const d = {};
  const bisac = parseBisac(f.bisac);
  const keywords = parseKeywords(f.keywords);
  if (bisac.length > 0) d.bisac = bisac;
  if (keywords.length > 0) d.keywords = keywords;
  const amount = f.price.trim() === '' ? null : parsePrice(f.price);
  if (amount !== null) d.price = { amount, currency: f.currency };
  if (f.publicationDate.trim() !== '') d.publication_date = f.publicationDate.trim();
  if (f.publisher.trim() !== '') d.publisher = f.publisher.trim();
  return Object.keys(d).length > 0 ? d : null;
}

/** The `interior` value of a form: the overrides, null when none. @param {ReturnType<typeof formFromEdition>} f */
export function interiorOf(f) {
  return Object.keys(f.interior).length > 0 ? f.interior : null;
}

/**
 * The keys that differ between the edition as read and the form, ready to send (null removes isbn, version, cover, interior, include and distribution). `{}` when nothing changed.
 * @param {any} edition @param {ReturnType<typeof formFromEdition>} f
 */
export function patchOf(edition, f) {
  const was = formFromEdition(edition);
  /** @type {Record<string, any>} */
  const patch = {};
  if (f.name.trim() !== was.name.trim()) patch.name = f.name.trim();
  if (f.format !== was.format) patch.format = f.format;
  if (f.isbn.trim() !== was.isbn.trim()) patch.isbn = f.isbn.trim() === '' ? null : f.isbn.trim();
  if (f.version.trim() !== was.version.trim()) patch.version = f.version.trim() === '' ? null : f.version.trim();
  if (f.cover !== was.cover) patch.cover = f.cover;
  if (!sameValue(includeOf(f), includeOf(was))) patch.include = includeOf(f);
  if (!sameValue(distributionOf(f), distributionOf(was))) patch.distribution = distributionOf(f);
  if (!sameValue(interiorOf(f), interiorOf(was))) patch.interior = interiorOf(f);
  if (f.notes !== was.notes) patch.notes = f.notes;
  return patch;
}

/** The body of a new edition from the "New edition" form. @param {{ name: string, format: string }} v */
export const newEditionBody = (v) => ({ name: v.name.trim(), format: v.format });

// ---- What the studio cards show -----------------------------------------------------------------------------------------------------------------------------------

/** A real (file-backed) edition? The virtual one has no slug. @param {any} e */
export const isReal = (e) => !!e && typeof e.slug === 'string' && e.slug !== '' && e.virtual !== true;

/** The book's interior settings with an edition's overrides over them, group by group. @param {Record<string, any> | null} layout @param {any} edition */
export function effectiveLayout(layout, edition) {
  if (!layout) return null;
  const o = isReal(edition) && edition.interior && typeof edition.interior === 'object' ? edition.interior : null;
  if (!o) return layout;
  const out = { ...layout, ...o };
  for (const g of ['margins', 'frontMatter', 'backMatter']) if (o[g] && typeof o[g] === 'object') out[g] = { ...(layout[g] ?? {}), ...o[g] };
  return out;
}

/**
 * The included content of the selected edition: its front and back matter choices and the chapter count. The virtual edition (or none) uses the book's own settings.
 * @param {{ layout: Record<string, any> | null, book: any, edition: any }} input
 */
export function editionContent({ layout, book, edition }) {
  const base = includedContent({ layout, book });
  if (!isReal(edition)) return base;
  const inc = edition.include ?? {};
  const front = FRONT_OPTIONS.filter((o) => (inc.front ?? []).includes(o.key)).map((o) => (o.key === 'copyright' ? 'Copyright page' : o.label));
  const back = BACK_OPTIONS.filter((o) => (inc.back ?? []).includes(o.key)).map((o) => o.label);
  return { front, chapters: base.chapters, back };
}

/** The statuses an export of this edition leaves out unless the author changes them. @param {any} edition @returns {string[]} */
export const excludedStatusesOf = (edition) => (Array.isArray(edition?.include?.exclude_statuses) ? [...edition.include.exclude_statuses] : []);

/** What the Export dialog needs of the selected edition, or null without one. @param {any} edition @returns {{ slug: string | null, name: string, excludeStatuses: string[] } | null} */
export function exportEditionOf(edition) {
  if (!edition) return null;
  return { slug: isReal(edition) ? edition.slug : null, name: String(edition.name ?? '').trim() || 'Primary edition', excludeStatuses: excludedStatusesOf(edition) };
}

// ---- Export history -------------------------------------------------------------------------------------------------------------------------------------------------

const OUTCOMES = { completed: 'Completed', failed: 'Failed', cancelled: 'Cancelled' };
const FORMAT_WORDS = { markdown: 'Markdown', docx: 'Word', epub: 'EPUB', pdf: 'PDF' };

/** "12.4 KB" for a byte count; "—" when unknown. @param {number | null | undefined} bytes */
export function sizeText(bytes) {
  if (typeof bytes !== 'number' || !Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/** "2026-11-30 14:05" in local time for an ISO text or milliseconds; '' when it is not a time. @param {number | string | null | undefined} at */
export function whenText(at) {
  if (at === null || at === undefined) return '';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  const p = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * The rows of the export history card, newest first, at most `max`. The edition shows by name ("Primary" when the export named none).
 * @param {any[]} rows @param {any[]} editions @param {number} [max]
 */
export function historyRows(rows, editions, max = 20) {
  const names = new Map((editions ?? []).filter(isReal).map((e) => [e.slug, e.name]));
  return (rows ?? []).slice(0, max).map((r, i) => ({
    key: String(r?.id ?? i),
    when: whenText(r?.at),
    edition: r?.edition ? (names.get(r.edition) ?? String(r.edition)) : 'Primary',
    format: FORMAT_WORDS[/** @type {keyof typeof FORMAT_WORDS} */ (r?.format)] ?? String(r?.format ?? ''),
    filename: String(r?.filename ?? ''),
    size: sizeText(r?.bytes),
    outcome: OUTCOMES[/** @type {keyof typeof OUTCOMES} */ (r?.outcome)] ?? String(r?.outcome ?? ''),
    outcomeKey: String(r?.outcome ?? ''),
  }));
}

// ---- The Book interior page and the ISBN notice ---------------------------------------------------------------------------------------------------------------------

/** The Book interior address for an edition: `?edition=<slug>` for a real edition, the plain address otherwise. @param {string} interiorPath @param {any} edition */
export const interiorEditionHref = (interiorPath, edition) => (isReal(edition) ? `${interiorPath}?edition=${encodeURIComponent(edition.slug)}` : interiorPath);

/** Where the interior page saves: into the selected real edition, or into the book. @param {any} edition @returns {{ kind: 'edition', slug: string, name: string } | { kind: 'book' }} */
export const interiorSaveTarget = (edition) => (isReal(edition) ? { kind: 'edition', slug: edition.slug, name: String(edition.name ?? edition.slug) } : { kind: 'book' });

/** "Saved to Paperback" or "Saved to the book". @param {ReturnType<typeof interiorSaveTarget>} target */
export const savedNote = (target) => (target.kind === 'edition' ? `Saved to ${target.name}` : 'Saved to the book');

/** The words of the "Previewing" chip: the edition name, or "Primary edition" without one. @param {any} edition */
export const previewingText = (edition) => `Previewing: ${isReal(edition) ? String(edition.name ?? edition.slug) : 'Primary edition'}`;

/** The body that saves interior changes into an edition: the changed keys merged over its current interior (`patch` null: remove all overrides). @param {any} edition @param {Record<string, any> | null} patch */
export function interiorSaveBody(edition, patch) {
  if (patch === null) return { interior: null };
  const merged = { ...(edition?.interior && typeof edition.interior === 'object' ? edition.interior : {}), ...patch };
  return { interior: Object.keys(merged).length > 0 ? merged : null };
}

const isbnKey = (/** @type {unknown} */ v) => String(v ?? '').replace(/[\s-]/g, '').toUpperCase();

/**
 * The ADR 0012 notice: when the book has edition files and the primary edition's ISBN differs from the book's own, exports use the primary's. Null when there is nothing to say.
 * @param {{ editions: any[], virtual?: boolean, bookIsbn: string | null }} input `bookIsbn` is null until Book details are read.
 * @returns {{ primaryIsbn: string, bookIsbn: string } | null}
 */
export function isbnNotice({ editions, virtual = false, bookIsbn }) {
  if (virtual || bookIsbn === null || !Array.isArray(editions)) return null;
  const primary = editions.find((e) => isReal(e) && e.primary);
  const mine = String(primary?.isbn ?? '').trim();
  if (!primary || mine === '') return null;
  if (isbnKey(mine) === isbnKey(bookIsbn)) return null;
  return { primaryIsbn: mine, bookIsbn: String(bookIsbn).trim() };
}

/** The sentence of the notice. @param {{ primaryIsbn: string, bookIsbn: string }} n */
export const isbnNoticeText = (n) => `The primary edition's ISBN (${n.primaryIsbn}) is used for exports. ${n.bookIsbn === '' ? 'Book details have no ISBN.' : `Book details still say ${n.bookIsbn}.`}`;
