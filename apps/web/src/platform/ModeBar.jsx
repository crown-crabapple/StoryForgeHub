import { usePrefs } from '../prefs/PrefsContext.jsx';
import { Disclosure } from './Disclosure.jsx';
import { Link, useNavigate } from '../router.jsx';
import { FocusIcon, ModeIcon, PanelIcon, StandardLayoutIcon } from '../shell/icons.jsx';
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
 * The bar of modes below the top bar: Project Home and the six modes, then the author's custom modes and the modes of approved extensions (each opens its first visible view), then the layout switch (the command palette and the book's own actions are in the top bar).
 * @param {{ bookId: string, current: any | null, activeMode: string | null, explorerOpen: boolean, onToggleExplorer: () => void, toggleRef?: any }} props
 */
export function ModeBar({ bookId, current, activeMode, explorerOpen, onToggleExplorer, toggleRef }) {
  const prefs = usePrefs();
  const { workspace, update } = useWorkspace();
  const extra = useExtraModes();
  const ctx = { inSeries: current?.series != null };
  const focus = useFocus();
  const density = workspace.density;
  const navigate = useNavigate();
  const modes = visibleModes(prefs.moduleOn, extra, ctx);
  const href = (id) => {
    const own = extra.find((m) => m.id === id);
    return own ? (extraModeHref(bookId, own, prefs.moduleOn, ctx) ?? modeHref(bookId, 'home')) : modeLinkHref(workspace, bookId, id);
  };
  const remember = (id) => update((s) => setBookMode(s, bookId, id));
  return (
    <div className="modebar">
      <button type="button" ref={toggleRef} className="modebar-toggle" aria-expanded={explorerOpen} aria-controls={EXPLORER_ID} aria-label={activeMode === 'write' ? 'Chapters' : 'Explore'} title="Show or hide explorer" onClick={onToggleExplorer}>
        <PanelIcon width={16} height={16} />
        <span>{activeMode === 'write' ? 'Chapters' : 'Explore'}</span>
      </button>
      <select className="studio-mode-picker" aria-label="Switch mode" value={activeMode ?? ''} onChange={(e) => {
        remember(e.target.value);
        navigate(href(e.target.value));
      }}>
        {!modes.some((m) => m.id === activeMode) && <option value="" disabled>Modes</option>}
        {modes.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
      </select>
      <nav aria-label="Modes" className="modes">
        <ul>
          {modes.map((m) => {
            const to = href(m.id);
            return (
              <li key={m.id}>
                <Link to={to} className={m.home ? 'mode-link mode-home' : 'mode-link'} aria-current={m.id === activeMode ? 'page' : undefined} onClick={() => remember(m.id)}>
                  <ModeIcon name={m.icon} width={18} height={18} />
                  {m.label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <Disclosure className="studio-layout" label="Layout ▾">
        {(close) => (
          <div role="group" aria-label="Layout" className="layout-switch">
            <button type="button" aria-pressed={focus.active} onClick={(event) => { close(event); focus.toggle(); }}>
              <FocusIcon width={14} height={14} />
              Focus
            </button>
            <button type="button" aria-pressed={!focus.active && density === 'standard'} onClick={(event) => { close(event); update((s) => setDensity(s, 'standard')); }}>
              <StandardLayoutIcon width={14} height={14} />
              Standard
            </button>
            <button type="button" aria-pressed={!focus.active && density === 'advanced'} onClick={(event) => { close(event); update((s) => setDensity(s, 'advanced')); }}>
              <PanelIcon width={14} height={14} />
              Advanced
            </button>
          </div>
        )}
      </Disclosure>
    </div>
  );
}
