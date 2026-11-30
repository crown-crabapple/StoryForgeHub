import { Link, useNavigate } from '../router.jsx';
import { CloseIcon } from '../shell/icons.jsx';
import { modeHref } from './mode-registry.js';
import { LIMITS, closeTab, isSafeUrl, openTab } from './workspace-state.js';
import { useWorkspace } from './WorkspaceContext.jsx';

/** Where to go after closing the active tab: the neighbour that became active, else the mode's own page. @param {any} next the workspace after closing @param {string} bookId @param {string} modeId */
export function afterCloseHref(next, bookId, modeId) {
  const book = Object.hasOwn(next.books, bookId) ? next.books[bookId] : null;
  return book?.active ?? modeHref(bookId, modeId) ?? `/books/${encodeURIComponent(bookId)}`;
}

/**
 * The accessible names of the close buttons: "Close <label>", and "Close <label> (2)", "(3)"... for the later tabs that share a label with an earlier one.
 * @param {{ label: string }[]} tabs @returns {string[]}
 */
export function closeLabels(tabs) {
  const seen = new Map();
  return tabs.map((t) => {
    const n = (seen.get(t.label) ?? 0) + 1;
    seen.set(t.label, n);
    return n === 1 ? `Close ${t.label}` : `Close ${t.label} (${n})`;
  });
}

const COPY_MARK = /#tab-\d+$/;

/**
 * The address of a copy of `url` for a new tab. Tabs are told apart by their address, so the copy carries a harmless `#tab-N` fragment (the smallest N no open tab uses);
 * a copy of a copy replaces the old fragment. Null when the result is not a safe address.
 * @param {{ url: string }[]} tabs the open tabs @param {string} url the current address @returns {string | null}
 */
export function copyTabUrl(tabs, url) {
  if (typeof url !== 'string') return null;
  const base = url.replace(COPY_MARK, '');
  const taken = new Set(tabs.map((t) => t.url));
  for (let n = 2; n <= LIMITS.tabsPerBook + 2; n += 1) {
    const candidate = `${base}#tab-${n}`;
    if (!taken.has(candidate)) return isSafeUrl(candidate) ? candidate : null;
  }
  return null;
}

/**
 * The open tabs of this book. Closing the active one navigates (replacing the history entry) to the tab that took over.
 * "+" keeps the current page in a new tab (the tab you were on keeps its last address; the new one follows you from here).
 * @param {{ bookId: string, modeId: string | null, currentUrl?: string | null, currentLabel?: string | null }} props
 */
export function DocumentTabs({ bookId, modeId, currentUrl = null, currentLabel = null }) {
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
  const copy = typeof currentUrl === 'string' && currentUrl !== '' ? copyTabUrl(tabs, currentUrl) : null;
  const keep = () => {
    if (copy === null) return;
    update((s) => openTab(s, bookId, { url: copy, label: currentLabel ?? tabs.find((t) => t.url === book?.active)?.label ?? 'Page' }));
    navigate(copy, { replace: true });
  };
  const closeNames = closeLabels(tabs);
  return (
    <nav aria-label="Open tabs" className="doctabs">
      <ul>
        {tabs.map((t, i) => (
          <li key={t.url} className={t.url === book?.active ? 'doctab doctab-active' : 'doctab'}>
            <Link to={t.url} className="doctab-link" aria-current={t.url === book?.active ? 'page' : undefined}>
              {t.label}
            </Link>
            <button type="button" className="doctab-close" aria-label={closeNames[i]} onClick={() => close(t.url)}>
              <CloseIcon width={12} height={12} />
            </button>
          </li>
        ))}
        <li className="doctab-new">
          <button type="button" className="doctab-add" aria-label="Keep this page in a new tab" title="Keep this page in a new tab" disabled={copy === null || tabs.length >= LIMITS.tabsPerBook} onClick={keep}>
            +
          </button>
        </li>
      </ul>
    </nav>
  );
}
