// The workspace modes and which project views (tabs) each one owns. Pure: no React, no DOM.
import { parseView, viewHref as planningViewHref } from '../planning/model.js';
import { tabHref, tabVisible } from '../routes.js';

/**
 * @typedef {{ key: string, label: string }} ModeView
 * @typedef {{ id: string, label: string, order: number, icon: string, home?: boolean, views: ReadonlyArray<ModeView> }} Mode
 */

const mode = (id, label, order, icon, views, extra = {}) =>
  Object.freeze({ id, label, order, icon, ...extra, views: Object.freeze(views.map(([key, l]) => Object.freeze({ key, label: l }))) });

/** The per-book landing view (`home: true`) followed by the six modes. @type {ReadonlyArray<Mode>} */
export const MODES = Object.freeze([
  mode('home', 'Project Home', 0, 'home', [['overview', 'Overview'], ['insights', 'Insights']], { home: true }),
  mode('develop', 'Develop', 1, 'bulb', [['notes', 'Notes'], ['ideas', 'Ideas'], ['workspace', 'AI Workspace']]),
  mode('world', 'World', 2, 'globe', [['codex', 'Codex'], ['places', 'Places'], ['graph', 'Graph']]),
  mode('plan', 'Plan', 3, 'layers', [['plan', 'Plan'], ['board', 'Board'], ['outline', 'Outline'], ['threads', 'Threads'], ['timeline', 'Timeline'], ['series', 'Series']]),
  mode('write', 'Write', 4, 'pen', [['manuscript', 'Manuscript']]),
  mode('revise', 'Revise', 5, 'check', [['queue', 'Review queue'], ['continuity', 'Continuity'], ['style', 'Style checks'], ['tasks', 'Tasks']]),
  mode('publish', 'Publish', 6, 'upload', [['preflight', 'Preflight'], ['interior', 'Book interior']]),
]);

/** @param {string} id @returns {Mode | null} */
export const modeById = (id) => MODES.find((m) => m.id === id) ?? null;

/** @param {string} key a tab/view key @returns {string | null} the id of the mode that owns it */
export const modeForView = (key) => MODES.find((m) => m.views.some((v) => v.key === key))?.id ?? null;

/** The planning views of the Manuscript page (?view=): they live in Plan mode, not Write. */
export const PLANNING_VIEWS = Object.freeze(['board', 'outline', 'threads']);

/** The planning view a book route's query string asks for ('board', 'outline' or 'threads'), else null. @param {string} [search] @returns {string | null} */
export function planningViewOf(search = '') {
  const { view } = parseView(search);
  return PLANNING_VIEWS.includes(view) ? view : null;
}

/**
 * @param {{ name?: string, tab?: string, mode?: string } | null | undefined} route a parseRoute result
 * @param {string} [search] the query string: a book route with ?view=board|outline|threads is in Plan mode (write, read and source stay in Write)
 * @returns {string | null}
 */
export function modeOfRoute(route, search = '') {
  if (!route || typeof route !== 'object') return null;
  if (route.name === 'book') return planningViewOf(search) ? 'plan' : 'write';
  if (route.name === 'tab') return typeof route.tab === 'string' ? modeForView(route.tab) : null;
  if (route.name === 'interior') return 'publish';
  if (route.name === 'mode') return typeof route.mode === 'string' && modeById(route.mode) ? route.mode : null;
  return null;
}

/**
 * @param {string} key @param {(id: string) => boolean} moduleOn
 * @param {{ inSeries?: boolean }} [ctx] `inSeries`: the book is in a series; the Series view exists only then (v3 Phase 6)
 */
export function viewVisible(key, moduleOn, ctx = {}) {
  if (key === 'series') return ctx.inSeries === true;
  if (key === 'interior' || key === 'manuscript') return true;
  if (key === 'board' || key === 'outline') return moduleOn('board'); // the Board module owns both, as in BookView
  if (key === 'threads') return moduleOn('threads');
  return tabVisible(key, moduleOn);
}

/** @param {string} modeId @param {(id: string) => boolean} moduleOn @param {{ inSeries?: boolean }} [ctx] @returns {ModeView[]} */
export const visibleViews = (modeId, moduleOn, ctx = {}) => (modeById(modeId)?.views ?? []).filter((v) => viewVisible(v.key, moduleOn, ctx));

/** Modes with at least one visible view (Project Home always), in order. @param {(id: string) => boolean} moduleOn @returns {Mode[]} */
export const visibleModes = (moduleOn) => MODES.filter((m) => m.home === true || visibleViews(m.id, moduleOn).length > 0);

/** @param {string} bookId @param {string} key */
export function viewHref(bookId, key) {
  if (key === 'manuscript') return `/books/${encodeURIComponent(bookId)}`;
  if (key === 'interior') return `/books/${encodeURIComponent(bookId)}/interior`;
  if (PLANNING_VIEWS.includes(key)) return planningViewHref(bookId, key);
  return tabHref(bookId, key);
}

/** @param {string} bookId @param {string} modeId */
export const modeHref = (bookId, modeId) => `/books/${encodeURIComponent(bookId)}/${modeId}`;
