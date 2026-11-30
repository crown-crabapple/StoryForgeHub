// What the Review queue's buttons do, with the existing writes injected so the order of events can be tested without a browser.
// Nothing new is sent: accept and decline are the suggestion actions (useSuggestionActions.decide), Dismiss is the continuity Acknowledge flow (useContinuityActions.acknowledge),
// Mark done is the tasks status request. Selecting an item writes nothing.
import { explainTaskFailure, statusRequest } from '../tasks/model.js';
import { archivePassRequest, createPassRequest, deferRequest, nextItemKey, reopenRequest, updatePassRequest, withItem } from './model.js';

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
  /** @param {{ method: string, url: string, body: unknown }} request */
  async function write(request) {
    const { status, json } = await track(bookId, () => send(request));
    if (status === 200) {
      onChanged();
      return { ok: true, error: null };
    }
    return { ok: false, error: explainReviewFailure(status, json) };
  }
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
    /** Set an open item aside (it moves to the Deferred tab) and select the next one. Resolves to `{ ok, error }`. @param {{ key: string }} item */
    async defer(item) {
      const r = await write(deferRequest(bookId, item.key));
      if (r.ok) select(nextItemKey(list(), item.key));
      return r;
    },
    /** Bring a deferred item back to Open and select the next one in the list. Resolves to `{ ok, error }`. @param {{ key: string }} item */
    async reopen(item) {
      const r = await write(reopenRequest(bookId, item.key));
      if (r.ok) select(nextItemKey(list(), item.key));
      return r;
    },
    /** @param {string} text */
    copy: (text) => copy(text),
  };
}

/** The words for a refused review or pass write. @param {number} status @param {any} json */
export function explainReviewFailure(status, json) {
  if (status === 0) return 'The server could not be reached.';
  if (status === 403) return 'The server refused the request.';
  if (status === 404) return 'That is not there any more. Reload the page.';
  return json?.message ?? `The change was not made (${json?.code ?? status}).`;
}

/**
 * What the pass controls do (create, change, archive a pass; add an item to a pass), with the writes injected like createActions.
 * A change is sent with the pass's sha256; when the file changed elsewhere (409) the lists are reloaded and the result says so.
 * @param {{ bookId: string, send: (request: { method: string, url: string, body: unknown }) => Promise<{ status: number, json: any }>, track?: (bookId: string, run: () => Promise<any>) => Promise<any>, onChanged?: () => void }} deps
 */
export function createPassActions({ bookId, send, track = (_b, run) => run(), onChanged = () => {} }) {
  /** @param {{ method: string, url: string, body: unknown }} request */
  async function call(request) {
    const { status, json } = await track(bookId, () => send(request));
    return { status, json };
  }
  const api = {
    /** @param {string} title Resolves to `{ ok, slug, error }`. */
    async create(title) {
      const { status, json } = await call(createPassRequest(bookId, title.trim()));
      if (status === 201 || status === 200) {
        onChanged();
        return { ok: true, slug: /** @type {string} */ (json?.slug), error: null };
      }
      return { ok: false, slug: null, error: explainReviewFailure(status, json) };
    },
    /** Change a pass; lists replace the old ones. Resolves to `{ ok, conflict, error }`. @param {{ slug: string, sha256?: string }} pass @param {Parameters<typeof updatePassRequest>[2]} patch */
    async update(pass, patch) {
      const { status, json } = await call(updatePassRequest(bookId, pass.slug, patch, pass.sha256));
      if (status === 200) {
        onChanged();
        return { ok: true, conflict: false, error: null };
      }
      if (status === 409) {
        onChanged();
        return { ok: false, conflict: true, error: 'This pass was changed somewhere else. It has been reloaded; make your change again.' };
      }
      return { ok: false, conflict: false, error: explainReviewFailure(status, json) };
    },
    /** @param {{ slug: string }} pass Resolves to `{ ok, error }`. */
    async archive(pass) {
      const { status, json } = await call(archivePassRequest(bookId, pass.slug));
      if (status === 200) {
        onChanged();
        return { ok: true, error: null };
      }
      return { ok: false, error: explainReviewFailure(status, json) };
    },
    /** @param {{ slug: string, sha256?: string, items?: string[] }} pass @param {{ key: string }} item */
    addItem: (pass, item) => api.update(pass, { items: withItem(pass.items ?? [], item.key, true) }),
    /** @param {{ slug: string, sha256?: string, items?: string[] }} pass @param {{ key: string }} item */
    removeItem: (pass, item) => api.update(pass, { items: withItem(pass.items ?? [], item.key, false) }),
  };
  return api;
}
