// Remember where the author is inside a book (last place per mode, the active tab, recent list). Pure: no React, no DOM.
import { modeById, modeOfRoute, planningViewOf } from './mode-registry.js';
import { activateTab, pushRecent, rememberLocation, updateActiveTab } from './workspace-state.js';

/** The label of the view a route shows: the view label, or the mode label for a mode page. @param {any} route @param {string} [search] the query string (a planning view of the book route) @returns {string | null} */
export function routeLabel(route, search = '') {
  const modeId = modeOfRoute(route, search);
  const mode = modeId ? modeById(modeId) : null;
  if (!mode) return null;
  if (route.name === 'mode') return mode.label;
  const key = route.name === 'book' ? (planningViewOf(search) ?? 'manuscript') : route.name === 'interior' ? 'interior' : route.tab;
  return mode.views.find((v) => v.key === key)?.label ?? mode.label;
}

/**
 * The workspace after the author arrived at `url`. Returns the same object when the workspace already says so (so a reload does not cause a save).
 * `keepMode`: leave the book's saved mode alone (it is a custom or extension mode that is not loaded right now).
 * @param {import('./workspace-state.js').Workspace} ws @param {{ bookId: string, mode: string, url: string, label: string, keepMode?: boolean }} where @param {number} at
 */
export function trackLocation(ws, { bookId, mode, url, label, keepMode = false }, at) {
  const book = Object.hasOwn(ws.books, bookId) ? ws.books[bookId] : null;
  const same =
    book !== null &&
    (keepMode || book.mode === mode) &&
    book.lastByMode[mode] === url &&
    book.active === url &&
    ws.recent[0]?.url === url &&
    ws.recent[0]?.label === label &&
    book.tabs.some((t) => t.url === url && t.label === label);
  if (same) return ws;
  let next = rememberLocation(ws, bookId, mode, url, { keepMode });
  // a url that is already an open tab is switched to; any other place replaces the active tab
  const existing = book?.tabs.find((t) => t.url === url);
  if (existing) next = activateTab(next, bookId, url);
  if (existing?.label !== label) next = updateActiveTab(next, bookId, { url, label });
  next = pushRecent(next, { url, label, bookId }, at);
  return next;
}
