// The activity feed in words (ADR 0013). Pure: no DOM, no fetch.
//   GET /api/books/:b/activity/feed?limit= -> { enabled, rows: [{ id, at, last_at, count, who, actor, action, workflow, target }] }
import { ago } from '../library/recent.js';

export const FEED_OFF_TEXT = 'Activity comes from change receipts, which are turned off for this book.';
export const FEED_EMPTY_TEXT = 'No changes recorded yet';
export const FEED_UNAVAILABLE_TEXT = 'Activity is not available';

const VERBS = {
  'author.edit': 'edited',
  'suggestion.accept': 'accepted a suggestion on',
  'suggestion.decline': 'declined a suggestion on',
  undo: 'undid a change to',
  'revision.restore': 'restored a revision of',
  'external.change': 'changed',
  'ai.generation': 'generated text in',
  'check.report': 'checked',
  publish: 'published',
};

/** The read of the feed. @param {string} bookId @param {number} [limit] */
export const feedUrl = (bookId, limit = 15) => `/api/books/${encodeURIComponent(bookId)}/activity/feed?limit=${limit}`;

/** Who did it: the person's name, else a word for the kind of actor. @param {{ actor?: string, who?: { name?: string | null } | null }} row */
export function whoText(row) {
  const name = typeof row?.who?.name === 'string' && row.who.name.trim() !== '' ? row.who.name : null;
  if (name) return name;
  if (row?.actor === 'ai') return 'AI';
  if (row?.actor === 'external') return 'Outside change';
  if (row?.actor === 'system') return 'StoryForge';
  return 'Someone';
}

/** One line per row: "Ilse edited Chapter 1", with "×N" when the row stands for several. @param {any} row */
export function feedSentence(row) {
  const verb = Object.hasOwn(VERBS, row?.action) ? VERBS[row.action] : 'changed';
  const label = typeof row?.target?.label === 'string' && row.target.label !== '' ? row.target.label : (row?.target?.kind ?? 'the book');
  const times = Number(row?.count) > 1 ? ` ×${Number(row.count)}` : '';
  return `${whoText(row)} ${verb} ${label}${times}`;
}

/** When it happened, as "5 min ago". @param {any} row @param {number} [now] */
export const feedTime = (row, now = Date.now()) => ago(row?.last_at ?? row?.at ?? '', now);

/**
 * What the feed answer says: `state` is 'off' (receipts module off), 'empty', or 'rows'.
 * @param {any} data the answer
 * @returns {{ state: 'off' | 'empty' | 'rows', rows: any[] }}
 */
export function feedModel(data) {
  if (data?.enabled === false) return { state: 'off', rows: [] };
  const rows = Array.isArray(data?.rows) ? data.rows : [];
  return { state: rows.length === 0 ? 'empty' : 'rows', rows };
}

/**
 * The library's recent activity: the rows of several books' feeds, newest first, each with its book title.
 * @param {{ bookId: string, title: string, data: any }[]} feeds @param {number} [limit]
 * @returns {any[]} rows with `bookId` and `bookTitle` added
 */
export function mergeFeeds(feeds, limit = 8) {
  const out = [];
  for (const f of feeds) {
    if (f?.data?.enabled === false) continue;
    for (const row of Array.isArray(f?.data?.rows) ? f.data.rows : []) out.push({ ...row, bookId: f.bookId, bookTitle: f.title });
  }
  const t = (r) => r.last_at ?? r.at ?? '';
  return out.sort((a, b) => (t(a) < t(b) ? 1 : t(a) > t(b) ? -1 : 0)).slice(0, limit);
}
