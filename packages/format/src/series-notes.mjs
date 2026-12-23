// Series notes: `<series>/notes/<slug>.md`, schema storyforge.series-note/v1. Notes about a whole series that belong to no one book: themes, history,
// the long plan, ideas for later books. Additive within v1: validate() does not read them (they sit outside codex/ and archive/, and the folder holds no book.md).
// Pure: no filesystem access. A bad file is a reported problem, never an exception.
import { parseText } from './frontmatter.mjs';

export const SERIES_NOTE_SCHEMA = 'storyforge.series-note/v1';
export const SERIES_NOTES_DIR = 'notes';
export const SERIES_NOTE_LIMITS = Object.freeze({ title: 200, category: 60, body: 100_000 });

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const NOTE_ID_RE = /^note_[0-9A-HJKMNP-TV-Z]{26}$/;
// one line of text: no control characters (tab allowed)
const LINE_RE = /^[^\u0000-\u0008\u000a-\u001f\u007f]*$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isDate = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** Is this a file name (stem) a series note may have? @param {unknown} slug */
export const isSeriesNoteSlug = (slug) => typeof slug === 'string' && slug.length <= 80 && SLUG_RE.test(slug) && slug !== 'book';

/** A title or category problem, or null. @param {unknown} v @param {number} max @param {string} name @param {boolean} required */
export function seriesNoteLineProblem(v, max, name, required) {
  if (v === undefined || v === null || v === '') return required ? `${name} is required` : null;
  if (typeof v !== 'string' || v.trim() === '') return `${name} must be text`;
  if (v.length > max) return `${name} must be at most ${max} characters`;
  if (!LINE_RE.test(v)) return `${name} must be one line of text`;
  return null;
}

/**
 * @typedef {{ id: string, slug: string, title: string, category: string | null, created: string, updated: string, body: string }} SeriesNote
 */

/**
 * Read one note file. `stem` is the file name without `.md`; the `slug` field must equal it.
 * @param {string} text @param {string} stem
 * @returns {{ ok: true, note: SeriesNote } | { ok: false, message: string }}
 */
export function parseSeriesNote(text, stem) {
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
  if (fm.schema !== SERIES_NOTE_SCHEMA) return bad(`schema must be ${SERIES_NOTE_SCHEMA}`);
  if (typeof fm.id !== 'string' || !NOTE_ID_RE.test(fm.id)) return bad('id must be note_ followed by a 26-character ULID');
  if (typeof fm.slug !== 'string' || !isSeriesNoteSlug(fm.slug)) return bad('slug must be lowercase words joined by hyphens');
  if (fm.slug !== stem) return bad(`slug ${fm.slug} must equal the file name ${stem}`);
  const t = seriesNoteLineProblem(fm.title, SERIES_NOTE_LIMITS.title, 'title', true);
  if (t) return bad(t);
  const c = seriesNoteLineProblem(fm.category, SERIES_NOTE_LIMITS.category, 'category', false);
  if (c) return bad(c);
  if (!isDate(fm.created)) return bad('created must be a date and time');
  if (!isDate(fm.updated)) return bad('updated must be a date and time');
  return {
    ok: true,
    note: { id: fm.id, slug: fm.slug, title: fm.title.trim(), category: typeof fm.category === 'string' && fm.category.trim() !== '' ? fm.category.trim() : null, created: fm.created, updated: fm.updated, body: parsed.body.replace(/^\s+|\s+$/g, '') },
  };
}

/**
 * The file text of a note (the one way it is written). The input is checked with the same rules as the reader.
 * @param {SeriesNote} note @returns {string}
 */
export function serializeSeriesNote(note) {
  const lines = ['---', `schema: ${SERIES_NOTE_SCHEMA}`, `id: ${note.id}`, `slug: ${note.slug}`, `title: ${JSON.stringify(note.title)}`];
  if (note.category) lines.push(`category: ${JSON.stringify(note.category)}`);
  lines.push(`created: ${JSON.stringify(note.created)}`, `updated: ${JSON.stringify(note.updated)}`, '---');
  const body = (note.body ?? '').replace(/\r\n/g, '\n').trim();
  const text = `${lines.join('\n')}\n${body === '' ? '' : `\n${body}\n`}`;
  const back = parseSeriesNote(text, note.slug);
  if (!back.ok) throw new Error(`not a valid series note: ${back.message}`);
  return text;
}
