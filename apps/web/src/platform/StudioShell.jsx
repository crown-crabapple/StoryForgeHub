import { useCallback, useEffect, useMemo, useState } from 'react';
import { setExplorerShown } from './workspace-state.js';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { useNavigate } from '../router.jsx';
import { parseRoute, redirectFor } from '../routes.js';
import { OfflineQueueBar } from '../shared/OfflineQueueBar.jsx';
import { SkipLink } from '../shell/SkipLink.jsx';
import { ToastStack } from '../shell/ToastStack.jsx';
import { TopBar } from '../shell/TopBar.jsx';
import { useShortcuts } from '../shortcuts/ShortcutsContext.jsx';
import { useFocus } from '../writing/FocusContext.jsx';
import { createCommandRegistry } from './command-registry.js';
import { CommandPalette, usePaletteShortcut } from './CommandPalette.jsx';
import { coreCommands } from './core-commands.js';
import { DocumentTabs } from './DocumentTabs.jsx';
import { Explorer } from './Explorer.jsx';
import { modeOfRoute } from './mode-registry.js';
import { viewKeyForRoute } from './mode-view.js';
import { ModeBar } from './ModeBar.jsx';
import { shellRegions } from './shell-regions.js';
import { ToolRail } from './ToolRail.jsx';
import { routeLabel, trackLocation } from './track-location.js';
import { useWorkspace } from './WorkspaceContext.jsx';

const NARROW = '(max-width: 1199px)';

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
function useTrackLocation(bookId, { pathname, search, hash }) {
  const { loaded, update } = useWorkspace();
  useEffect(() => {
    if (!loaded || !bookId || redirectFor(pathname, search, hash) !== null) return;
    const route = parseRoute(pathname, search);
    const mode = modeOfRoute(route);
    const label = routeLabel(route);
    if (!mode || !label || route.bookId !== bookId) return;
    const url = `${pathname}${search}${hash}`;
    update((s) => trackLocation(s, { bookId, mode, url, label }, Date.now()));
  }, [loaded, bookId, pathname, search, hash, update]);
}

/**
 * The v3 frame around a book: skip link, top bar, mode bar, then tool rail, explorer and (tabs, banner, page). The page is always rendered
 * at the same place in the tree, so toggling a panel never remounts an open editor.
 * `location` is the current address (App already has it; passing it keeps the shell renderable without a window).
 * @param {{ books: any[] | null, bookId: string | null, tab?: string, banner?: import('react').ReactNode, location: { pathname: string, search: string, hash: string }, children: import('react').ReactNode }} props
 */
export function StudioShell({ books, bookId, banner = null, location, children }) {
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
  useTrackLocation(known ? bookId : null, location);

  const route = parseRoute(pathname, search);
  const activeMode = modeOfRoute(route);
  const activeKey = viewKeyForRoute(route, prefs.moduleOn);
  const current = known && books ? (books.find((b) => b.id === bookId) ?? null) : null;
  const currentUrl = `${pathname}${search}${hash}`;
  const { moduleOn } = prefs;
  const showCheatSheet = keys.showCheatSheet;
  const toggleFocus = focus.toggle;
  const focusActive = focus.active;

  const env = useMemo(
    () => ({ navigate, bookId: known ? bookId : null, moduleOn, focus: { active: focusActive, toggle: toggleFocus }, workspace, update, showCheatSheet, currentUrl }),
    [navigate, known, bookId, moduleOn, focusActive, toggleFocus, workspace, update, showCheatSheet, currentUrl],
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
    <div className={classes.join(' ')}>
      <SkipLink />
      {show.topBar && <TopBar books={books} bookId={bookId} />}
      {show.modeBar && <ModeBar bookId={bookId} current={current} activeMode={activeMode} explorerOpen={explorerOpen} onToggleExplorer={toggleExplorer} onOpenPalette={openPalette} />}
      <div className="studio-body">
        {show.toolRail && <ToolRail bookId={bookId} activeKey={activeKey} onOpenPalette={openPalette} />}
        {show.explorer && (
          <Explorer bookId={bookId} title={current?.title ?? null} modeId={activeMode} activeKey={activeKey} workspace={workspace} moduleOn={moduleOn} />
        )}
        <div className="studio-main">
          {show.tabs && <DocumentTabs bookId={bookId} modeId={activeMode} />}
          <OfflineQueueBar />
          {banner}
          {children}
        </div>
      </div>
      <ToastStack />
      <CommandPalette open={paletteOpen} onClose={closePalette} registry={registry} ctx={env} displayShortcut={keys.display} />
    </div>
  );
}
