// V3-P6 canon snapshots (docs/contracts/V3-P6-series-studio.md section 4): `<series>/canon/<slug>.md`, schema storyforge.canon-snapshot/v1.
// A snapshot names every live shared entry of a series at one moment (id, slug, sha256 of the file bytes); the entry text itself is kept as a content-addressed
// object, `<series>/canon/objects/<2hex>/<sha256>` (the layout of the receipt objects). Pure: no filesystem access. A bad file is a reported problem, never an exception.
import { parseText } from './frontmatter.mjs';

export const CANON_SCHEMA = 'storyforge.canon-snapshot/v1';
export const CANON_DIR = 'canon';
export const CANON_OBJECTS_DIR = 'canon/objects';

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ULID = '[0-9A-HJKMNP-TV-Z]{26}';
const NOTE_ID_RE = new RegExp(`^note_${ULID}$`);
const BOOK_ID_RE = new RegExp(`^book_${ULID}$`);
const ENTRY_ID_RE = /^entry_[A-Za-z0-9]+$/;
const SHA_RE = /^[0-9a-f]{64}$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The library-free path of a content-addressed object inside a series folder: `canon/objects/<2hex>/<sha256>`. @param {string} sha256 hex */
export const canonObjectPath = (sha256) => `${CANON_OBJECTS_DIR}/${sha256.slice(0, 2)}/${sha256}`;

/** Is this a file name (stem) a snapshot may have? @param {unknown} slug */
export const isCanonSlug = (slug) => typeof slug === 'string' && slug.length <= 80 && SLUG_RE.test(slug);

/**
 * @typedef {{ id: string, slug: string, sha256: string }} CanonEntry
 * @typedef {{ id: string, slug: string, title: string, taken: string, book: string | null, entries: CanonEntry[], note: string }} CanonSnapshot
 */

/**
 * Read one snapshot file. `stem` is the file name without `.md`; the `slug` field must equal it.
 * @param {string} text the file contents @param {string} stem
 * @returns {{ ok: true, snapshot: CanonSnapshot } | { ok: false, message: string }}
 */
export function parseCanonSnapshot(text, stem) {
  const bad = (message) => ({ ok: /** @type {const} */ (false), message });
  if (typeof text !== 'string') return bad('the file cannot be read');
  let parsed;
  try {
    parsed = parseText(text);
  } catch (e) {
    return bad(`the front matter cannot be read: ${String(/** @type {any} */ (e)?.message ?? e)}`);
  }
  if (parsed.status === 'error') return bad(`the front matter cannot be read: ${parsed.error?.message ?? 'unknown error'}`);
  if (parsed.status === 'none' || !isObject(parsed.fm)) return bad('the file has no front matter');
  const fm = /** @type {Record<string, any>} */ (parsed.fm);
  if (fm.schema !== CANON_SCHEMA) return bad(`schema must be ${CANON_SCHEMA}`);
  if (typeof fm.id !== 'string' || !NOTE_ID_RE.test(fm.id)) return bad('id must be note_ followed by a 26-character ULID');
  if (typeof fm.slug !== 'string' || !SLUG_RE.test(fm.slug)) return bad('slug must be lowercase words joined by hyphens');
  if (fm.slug !== stem) return bad(`slug ${fm.slug} must equal the file name ${stem}`);
  if (typeof fm.title !== 'string' || fm.title.trim() === '') return bad('title must be a non-empty string');
  if (typeof fm.taken !== 'string' || Number.isNaN(Date.parse(fm.taken))) return bad('taken must be a date and time');
  if (fm.book !== undefined && fm.book !== null && (typeof fm.book !== 'string' || !BOOK_ID_RE.test(fm.book))) return bad('book must be a book id');
  if (!Array.isArray(fm.entries)) return bad('entries must be a list');
  /** @type {CanonEntry[]} */
  const entries = [];
  const seen = new Set();
  for (const [i, e] of fm.entries.entries()) {
    if (!isObject(e)) return bad(`entries[${i}] must be a mapping with id, slug and sha256`);
    if (typeof e.id !== 'string' || !ENTRY_ID_RE.test(e.id)) return bad(`entries[${i}].id must be an entry id`);
    if (typeof e.slug !== 'string' || e.slug === '') return bad(`entries[${i}].slug must be a string`);
    if (typeof e.sha256 !== 'string' || !SHA_RE.test(e.sha256)) return bad(`entries[${i}].sha256 must be 64 lowercase hex digits`);
    if (seen.has(e.id)) return bad(`entries[${i}].id ${e.id} is listed twice`);
    seen.add(e.id);
    entries.push({ id: e.id, slug: e.slug, sha256: e.sha256 });
  }
  return { ok: true, snapshot: { id: fm.id, slug: fm.slug, title: fm.title, taken: fm.taken, book: typeof fm.book === 'string' ? fm.book : null, entries, note: parsed.body.replace(/^\s+|\s+$/g, '') } };
}

/** A YAML scalar for a string: bare when it is plainly a word-like token, else double-quoted (JSON strings are valid YAML). @param {string} s */
const scalar = (s) => (/^[a-z][a-z0-9-]*$/.test(s) && !['true', 'false', 'null'].includes(s) ? s : JSON.stringify(s));

/**
 * The file text of a snapshot (the one way it is written, so a file StoryForge saves always has this shape). The input is checked with the same rules as the reader.
 * @param {{ id: string, slug: string, title: string, taken: string, book?: string | null, entries: CanonEntry[], note?: string }} snapshot
 * @returns {string}
 */
export function serializeCanonSnapshot(snapshot) {
  const lines = ['---', `schema: ${CANON_SCHEMA}`, `id: ${snapshot.id}`, `slug: ${scalar(snapshot.slug)}`, `title: ${JSON.stringify(snapshot.title)}`, `taken: ${JSON.stringify(snapshot.taken)}`];
  if (snapshot.book) lines.push(`book: ${snapshot.book}`);
  if (snapshot.entries.length === 0) lines.push('entries: []');
  else {
    lines.push('entries:');
    for (const e of snapshot.entries) lines.push(`  - { id: ${e.id}, slug: ${scalar(e.slug)}, sha256: ${e.sha256} }`);
  }
  lines.push('---');
  const note = (snapshot.note ?? '').replace(/\r\n/g, '\n').trim();
  const text = `${lines.join('\n')}\n${note === '' ? '' : `${note}\n`}`;
  const back = parseCanonSnapshot(text, snapshot.slug);
  if (!back.ok) throw new Error(`not a valid canon snapshot: ${back.message}`);
  return text;
}
