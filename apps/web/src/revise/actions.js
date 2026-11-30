// What the Review queue's buttons do, with the existing writes injected so the order of events can be tested without a browser.
// Nothing new is sent: accept and decline are the suggestion actions (useSuggestionActions.decide), Dismiss is the continuity Acknowledge flow (useContinuityActions.acknowledge),
// Mark done is the tasks status request. Selecting an item writes nothing.
import { explainTaskFailure, statusRequest } from '../tasks/model.js';
import { nextItemKey } from './model.js';

/**
 * @param {{
 *   bookId: string,
 *   decide: (suggestionId: string, decision: 'accept' | 'decline') => Promise<boolean>,
 *   acknowledge: (finding: any) => void,
 *   send: (request: { method: string, url: string, body: unknown }) => Promise<{ status: number, json: any }>,
 *   track?: (bookId: string, run: () => Promise<any>) => Promise<any>,
 *   list: () => any[],
 *   select: (key: string | null) => void,
 *   onChanged?: () => void,
 *   copy?: (text: string) => Promise<void> | void,
 * }} deps `list` is the open items as shown (for "Apply & next"); `select` puts an item key (or none) in the URL.
 */
export function createActions({ bookId, decide, acknowledge, send, track = (_b, run) => run(), list, select, onChanged = () => {}, copy = () => {} }) {
  return {
    /** Accept every pending change of a suggestion. @param {{ suggestionId: string }} item */
    accept: (item) => decide(item.suggestionId, 'accept'),
    /** Decline every pending change of a suggestion. @param {{ suggestionId: string }} item */
    decline: (item) => decide(item.suggestionId, 'decline'),
    /** Accept, and when that went through select the next open item. @param {{ suggestionId: string, key: string }} item */
    async applyNext(item) {
      const ok = await decide(item.suggestionId, 'accept');
      if (ok) select(nextItemKey(list(), item.key));
      return ok;
    },
    /** Dismiss a finding: opens the Acknowledge dialog (a reason is required). @param {{ raw: any }} item */
    dismiss: (item) => acknowledge(item.raw),
    /** Mark a task done. Resolves to `{ ok, error }`. @param {{ id: string }} item */
    async done(item) {
      const { status, json } = await track(bookId, () => send(statusRequest(bookId, item.id, 'done')));
      if (status === 200) {
        onChanged();
        return { ok: true, error: null };
      }
      return { ok: false, error: explainTaskFailure(status, json) };
    },
    /** @param {string} text */
    copy: (text) => copy(text),
  };
}
