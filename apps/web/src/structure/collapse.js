// Which acts and chapters are collapsed, remembered per book in localStorage. Every access is wrapped:
// the outline works without storage (private mode, blocked storage, server render).
//
// Acts are open unless their key ("act:1") is stored. Chapters are closed by default: a chapter is open when it holds the scene being
// written, or when the writer opened it (its key stored with the "open:" prefix, "open:ch:3"); a stored "ch:3" closes it even when it
// holds the current scene. So a 33-chapter book shows one open chapter, not 33.

const storageKey = (bookId) => `storyforge.outline.collapsed.${bookId}`;
const scopeKey = 'storyforge.outline.scope';

/** @param {string} bookId @returns {Set<string>} keys like "act:1", "ch:3" and "open:ch:3" */
export function readCollapsed(bookId) {
  try {
    const raw = window.localStorage.getItem(storageKey(bookId));
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((k) => typeof k === 'string') : []);
  } catch {
    return new Set();
  }
}

/** @param {string} bookId @param {Set<string>} keys */
export function writeCollapsed(bookId, keys) {
  try {
    window.localStorage.setItem(storageKey(bookId), JSON.stringify([...keys]));
  } catch {
    // storage is unavailable; the state just lasts for this page
  }
}

export const actKey = (act) => `act:${act}`;
export const chapterKey = (chapter) => `ch:${chapter}`;
export const openKey = (key) => `open:${key}`;
const isChapter = (key) => key.startsWith('ch:');

/**
 * Is this row collapsed? Acts: only when closed by hand. Chapters: closed unless opened by hand or holding the current scene.
 * @param {Set<string>} keys @param {string} key @param {boolean} [holdsActive] the chapter holds the scene being written
 */
export function isCollapsed(keys, key, holdsActive = false) {
  if (keys.has(key)) return true;
  if (!isChapter(key)) return false;
  return !keys.has(openKey(key)) && !holdsActive;
}

/** Opens a row (mutates and returns `keys`). @param {Set<string>} keys @param {string} key */
export function expand(keys, key) {
  keys.delete(key);
  if (isChapter(key)) keys.add(openKey(key));
  return keys;
}

/** Closes a row (mutates and returns `keys`). @param {Set<string>} keys @param {string} key */
export function collapse(keys, key) {
  keys.delete(openKey(key));
  keys.add(key);
  return keys;
}

/** "near" (the current chapter and its neighbours) or "all"; remembered for every book. */
export function readScope() {
  try {
    return window.localStorage.getItem(scopeKey) === 'all' ? 'all' : 'near';
  } catch {
    return 'near';
  }
}
/** @param {'near' | 'all'} scope */
export function writeScope(scope) {
  try {
    window.localStorage.setItem(scopeKey, scope);
  } catch {
    // storage is unavailable; the choice lasts for this page
  }
}

/** A book with more chapters than this shows only the chapters around the current one (in "near" scope). */
export const NEAR_MIN_CHAPTERS = 12;
/** How many chapters either side of the current one stay in view. */
export const NEAR_SPAN = 2;

/**
 * The chapters the rail draws, in book order: all of them, or (scope "near", a long book, a current chapter) the current one and NEAR_SPAN either side.
 * @param {number[]} chapters chapter numbers in book order @param {number | null} current the current chapter number
 * @param {'near' | 'all'} scope
 * @returns {{ shown: Set<number>, before: number, after: number }} `before` / `after`: how many are left out on each side
 */
export function chaptersInView(chapters, current, scope) {
  const all = { shown: new Set(chapters), before: 0, after: 0 };
  if (scope === 'all' || current === null || chapters.length <= NEAR_MIN_CHAPTERS) return all;
  const at = chapters.indexOf(current);
  if (at === -1) return all;
  const from = Math.max(0, at - NEAR_SPAN);
  const to = Math.min(chapters.length - 1, at + NEAR_SPAN);
  return { shown: new Set(chapters.slice(from, to + 1)), before: from, after: chapters.length - 1 - to };
}

/** 950 -> "950", 1234 -> "1.2k", 12345 -> "12k". @param {number} n */
export function compactWords(n) {
  const v = Number(n) || 0;
  if (v < 1000) return String(v);
  if (v < 10000) return `${(Math.floor(v / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`;
  return `${Math.round(v / 1000)}k`;
}
