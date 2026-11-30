// In-app notifications (ADR 0013): one small row per event, kept per user in notifications.json beside ai-runs.json and export-log.json.
// A row never holds text: the shape check below refuses unknown keys, so no message, title or name can be stored.
// A damaged file is handled like ai-runs.json: NOTIFICATIONS_DAMAGED, left alone.
import { randomBytes } from 'node:crypto';
import { readSharedJson, writeSharedJson } from '@storyforge/store';

const FILE = 'notifications.json';
/** The most items kept for one user (the oldest are dropped). */
export const NOTIFICATIONS_MAX_PER_USER = 200;
/** The most users one file holds (it bounds the file). */
const MAX_USERS = 1000;
/** Every kind an item may carry. */
export const NOTIFICATION_KINDS = ['comment', 'suggestion', 'ai-run', 'share-opened'];
const OWNER_RE = /^(usr_[0-9A-HJKMNP-TV-Z]{26}|local)$/;
const ITEM_ID_RE = /^ntf_[0-9a-f]{12}$/;
const BOOK_RE = /^book_[0-9A-HJKMNP-TV-Z]{26}$/;
const KEYS = ['id', 'at', 'kind', 'book', 'ref', 'read'];

/** @param {unknown} v */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = new RegExp('[\u0000-\u001f\u007f-\u009f  ]');

/**
 * What an item must look like; returns the problem, or null. Unknown keys are refused, which is what keeps text out of the file.
 * @param {unknown} item
 */
export function notificationProblem(item) {
  if (!isObj(item)) return 'item must be an object';
  const r = /** @type {Record<string, any>} */ (item);
  for (const k of Object.keys(r)) if (!KEYS.includes(k)) return `item.${k} is not allowed`;
  for (const k of KEYS) if (r[k] === undefined) return `item.${k} is required`;
  if (typeof r.id !== 'string' || !ITEM_ID_RE.test(r.id)) return 'item.id must be ntf_ and 12 hex characters';
  if (typeof r.at !== 'string' || Number.isNaN(Date.parse(r.at)) || new Date(r.at).toISOString() !== r.at) return 'item.at must be an ISO time';
  if (!NOTIFICATION_KINDS.includes(r.kind)) return `item.kind must be one of ${NOTIFICATION_KINDS.join(', ')}`;
  if (typeof r.book !== 'string' || !BOOK_RE.test(r.book)) return 'item.book must be a book id';
  if (typeof r.ref !== 'string' || r.ref.length < 1 || r.ref.length > 200 || CONTROL_RE.test(r.ref)) return 'item.ref must be a one-line string of 1 to 200 characters';
  if (typeof r.read !== 'boolean') return 'item.read must be true or false';
  return null;
}

/** @param {unknown} v */
function fileProblem(v) {
  if (!isObj(v) || /** @type {any} */ (v).version !== 1 || !isObj(/** @type {any} */ (v).users)) return 'unexpected top level';
  const entries = Object.entries(/** @type {any} */ (v).users);
  if (entries.length > MAX_USERS) return 'too many users';
  for (const [owner, items] of entries) {
    if (!OWNER_RE.test(owner)) return 'unexpected owner key';
    if (!Array.isArray(items) || items.length > NOTIFICATIONS_MAX_PER_USER) return `unexpected items for ${owner}`;
    for (const item of items) if (notificationProblem(item)) return `unexpected item for ${owner}`;
  }
  return null;
}

/** A new item id. */
const newItemId = () => `ntf_${randomBytes(6).toString('hex')}`;

/**
 * Open notifications.json in `dir`. Never throws for a damaged file (see the header).
 * @param {string} dir
 */
export async function openNotifications(dir) {
  const r = await readSharedJson(dir, FILE);
  /** @type {string | null} */
  let damaged = null;
  /** @type {Map<string, any[]>} newest first; arrays are replaced, never changed in place */
  let byOwner = new Map();
  if (r.state === 'corrupt') damaged = r.message;
  else if (r.state === 'ok') {
    damaged = fileProblem(r.value);
    if (!damaged) for (const [owner, items] of Object.entries(r.value.users)) byOwner.set(owner, /** @type {any[]} */ (items));
  }

  let queue = Promise.resolve();
  function save() {
    const value = { version: 1, users: Object.fromEntries(byOwner) };
    const p = queue.then(() => writeSharedJson(dir, FILE, value));
    queue = p.catch(() => {});
    return p;
  }
  /** Save; when the save throws, put the previous map back. @param {Map<string, any[]>} before */
  async function commit(before) {
    try {
      await save();
    } catch (e) {
      byOwner = before;
      throw e;
    }
  }
  const refused = () => ({ ok: /** @type {const} */ (false), code: 'NOTIFICATIONS_DAMAGED', message: `${FILE} cannot be read (${damaged}); it was left as it is` });
  const badArgs = (/** @type {string} */ message) => ({ ok: /** @type {const} */ (false), code: 'BAD_ARGS', message });
  /** @param {unknown} owner */
  const validOwner = (owner) => typeof owner === 'string' && OWNER_RE.test(owner);
  /** @param {Record<string, any>} item */
  const withDefaults = (item) => (isObj(item) ? { id: newItemId(), at: new Date().toISOString(), read: false, ...item } : item);

  return {
    /**
     * One user's notifications, newest first, with the count of unread ones (all of theirs, whatever `limit` or `unreadOnly` say).
     * @param {string} owner @param {{ limit?: number, unreadOnly?: boolean }} [opts]
     * @returns {{ ok: true, items: any[], unread: number } | { ok: false, code: string, message: string }}
     */
    list(owner, { limit, unreadOnly } = {}) {
      if (damaged) return refused();
      const all = byOwner.get(owner) ?? [];
      let items = unreadOnly ? all.filter((x) => !x.read) : all;
      if (limit !== undefined && Number.isInteger(limit) && limit >= 0) items = items.slice(0, limit);
      return { ok: true, items: structuredClone(items), unread: all.filter((x) => !x.read).length };
    },

    /**
     * Add one item for one user (it goes first). `id`, `at` and `read` are filled in when missing.
     * @param {string} owner @param {Record<string, any>} item
     * @returns {Promise<{ ok: true, item: any } | { ok: false, code: string, message: string }>}
     */
    async add(owner, item) {
      if (damaged) return refused();
      if (!validOwner(owner)) return badArgs('owner is not a valid owner');
      const full = withDefaults(item);
      const problem = notificationProblem(full);
      if (problem) return badArgs(problem);
      if (!byOwner.has(owner) && byOwner.size >= MAX_USERS) return { ok: false, code: 'FULL', message: 'too many users have notifications stored' };
      const before = new Map(byOwner);
      byOwner.set(owner, [structuredClone(full), ...(byOwner.get(owner) ?? [])].slice(0, NOTIFICATIONS_MAX_PER_USER));
      await commit(before);
      return { ok: true, item: structuredClone(full) };
    },

    /**
     * Add the same event for several users with one save. Repeated owners count once; each user gets their own id.
     * @param {string[]} owners @param {Record<string, any>} item
     * @returns {Promise<{ ok: true, count: number } | { ok: false, code: string, message: string }>}
     */
    async addMany(owners, item) {
      if (damaged) return refused();
      if (!Array.isArray(owners) || !owners.every(validOwner)) return badArgs('owners must be a list of valid owners');
      const unique = [...new Set(owners)];
      const base = withDefaults(item);
      const problem = notificationProblem(base);
      if (problem) return badArgs(problem);
      if (unique.length === 0) return { ok: true, count: 0 };
      if (byOwner.size + unique.filter((o) => !byOwner.has(o)).length > MAX_USERS) {
        return { ok: false, code: 'FULL', message: 'too many users have notifications stored' };
      }
      const before = new Map(byOwner);
      for (const owner of unique) {
        const own = { ...structuredClone(base), id: newItemId() };
        byOwner.set(owner, [own, ...(byOwner.get(owner) ?? [])].slice(0, NOTIFICATIONS_MAX_PER_USER));
      }
      await commit(before);
      return { ok: true, count: unique.length };
    },

    /**
     * Mark some of a user's items (or all of them) as read. Unknown ids are ignored; nothing is saved when nothing changed.
     * @param {string} owner @param {string[] | 'all'} ids
     * @returns {Promise<{ ok: true, changed: number } | { ok: false, code: string, message: string }>}
     */
    async markRead(owner, ids) {
      if (damaged) return refused();
      if (!validOwner(owner)) return badArgs('owner is not a valid owner');
      if (ids !== 'all' && !(Array.isArray(ids) && ids.every((x) => typeof x === 'string'))) return badArgs('ids must be a list of ids or "all"');
      const items = byOwner.get(owner) ?? [];
      const wanted = ids === 'all' ? null : new Set(ids);
      let changed = 0;
      const next = items.map((x) => {
        if (x.read || (wanted && !wanted.has(x.id))) return x;
        changed += 1;
        return { ...x, read: true };
      });
      if (changed === 0) return { ok: true, changed: 0 };
      const before = new Map(byOwner);
      byOwner.set(owner, next);
      await commit(before);
      return { ok: true, changed };
    },

    /**
     * Forget a user's notifications (their membership ended). Missing is fine.
     * @param {string} owner @returns {Promise<{ ok: true } | { ok: false, code: string, message: string }>}
     */
    async removeOwner(owner) {
      if (damaged) return refused();
      if (!byOwner.has(owner)) return { ok: true };
      const before = new Map(byOwner);
      byOwner.delete(owner);
      await commit(before);
      return { ok: true };
    },

    /**
     * Drop every item about a book, for every user (the book was deleted). Missing is fine.
     * @param {string} bookId @returns {Promise<{ ok: true } | { ok: false, code: string, message: string }>}
     */
    async removeBook(bookId) {
      if (damaged) return refused();
      const before = new Map(byOwner);
      let changed = false;
      for (const [owner, items] of before) {
        const kept = items.filter((x) => x.book !== bookId);
        if (kept.length === items.length) continue;
        changed = true;
        if (kept.length === 0) byOwner.delete(owner);
        else byOwner.set(owner, kept);
      }
      if (changed) await commit(before);
      return { ok: true };
    },
  };
}
