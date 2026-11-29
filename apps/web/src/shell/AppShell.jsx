import { BookActions } from '../export/BookActions.jsx';
import { Link } from '../router.jsx';
import { useWorkspace } from '../platform/WorkspaceContext.jsx';
import { setShell } from '../platform/workspace-state.js';
import { bookSettingsHref } from '../routes.js';
import { OfflineQueueBar } from '../shared/OfflineQueueBar.jsx';
import { useFocus } from '../writing/FocusContext.jsx';
import { GearIcon } from './icons.jsx';
import { MoreNav } from './MoreNav.jsx';
import { ProjectNav } from './ProjectNav.jsx';
import { SkipLink } from './SkipLink.jsx';
import { ToastStack } from './ToastStack.jsx';
import { TopBar } from './TopBar.jsx';

/**
 * The frame around every page: skip link, top bar, project nav (inside a book), an optional banner, then the page.
 * @param {{ books: any[] | null, bookId: string | null, tab?: string, banner?: import('react').ReactNode, children: import('react').ReactNode }} props
 */
export function AppShell({ books, bookId, tab = 'manuscript', banner = null, children }) {
  const known = bookId && (books === null || books.some((b) => b.id === bookId));
  const focus = useFocus().active; // focus mode hides the top bar and the book bar (the slots stay, so the page below keeps its state)
  const { loaded: workspaceReady, update: updateWorkspace } = useWorkspace(); // loaded only inside a WorkspaceProvider
  const current = bookId && books ? (books.find((b) => b.id === bookId) ?? null) : null;
  return (
    <div className={focus ? 'app app-focus' : 'app'}>
      <SkipLink />
      {!focus && <TopBar books={books} bookId={bookId} />}
      {known && !focus && (
        // one bar for the book, below the global one: its sections (Manuscript, Plan, Codex…), then its tools (Insights, Tasks…), then its actions
        <div className="book-bar">
          <ProjectNav bookId={bookId} active={tab} />
          <MoreNav bookId={bookId} active={tab} />
          <div className="book-bar-end">
            {workspaceReady && (
              <button type="button" className="btn" onClick={() => updateWorkspace((w) => setShell(w, 'studio'))}>
                Try the new workspace
              </button>
            )}
            <Link to={bookSettingsHref(bookId)} className="book-settings-link" aria-label="Book settings" title="Book settings" aria-current={tab === 'settings' ? 'page' : undefined}>
              <GearIcon width={16} height={16} />
            </Link>
            {current && <BookActions bookId={current.id} slug={current.slug ?? null} title={current.title ?? null} menu />}
          </div>
        </div>
      )}
      <OfflineQueueBar />
      {banner}
      {children}
      <ToastStack />
    </div>
  );
}
