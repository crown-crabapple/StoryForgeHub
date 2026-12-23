// The Series world (/books/:id/shared): the characters, places and lore a series shares, seen as one page, and the way a book's own entries are
// brought into the series. Pure: the requests, groupings and words. The page is SeriesWorld.jsx.
import { BUILTIN_TYPES, fold, matchesQuery } from '../codex/model.js';

const enc = encodeURIComponent;
const base = (bookId) => `/api/books/${enc(bookId)}`;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const worldUrls = (bookId) => ({
  entries: `${base(bookId)}/codex/entries`,
  types: `${base(bookId)}/codex/types`,
  plan: `${base(bookId)}/series-plan`,
  notes: `${base(bookId)}/series-notes`,
});

/** The bulk move: a book's own entries into its series (POST /api/books/:b/series-world/move). @param {string} bookId @param {string[]} ids */
export const moveRequest = (bookId, ids) => ({ method: /** @type {const} */ ('POST'), url: `${base(bookId)}/series-world/move`, body: { entries: ids } });

/** What the page says about the shared world before anything is in it. */
export const EMPTY_WORLD = 'Nothing is shared yet. Add a character, place or piece of lore here, or bring entries in from a book, and every book in the series will see them.';

/** The plural label of a type: the type file's, else a built-in's, else the key. @param {string | null} type @param {{ type: string, plural?: string, name?: string }[]} types */
export function typeLabel(type, types) {
  const t = (types ?? []).find((x) => x.type === type);
  if (t?.plural) return t.plural;
  if (!type) return 'Other';
  return type.charAt(0).toUpperCase() + type.slice(1).replace(/-/g, ' ') + (type.endsWith('s') ? '' : 's');
}

/** Built-in types first (in their order), then the rest by label. */
function typeOrder(a, b, types) {
  const rank = (t) => (BUILTIN_TYPES.includes(t) ? BUILTIN_TYPES.indexOf(t) : 100);
  return rank(a) - rank(b) || typeLabel(a, types).localeCompare(typeLabel(b, types));
}

/**
 * Live entries grouped by type: [{ type, label, entries }], groups in type order, entries by name.
 * @param {any[]} entries @param {{ type: string, plural?: string }[]} types
 */
export function groupByType(entries, types) {
  const by = new Map();
  for (const e of entries) {
    const k = e.type ?? null;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(e);
  }
  return [...by.keys()]
    .sort((a, b) => typeOrder(a, b, types))
    .map((type) => ({ type, label: typeLabel(type, types), entries: by.get(type).sort((x, y) => (x.name ?? '').localeCompare(y.name ?? '')) }));
}

/**
 * The shared world of a book's Codex list: its series' live entries and its universe's, each grouped by type, filtered by `query` (name, aliases, fields).
 * @param {{ entries?: any[], series?: any, universe?: any } | null | undefined} list GET codex/entries @param {any[]} types @param {string} [query]
 */
export function sharedWorld(list, types, query = '') {
  const live = (list?.entries ?? []).filter((e) => e.shared && !e.archived);
  const series = live.filter((e) => e.scope !== 'universe');
  const universe = live.filter((e) => e.scope === 'universe');
  const hits = (xs) => xs.filter((e) => matchesQuery(e, query));
  return {
    series: list?.series ?? null,
    universe: list?.universe ?? null,
    counts: { series: series.length, universe: universe.length },
    seriesGroups: groupByType(hits(series), types),
    universeGroups: groupByType(hits(universe), types),
  };
}

/** The first line of an entry's text, cut to about `max` characters; '' when it has none. @param {any} entry @param {number} [max] */
export function entryBlurb(entry, max = 140) {
  const text = (entry?.sections ?? []).map((s) => s.text ?? '').find((t) => typeof t === 'string' && t.trim() !== '') ?? '';
  const one = text.replace(/\s+/g, ' ').trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[,.;:\s]+$/, '')}…`;
}

/** The letters shown when an entry has no portrait. @param {string | null | undefined} name */
export function initials(name) {
  const words = String(name ?? '')
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w));
  return (words.length === 0 ? '?' : words.length === 1 ? words[0].slice(0, 2) : `${words[0][0]}${words[words.length - 1][0]}`).toUpperCase();
}

/**
 * A book's own live entries that can be brought into the series, grouped by type. An entry whose slug the series already uses is marked `taken`
 * (it would be refused: the book's entry with that name already takes the shared one's place in this book).
 * @param {any[] | null | undefined} entries GET codex/entries of that book @param {any[]} types @param {string} [query]
 */
export function bringRows(entries, types, query = '') {
  const all = entries ?? [];
  const sharedSlugs = new Set(all.filter((e) => e.shared).map((e) => e.slug).filter(Boolean));
  const own = all.filter((e) => !e.shared && !e.archived && matchesQuery(e, query)).map((e) => ({ ...e, taken: e.slug != null && sharedSlugs.has(e.slug) }));
  return groupByType(own, types);
}

/** The ids of the rows that can be picked (not `taken`). @param {ReturnType<typeof bringRows>} groups */
export const pickable = (groups) => groups.flatMap((g) => g.entries.filter((e) => !e.taken).map((e) => e.id));

/** The words of the confirm step. @param {number} n @param {string} bookTitle @param {string} seriesTitle */
export const moveQuestion = (n, bookTitle, seriesTitle) =>
  `Move ${plural(n, 'entry', 'entries')} out of ${bookTitle} and into ${seriesTitle}? Every book in the series will see ${n === 1 ? 'it' : 'them'}. Links keep working, and pictures are copied along.`;

const SKIP_REASONS = {
  SLUG_TAKEN: 'the series already has an entry with that name',
  ASSET_TAKEN: 'the series already has a different picture with the same file name',
  WOULD_BREAK: 'moving it would break something in the series',
  NOT_FOUND: 'it is not in the book any more',
};

/**
 * The sentence after a move, and one line per skipped entry.
 * @param {{ moved?: any[], skipped?: any[], types?: string[] } | null | undefined} result
 * @returns {{ text: string, skipped: string[] }}
 */
export function moveResult(result) {
  const moved = result?.moved ?? [];
  const skipped = result?.skipped ?? [];
  const types = result?.types ?? [];
  const parts = [moved.length === 0 ? 'Nothing was moved.' : `Moved ${plural(moved.length, 'entry', 'entries')} into the series.`];
  if (types.length > 0) parts.push(`${plural(types.length, 'custom type')} came along.`);
  if (skipped.length > 0) parts.push(`${plural(skipped.length, 'entry', 'entries')} stayed in the book:`);
  return { text: parts.join(' '), skipped: skipped.map((s) => `${s.name ?? s.slug ?? s.ref}: ${SKIP_REASONS[s.code] ?? s.message ?? s.code}`) };
}

/** A refused or failed request in plain words. @param {number} status @param {any} json @param {string} fallback */
export function explainWorldFailure(status, json, fallback) {
  if (status === 0) return 'The server could not be reached.';
  if (json?.code === 'NOT_IN_SERIES') return 'This book is not in a series.';
  if (json?.code === 'SERIES_ACCESS' || json?.code === 'UNIVERSE_ACCESS') return 'Shared entries change every book of the series. Only someone with access to all of its books can change them.';
  if (status === 403) return 'You do not have permission to change this.';
  if (status === 409 && json?.code === 'SLUG_TAKEN') return 'The series already has an entry with that name.';
  return typeof json?.message === 'string' && json.message !== '' ? json.message : fallback;
}

/** Does `name` fold to the same text as one of `names`? (a new shared entry should not repeat one) @param {string} name @param {any[]} entries */
export const nameTaken = (name, entries) => entries.some((e) => fold(e.name ?? '') === fold(name));

// ------------------------------------------------------------------------------------------------ series notes

/** Categories offered when writing a note (any other text is fine too). */
export const NOTE_CATEGORIES = Object.freeze(['Themes', 'History', 'Timeline', 'Long plan', 'Ideas', 'Research', 'Rules of the world']);
export const NOTE_LIMITS = Object.freeze({ title: 200, category: 60, body: 100_000 });

export const notesUrl = (bookId) => `${base(bookId)}/series-notes`;
/** @param {string} bookId @param {{ title: string, category: string, body: string }} f */
export const noteCreateRequest = (bookId, f) => ({ method: /** @type {const} */ ('POST'), url: notesUrl(bookId), body: { title: f.title.trim(), ...(f.category.trim() ? { category: f.category.trim() } : {}), body: f.body } });
/** @param {string} bookId @param {{ slug: string, sha256?: string }} note @param {{ title: string, category: string, body: string }} f */
export const noteUpdateRequest = (bookId, note, f) => ({
  method: /** @type {const} */ ('POST'),
  url: `${notesUrl(bookId)}/${enc(note.slug)}`,
  body: { title: f.title.trim(), category: f.category.trim() === '' ? null : f.category.trim(), body: f.body, ...(note.sha256 ? { base_sha256: note.sha256 } : {}) },
});
/** @param {string} bookId @param {{ slug: string }} note */
export const noteDeleteRequest = (bookId, note) => ({ method: /** @type {const} */ ('POST'), url: `${notesUrl(bookId)}/${enc(note.slug)}/delete`, body: {} });

/** A problem with the form, or null. @param {{ title: string, category: string, body: string }} f */
export function noteFormProblem(f) {
  if (f.title.trim() === '') return 'Give the note a title.';
  if (f.title.length > NOTE_LIMITS.title || /[\r\n]/.test(f.title)) return `The title must be one line of at most ${NOTE_LIMITS.title} characters.`;
  if (f.category.length > NOTE_LIMITS.category || /[\r\n]/.test(f.category)) return `The category must be one line of at most ${NOTE_LIMITS.category} characters.`;
  if (f.body.length > NOTE_LIMITS.body) return 'The note is too long.';
  return null;
}

/** The categories the notes use, by name, then how many have none. @param {any[]} notes */
export function noteCategories(notes) {
  const names = [...new Set((notes ?? []).map((n) => n.category).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  return { names, uncategorised: (notes ?? []).filter((n) => !n.category).length };
}

/** The notes in one category ('' = all, null-category notes under '—'), matching `query` in title, category or text. @param {any[]} notes @param {string} category @param {string} [query] */
export function filterNotes(notes, category, query = '') {
  const q = fold(query ?? '');
  return (notes ?? []).filter((n) => (category === '' || (category === '—' ? !n.category : n.category === category)) && (q === '' || [n.title, n.category ?? '', n.body].some((t) => fold(t).includes(q))));
}

/** "Updated 3 Dec 2026" (local date). @param {string | null | undefined} iso */
export function updatedText(iso) {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '';
  return `Updated ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

/** A refused note write in plain words. @param {number} status @param {any} json @param {string} fallback */
export function explainNoteFailure(status, json, fallback) {
  if (status === 409 && json?.current) return 'Someone changed this note since you opened it. Your text is still in the form: copy what you need, then reopen the note.';
  if (status === 404) return 'That note is not there any more. Reload the page.';
  return explainWorldFailure(status, json, fallback);
}
