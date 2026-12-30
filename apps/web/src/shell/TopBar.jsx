import { BookActions } from '../export/BookActions.jsx';
import { IndexStatus } from '../IndexStatus.jsx';
import { Link } from '../router.jsx';
import { bookSettingsHref } from '../routes.js';
import { Disclosure } from '../platform/Disclosure.jsx';
import { useMedia } from './useDrawer.js';
import { SearchBox } from '../SearchBox.jsx';
import { useShortcuts } from '../shortcuts/ShortcutsContext.jsx';
import { BookSwitcher } from './BookSwitcher.jsx';
import { BookIcon, GearIcon, SearchIcon } from './icons.jsx';
import { SaveStatus } from './SaveStatus.jsx';
import { NotificationBell } from '../notifications/NotificationBell.jsx';
import { UserMenu } from '../shared/UserMenu.jsx';

/**
 * The global bar: logo, book switcher, save status, search (with the command palette hint when `onOpenPalette` is given), the current book's settings and actions (studio only: the classic shell has its own book bar), index status, shortcuts, settings, account.
 * @param {{ books: any[] | null, bookId: string | null, onOpenPalette?: () => void }} props
 */
export function TopBar({ books, bookId, onOpenPalette }) {
  const keys = useShortcuts();
  const current = bookId && books ? (books.find((b) => b.id === bookId) ?? null) : null;
  const hint = onOpenPalette ? keys.display('palette.open') : '';
  const compact = useMedia('(max-width: 1040px)');
  const actions = (
    <>
      {current && onOpenPalette && (
        <div className="topbar-book">
          <Link to={bookSettingsHref(current.id)} className="book-settings-link" aria-label="Book settings" title="Book settings">
            <GearIcon width={16} height={16} />
          </Link>
          <BookActions bookId={current.id} slug={current.slug ?? null} title={current.title ?? null} menu />
        </div>
      )}
      <IndexStatus />
      <nav aria-label="Application" className="topbar-nav">
        <NotificationBell />
        <button type="button" className="topbar-button" aria-keyshortcuts={keys.aria('help.shortcuts')} onClick={keys.showCheatSheet}>
          Shortcuts
        </button>
        <Link to="/settings" className="topbar-link">
          Settings
        </Link>
        <UserMenu />
      </nav>
    </>
  );
  return (
    <header className="topbar">
      <Link to="/" className="logo" aria-label="Larry home">
        <span className="logo-mark">
          <BookIcon width={18} height={18} />
        </span>
        <span className="logo-word">Larry</span>
      </Link>
      <BookSwitcher books={books} current={current} />
      <SaveStatus compact={compact && Boolean(onOpenPalette)} bookId={bookId && (books === null || current) ? bookId : null} />
      {onOpenPalette ? (
        <button type="button" className="studio-search" aria-label="Open command palette" title="Search or run a command" aria-keyshortcuts={keys.aria('palette.open') || undefined} onClick={onOpenPalette}>
          <SearchIcon width={16} height={16} />
          <span>Search or run a command…</span>
          <kbd>{hint || 'Ctrl+K'}</kbd>
        </button>
      ) : (
        <SearchBox placeholder="Search"><SearchIcon className="search-icon" width={16} height={16} /></SearchBox>
      )}
      {compact && onOpenPalette ? (
        <Disclosure className="studio-more" label={<span aria-label="More actions">•••</span>}>{actions}</Disclosure>
      ) : actions}
    </header>
  );
}
