import { BookActions } from '../export/BookActions.jsx';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { Link } from '../router.jsx';
import { bookSettingsHref } from '../routes.js';
import { GearIcon, HomeIcon, ModeIcon, PanelIcon, SearchIcon } from '../shell/icons.jsx';
import { useShortcuts } from '../shortcuts/ShortcutsContext.jsx';
import { useFocus } from '../writing/FocusContext.jsx';
import { EXPLORER_ID } from './ids.js';
import { extraModeHref, modeHref, visibleModes } from './mode-registry.js';
import { useExtraModes } from './use-extra-modes.js';
import { setBookMode, setDensity } from './workspace-state.js';
import { useWorkspace } from './WorkspaceContext.jsx';

/** Where a mode link goes: the last place the author was in that mode in this book, else the mode's own page. @param {any} workspace @param {string} bookId @param {string} modeId */
export function modeLinkHref(workspace, bookId, modeId) {
  const books = workspace?.books ?? {};
  const last = Object.hasOwn(books, bookId) ? books[bookId]?.lastByMode?.[modeId] : null;
  return typeof last === 'string' && last !== '' ? last : (modeHref(bookId, modeId) ?? `/books/${encodeURIComponent(bookId)}`);
}

/**
 * The bar of modes below the top bar: Project Home and the six modes, then the author's custom modes and the modes of approved extensions (each opens its first visible view), then the commands button, the layout switch and the book's own actions.
 * @param {{ bookId: string, current: any | null, activeMode: string | null, explorerOpen: boolean, onToggleExplorer: () => void, onOpenPalette: () => void }} props
 */
export function ModeBar({ bookId, current, activeMode, explorerOpen, onToggleExplorer, onOpenPalette }) {
  const prefs = usePrefs();
  const { workspace, update } = useWorkspace();
  const extra = useExtraModes();
  const ctx = { inSeries: current?.series != null };
  const focus = useFocus();
  const keys = useShortcuts();
  const shortcut = keys.display('palette.open');
  const density = workspace.density;
  return (
    <div className="modebar">
      <button type="button" className="modebar-toggle" aria-expanded={explorerOpen} aria-controls={EXPLORER_ID} aria-label="Show or hide explorer" title="Show or hide explorer" onClick={onToggleExplorer}>
        <PanelIcon width={16} height={16} />
      </button>
      <nav aria-label="Modes" className="modes">
        <ul>
          {visibleModes(prefs.moduleOn, extra, ctx).map((m) => {
            const own = extra.some((x) => x.id === m.id);
            const to = own ? (extraModeHref(bookId, m, prefs.moduleOn, ctx) ?? modeHref(bookId, 'home')) : modeLinkHref(workspace, bookId, m.id);
            return (
              <li key={m.id}>
                <Link to={to} className={m.home ? 'mode-link mode-home' : 'mode-link'} aria-current={m.id === activeMode ? 'page' : undefined} onClick={() => update((s) => setBookMode(s, bookId, m.id))}>
                  {m.home && <HomeIcon width={14} height={14} />}
                  {own && <ModeIcon name={m.icon} width={14} height={14} />}
                  {m.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="modebar-end">
        <button type="button" className="modebar-commands" onClick={onOpenPalette} aria-keyshortcuts={keys.aria('palette.open') || undefined}>
          <SearchIcon width={14} height={14} />
          <span>Commands</span>
          {shortcut && <kbd>{shortcut}</kbd>}
        </button>
        <div role="group" aria-label="Layout" className="layout-switch">
          <button type="button" aria-pressed={focus.active} onClick={() => focus.toggle()}>
            Focus
          </button>
          <button type="button" aria-pressed={!focus.active && density === 'standard'} onClick={() => update((s) => setDensity(s, 'standard'))}>
            Standard
          </button>
          <button type="button" aria-pressed={!focus.active && density === 'advanced'} onClick={() => update((s) => setDensity(s, 'advanced'))}>
            Advanced
          </button>
        </div>
        <Link to={bookSettingsHref(bookId)} className="book-settings-link" aria-label="Book settings" title="Book settings">
          <GearIcon width={16} height={16} />
        </Link>
        {current && <BookActions bookId={current.id} slug={current.slug ?? null} title={current.title ?? null} menu />}
      </div>
    </div>
  );
}
