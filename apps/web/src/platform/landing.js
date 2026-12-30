// Where Library opens a book: the place the author left it (the last page of the book's last mode), else the book's own page. Pure: no React, no DOM.
import { modeById } from './mode-registry.js';
import { isSafeUrl } from './workspace-state.js';

/**
 * @param {any} workspace the workspace document (or anything: a missing or damaged one gives the default)
 * @param {string} bookId
 * @param {string | null} [preferredMode]
 * @returns {string} an in-app address that belongs to this book
 */
export function landingHref(workspace, bookId, preferredMode = null) {
  const base = `/books/${encodeURIComponent(bookId)}`;
  const books = workspace?.books;
  if (books === null || typeof books !== 'object' || !Object.hasOwn(books, bookId)) return base;
  const mode = preferredMode ?? books[bookId]?.mode;
  // a built-in mode, or one of the author's own custom modes (an extension's mode cannot be known here: that book opens at its own page)
  const custom = Array.isArray(workspace?.customModes) ? workspace.customModes : [];
  const last = typeof mode === 'string' && (modeById(mode) || custom.some((m) => m?.id === mode)) ? books[bookId]?.lastByMode?.[mode] : null;
  if (!isSafeUrl(last)) return base;
  // only this book's own pages: the book address followed by the end, a sub-path, a query or a fragment
  const rest = last.startsWith(base) ? last.slice(base.length) : null;
  if (rest === null || (rest !== '' && !/^[/?#]/.test(rest))) return base;
  // Resume writing should always open the editor, even after reading or viewing source.
  if (preferredMode === 'write') {
    if (!rest.startsWith('?')) return base;
    const scene = new URLSearchParams(rest.split('#')[0]).get('scene');
    return scene ? base + '?scene=' + encodeURIComponent(scene) : base;
  }
  return last;
}
