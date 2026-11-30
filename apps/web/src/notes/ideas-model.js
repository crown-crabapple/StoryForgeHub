// The Ideas inbox's projections and write requests (V3 Phase 4). Pure: nothing is sent here.
// An idea is a research note tagged `idea`. Parking is the tag `parked`; promoting links the idea to a Codex entry and adds the tag `promoted`.
// Only tags and links of existing research notes are used: no new note kind and no new field.
import { PRIORITIES } from '../tasks/model.js';
import { noteArchiveRequest, noteFieldsRequest, noteUrl } from './requests.js';

const enc = encodeURIComponent;
const base = (bookId) => `/api/books/${enc(bookId)}`;

export const IDEA_TAG = 'idea';
export const PARKED_TAG = 'parked';
export const PROMOTED_TAG = 'promoted';

/** v3 Phase 9 M1: the stage of an idea (the note field `stage`), in the order of the track. */
export const IDEA_STAGES = [
  { key: 'idea', label: 'Idea' },
  { key: 'explore', label: 'Explore' },
  { key: 'refine', label: 'Refine' },
  { key: 'decide', label: 'Decide' },
];
/** The priorities an idea can have (the note field `priority`): the same three as a task. */
export const IDEA_PRIORITIES = PRIORITIES;
/** @param {string | null | undefined} key */
export const stageLabel = (key) => IDEA_STAGES.find((s) => s.key === key)?.label ?? null;
/** @param {string | null | undefined} key */
export const ideaPriorityLabel = (key) => IDEA_PRIORITIES.find((p) => p.key === key)?.label ?? null;

/** The chips a card shows for the stage and the priority, only for what is set. @param {{ stage?: string | null, priority?: string | null }} n @returns {{ key: 'stage' | 'priority', text: string }[]} */
export function ideaChips(n) {
  const out = [];
  const stage = stageLabel(n?.stage);
  const priority = IDEA_PRIORITIES.find((p) => p.key === n?.priority);
  if (stage) out.push({ key: /** @type {const} */ ('stage'), text: stage });
  if (priority) out.push({ key: /** @type {const} */ ('priority'), text: priority.pill });
  return out;
}

/** What a click on a stage of the track sets: the stage, or null (clear) when it is the current one. @param {string | null | undefined} current @param {string} clicked */
export const stageAfterClick = (current, clicked) => (current === clicked ? null : clicked);

/** The filters of the explorer, in order. */
export const IDEA_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'parked', label: 'Parked' },
  { key: 'promoted', label: 'Promoted' },
];

/** /books/:id/ideas with the optional ?show= of the page. @param {string} bookId @param {{ show?: string | null }} [q] */
export function ideasHref(bookId, { show = null } = {}) {
  return `/books/${enc(bookId)}/ideas${show && show !== 'all' ? `?show=${enc(show)}` : ''}`;
}

/** @param {string} search the query string of the URL @returns {{ show: string }} */
export function parseIdeasSearch(search = '') {
  const show = new URLSearchParams(search).get('show');
  return { show: IDEA_FILTERS.some((f) => f.key === show) ? /** @type {string} */ (show) : 'all' };
}

/** Is this note in the inbox: a live research note tagged `idea`? @param {{ kind?: string, archived?: boolean, tags?: string[] } | null | undefined} n */
export const isIdea = (n) => Boolean(n) && n?.kind === 'research' && !n.archived && (n.tags ?? []).includes(IDEA_TAG);

/** @param {{ tags?: string[] }} n */
export const isParked = (n) => (n.tags ?? []).includes(PARKED_TAG);

/** Promoted: tagged `promoted`, or linked to a Codex entry. @param {{ tags?: string[], links?: { kind?: string | null }[] }} n */
export const isPromoted = (n) => (n.tags ?? []).includes(PROMOTED_TAG) || (n.links ?? []).some((l) => l.kind === 'entry');

/** The inbox: ideas, newest first (by update time, then title). @param {any[]} notes */
export function inboxIdeas(notes) {
  return notes
    .filter(isIdea)
    .sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')) || String(a.title ?? '').localeCompare(String(b.title ?? '')));
}

/** One filter of the inbox. Open = neither parked nor promoted. @param {any[]} ideas already the inbox @param {string} show */
export function filterIdeas(ideas, show) {
  if (show === 'parked') return ideas.filter(isParked);
  if (show === 'promoted') return ideas.filter(isPromoted);
  if (show === 'open') return ideas.filter((n) => !isParked(n) && !isPromoted(n));
  return ideas;
}

/** @param {any[]} ideas already the inbox */
export const ideaCounts = (ideas) => Object.fromEntries(IDEA_FILTERS.map((f) => [f.key, filterIdeas(ideas, f.key).length]));

/** The tags a card shows: all but the ones that are the idea's state. @param {{ tags?: string[] }} n */
export const otherTags = (n) => (n.tags ?? []).filter((t) => ![IDEA_TAG, PARKED_TAG, PROMOTED_TAG].includes(t));

/** Add or remove one value, keeping the rest in order, without duplicates. @param {string[]} list @param {string} value @param {boolean} present */
export function withMember(list, value, present) {
  const rest = list.filter((x) => x !== value);
  return present ? [...rest, value] : rest;
}

/** The refs of a note's links as the write routes take them. @param {{ links?: ({ ref: string } | string)[] }} n */
export const linkRefs = (n) => (n.links ?? []).map((l) => (typeof l === 'string' ? l : l.ref)).filter((r) => typeof r === 'string' && r !== '');

/** New idea: POST /notes (a research note tagged `idea`). The text, when there is any, is saved after with noteBodyRequest. @param {string} bookId @param {{ title: string }} v */
export const newIdeaRequest = (bookId, { title }) => ({
  method: /** @type {const} */ ('POST'),
  url: `${base(bookId)}/notes`,
  body: { kind: 'research', title: title.trim(), tags: [IDEA_TAG] },
});

/** PUT /notes/:id/body with the hash the file has. @param {string} bookId @param {string} noteId @param {string} sha256 @param {string} text */
export const noteBodyRequest = (bookId, noteId, sha256, text) => ({
  method: /** @type {const} */ ('PUT'),
  url: `${noteUrl(bookId, noteId)}/body`,
  body: { body: `${text.trim()}\n`, base_sha256: sha256 },
});

/** Park or unpark: the tags with `parked` added or removed, nothing else changed. @param {string} bookId @param {{ id: string, sha256?: string | null, tags: string[] }} note @param {boolean} park */
export const parkRequest = (bookId, note, park) => noteFieldsRequest(bookId, note, { tags: withMember(note.tags, PARKED_TAG, park) });

/** Set or clear the stage of an idea (null clears it): the note-fields write with only `stage`. @param {string} bookId @param {{ id: string, sha256?: string | null }} note @param {string | null} stage */
export const stageRequest = (bookId, note, stage) => noteFieldsRequest(bookId, note, { stage });

/** Set or clear the priority of an idea (null clears it): the note-fields write with only `priority`. @param {string} bookId @param {{ id: string, sha256?: string | null }} note @param {string | null} priority */
export const ideaPriorityRequest = (bookId, note, priority) => noteFieldsRequest(bookId, note, { priority });

/** @param {string} bookId @param {{ id: string, sha256?: string | null }} note */
export const archiveIdeaRequest = (bookId, note) => noteArchiveRequest(bookId, note);

/** The first line of a promoted entry's text: a wiki link to the idea note by its id (the ids of all documents resolve as link targets). @param {{ id: string }} note */
export const promotedBody = (note) => `From idea: [[${note.id}]]\n`;

/** Step 1 of promoting: POST /entries, a seed entry. @param {string} bookId @param {{ id: string }} note @param {{ name: string, type: string }} v */
export const promoteEntryRequest = (bookId, note, { name, type }) => ({
  method: /** @type {const} */ ('POST'),
  url: `${base(bookId)}/entries`,
  body: { type, name: name.trim(), status: 'seed', body: promotedBody(note) },
});

/** Step 2: the idea's tags gain `promoted` and its links gain the entry; the tags and links it had are kept. @param {string} bookId @param {{ id: string, sha256?: string | null, tags: string[], links?: any[] }} note @param {string} entryId */
export const promoteLinkRequest = (bookId, note, entryId) =>
  noteFieldsRequest(bookId, note, {
    tags: withMember(note.tags, PROMOTED_TAG, true),
    links: withMember(linkRefs(note), entryId, true),
  });

/** The entry type a promote starts on: character, else the first type, else character. @param {{ type: string }[]} types */
export const defaultType = (types) => (types.some((t) => t.type === 'character') ? 'character' : (types[0]?.type ?? 'character'));
