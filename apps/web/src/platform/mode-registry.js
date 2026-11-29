// The workspace modes and which project views (tabs) each one owns. Pure: no React, no DOM.
import { tabHref, tabVisible } from '../routes.js';

/**
 * @typedef {{ key: string, label: string }} ModeView
 * @typedef {{ id: string, label: string, order: number, icon: string, home?: boolean, views: ReadonlyArray<ModeView> }} Mode
 */

const mode = (id, label, order, icon, views, extra = {}) =>
  Object.freeze({ id, label, order, icon, ...extra, views: Object.freeze(views.map(([key, l]) => Object.freeze({ key, label: l }))) });

/** The per-book landing view (`home: true`) followed by the six modes. @type {ReadonlyArray<Mode>} */
export const MODES = Object.freeze([
  mode('home', 'Project Home', 0, 'home', [['insights', 'Insights']], { home: true }),
  mode('develop', 'Develop', 1, 'bulb', [['notes', 'Notes'], ['workspace', 'AI Workspace']]),
  mode('world', 'World', 2, 'globe', [['codex', 'Codex'], ['places', 'Places']]),
  mode('plan', 'Plan', 3, 'layers', [['plan', 'Plan'], ['timeline', 'Timeline']]),
  mode('write', 'Write', 4, 'pen', [['manuscript', 'Manuscript']]),
  mode('revise', 'Revise', 5, 'check', [['continuity', 'Continuity'], ['style', 'Style checks'], ['tasks', 'Tasks']]),
  mode('publish', 'Publish', 6, 'upload', [['interior', 'Book interior']]),
]);

/** @param {string} id @returns {Mode | null} */
export const modeById = (id) => MODES.find((m) => m.id === id) ?? null;

/** @param {string} key a tab/view key @returns {string | null} the id of the mode that owns it */
export const modeForView = (key) => MODES.find((m) => m.views.some((v) => v.key === key))?.id ?? null;

/** @param {{ name?: string, tab?: string, mode?: string } | null | undefined} route a parseRoute result @returns {string | null} */
export function modeOfRoute(route) {
  if (!route || typeof route !== 'object') return null;
  if (route.name === 'book') return 'write';
  if (route.name === 'tab') return typeof route.tab === 'string' ? modeForView(route.tab) : null;
  if (route.name === 'interior') return 'publish';
  if (route.name === 'mode') return typeof route.mode === 'string' && modeById(route.mode) ? route.mode : null;
  return null;
}

/** @param {string} key @param {(id: string) => boolean} moduleOn */
export const viewVisible = (key, moduleOn) => key === 'interior' || key === 'manuscript' || tabVisible(key, moduleOn);

/** @param {string} modeId @param {(id: string) => boolean} moduleOn @returns {ModeView[]} */
export const visibleViews = (modeId, moduleOn) => (modeById(modeId)?.views ?? []).filter((v) => viewVisible(v.key, moduleOn));

/** Modes with at least one visible view (Project Home always), in order. @param {(id: string) => boolean} moduleOn @returns {Mode[]} */
export const visibleModes = (moduleOn) => MODES.filter((m) => m.home === true || visibleViews(m.id, moduleOn).length > 0);

/** @param {string} bookId @param {string} key */
export function viewHref(bookId, key) {
  if (key === 'manuscript') return `/books/${encodeURIComponent(bookId)}`;
  if (key === 'interior') return `/books/${encodeURIComponent(bookId)}/interior`;
  return tabHref(bookId, key);
}

/** @param {string} bookId @param {string} modeId */
export const modeHref = (bookId, modeId) => `/books/${encodeURIComponent(bookId)}/${modeId}`;
