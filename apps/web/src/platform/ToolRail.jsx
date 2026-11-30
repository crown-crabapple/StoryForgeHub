import { usePrefs } from '../prefs/PrefsContext.jsx';
import { Link } from '../router.jsx';
import { settingsHref } from '../routes.js';
import { ExportIcon, GearIcon, GlobeIcon, LibraryIcon, NotesIcon, SearchIcon, SparkIcon, TasksIcon, TimelineIcon } from '../shell/icons.jsx';
import { viewHref, viewVisible } from './mode-registry.js';

/** The book tools of the rail: label, view key (shown only when that view is visible), icon. */
export const RAIL_TOOLS = Object.freeze([
  { label: 'Notes', key: 'notes', Icon: NotesIcon },
  { label: 'Codex', key: 'codex', Icon: GlobeIcon },
  { label: 'Timeline', key: 'timeline', Icon: TimelineIcon },
  { label: 'Tasks', key: 'tasks', Icon: TasksIcon },
  { label: 'AI', key: 'workspace', Icon: SparkIcon },
  { label: 'Exports', key: 'interior', Icon: ExportIcon },
]);

/**
 * The tool rail: Home, Search, the book's tools, Settings. Without a book (bookId null) only Home, Search and Settings.
 * `pathname`: the current path; Home is the current page on "/".
 * @param {{ bookId: string | null, pathname?: string, activeKey: string | null, onOpenPalette: () => void }} props
 */
export function ToolRail({ bookId, pathname = undefined, activeKey, onOpenPalette }) {
  const prefs = usePrefs();
  return (
    <nav aria-label="Tools" className="toolrail">
      <ul>
        <li>
          <Link to="/" className="tool" aria-current={pathname === '/' ? 'page' : undefined}>
            <LibraryIcon width={22} height={22} />
            <span className="tool-label">Home</span>
          </Link>
        </li>
        <li>
          <button type="button" className="tool" onClick={onOpenPalette}>
            <SearchIcon width={22} height={22} />
            <span className="tool-label">Search</span>
          </button>
        </li>
        {bookId !== null &&
          RAIL_TOOLS.filter((t) => viewVisible(t.key, prefs.moduleOn)).map(({ label, key, Icon }) => (
          <li key={key}>
            <Link to={viewHref(bookId, key)} className={key === 'workspace' ? 'tool tool-accent' : 'tool'} aria-current={key === activeKey ? 'page' : undefined}>
              <Icon width={22} height={22} />
              <span className="tool-label">{label}</span>
            </Link>
          </li>
        ))}
        <li className="tool-end">
          <Link to={settingsHref()} className="tool">
            <GearIcon width={22} height={22} />
            <span className="tool-label">Settings</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
