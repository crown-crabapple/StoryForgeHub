// Which page a URL shows. Pure, so it can be tested without a browser.

/** The project tabs, in order. `path` is appended to /books/:id. */
export const PROJECT_TABS = [
  { key: 'manuscript', label: 'Manuscript', path: '' },
  { key: 'plan', label: 'Plan', path: '/plan' },
  { key: 'codex', label: 'Codex', path: '/codex' },
  { key: 'timeline', label: 'Timeline', path: '/timeline' },
  { key: 'continuity', label: 'Continuity', path: '/continuity' },
  { key: 'places', label: 'Places', path: '/places' },
  { key: 'notes', label: 'Notes', path: '/notes' },
];

/** Further project pages (M07-J02), shown after the tabs above: the Insights dashboard and the revision Tasks, the AI Workspace (M12, gated by the `workspace` module) and Style checks (M13-J03, no module). */
export const MORE_TABS = [
  { key: 'insights', label: 'Insights', path: '/insights' },
  { key: 'tasks', label: 'Tasks', path: '/tasks' },
  { key: 'workspace', label: 'AI Studio', path: '/workspace' },
  { key: 'style', label: 'Style checks', path: '/style' },
];

/** v3 Phase 4 studio pages: addresses of their own, reached from the modes (not listed in the classic tab bar or More menu). */
export const STUDIO_TABS = [
  { key: 'overview', label: 'Overview', path: '/overview' },
  { key: 'queue', label: 'Review queue', path: '/queue' },
  { key: 'graph', label: 'Graph', path: '/graph' },
  { key: 'ideas', label: 'Ideas', path: '/ideas' },
  { key: 'preflight', label: 'Preflight', path: '/preflight' },
  { key: 'series', label: 'Series', path: '/series' },
  { key: 'shared', label: 'Series world', path: '/shared' },
  { key: 'structure', label: 'Structure', path: '/structure' },
  { key: 'studio', label: 'Studio', path: '/studio' },
];

/** The module a project tab belongs to (M07-J04): with the module off the tab disappears. `insights` and `tasks` are J02's pages, gated by id so they follow once they exist. */
const TAB_MODULES = { plan: 'planner', timeline: 'timeline', continuity: 'continuity', notes: 'research', insights: 'insights', tasks: 'tasks', workspace: 'workspace', ideas: 'research', structure: 'planner', studio: 'research' };
/** @param {string} tab a PROJECT_TABS key @returns {string | null} */
export const tabModule = (tab) => TAB_MODULES[tab] ?? null;

/** Tabs that stay while any one of several modules is on: the Plan tab is the canvas page, so the planner or the board module keeps it (M10). */
const TAB_ANY_MODULES = { plan: ['planner', 'board'], structure: ['planner', 'board', 'threads', 'timeline'] };
/**
 * Is the tab shown? A tab with no module always is; a tab with several modules when any is on; otherwise when its one module is on.
 * @param {string} tab a PROJECT_TABS key @param {(id: string) => boolean} moduleOn
 */
export function tabVisible(tab, moduleOn) {
  const any = TAB_ANY_MODULES[tab];
  if (any) return any.some((id) => moduleOn(id));
  const id = tabModule(tab);
  return id === null || moduleOn(id);
}

/** Old addresses that now show another tab (the Canvas tab became the Plan tab): their path segment -> the tab key. */
const TAB_ALIASES = { canvas: 'plan' };

/**
 * Where an old address should be replaced by: `/books/:id/canvas?canvas=x` -> `/books/:id/plan?canvas=x` (the search is kept as it is). Null when the address is current.
 * The hash is kept too, when it starts with '#'.
 * @param {string} pathname @param {string} [search] @param {string} [hash] @returns {string | null}
 */
export function redirectFor(pathname, search = '', hash = '') {
  const m = /^\/books\/([^/]+)\/([^/]+)\/?$/.exec(pathname);
  if (!m || !Object.hasOwn(TAB_ALIASES, m[2])) return null;
  const t = PROJECT_TABS.find((x) => x.key === TAB_ALIASES[m[2]]);
  return `/books/${m[1]}${t ? t.path : ''}${search}${typeof hash === 'string' && hash.startsWith('#') ? hash : ''}`;
}

/** The v3 mode pages, `/books/:id/<mode>`. 'plan' is deliberately absent: `/books/:id/plan` stays the existing tab route. */
export const MODE_ROUTE_IDS = Object.freeze(['home', 'develop', 'world', 'write', 'revise', 'publish']);

/** @param {string} bookId @param {string} mode a MODE_ROUTE_IDS id or 'plan' @returns {string | null} */
export function modeHref(bookId, mode) {
  if (mode !== 'plan' && !MODE_ROUTE_IDS.includes(mode)) return null;
  return `/books/${encodeURIComponent(bookId)}/${mode}`;
}

/** The sections of Settings (the whole app: this profile, the AI providers, the integrations, the members). Each is a tab with its own address. */
export const SETTINGS_SECTIONS = [
  { key: 'general', label: 'General' },
  { key: 'appearance', label: 'Appearance' },
  { key: 'workspace', label: 'Workspace' },
  { key: 'ai', label: 'AI' },
  { key: 'integrations', label: 'Integrations' },
  { key: 'export', label: 'Export tools' },
  { key: 'books', label: 'Books' },
  { key: 'extensions', label: 'Extensions' },
  { key: 'sync', label: 'Sync with a server' },
  { key: 'sync-keys', label: 'Sync keys' },
  { key: 'members', label: 'Members' },
];

/** The sections of a book's own settings page (saved in that book's book.md, or for the AI provider in the AI settings): one tab each. */
export const BOOK_SETTINGS_SECTIONS = [
  { key: 'general', label: 'Title and series' },
  { key: 'checks', label: 'Grammar and style' },
  { key: 'ai', label: 'AI' },
];

/** @param {string} [section] a SETTINGS_SECTIONS key; General is /settings itself */
export const settingsHref = (section = 'general') => (section === 'general' ? '/settings' : `/settings/${section}`);
/** @param {string} bookId @param {string} [section] a BOOK_SETTINGS_SECTIONS key */
export const bookSettingsHref = (bookId, section = 'general') => `/books/${encodeURIComponent(bookId)}/settings${section === 'general' ? '' : `/${section}`}`;

const PLACEHOLDER_TABS = [...PROJECT_TABS.filter((t) => t.path !== ''), ...MORE_TABS, ...STUDIO_TABS].map((t) => t.key);

/** @param {string} bookId @param {string} tab a PROJECT_TABS key */
export function tabHref(bookId, tab) {
  const t = [...PROJECT_TABS, ...MORE_TABS, ...STUDIO_TABS].find((x) => x.key === tab);
  return `/books/${encodeURIComponent(bookId)}${t ? t.path : ''}`;
}

/**
 * @param {string} pathname
 * @param {string} [search]
 * @returns {{ name: 'library' } | { name: 'settings', section?: string } | { name: 'bookSettings', bookId: string, section: string } | { name: 'members' } | { name: 'book', bookId: string, sceneId: string | null, file: string | null } | { name: 'tab', bookId: string, tab: string } | { name: 'interior', bookId: string } | { name: 'mode', bookId: string, mode: string } | { name: 'notfound' }}
 */
export function parseRoute(pathname, search = '') {
  if (pathname === '/' || pathname === '') return { name: 'library' };
  if (pathname === '/settings' || pathname === '/settings/') return { name: 'settings' };
  if (pathname === '/settings/members' || pathname === '/settings/members/') return { name: 'members' };
  const st = /^\/settings\/([^/]+)\/?$/.exec(pathname);
  if (st) return SETTINGS_SECTIONS.some((x) => x.key === st[1]) && st[1] !== 'general' ? { name: 'settings', section: st[1] } : { name: 'notfound' };
  const bs = /^\/books\/([^/]+)\/settings(?:\/([^/]+))?\/?$/.exec(pathname);
  if (bs) {
    if (bs[2] !== undefined && !BOOK_SETTINGS_SECTIONS.some((x) => x.key === bs[2] && x.key !== 'general')) return { name: 'notfound' };
    try {
      return { name: 'bookSettings', bookId: decodeURIComponent(bs[1]), section: bs[2] ?? 'general' };
    } catch {
      return { name: 'notfound' };
    }
  }
  const m = /^\/books\/([^/]+)(?:\/([^/]+))?\/?$/.exec(pathname);
  if (!m) return { name: 'notfound' };
  let bookId;
  try {
    bookId = decodeURIComponent(m[1]);
  } catch {
    return { name: 'notfound' };
  }
  if (m[2] === undefined) {
    const params = new URLSearchParams(search);
    return { name: 'book', bookId, sceneId: params.get('scene'), file: params.get('file') };
  }
  if (m[2] === 'interior') return { name: 'interior', bookId }; // M13-J05: a full page (Export > Book interior), not a tab
  if (MODE_ROUTE_IDS.includes(m[2])) return { name: 'mode', bookId, mode: m[2] };
  if (PLACEHOLDER_TABS.includes(m[2])) return { name: 'tab', bookId, tab: m[2] };
  if (Object.hasOwn(TAB_ALIASES, m[2])) return { name: 'tab', bookId, tab: TAB_ALIASES[m[2]] }; // the old address; App replaces the URL (redirectFor)
  return { name: 'notfound' };
}
