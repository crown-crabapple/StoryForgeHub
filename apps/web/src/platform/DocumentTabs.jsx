import { Link, useNavigate } from '../router.jsx';
import { CloseIcon } from '../shell/icons.jsx';
import { modeHref } from './mode-registry.js';
import { LIMITS, closeTab } from './workspace-state.js';
import { useWorkspace } from './WorkspaceContext.jsx';

/** Where to go after closing the active tab: the neighbour that became active, else the mode's own page. @param {any} next the workspace after closing @param {string} bookId @param {string} modeId */
export function afterCloseHref(next, bookId, modeId) {
  const book = Object.hasOwn(next.books, bookId) ? next.books[bookId] : null;
  return book?.active ?? modeHref(bookId, modeId) ?? `/books/${encodeURIComponent(bookId)}`;
}

/**
 * The open tabs of this book. Closing the active one navigates (replacing the history entry) to the tab that took over.
 * @param {{ bookId: string, modeId: string | null }} props
 */
export function DocumentTabs({ bookId, modeId }) {
  const { workspace, update } = useWorkspace();
  const navigate = useNavigate();
  const book = Object.hasOwn(workspace.books, bookId) ? workspace.books[bookId] : null;
  const tabs = (book?.tabs ?? []).slice(0, LIMITS.tabsPerBook);
  if (tabs.length === 0) return null;
  const close = (url) => {
    const wasActive = book?.active === url;
    const next = closeTab(workspace, bookId, url);
    update((s) => closeTab(s, bookId, url));
    if (wasActive) navigate(afterCloseHref(next, bookId, modeId ?? 'home'), { replace: true });
  };
  return (
    <nav aria-label="Open tabs" className="doctabs">
      <ul>
        {tabs.map((t) => (
          <li key={t.url} className={t.url === book?.active ? 'doctab doctab-active' : 'doctab'}>
            <Link to={t.url} className="doctab-link" aria-current={t.url === book?.active ? 'page' : undefined}>
              {t.label}
            </Link>
            <button type="button" className="doctab-close" aria-label={`Close ${t.label}`} onClick={() => close(t.url)}>
              <CloseIcon width={12} height={12} />
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}
