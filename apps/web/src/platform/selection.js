// The object the address has selected (StoryRef), offered to the shell's panels and commands. Derived from the URL, never stored, never written.
import { createContext, useContext } from 'react';
import { refFromLocation } from './ref-href.js';

/** @typedef {{ kind: string, bookId: string, id: string }} Selection */

export const SelectionContext = createContext(/** @type {Selection | null} */ (null));

/** @returns {Selection | null} */
export const useSelection = () => useContext(SelectionContext);

/**
 * The selected object for a location. A mode route (`/books/:id/<mode>`) shows the page of its view, so it is read as that view's route (the same step App takes).
 * @param {{ name: string, bookId?: string, tab?: string, sceneId?: string | null, mode?: string } | null} route a parseRoute result
 * @param {string | null} viewKey viewKeyForRoute(route, ...) @param {string} search
 * @returns {Selection | null}
 */
export function selectionForLocation(route, viewKey, search) {
  if (!route || typeof route.bookId !== 'string') return null;
  let resolved = route;
  if (route.name === 'mode') {
    if (!viewKey) return null;
    if (viewKey === 'manuscript') resolved = { name: 'book', bookId: route.bookId, sceneId: null };
    else if (viewKey === 'interior') return null;
    else resolved = { name: 'tab', bookId: route.bookId, tab: viewKey };
  }
  return refFromLocation(resolved, search);
}
