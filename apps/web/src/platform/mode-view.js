// Which view a route shows. Pure: no React, no DOM.
import { PLANNING_VIEWS, planningViewOf, visibleViews } from './mode-registry.js';

/**
 * (A book route with ?view=board|outline|threads in `search` shows that planning view.)
 * The view key (a tab key, 'manuscript' or 'interior') a route shows; for a mode page the first visible view of that mode, null when none is visible.
 * @param {{ name?: string, tab?: string, mode?: string } | null | undefined} route @param {(id: string) => boolean} moduleOn @param {string} [search] @returns {string | null}
 */
export function viewKeyForRoute(route, moduleOn, search = '') {
  if (!route) return null;
  if (route.name === 'book') return planningViewOf(search) ?? 'manuscript';
  if (route.name === 'interior') return 'interior';
  if (route.name === 'tab') return typeof route.tab === 'string' ? route.tab : null;
  // the planning views (Board, Outline, Threads) are query-string views of the Manuscript page, not pages a mode route can show
  if (route.name === 'mode' && typeof route.mode === 'string') return visibleViews(route.mode, moduleOn).find((v) => !PLANNING_VIEWS.includes(v.key))?.key ?? null;
  return null;
}
