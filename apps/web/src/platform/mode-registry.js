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
  mode('develop', 'Develop', 1, 'bulb', [['studio', 'Studio'], ['notes', 'Notes'], ['ideas', 'Ideas'], ['workspace', 'AI Studio']]),
  mode('world', 'World', 2, 'globe', [['codex', 'Codex'], ['shared', 'Series world'], ['places', 'Places'], ['graph', 'Graph']]),
  mode('plan', 'Plan', 3, 'layers', [['structure', 'Structure'], ['plan', 'Plan'], ['board', 'Board'], ['outline', 'Outline'], ['threads', 'Threads'], ['timeline', 'Timeline'], ['series', 'Series']]),
  mode('write', 'Write', 4, 'pen', [['manuscript', 'Manuscript']]),
  mode('revise', 'Revise', 5, 'check', [['queue', 'Review queue'], ['continuity', 'Continuity'], ['style', 'Style checks'], ['tasks', 'Tasks']]),
  mode('publish', 'Publish', 6, 'upload', [['preflight', 'Preflight'], ['interior', 'Book interior']]),
]);

/** The icons a mode can use: the ones the built-in modes and tools already draw. */
export const MODE_ICONS = Object.freeze(['home', 'bulb', 'globe', 'layers', 'pen', 'check', 'upload', 'notes', 'search', 'tasks', 'timeline', 'spark']);

/** Every built-in view key (what a custom or extension mode may be made of). Kept equal to @storyforge/format BUILTIN_VIEW_KEYS by a test. */
export const BUILTIN_VIEW_KEYS = Object.freeze(MODES.flatMap((m) => m.views.map((v) => v.key)));

/** The label of a built-in view, or the key itself. @param {string} key */
export const viewLabel = (key) => {
  for (const m of MODES) for (const v of m.views) if (v.key === key) return v.label;
  return key;
};

/**
 * A mode made from built-in views (a custom mode of the author's, or one an approved extension contributes), shaped like a built-in one.
 * Invalid input (an unknown icon, no known view) gives null. Labels are display text only.
 * @param {{ id?: unknown, label?: unknown, icon?: unknown, views?: unknown }} entry @param {number} order @returns {Mode | null}
 */
export function extraMode(entry, order) {
  if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || typeof entry.label !== 'string' || entry.label === '') return null;
  const views = Array.isArray(entry.views) ? [...new Set(entry.views.filter((k) => typeof k === 'string' && BUILTIN_VIEW_KEYS.includes(k)))] : [];
  if (views.length === 0) return null;
  const icon = typeof entry.icon === 'string' && MODE_ICONS.includes(entry.icon) ? entry.icon : 'spark';
  return Object.freeze({ id: entry.id, label: entry.label, order, icon, views: Object.freeze(views.map((key) => Object.freeze({ key, label: viewLabel(key) }))) });
}

/** The author's custom modes, then the extension modes, as modes (custom first, in order). @param {unknown} [custom] @param {unknown} [extension] @returns {Mode[]} */
export function extraModes(custom = [], extension = []) {
  const out = [];
  for (const [list, base] of [[custom, 100], [extension, 200]]) {
    if (!Array.isArray(list)) continue;
    list.forEach((e, i) => {
      const m = extraMode(e, base + i);
      if (m && !out.some((x) => x.id === m.id)) out.push(m);
    });
  }
  return out;
}

/** The built-in modes followed by extra modes. @param {ReadonlyArray<Mode>} [extra] @returns {Mode[]} */
export const allModes = (extra = []) => [...MODES, ...extra];

/** @param {string} id @param {ReadonlyArray<Mode>} [extra] custom or extension modes, looked up after the built-in ones @returns {Mode | null} */
export const modeById = (id, extra = []) => MODES.find((m) => m.id === id) ?? extra.find((m) => m.id === id) ?? null;

/**
 * The mode to show: the one the address belongs to, unless the book's saved mode is a loaded custom or extension mode that also owns the current view.
 * A saved mode that is not loaded is ignored (the default shows) and is never rewritten here.
 * @param {string | null} routeMode @param {unknown} saved @param {string | null} viewKey @param {ReadonlyArray<Mode>} [extra] @returns {string | null}
 */
export function resolveActiveMode(routeMode, saved, viewKey, extra = []) {
  if (typeof saved !== 'string' || viewKey === null) return routeMode;
  const own = extra.find((m) => m.id === saved);
  return own && own.views.some((v) => v.key === viewKey) ? own.id : routeMode;
}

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
  if (key === 'series' || key === 'shared') return ctx.inSeries === true;
  if (key === 'interior' || key === 'manuscript') return true;
  if (key === 'board' || key === 'outline') return moduleOn('board'); // the Board module owns both, as in BookView
  if (key === 'threads') return moduleOn('threads');
  return tabVisible(key, moduleOn);
}

/** @param {string} modeId @param {(id: string) => boolean} moduleOn @param {{ inSeries?: boolean }} [ctx] @param {ReadonlyArray<Mode>} [extra] @returns {ModeView[]} */
export const visibleViews = (modeId, moduleOn, ctx = {}, extra = []) => (modeById(modeId, extra)?.views ?? []).filter((v) => viewVisible(v.key, moduleOn, ctx));

/**
 * Modes with at least one visible view (Project Home always), in order; then the extra modes (custom, extension) that have a visible view.
 * @param {(id: string) => boolean} moduleOn @param {ReadonlyArray<Mode>} [extra] @param {{ inSeries?: boolean }} [ctx] used for the extra modes @returns {Mode[]}
 */
export const visibleModes = (moduleOn, extra = [], ctx = {}) => [
  ...MODES.filter((m) => m.home === true || visibleViews(m.id, moduleOn).length > 0),
  ...extra.filter((m) => m.views.some((v) => viewVisible(v.key, moduleOn, ctx))),
];

/** @param {string} bookId @param {string} key */
export function viewHref(bookId, key) {
  if (key === 'manuscript') return `/books/${encodeURIComponent(bookId)}`;
  if (key === 'interior') return `/books/${encodeURIComponent(bookId)}/interior`;
  if (PLANNING_VIEWS.includes(key)) return planningViewHref(bookId, key);
  return tabHref(bookId, key);
}

/** Where an extra (custom or extension) mode opens: the first of its views that is visible, or null when none is. @param {string} bookId @param {Mode} mode @param {(id: string) => boolean} moduleOn @param {{ inSeries?: boolean }} [ctx] @returns {string | null} */
export function extraModeHref(bookId, mode, moduleOn, ctx = {}) {
  const v = mode.views.find((x) => viewVisible(x.key, moduleOn, ctx));
  return v ? viewHref(bookId, v.key) : null;
}

/** Where a mode opens by default. Plan opens its first view, Structure (`/books/:id/plan` stays the canvas page); Develop opens Studio. @param {string} bookId @param {string} modeId */
export const modeHref = (bookId, modeId) => `/books/${encodeURIComponent(bookId)}/${modeId === 'plan' ? 'structure' : modeId === 'develop' ? 'studio' : modeId}`;
