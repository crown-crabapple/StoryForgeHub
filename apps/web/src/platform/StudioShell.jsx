import { refKey } from '@storyforge/format/story-ref';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PANEL_RANGES, isExtraModeId, setExplorerShown, setExplorerWidth, setInspectorShown, setInspectorWidth } from './workspace-state.js';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { viewHref } from '../planning/model.js';
import { Link, useNavigate } from '../router.jsx';
import { parseRoute, redirectFor } from '../routes.js';
import { OfflineQueueBar } from '../shared/OfflineQueueBar.jsx';
import { SkipLink } from '../shell/SkipLink.jsx';
import { ToastStack } from '../shell/ToastStack.jsx';
import { TopBar } from '../shell/TopBar.jsx';
import { useShortcuts } from '../shortcuts/ShortcutsContext.jsx';
import { drawerAnnouncement } from '../shell/drawer.js';
import { useDrawer, useMedia } from '../shell/useDrawer.js';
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

/** Remember the author's place in the book whenever the address changes (never navigates and never touches history). */
function useTrackLocation(bookId, { pathname, search, hash }, extra, moduleOn, title) {
  const { loaded, update } = useWorkspace();
  useEffect(() => {
    if (!loaded || !bookId || redirectFor(pathname, search, hash) !== null) return;
    const route = parseRoute(pathname, search);
    const routeMode = modeOfRoute(route, search);
    const label = title || routeLabel(route, search);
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
  }, [loaded, bookId, pathname, search, hash, update, extra, moduleOn, title]);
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
  const route = parseRoute(pathname, search);
  const activeKey = viewKeyForRoute(route, prefs.moduleOn, search);
  const writing = activeKey === 'manuscript';
  const [sceneLabel, setSceneLabel] = useState(null);
  const title = writing && sceneLabel?.bookId === bookId && sceneLabel?.sceneId === (route.sceneId ?? null) ? sceneLabel?.title : null;
  const extraModes = useExtraModes();
  useTrackLocation(known ? bookId : null, location, extraModes, prefs.moduleOn, title);

  // Reserve a readable center before docking panels. Use committed widths so a live
  // drag never unmounts the separator that owns pointer capture.
  const narrow = useMedia(NARROW);
  const rail = workspace.density === 'advanced' ? 120 : 66;
  const left = workspace.explorer.shown ? workspace.explorer.width : 0;
  const overlayLeft = useMedia(`(max-width: ${rail + workspace.explorer.width + 779}px)`);
  const overlayRight = useMedia(`(max-width: ${rail + left + workspace.inspector.width + 779}px)`);
  const floatingExplorer = narrow || (writing && overlayLeft);
  const floatingInspector = narrow || (writing && overlayRight);
  const [drawer, setDrawer] = useState(null);
  const [announce, setAnnounce] = useState('');
  const explorerNode = useRef(null);
  const explorerToggle = useRef(null);
  const inspectorNode = useRef(null);
  const inspectorToggle = useRef(null);
  const peek = floatingExplorer && drawer === 'Chapters' && known && !focus.active;
  const explorerOpen = floatingExplorer ? peek : workspace.explorer.shown;
  const toggleDrawer = (name) => {
    setDrawer(drawer === name ? null : name);
    setAnnounce(drawerAnnouncement(name, drawer !== name));
  };
  const toggleExplorer = () => {
    if (floatingExplorer) toggleDrawer('Chapters');
    else update((s) => setExplorerShown(s, !s.explorer.shown));
  };

  // the stable slots pages portal into; the inspector region opens when a page has registered an inspector (ShellInspector)
  const [explorerEl, setExplorerEl] = useState(/** @type {HTMLElement | null} */ (null));
  const [inspectorEl, setInspectorEl] = useState(/** @type {HTMLElement | null} */ (null));
  const [inspectorCount, setInspectorCount] = useState(inlineRegions ? 1 : 0);
  const registerInspector = useCallback(() => {
    setInspectorCount((c) => c + 1);
    return () => setInspectorCount((c) => c - 1);
  }, []);
  const [formatEl, setFormatEl] = useState(null);
  const [referenceEl, setReferenceEl] = useState(null);
  const [hasReference, setHasReference] = useState(false);
  const [reference, setReference] = useState(false);
  const showReference = writing && hasReference && reference;
  const regions = useMemo(
    () => (known ? { inStudio: /** @type {const} */ (true), explorerEl, inspectorEl, registerInspector, formatEl, referenceEl, setHasReference, setSceneLabel, inline: inlineRegions } : null),
    [known, explorerEl, inspectorEl, registerInspector, formatEl, referenceEl, inlineRegions],
  );
  const inspectorPresent = known && !focus.active && inspectorCount > 0;
  const inspectorOpen = inspectorPresent && (floatingInspector ? drawer === 'Details' : workspace.inspector.shown);
  const drawerOpen = floatingInspector && inspectorOpen;
  const modal = peek || drawerOpen;
  const closeDrawer = () => {
    setDrawer(null);
    if (drawer) setAnnounce(drawerAnnouncement(drawer, false));
  };
  const toggleInspector = () => {
    if (floatingInspector) toggleDrawer('Details');
    else update((s) => setInspectorShown(s, !s.inspector.shown));
  };
  useDrawer({ active: peek, onClose: closeDrawer, panel: explorerNode, toggle: explorerToggle, closeOnLink: true });
  useDrawer({ active: drawerOpen, onClose: closeDrawer, panel: inspectorNode, toggle: inspectorToggle, closeOnLink: true });
  if (drawer && !modal) setDrawer(null);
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
  if (writing) classes.push('studio-writing');
  if (focus.active) classes.push('app-focus');
  return (
    <div className={classes.join(' ')} style={{ '--studio-explorer': `${explorerWidth}px`, '--studio-inspector': `${inspectorWidth}px` }}>
      <SkipLink />
      {show.topBar && <TopBar books={books} bookId={bookId} onOpenPalette={openPalette} />}
      {show.modeBar && <ModeBar toggleRef={explorerToggle} bookId={bookId} current={current} activeMode={activeMode} explorerOpen={explorerOpen} onToggleExplorer={toggleExplorer} />}
      <div className="studio-body">
        {show.toolRail && <ToolRail bookId={known ? bookId : null} pathname={location.pathname} activeKey={activeKey} onOpenPalette={openPalette} />}
        {known && (
          <Explorer panelRef={explorerNode} onDismiss={peek ? closeDrawer : null} book={current} bookId={bookId} title={current?.title ?? null} modeId={activeMode} activeKey={activeKey} workspace={workspace} moduleOn={moduleOn} selection={selection} slotRef={setExplorerEl} hidden={!show.explorer} inSeries={current?.series != null} extraModes={extraModes} />
        )}
        {show.explorer && !floatingExplorer && (
          <ResizeHandle label="Resize the explorer" value={explorerWidth} min={PANEL_RANGES.explorer.min} max={PANEL_RANGES.explorer.max} step={PANEL_RANGES.explorer.step} side="left" onChange={resize('explorer')} />
        )}
        {modal && <button type="button" className="drawer-scrim" aria-label="Close panel" tabIndex={-1} onClick={closeDrawer} />}
        <SelectionContext.Provider value={selection}>
        <ShellRegionsContext.Provider value={regions}>
          <div className="studio-main" inert={modal || undefined}>
            {show.tabs && (
              <div className="studio-tabrow">
                <DocumentTabs bookId={bookId} modeId={activeMode} currentUrl={currentUrl} currentLabel={title || routeLabel(route, search)} />
                {writing && <div className="studio-format" ref={setFormatEl} />}
                {writing && !route.file && new URLSearchParams(search).get('view') !== 'read' && (
                  <Link className="studio-read" to={viewHref(bookId, 'read', { scene: route.sceneId ?? (title ? sceneLabel.activeId : null) })}>Read</Link>
                )}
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
          {inspectorOpen && !floatingInspector && (
            <ResizeHandle label="Resize the inspector" value={inspectorWidth} min={PANEL_RANGES.inspector.min} max={PANEL_RANGES.inspector.max} step={PANEL_RANGES.inspector.step} side="right" onChange={resize('inspector')} />
          )}
          {known && (
            <div id={INSPECTOR_ID} ref={inspectorNode} tabIndex={-1} className="studio-inspector" data-drawer={drawerOpen || undefined} data-open={inspectorOpen ? 'true' : 'false'} hidden={!inspectorOpen}>
              {drawerOpen && (
                <div className="drawer-close-bar">
                  <button type="button" className="btn btn-small drawer-close" onClick={closeDrawer}>
                    Close details
                  </button>
                </div>
              )}
              {writing && hasReference && (
                <div className="studio-side-switch" role="group" aria-label="Details panel">
                  <button className="chip" type="button" aria-pressed={!reference} onClick={() => setReference(false)}>Inspector</button>
                  <button className="chip" type="button" aria-pressed={reference} onClick={() => setReference(true)}>Reference</button>
                </div>
              )}
              <div ref={setInspectorEl} className="studio-inspector-slot" hidden={showReference} />
              <div ref={setReferenceEl} className="studio-reference-slot" hidden={!showReference} />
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
