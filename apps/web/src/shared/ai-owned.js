// ADR 0017 in the web: an item the Story Engine made and the author has not changed yet is "AI-owned". The server says so on the item (`ai_owned`, `ai_made`);
// the badge shows it, and "Mark as mine" drops the mark.
import { sendRequest } from '../continuity/requests.js';

/** Is the item AI-owned (the read answer says so)? @param {any} item */
export const isAiOwned = (item) => item?.ai_owned === true;

/** The day of an ai_made time, "2026-12-01", or '' when it is not a time. @param {string | null | undefined} at */
function dayOf(at) {
  const t = typeof at === 'string' ? Date.parse(at) : NaN;
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : '';
}

/** The badge's tooltip. @param {any} item */
export function aiBadgeTitle(item) {
  const day = dayOf(item?.ai_made?.at);
  return `Made by the Story Engine${day ? ` on ${day}` : ''}. Edit it, or choose Mark as mine, to make it yours.`;
}

/** The path "Mark as mine" sends: the library-relative path of the item's file. @param {any} item */
export const itemFilePath = (item) => (typeof item?.file === 'string' && item.file !== '' ? item.file : typeof item?.path === 'string' ? item.path : '');

/** @param {string} bookId @param {string} path */
export const markMineRequest = (bookId, path) => ({ method: /** @type {const} */ ('POST'), url: `/api/books/${encodeURIComponent(bookId)}/items/mine`, body: { path } });

/**
 * Mark one item as the author's (POST /items/mine with the item's path). Never throws.
 * @param {string} bookId @param {any} item @returns {Promise<{ ok: true } | { ok: false, error: string }>}
 */
export async function markAsMine(bookId, item) {
  const { status, json } = await sendRequest(markMineRequest(bookId, itemFilePath(item)));
  return status === 200 && json?.ok !== false ? { ok: true } : { ok: false, error: explainMarkMineFailure(status, json) };
}

/** What a refused "Mark as mine" says. @param {number} status @param {any} json */
export function explainMarkMineFailure(status, json) {
  if (status === 0) return 'The server could not be reached.';
  if (status === 403) return 'You can read this item but not change it.';
  if (status === 409) return 'The item changed while you were marking it. Reload it and try again.';
  return json?.message ?? `Could not mark it as yours (${json?.code ?? status}).`;
}
