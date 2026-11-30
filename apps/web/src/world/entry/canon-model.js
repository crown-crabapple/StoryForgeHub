// Pure helpers of the canon level, canonical facts and character states on the World entry page. No React, no fetch.
// An entry carries `canon_level` ('primary' | 'secondary' | 'tentative' | null), `facts` [{ text, scene? }] and `states` [{ name, from?, to?, note? }] (from / to are chapter ids).
import { chapterShort, factsOf } from '../../codex/model.js';

export const FACTS_LIMIT = 100;
export const FACT_TEXT_MAX = 500;
export const STATES_LIMIT = 50;
export const STATE_NAME_MAX = 80;
export const STATE_NOTE_MAX = 500;

export const CANON_LEVELS = [
  { key: 'primary', label: 'Primary' },
  { key: 'secondary', label: 'Secondary' },
  { key: 'tentative', label: 'Tentative' },
];

/** "Primary", "Secondary", "Tentative", or '' when not set. @param {string | null | undefined} level */
export const canonLabel = (level) => CANON_LEVELS.find((l) => l.key === level)?.label ?? '';

/**
 * The chapters of the book outline (GET /api/books/:id) in book order: [{ id, chapter, label, title }]. Only chapters with an id (those with a chapter.md) can be named by a state.
 * @param {any} book
 */
export function outlineChapters(book) {
  return (book?.acts ?? []).flatMap((a) => a.chapters ?? []).filter((c) => typeof c.id === 'string' && c.id !== '').map((c) => ({ id: c.id, chapter: c.chapter, label: c.label ?? chapterShort(c.chapter), title: c.title ?? null }));
}

/** The scenes of the outline in book order: [{ id, title, chapter }]. @param {any} book */
export function outlineScenes(book) {
  return (book?.acts ?? []).flatMap((a) => (a.chapters ?? []).flatMap((c) => (c.scenes ?? []).map((s) => ({ id: s.id, title: s.title ?? s.id, chapter: c.chapter }))));
}

const indexOfChapter = (/** @type {{ id: string }[]} */ chapters, /** @type {string | null | undefined} */ id) => (id ? chapters.findIndex((c) => c.id === id) : -1);

/**
 * "Ch 6–12", "Ch 6" (same chapter), "From Ch 6", "Until Ch 12"; '' when neither end is a known chapter.
 * @param {{ from?: string | null, to?: string | null }} state @param {{ id: string, chapter: number }[]} chapters
 */
export function rangeLabel(state, chapters) {
  const a = chapters.find((c) => c.id === state.from);
  const b = chapters.find((c) => c.id === state.to);
  if (a && b) return a.id === b.id ? chapterShort(a.chapter) : `${chapterShort(a.chapter)}–${b.chapter}`;
  if (a) return `From ${chapterShort(a.chapter)}`;
  if (b) return `Until ${chapterShort(b.chapter)}`;
  return '';
}

/** The states in chapter order: by the chapter they start in (else the one they end in), a state with no known chapter first; the file order breaks ties. @param {any[] | null | undefined} states @param {{ id: string }[]} chapters */
export function orderStates(states, chapters) {
  const key = (/** @type {any} */ s) => {
    const f = indexOfChapter(chapters, s.from);
    return f >= 0 ? f : indexOfChapter(chapters, s.to);
  };
  return (states ?? []).map((s, i) => ({ s, i, k: key(s) })).sort((x, y) => x.k - y.k || x.i - y.i).map((x) => x.s);
}

/**
 * The arc stepper: the states in chapter order, each with its range label and `current` when the chapter (an outline chapter id) falls in its range.
 * @param {any[] | null | undefined} states @param {{ id: string, chapter: number }[]} chapters @param {string | null} [currentChapterId]
 */
export function arcSteps(states, chapters, currentChapterId = null) {
  const at = indexOfChapter(chapters, currentChapterId);
  return orderStates(states, chapters).map((s) => {
    const f = indexOfChapter(chapters, s.from);
    const t = indexOfChapter(chapters, s.to);
    const current = at >= 0 && (f >= 0 || t >= 0) && (f < 0 || at >= f) && (t < 0 || at <= t);
    return { name: s.name, range: rangeLabel(s, chapters), current };
  });
}

/** The outline chapter id a selection (scene or chapter) is in, or null. @param {{ kind: string, id: string } | null | undefined} selection @param {any} book */
export function chapterIdOfSelection(selection, book) {
  if (!selection) return null;
  const chapters = (book?.acts ?? []).flatMap((a) => a.chapters ?? []);
  if (selection.kind === 'chapter') return chapters.find((c) => c.id === selection.id)?.id ?? null;
  if (selection.kind === 'scene') return chapters.find((c) => (c.scenes ?? []).some((s) => s.id === selection.id))?.id ?? null;
  return null;
}

const oneLine = (/** @type {string} */ t) => t.replace(/\s+/g, ' ').trim();

/**
 * A fact as the form gives it, checked: { fact } or { error }. @param {{ text: string, scene?: string | null }} f
 */
export function checkFact(f) {
  const text = oneLine(f.text ?? '');
  if (text === '') return { error: 'Write the fact.' };
  if (text.length > FACT_TEXT_MAX) return { error: `A fact can be at most ${FACT_TEXT_MAX} characters.` };
  return { fact: { text, ...(f.scene ? { scene: f.scene } : {}) } };
}

/** A state as the form gives it, checked: { state } or { error }. @param {{ name: string, from?: string | null, to?: string | null, note?: string }} s @param {{ id: string }[]} [chapters] */
export function checkState(s, chapters = []) {
  const name = oneLine(s.name ?? '');
  const note = oneLine(s.note ?? '');
  if (name === '') return { error: 'Name the state.' };
  if (name.length > STATE_NAME_MAX) return { error: `A state name can be at most ${STATE_NAME_MAX} characters.` };
  if (note.length > STATE_NOTE_MAX) return { error: `A note can be at most ${STATE_NOTE_MAX} characters.` };
  const f = indexOfChapter(chapters, s.from);
  const t = indexOfChapter(chapters, s.to);
  if (f >= 0 && t >= 0 && t < f) return { error: 'The state cannot end before it starts.' };
  return { state: { name, ...(s.from ? { from: s.from } : {}), ...(s.to ? { to: s.to } : {}), ...(note ? { note } : {}) } };
}

/** The list with `item` added at the end, or null when the limit is reached. @template T @param {T[] | null | undefined} list @param {T} item @param {number} limit */
export const addItem = (list, item, limit) => ((list ?? []).length >= limit ? null : [...(list ?? []), item]);

/** The list with item `at` replaced. @template T @param {T[] | null | undefined} list @param {number} at @param {T} item */
export const replaceItem = (list, at, item) => (list ?? []).map((x, i) => (i === at ? item : x));

/** The list without item `at`. @template T @param {T[] | null | undefined} list @param {number} at */
export const removeItem = (list, at) => (list ?? []).filter((_, i) => i !== at);

/** The Statement of an entry (a Rule's typed field), as one line; '' when it has none. @param {any} entry */
export function statementOf(entry) {
  const hit = factsOf(entry?.fields).find((f) => /^statement$/i.test(f.label));
  return hit ? oneLine(hit.value) : '';
}
