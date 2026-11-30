// v3 Phase 9 M4 (ADR 0012): a book's editions, resolved from its edition files, or the one virtual primary edition built from book.md.
// Pure: no file access. Shared by @storyforge/core (the editions API) and @storyforge/export (export by edition).
import { EDITION_BACK, EDITION_FRONT } from './schema.mjs';

/**
 * @typedef {{
 *   slug: string | null, name: string, format: 'print' | 'ebook' | 'hardcover', primary: boolean, virtual: boolean,
 *   isbn: string | null, version: string | null, interior: Record<string, unknown>,
 *   include: { front: string[], back: string[], exclude_statuses: string[] }, cover: string | null,
 *   distribution: { bisac: string[], keywords: string[], price: { amount: number, currency: string } | null, publication_date: string | null, publisher: string | null },
 *   id: string | null, file: string | null, notes: string, created: string | null,
 * }} Edition
 */

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const str = (v) => (typeof v === 'string' && v !== '' ? v : null);
const list = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : null);

/** The include lists with defaults: every front and back section, no excluded status (what an export did before editions). @param {unknown} inc */
export function includeOf(inc) {
  const m = isMap(inc) ? /** @type {Record<string, unknown>} */ (inc) : {};
  return {
    front: list(m.front) ?? [...EDITION_FRONT],
    back: list(m.back) ?? [...EDITION_BACK],
    exclude_statuses: list(m.exclude_statuses) ?? [],
  };
}

/** @param {unknown} d */
function distributionOf(d) {
  const m = isMap(d) ? /** @type {Record<string, any>} */ (d) : {};
  const p = m.price;
  return {
    bisac: list(m.bisac) ?? [],
    keywords: list(m.keywords) ?? [],
    price: isMap(p) && typeof p.amount === 'number' && typeof p.currency === 'string' ? { amount: p.amount, currency: p.currency } : null,
    publication_date: str(m.publication_date),
    publisher: str(m.publisher),
  };
}

/**
 * The virtual primary edition of a book with no edition files: book.md's isbn, edition (as the version) and cover; the book's own interior applies.
 * @param {Record<string, any>} bookFm
 * @returns {Edition}
 */
export function virtualEdition(bookFm) {
  const fm = bookFm ?? {};
  return {
    slug: null, name: 'Primary edition', format: 'print', primary: true, virtual: true,
    isbn: str(fm.isbn), version: str(fm.edition), interior: {}, include: includeOf(null), cover: str(fm.cover),
    distribution: distributionOf(null), id: null, file: null, notes: '', created: null,
  };
}

/**
 * One edition file as an Edition.
 * @param {{ fm: Record<string, any>, body?: string, rel?: string, file?: string }} doc
 * @returns {Edition}
 */
export function editionOfDoc(doc) {
  const fm = doc.fm ?? {};
  return {
    slug: str(fm.slug), name: str(fm.name) ?? str(fm.slug) ?? 'Edition',
    format: fm.format === 'ebook' || fm.format === 'hardcover' ? fm.format : 'print',
    primary: fm.primary === true, virtual: false,
    isbn: str(fm.isbn), version: str(fm.version), interior: isMap(fm.interior) ? { ...fm.interior } : {},
    include: includeOf(fm.include), cover: str(fm.cover), distribution: distributionOf(fm.distribution),
    id: str(fm.id), file: doc.rel ?? doc.file ?? null, notes: typeof doc.body === 'string' ? doc.body.trim() : '',
    created: typeof fm.created === 'string' ? fm.created : null,
  };
}

/**
 * A book's editions: its live edition files (primary first, then by name), or the one virtual primary edition when it has none.
 * @param {{ kind: string, archived?: boolean, fm: any, body?: string, rel?: string, file?: string }[]} docs the book's typed documents
 * @param {Record<string, any>} bookFm book.md front matter
 * @returns {Edition[]}
 */
export function editionsOf(docs, bookFm) {
  const eds = (docs ?? []).filter((d) => d.kind === 'edition' && !d.archived).map(editionOfDoc);
  if (eds.length === 0) return [virtualEdition(bookFm)];
  return eds.sort((a, b) => (a.primary !== b.primary ? (a.primary ? -1 : 1) : a.name.localeCompare(b.name) || String(a.slug).localeCompare(String(b.slug))));
}

/**
 * The edition an export or preview uses: the named one, or the primary (the first primary; validation reports more than one). Null when the slug is unknown.
 * @param {Edition[]} editions @param {string | undefined | null} slug
 * @returns {Edition | null}
 */
export function pickEdition(editions, slug) {
  if (slug === undefined || slug === null || slug === '') return editions.find((e) => e.primary) ?? editions[0] ?? null;
  return editions.find((e) => e.slug === slug) ?? null;
}
