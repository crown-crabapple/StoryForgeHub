import { refKey } from '@storyforge/format/story-ref';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PANEL_RANGES, isExtraModeId, setExplorerShown, setExplorerWidth, setInspectorShown, setInspectorWidth } from './workspace-state.js';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { useNavigate } from '../router.jsx';
import { parseRoute, redirectFor } from '../routes.js';
import { OfflineQueueBar } from '../shared/OfflineQueueBar.jsx';
import { SkipLink } from '../shell/SkipLink.jsx';
import { ToastStack } from '../shell/ToastStack.jsx';
import { TopBar } from '../shell/TopBar.jsx';
import { useShortcuts } from '../shortcuts/ShortcutsContext.jsx';
import { drawerAnnouncement } from '../shell/drawer.js';
import { useDrawer } from '../shell/useDrawer.js';
import { useFocus } from '../writing/FocusContext.jsx';
import { createCommandRegistry } from './command-registry.js';
import { CommandPalette, usePaletteShortcut } from './CommandPalette.jsx';
import { coreCommands } from './core-commands.js';
import { DocumentTabs } from './DocumentTabs.jsx';
import { Explorer } from './Explorer.jsx';
import { INSPECTOR_ID } from './ids.js';
import { modeOfRoute, resolveActiveMode } from './mode-registry.js';
import { useExtraModes } from './use-extra-modes.js';
import { viewKeyForRoute } from './mode-view.js';
import { ModeBar } from './ModeBar.jsx';
import { sharedRefStore } from './use-refs.js';
import { ShellRegionsContext } from './regions.jsx';
import { SelectionContext, selectionForLocation } from './selection.js';
import { ResizeHandle } from './ResizeHandle.jsx';
import { shellRegions } from './shell-regions.js';
import { ToolRail } from './ToolRail.jsx';
import { routeLabel, trackLocation } from './track-location.js';
import { useWorkspace } from './WorkspaceContext.jsx';

const NARROW = '(max-width: 1199px)';

/** The title of a ref when its summary is already cached (the Connections panel loads the selected object's), else undefined. @param {{ kind: string, bookId: string, id: string }} ref */
const titleFromCache = (ref) => {
  const v = sharedRefStore.get(ref)?.value;
  return v && v.state !== 'missing' && typeof v.title === 'string' && v.title !== '' ? v.title : undefined;
};

/** True while the window is narrower than 1200 px (false when there is no window). */
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(NARROW).matches);
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const q = window.matchMedia(NARROW);
    const on = () => setNarrow(q.matches);
    on();
    q.addEventListener('change', on);
    return () => q.removeEventListener('change', on);
  }, []);
  return narrow;
}

/** Remember the author's place in the book whenever the address changes (never navigates and never touches history). */
function useTrackLocation(bookId, { pathname, search, hash }, extra, moduleOn) {
  const { loaded, update } = useWorkspace();
  useEffect(() => {
    if (!loaded || !bookId || redirectFor(pathname, search, hash) !== null) return;
    const route = parseRoute(pathname, search);
    const routeMode = modeOfRoute(route, search);
    const label = routeLabel(route, search);
    if (!routeMode || !label || route.bookId !== bookId) return;
    const url = `${pathname}${search}${hash}`;
    const key = viewKeyForRoute(route, moduleOn, search);
    update((s) => {
      // the book's saved mode may be a custom or extension mode: it stays the mode while the page is one of its views, and a saved mode that is not loaded is left as it is
      const saved = Object.hasOwn(s.books, bookId) ? s.books[bookId].mode : null;
      const mode = resolveActiveMode(routeMode, saved, key, extra) ?? routeMode;
      const keepMode = isExtraModeId(saved) && !extra.some((m) => m.id === saved);
      return trackLocation(s, { bookId, mode, url, label, keepMode }, Date.now());
    });
  }, [loaded, bookId, pathname, search, hash, update, extra, moduleOn]);
}

/**
 * The v3 frame around a book: skip link, top bar, mode bar, then tool rail, explorer and (tabs, banner, page). The page is always rendered
 * at the same place in the tree, so toggling a panel never remounts an open editor.
 * `location` is the current address (App already has it; passing it keeps the shell renderable without a window).
 * Two stable regions beside the page (an explorer slot inside the explorer, and the inspector) are rendered whenever a book is open, hidden rather than removed, and offered to
 * pages through ShellRegionsContext (regions.jsx): a page's explorer and inspector content is portalled in and never remounts when a panel is shown or hidden.
 * `inlineRegions` (tests only): server rendering has no portals, so the page's explorer and inspector content is drawn in place and an inspector counts as present.
 * @param {{ books: any[] | null, bookId: string | null, tab?: string, banner?: import('react').ReactNode, location: { pathname: string, search: string, hash: string }, inlineRegions?: boolean, children: import('react').ReactNode }} props
 */
export function StudioShell({ books, bookId, banner = null, location, inlineRegions = false, children }) {
  const known = bookId !== null && bookId !== '' && (books === null || books.some((b) => b.id === bookId));
  const focus = useFocus();
  const prefs = usePrefs();
  const keys = useShortcuts();
  const navigate = useNavigate();
  const { pathname, search, hash } = location;
  const { workspace, update } = useWorkspace();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => setPaletteOpen(true), []);
  const closePalette = useCallback(() => setPaletteOpen(false), []);
  usePaletteShortcut(openPalette);
  // below 1200 px the explorer starts collapsed and the toggle opens it as a panel over the page; from 1200 px it follows the saved choice
  const narrow = useNarrow();
  const [peek, setPeek] = useState(false);
  const explorerOpen = workspace.explorer.shown && (!narrow || peek);
  const toggleExplorer = useCallback(() => {
    if (narrow) {
      if (!workspace.explorer.shown) update((s) => setExplorerShown(s, true));
      setPeek((p) => !p);
    } else update((s) => setExplorerShown(s, !s.explorer.shown));
  }, [narrow, workspace.explorer.shown, update]);
  const extraModes = useExtraModes();
  useTrackLocation(known ? bookId : null, location, extraModes, prefs.moduleOn);

  // the stable slots pages portal into; the inspector region opens when a page has registered an inspector (ShellInspector)
  const [explorerEl, setExplorerEl] = useState(/** @type {HTMLElement | null} */ (null));
  const [inspectorEl, setInspectorEl] = useState(/** @type {HTMLElement | null} */ (null));
  const [inspectorCount, setInspectorCount] = useState(inlineRegions ? 1 : 0);
  const registerInspector = useCallback(() => {
    setInspectorCount((c) => c + 1);
    return () => setInspectorCount((c) => c - 1);
  }, []);
  const regions = useMemo(
    () => (known ? { inStudio: /** @type {const} */ (true), explorerEl, inspectorEl, registerInspector, inline: inlineRegions } : null),
    [known, explorerEl, inspectorEl, registerInspector, inlineRegions],
  );
  const inspectorPresent = known && !focus.active && inspectorCount > 0;
  const [inspectorPeek, setInspectorPeek] = useState(false);
  const [announce, setAnnounce] = useState('');
  const inspectorOpen = inspectorPresent && (narrow ? inspectorPeek : workspace.inspector.shown);
  const drawerOpen = narrow && inspectorOpen;
  const inspectorNode = useRef(/** @type {HTMLElement | null} */ (null));
  const inspectorToggle = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const closeInspector = useCallback(() => {
    setInspectorPeek(false);
    setAnnounce(drawerAnnouncement('Details', false));
  }, []);
  const toggleInspector = useCallback(() => {
    if (narrow) {
      setInspectorPeek((p) => !p);
      setAnnounce(drawerAnnouncement('Details', !inspectorPeek));
    } else update((s) => setInspectorShown(s, !s.inspector.shown));
  }, [narrow, inspectorPeek, update]);
  useDrawer({ active: drawerOpen, onClose: closeInspector, panel: inspectorNode, toggle: inspectorToggle });
  // widths: a drag shows its width live and writes it to the workspace document (not the profile) when it ends
  const [drag, setDrag] = useState({ explorer: /** @type {number | null} */ (null), inspector: /** @type {number | null} */ (null) });
  const explorerWidth = drag.explorer ?? workspace.explorer.width;
  const inspectorWidth = drag.inspector ?? workspace.inspector.width;
  const resize = (which) => (/** @type {number} */ width, /** @type {boolean} */ commit) => {
    if (!commit) {
      setDrag((d) => ({ ...d, [which]: width }));
      return;
    }
    setDrag((d) => ({ ...d, [which]: null }));
    update((s) => (which === 'explorer' ? setExplorerWidth(s, width) : setInspectorWidth(s, width)));
  };

  const route = parseRoute(pathname, search);
  const activeKey = viewKeyForRoute(route, prefs.moduleOn, search);
  const savedMode = known && Object.hasOwn(workspace.books, bookId) ? workspace.books[bookId].mode : null;
  const activeMode = resolveActiveMode(modeOfRoute(route, search), savedMode, activeKey, extraModes);
  const current = known && books ? (books.find((b) => b.id === bookId) ?? null) : null;
  const currentUrl = `${pathname}${search}${hash}`;
  // the object the address selects (derived from the URL each render; never stored, never written)
  const rawSelection = known ? selectionForLocation(route, activeKey, search) : null;
  const selectionKey = rawSelection ? refKey(rawSelection) : '';
  // the same object until the selection really changes (the command registry is rebuilt when it does)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const selection = useMemo(() => rawSelection, [selectionKey]);
  const { moduleOn } = prefs;
  const showCheatSheet = keys.showCheatSheet;
  const toggleFocus = focus.toggle;
  const focusActive = focus.active;

  const env = useMemo(
    () => ({ navigate, bookId: known ? bookId : null, inSeries: current?.series != null, moduleOn, focus: { active: focusActive, toggle: toggleFocus }, workspace, update, showCheatSheet, currentUrl, selection, refTitle: titleFromCache, extraModes }),
    [navigate, known, bookId, current?.series, moduleOn, focusActive, toggleFocus, workspace, update, showCheatSheet, currentUrl, selection, extraModes],
  );
  const registry = useMemo(() => {
    const r = createCommandRegistry();
    for (const cmd of coreCommands(env)) r.register(cmd);
    return r;
  }, [env]);

  const show = shellRegions({ known, focusActive: focus.active, explorerOpen });
  const classes = ['app', 'studio', `studio-${workspace.density}`];
  if (focus.active) classes.push('app-focus');
  return (
    <div className={classes.join(' ')} style={{ '--studio-explorer': `${explorerWidth}px`, '--studio-inspector': `${inspectorWidth}px` }}>
      <SkipLink />
      {show.topBar && <TopBar books={books} bookId={bookId} onOpenPalette={openPalette} />}
      {show.modeBar && <ModeBar bookId={bookId} current={current} activeMode={activeMode} explorerOpen={explorerOpen} onToggleExplorer={toggleExplorer} />}
      <div className="studio-body">
        {show.toolRail && <ToolRail bookId={known ? bookId : null} pathname={location.pathname} activeKey={activeKey} onOpenPalette={openPalette} />}
        {known && (
          <Explorer book={current} bookId={bookId} title={current?.title ?? null} modeId={activeMode} activeKey={activeKey} workspace={workspace} moduleOn={moduleOn} selection={selection} slotRef={setExplorerEl} hidden={!show.explorer} inSeries={current?.series != null} extraModes={extraModes} />
        )}
        {show.explorer && !narrow && (
          <ResizeHandle label="Resize the explorer" value={explorerWidth} min={PANEL_RANGES.explorer.min} max={PANEL_RANGES.explorer.max} step={PANEL_RANGES.explorer.step} side="left" onChange={resize('explorer')} />
        )}
        {drawerOpen && <button type="button" className="drawer-scrim" aria-label="Close panel" tabIndex={-1} onClick={closeInspector} />}
        <SelectionContext.Provider value={selection}>
        <ShellRegionsContext.Provider value={regions}>
          <div className="studio-main" inert={drawerOpen || undefined}>
            {show.tabs && (
              <div className="studio-tabrow">
                <DocumentTabs bookId={bookId} modeId={activeMode} currentUrl={currentUrl} currentLabel={routeLabel(route, search)} />
                {inspectorPresent && (
                  <button type="button" ref={inspectorToggle} className="studio-details-toggle" aria-expanded={inspectorOpen} aria-controls={INSPECTOR_ID} onClick={toggleInspector}>
                    Details
                  </button>
                )}
              </div>
            )}
            <OfflineQueueBar />
            {banner}
            {children}
          </div>
          {inspectorOpen && !narrow && (
            <ResizeHandle label="Resize the inspector" value={inspectorWidth} min={PANEL_RANGES.inspector.min} max={PANEL_RANGES.inspector.max} step={PANEL_RANGES.inspector.step} side="right" onChange={resize('inspector')} />
          )}
          {known && (
            <div id={INSPECTOR_ID} ref={inspectorNode} tabIndex={-1} className="studio-inspector" data-open={inspectorOpen ? 'true' : 'false'} hidden={!inspectorOpen}>
              {drawerOpen && (
                <div className="drawer-close-bar">
                  <button type="button" className="btn btn-small drawer-close" onClick={closeInspector}>
                    Close details
                  </button>
                </div>
              )}
              <div ref={setInspectorEl} className="studio-inspector-slot" />
            </div>
          )}
        </ShellRegionsContext.Provider>
        </SelectionContext.Provider>
      </div>
      {known && (
        <p className="sr-only drawer-live" role="status" aria-live="polite" aria-atomic="true">
          {announce}
        </p>
      )}
      <ToastStack />
      <CommandPalette open={paletteOpen} onClose={closePalette} registry={registry} ctx={env} displayShortcut={keys.display} bookId={known ? bookId : null} />
    </div>
  );
}
