// Pure helpers of the "In the story" section of an entry: the chapters to pick from, the URLs it reads, and the state events of one entry in order.
const enc = encodeURIComponent;

/** Is this entry a character (the only kind that has knowledge and state in the ledgers)? @param {{ type?: string | null } | null | undefined} entry */
export const isCharacterEntry = (entry) => entry?.type === 'character';

/** The chapter numbers of GET /codex/entries `chapters`, ascending and distinct. @param {{ chapter: number }[] | undefined} chapters */
export function chapterList(chapters) {
  return [...new Set((chapters ?? []).map((c) => c.chapter).filter((n) => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
}

/** The chapter chosen when none is: the latest. Null when the book has none. @param {number[]} list */
export const latestChapter = (list) => (list.length > 0 ? list[list.length - 1] : null);

export const storyKnowledgeUrl = (/** @type {string} */ bookId, /** @type {string} */ entryId, /** @type {number | null} */ at) =>
  `/api/books/${enc(bookId)}/knowledge?character=${enc(entryId)}${at === null ? '' : `&at=${at}`}`;
export const storyEventsUrl = (/** @type {string} */ bookId) => `/api/books/${enc(bookId)}/state-events?chapter=all`;

/**
 * The state events of one entry, in chapter order (events with no chapter last; the book's order otherwise kept): `{ chapter, kind, value }`.
 * @param {any[] | null | undefined} events GET /state-events @param {string} entryId
 */
export function entryStateChanges(events, entryId) {
  return (events ?? [])
    .map((ev, i) => ({ ev, i }))
    .filter(({ ev }) => ev?.subject?.id === entryId)
    .sort((a, b) => (a.ev.chapter ?? Infinity) - (b.ev.chapter ?? Infinity) || a.i - b.i)
    .map(({ ev }) => ({ chapter: Number.isInteger(ev.chapter) ? ev.chapter : null, kind: ev.kind, value: typeof ev.value === 'string' ? ev.value : '' }));
}
