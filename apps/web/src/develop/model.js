// The Studio view's projections (Develop mode's landing page). Pure: nothing is read or sent here. Everything is made from the notes list (GET /notes), the canvases
// list (GET /canvases) and the ledger (GET /ledger) the app already has.
import { isIdea, isParked, isPromoted } from '../notes/ideas-model.js';

const enc = encodeURIComponent;
const text = (v) => (typeof v === 'string' ? v : '');
const newest = (a, b) => text(b.updated_at).localeCompare(text(a.updated_at)) || text(a.title).localeCompare(text(b.title));

/** /books/:id/studio with the optional ?idea= (the selected idea's note id). @param {string} bookId @param {{ idea?: string | null }} [q] */
export const studioHref = (bookId, { idea = null } = {}) => `/books/${enc(bookId)}/studio${idea ? `?idea=${enc(idea)}` : ''}`;

/** @param {string} [search] the query string @returns {{ idea: string | null }} */
export function parseStudioSearch(search = '') {
  const idea = new URLSearchParams(search).get('idea');
  return { idea: idea && idea.trim() !== '' ? idea : null };
}

/** The open ideas of the inbox (neither parked nor promoted), newest first. @param {any[]} notes the notes list */
export const openIdeas = (notes) => notes.filter((n) => isIdea(n) && !isParked(n) && !isPromoted(n)).sort(newest);

/** The idea the URL selects, among all the live ideas (so a parked idea stays selected while its state changes), or null. @param {any[]} notes @param {string | null} id */
export const selectedIdea = (notes, id) => (id ? (notes.filter(isIdea).find((n) => n.id === id) ?? null) : null);

/** The note the Notebook card reads: the most recently updated live note that is not an idea (those are in the inbox) and not a source. Null when there is none. @param {any[]} notes */
export const latestNote = (notes) => notes.filter((n) => n && !n.archived && n.kind !== 'source' && !isIdea(n)).sort(newest)[0] ?? null;

/** The research notes for the Research card: live research notes that are not ideas, newest first, at most `limit`. @param {any[]} notes @param {number} [limit] */
export const researchNotes = (notes, limit = 6) => notes.filter((n) => n && n.kind === 'research' && !n.archived && !isIdea(n)).sort(newest).slice(0, limit);

/**
 * The tints of the sticky notes: a small fixed set, each a status token mixed into the surface so the text on it keeps 4.5:1 (test/develop-studio.test.mjs checks it).
 * `background` is the CSS value; `token` and `percent` are what it is made of.
 */
export const TINTS = Object.freeze(
  [
    { key: 'accent', token: '--accent', percent: 16 },
    { key: 'info', token: '--info', percent: 16 },
    { key: 'ok', token: '--ok', percent: 16 },
    { key: 'warning', token: '--warning', percent: 16 },
  ].map((t) => Object.freeze({ ...t, background: `color-mix(in srgb, var(${t.token}) ${t.percent}%, var(--surface))` })),
);

/** The tint of an idea: from its id, so a card keeps its colour when the list changes. @param {string} id */
export function tintFor(id) {
  let h = 0;
  for (const ch of String(id ?? '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

/** The canvases of the list as rows: title, card count (null when the file cannot be read), slug. Archived ones are not in `canvases`. @param {{ canvases?: any[] } | null | undefined} list */
export const canvasRows = (list) =>
  (Array.isArray(list?.canvases) ? list.canvases : []).filter((c) => c && typeof c.slug === 'string').map((c) => ({ slug: c.slug, title: text(c.title) || c.slug, nodes: c.problem || typeof c.nodes !== 'number' ? null : c.nodes }));
