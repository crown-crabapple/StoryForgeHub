// When each book was last opened and last edited in this browser, for the library's "Continue writing" card, its "Edited …" lines and the
// "Recently edited" sort. Kept in localStorage (every access wrapped): it is a convenience of this device, not the book's history, and
// the library works the same without it.

const KEY = 'storyforge.library.recent';
const MAX = 50;

/** @returns {Record<string, { opened?: string, edited?: string }>} */
export function readRecent() {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? '{}');
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  } catch {
    return {};
  }
}

/** @param {string} bookId @param {'opened' | 'edited'} what @param {string} [at] ISO time */
export function recordRecent(bookId, what, at = new Date().toISOString()) {
  try {
    const all = readRecent();
    all[bookId] = { ...(all[bookId] ?? {}), [what]: at };
    // keep the newest MAX books
    const kept = Object.entries(all)
      .sort((a, b) => lastTouched(b[1]).localeCompare(lastTouched(a[1])))
      .slice(0, MAX);
    window.localStorage.setItem(KEY, JSON.stringify(Object.fromEntries(kept)));
  } catch {
    // storage is unavailable: nothing is remembered
  }
}

/** The later of opened and edited ('' when neither). @param {{ opened?: string, edited?: string } | undefined} r */
export const lastTouched = (r) => [r?.edited ?? '', r?.opened ?? ''].reduce((a, b) => (a > b ? a : b));

/** "just now", "5 min ago", "3 h ago", "yesterday", "4 days ago", or a date. @param {string} iso @param {number} [now] */
export function ago(iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const min = Math.round((now - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 14) return `${d} days ago`;
  return new Date(t).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
}

/**
 * The most recently touched books (edited or opened here), newest first, not archived, still in the library.
 * @param {any[]} books @param {Record<string, { opened?: string, edited?: string }>} recent @param {number} [limit]
 * @returns {{ book: any, r: { opened?: string, edited?: string }, t: string }[]}
 */
export function recentBooks(books, recent, limit = 4) {
  const out = [];
  for (const b of books ?? []) {
    const r = recent[b.id];
    const t = lastTouched(r);
    if (r && t && !b.archived) out.push({ book: b, r, t });
  }
  return out.sort((a, b) => (a.t < b.t ? 1 : a.t > b.t ? -1 : 0)).slice(0, limit);
}

/** The book to continue: the one most recently edited here (else most recently opened), if it is still in the library and not archived. */
export function continueBook(books, recent) {
  let best = null;
  for (const b of books ?? []) {
    const r = recent[b.id];
    if (!r || b.archived) continue;
    const t = lastTouched(r);
    if (t && (!best || t > best.t)) best = { book: b, t, r };
  }
  return best;
}
