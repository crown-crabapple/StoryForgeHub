// Which regions the studio shell draws. Pure: no React, no DOM.

/**
 * Focus mode hides every bar and panel (the page stays); outside a known book only the top bar and the tool rail (Home, Search, Settings) are drawn.
 * @param {{ known: boolean, focusActive: boolean, explorerOpen: boolean }} state
 * @returns {{ topBar: boolean, modeBar: boolean, toolRail: boolean, explorer: boolean, tabs: boolean }}
 */
export function shellRegions({ known, focusActive, explorerOpen }) {
  const chrome = known && !focusActive;
  return { topBar: !focusActive, modeBar: chrome, toolRail: !focusActive, explorer: chrome && explorerOpen, tabs: chrome };
}
