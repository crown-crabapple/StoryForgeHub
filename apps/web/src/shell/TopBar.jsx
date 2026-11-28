import { IndexStatus } from '../IndexStatus.jsx';
import { Link } from '../router.jsx';
import { SearchBox } from '../SearchBox.jsx';
import { useShortcuts } from '../shortcuts/ShortcutsContext.jsx';
import { BookSwitcher } from './BookSwitcher.jsx';
import { BookIcon } from './icons.jsx';
import { SaveStatus } from './SaveStatus.jsx';
import { UserMenu } from '../shared/UserMenu.jsx';

/** The global bar: logo, book switcher, save status, search, index status, shortcuts, settings, account (the book's own actions are in the book bar below). @param {{ books: any[] | null, bookId: string | null }} props */
export function TopBar({ books, bookId }) {
  const keys = useShortcuts();
  const current = bookId && books ? (books.find((b) => b.id === bookId) ?? null) : null;
  return (
    <header className="topbar">
      <Link to="/" className="logo" aria-label="StoryForge home">
        <span className="logo-mark">
          <BookIcon width={18} height={18} />
        </span>
        <span className="logo-word">StoryForge</span>
      </Link>
      <BookSwitcher books={books} current={current} />
      <SaveStatus bookId={bookId && (books === null || current) ? bookId : null} />
      <SearchBox />
      <IndexStatus />
      <nav aria-label="Application" className="topbar-nav">
        <button type="button" className="topbar-button" aria-keyshortcuts={keys.aria('help.shortcuts')} onClick={keys.showCheatSheet}>
          Shortcuts
        </button>
        <Link to="/settings" className="topbar-link">
          Settings
        </Link>
        <UserMenu />
      </nav>
    </header>
  );
}
