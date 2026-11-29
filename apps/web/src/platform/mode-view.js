// Which view a route shows. Pure: no React, no DOM.
import { visibleViews } from './mode-registry.js';

/**
 * The view key (a tab key, 'manuscript' or 'interior') a route shows; for a mode page the first visible view of that mode, null when none is visible.
 * @param {{ name?: string, tab?: string, mode?: string } | null | undefined} route @param {(id: string) => boolean} moduleOn @returns {string | null}
 */
export function viewKeyForRoute(route, moduleOn) {
  if (!route) return null;
  if (route.name === 'book') return 'manuscript';
  if (route.name === 'interior') return 'interior';
  if (route.name === 'tab') return typeof route.tab === 'string' ? route.tab : null;
  if (route.name === 'mode' && typeof route.mode === 'string') return visibleViews(route.mode, moduleOn)[0]?.key ?? null;
  return null;
}
