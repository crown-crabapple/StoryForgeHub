// Library sync, the pure parts: what the preview table says, which books are ticked, the request a run sends and the words for results and errors.
// No React and no network here, so it can be tested alone. The server's shapes are in docs/decisions/0016-library-sync.md.

/** @typedef {{ push?: number, pull?: number, delete_local?: number, delete_remote?: number, conflict?: number, blocked?: number }} Counts */
/** @typedef {{ id: string, title?: string, slug?: string, role?: string, where: 'both' | 'local-only' | 'server-only', can_push?: boolean, can_upload?: boolean, can_pull_new?: boolean, plan_id?: string, counts?: Counts, items?: { path: string, action: string, conflict?: boolean, wanted?: any }[] }} PlanBook */

const n = (v) => (Number.isInteger(v) && v > 0 ? v : 0);
/** @param {number} count @param {string} one @param {string} [many] */
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/** "3 files" or "none". @param {number} count */
export const filesText = (count) => (count > 0 ? plural(count, 'file') : 'none');

/** The books of a plan, as an array (anything else gives none). @param {any} plan @returns {PlanBook[]} */
export function planBooks(plan) {
  return Array.isArray(plan?.books) ? plan.books.filter((b) => b && typeof b.id === 'string') : [];
}

/** A book's name for lists. @param {Partial<PlanBook>} b */
export const bookTitle = (b) => b.title || b.slug || b.id || 'Untitled';

/** @param {PlanBook} b */
const sendCount = (b) => n(b.counts?.push) + n(b.counts?.delete_remote);
/** @param {PlanBook} b */
const getCount = (b) => n(b.counts?.pull) + n(b.counts?.delete_local);

/**
 * One row of the preview table. `selectable`: it has a checkbox that can be ticked; `selected`: ticked by default.
 * @param {PlanBook} b
 */
export function bookRow(b) {
  const conflicts = n(b.counts?.conflict);
  const blocked = n(b.counts?.blocked);
  const pullOnly = b.where === 'both' && b.can_push === false;
  let send;
  let get;
  let selectable;
  if (b.where === 'local-only') {
    send = b.can_upload ? 'new book' : 'cannot be sent';
    get = 'none';
    selectable = b.can_upload === true;
  } else if (b.where === 'server-only') {
    send = 'none';
    get = b.can_pull_new ? 'new book' : 'cannot be fetched';
    selectable = b.can_pull_new === true;
  } else {
    send = pullOnly ? 'pull only' : filesText(sendCount(b));
    get = filesText(getCount(b));
    selectable = sendCount(b) + getCount(b) + conflicts > 0;
  }
  const needsParts = [];
  if (conflicts > 0) needsParts.push(plural(conflicts, 'conflict'));
  if (blocked > 0) needsParts.push(`${blocked} blocked`);
  const needs = needsParts.length > 0 ? needsParts.join(', ') : 'none';
  return { id: b.id, title: bookTitle(b), where: b.where, pullOnly, send, get, needs, selectable, selected: selectable && b.where === 'both' };
}

/** The rows of the table. @param {any} plan */
export const previewRows = (plan) => planBooks(plan).map(bookRow);

/** The ids ticked when the preview opens: books on both sides that have something to do. @param {any} plan @returns {string[]} */
export const defaultSelection = (plan) => previewRows(plan).filter((r) => r.selected).map((r) => r.id);

/** Tick or untick one book (only a selectable one can be ticked). @param {string[]} selected @param {string} id @param {boolean} on @param {any} plan */
export function toggleSelection(selected, id, on, plan) {
  const row = previewRows(plan).find((r) => r.id === id);
  const rest = selected.filter((x) => x !== id);
  return on && row?.selectable ? [...rest, id] : rest;
}

/** "Sync 3 books". @param {number} count */
export const syncLabel = (count) => `Sync ${plural(count, 'book')}`;

/** The conflicted files of a plan, each with its book. @param {any} plan @returns {{ book: PlanBook, path: string }[]} */
export function conflictsOf(plan) {
  const out = [];
  for (const book of planBooks(plan)) {
    if (book.where !== 'both') continue;
    for (const it of book.items ?? []) if (it.conflict || it.action === 'conflict') out.push({ book, path: it.path });
  }
  return out;
}

/** Set (or, for 'later', clear) the choice for one file. @param {Record<string, Record<string, string>>} resolutions @param {string} bookId @param {string} path @param {'mine' | 'server' | 'later'} choice */
export function resolve(resolutions, bookId, path, choice) {
  const book = { ...(resolutions[bookId] ?? {}) };
  if (choice === 'mine' || choice === 'server') book[path] = choice;
  else delete book[path];
  const next = { ...resolutions, [bookId]: book };
  if (Object.keys(book).length === 0) delete next[bookId];
  return next;
}

/**
 * The body of POST /api/sync/run: the ticked two-sided books with their plan ids, the choices made for them, and the ticked one-sided books.
 * "Keep mine" is dropped for a book this person cannot send to.
 * @param {any} plan @param {string[]} selected @param {Record<string, Record<string, string>>} resolutions
 */
export function buildRunRequest(plan, selected, resolutions) {
  const picked = new Set(selected);
  const books = [];
  const outRes = {};
  const pull_new = [];
  const push_new = [];
  for (const b of planBooks(plan)) {
    if (!picked.has(b.id) || !bookRow(b).selectable) continue;
    if (b.where === 'server-only') pull_new.push(b.id);
    else if (b.where === 'local-only') push_new.push(b.id);
    else {
      books.push({ id: b.id, plan_id: b.plan_id });
      const mine = {};
      for (const [path, choice] of Object.entries(resolutions[b.id] ?? {})) {
        if (choice === 'server' || (choice === 'mine' && b.can_push !== false)) mine[path] = choice;
      }
      if (Object.keys(mine).length > 0) outRes[b.id] = mine;
    }
  }
  return { books, resolutions: outRes, pull_new, push_new };
}

/** How many books a run would touch. @param {string[]} selected @param {any} plan */
export const selectedCount = (selected, plan) => {
  const ok = new Set(previewRows(plan).filter((r) => r.selectable).map((r) => r.id));
  return selected.filter((id) => ok.has(id)).length;
};

/** The words for an error from the sync routes. @param {number} status @param {{ code?: string, message?: string } | null | undefined} json */
export function errorText(status, json) {
  switch (json?.code) {
    case 'BAD_URL':
      return 'That server address is not valid. Use the address of a Larry server.';
    case 'BAD_KEY':
      return 'That is not a sync key. A sync key starts with sfs_.';
    case 'TOKEN':
      return 'The server did not accept this key. It may be revoked, or it is not a sync key.';
    case 'UNREACHABLE':
      return 'The server could not be reached. Check the address and your connection.';
    case 'KEY_LOCKED':
      return 'The secure store on this computer is locked, so the key could not be saved. Unlock it and try again.';
    case 'NOT_CONNECTED':
      return 'This computer is not connected to a server. Connect one in Settings, Sync with a server.';
    case 'PLAN_CHANGED':
      return 'Something changed since the preview. Check again.';
    case 'ROLE':
      return 'Your role on the server does not allow this.';
    case 'FOLDER_EXISTS':
      return 'Every folder name for this book is already taken on the server. Rename or archive the other book with that name, then sync again.';
    case 'LOCAL_CHANGED':
      return 'This book changed on this computer during the sync. Sync again.';
    case 'SERVER_CHANGED':
      return 'This book changed on the server during the sync. Sync again.';
    case 'EXISTS':
      return 'This book is already on both sides. Check again.';
    case 'NOT_FOUND':
      return 'This book was not found. Check again.';
    default:
      if (typeof json?.message === 'string' && json.message !== '') return json.message;
      return status === 0 ? 'The server could not be reached.' : `Something went wrong (${status}).`;
  }
}

/** One book's line in the result. @param {{ id?: string, title?: string, ok?: boolean, code?: string, message?: string, pushed?: number, pulled?: number, conflicts_left?: number, created?: boolean }} r */
export function resultLine(r) {
  const title = r.title || r.id || 'Untitled';
  if (!r.ok) {
    const known = r.code ? errorText(1, { code: r.code }) : '';
    const text = !r.code ? 'Not synced.' : known.startsWith('Something went wrong') ? `Not synced (${r.code}).` : known;
    return { title, ok: false, text: typeof r.message === 'string' && r.message !== '' ? `${text} The server said: ${r.message}` : text };
  }
  const parts = [];
  if (r.created) parts.push('copied as a new book');
  parts.push(`sent ${filesText(n(r.pushed))}`, `got ${filesText(n(r.pulled))}`);
  if (n(r.conflicts_left) > 0) parts.push(`${plural(n(r.conflicts_left), 'conflict')} left to decide`);
  return { title, ok: true, text: parts.join(', ') };
}

/** The one line above the per-book results. @param {any[]} results */
export function resultSummary(results) {
  const list = Array.isArray(results) ? results : [];
  const failed = list.filter((r) => !r.ok).length;
  const left = list.reduce((a, r) => a + n(r.conflicts_left), 0);
  if (list.length === 0) return 'Nothing was synced.';
  const head = failed === 0 ? `Synced ${plural(list.length, 'book')}.` : `Synced ${plural(list.length - failed, 'book')}; ${plural(failed, 'book')} could not be synced.`;
  return left > 0 ? `${head} ${plural(left, 'conflict')} left to decide.` : head;
}

/** The most recent sync time in the client config, and how many books have one. @param {any} config */
export function lastSync(config) {
  const times = Object.values(config?.books ?? {})
    .map((b) => /** @type {any} */ (b)?.last_sync)
    .filter((t) => typeof t === 'string' && t !== '');
  return { count: times.length, latest: times.sort().at(-1) ?? null };
}

/** A date for the lists (the day, as the server wrote it). @param {string | null | undefined} iso @param {string} [none] */
export const dayText = (iso, none = 'never') => (typeof iso === 'string' && iso.length >= 10 ? iso.slice(0, 10) : none);

/** The line at the top of the Sync panel. @param {any} server @param {{ key_name?: string } | null} [config] */
export function headline(server, config = null) {
  const name = server?.user?.display_name || server?.user?.username || 'unknown';
  const where = typeof server?.url === 'string' ? server.url : 'the server';
  return `${where} · signed in as ${name}${config?.key_name ? ` · key ${config.key_name}` : ''}`;
}
