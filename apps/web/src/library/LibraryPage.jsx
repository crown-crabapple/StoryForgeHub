import { useState } from 'react';
import { landingHref } from '../platform/landing.js';
import { useWorkspace } from '../platform/WorkspaceContext.jsx';
import { collectionsOf, createCollection, deleteCollection, pinnedBooks, renameCollection } from '../platform/workspace-state.js';
import { LibraryActivity } from '../activity/LibraryActivity.jsx';
import { useStatus } from '../status.jsx';
import { SyncNowButton } from '../sync/SyncDialog.jsx';
import { CoverCard, SkeletonCard } from './CoverCard.jsx';
import { LaunchpadNav } from './LaunchpadNav.jsx';
import { LibraryOverview } from './LibraryOverview.jsx';
import { NewMenu } from './NewMenu.jsx';
import { ResumeRow } from './ResumeRow.jsx';
import { ALL, SORTS, STANDALONE, STATUS_FILTERS, filterBooks, genreOptions } from './filter.js';
import { libraryStats } from './overview.js';
import { readRecent, recentBooks } from './recent.js';
import { NewBookFlow, NewSeriesFlow, OpenFolderFlow, RestoreFlow } from './StartFlows.jsx';
import { TemplatesTab } from './TemplatesTab.jsx';
import { LIBRARY_TABS } from './templates-model.js';
import { UniversesTab } from './UniversesTab.jsx';
import { SeriesWorld } from '../series/SeriesWorld.jsx';
import './launchpad.css';

const FILTER_LABEL = 'Filter by title, series or pen name';
const DEFAULT_FILTERS = { text: '', status: 'all', showArchived: false, sort: 'series', series: ALL, genre: ALL, view: 'launchpad', collection: null };
const LAYOUT_KEY = 'storyforge.library.layout';
const RESUME_LIMIT = 4;
const RECENT_LIMIT = 5;

/** The first live book of a series in series order (then title): its id, or null. @param {any[] | null | undefined} books @param {string} slug */
export function firstBookOf(books, slug) {
  const mine = (books ?? []).filter((b) => b.series === slug && !b.archived);
  mine.sort((a, b) => (a.series_number ?? Infinity) - (b.series_number ?? Infinity) || String(a.title ?? '').localeCompare(String(b.title ?? '')));
  return mine[0]?.id ?? null;
}

/** The remembered grid/list choice of this browser ('grid' when there is none or storage is unavailable). */
function readLayout() {
  try {
    return window.localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid';
  } catch {
    return 'grid';
  }
}

/** The band at the top: the Creative Launchpad title, with the last-opened book's image cover fading in on the right when it has one. */
function Hero({ cover, title }) {
  return (
    <header className="lp-hero">
      <div className="lp-hero-text">
        <p className="lp-eyebrow">Library</p>
        <h1 className="lp-h1">{title ?? 'Creative Launchpad'}</h1>
        {title === null && <p className="lp-tagline">Your stories, series, and worlds — all in one place.</p>}
      </div>
      {cover && title === null && <img className="lp-hero-art" src={cover} alt="" loading="lazy" />}
    </header>
  );
}

/**
 * The library page ("Creative Launchpad"). Presentational: everything arrives by props, so tests can render it with fixtures.
 * @param {{
 *   books: any[] | null,
 *   library?: { root?: string, series?: { slug: string, title: string | null, status: string | null }[] } | null,
 *   error?: string | null,
 *   loading?: boolean,
 *   onRetry?: () => void,
 *   onBooksChanged?: () => void,
 *   search?: { query: string, hits: Record<string, any> | null, searching?: boolean, failed?: boolean, onClear?: () => void } | null,
 *   initial?: Partial<typeof DEFAULT_FILTERS> & { layout?: 'grid' | 'list', tab?: 'books' | 'universes' | 'templates' },
 *   recent?: Record<string, { opened?: string, edited?: string }>,
 * }} props
 *   `search`: the top-bar query and its per-book content matches (see mergeSearchHits); null when no search is active.
 *   `initial`: starting filter state (for tests; the page owns the state). `recent`: when each book was last touched here (tests; default: this browser's).
 */
export function LibraryPage({ books, library = null, error = null, loading = false, onRetry, search = null, initial, recent: recentProp, onBooksChanged }) {
  const { layout: initialLayout, tab: initialTab, seriesView: initialSeriesView, ...initialFilters } = initial ?? {};
  const [filters, setFilters] = useState({ ...DEFAULT_FILTERS, ...initialFilters });
  const [layout, setLayoutState] = useState(initialLayout ?? readLayout);
  /** Which Start dialog is open: null, 'new', 'new-series', 'open' or 'restore'. */
  const [dialog, setDialog] = useState(null);
  /** Books, Universes or Templates (kept in this page's state only). */
  const [tab, setTab] = useState(initialTab === 'templates' || initialTab === 'universes' ? initialTab : 'books');
  /** The template the New book dialog opens with (a radio value), or null for the default. */
  const [newTemplate, setNewTemplate] = useState(null);
  /** With a series picked: its books, or its Series world (notes and shared entries) shown right here. */
  const [seriesView, setSeriesView] = useState(initialSeriesView === 'world' ? 'world' : 'books');
  const [recent] = useState(recentProp ?? readRecent); // when each book was last opened or edited in this browser
  const { workspace, update } = useWorkspace();
  const canSwitch = !useStatus().status?.database; // serve --database serves one library: no "Open folder…"
  const set = (patch) => setFilters((f) => ({ ...f, ...patch }));
  const setLayout = (value) => {
    setLayoutState(value);
    try {
      window.localStorage.setItem(LAYOUT_KEY, value);
    } catch {
      // storage is unavailable: the choice lasts until the page is closed
    }
  };
  const query = search?.query ?? '';
  // the book that opens a picked series' world: its first book in series order (any book of the series shows the same world)
  const seriesBook = filters.series !== ALL && filters.series !== STANDALONE ? firstBookOf(books, filters.series) : null;
  const worldShown = tab === 'books' && seriesBook !== null && seriesView === 'world';
  const booksTab = tab === 'books' && !worldShown;
  const hits = query !== '' ? (search?.hits ?? null) : null;
  const collections = collectionsOf(workspace);
  const chosen = collections.find((c) => c.id === filters.collection) ?? null; // a deleted collection filters nothing
  const shown = books
    ? filterBooks(books, { query: filters.text, status: filters.status, showArchived: filters.showArchived, sort: filters.sort, hits, recent, series: filters.series, genre: filters.genre }).filter((b) => !chosen || chosen.books.includes(b.id))
    : [];
  const pinned = pinnedBooks(workspace)
    .map((id) => (books ?? []).find((b) => b.id === id))
    .filter(Boolean)
    .map((b) => ({ id: b.id, title: b.title ?? b.slug ?? b.id, href: landingHref(workspace, b.id) }));
  const stats = libraryStats(books ?? [], library?.series ?? []);
  const genres = genreOptions(books ?? []);
  const picks = books ? recentBooks(books, recent, RECENT_LIMIT) : [];
  const launchpad = booksTab && filters.view === 'launchpad' && filters.series === ALL && !chosen;
  const clear = () => {
    setFilters({ ...DEFAULT_FILTERS });
    search?.onClear?.();
  };
  const cardProps = (b) => ({ book: b, match: hits ? hits[b.id] : null, query, recent: recent[b.id] ?? null, onChanged: onBooksChanged });
  const hasBooks = books !== null && books !== undefined && books.length > 0;
  const seriesTitle = stats.series.find((s) => s.slug === filters.series)?.title;
  const viewTitle = launchpad ? null : chosen ? chosen.name : filters.series === STANDALONE ? 'Standalone' : filters.series !== ALL ? (seriesTitle ?? filters.series) : 'All books';
  const heroCover = picks[0]?.book.cover_state === 'image' ? picks[0].book.cover_url : null;

  return (
    <main id="main" tabIndex={-1} className="page library-page launchpad">
      <LaunchpadNav
        stats={stats}
        view={filters.view}
        series={filters.series}
        showArchived={filters.showArchived}
        onPick={(patch) => set({ ...patch, collection: null })}
        onToggleArchived={() => set({ showArchived: !filters.showArchived })}
        onRestore={() => setDialog('restore')}
        pinned={pinned}
        collections={{
          collections,
          selected: chosen?.id ?? null,
          onPick: (id) => set({ view: 'all', series: ALL, collection: id }),
          onCreate: (name) => update((s) => createCollection(s, name)),
          onRename: (id, name) => update((s) => renameCollection(s, id, name)),
          onDelete: (id) => {
            update((s) => deleteCollection(s, id));
            if (filters.collection === id) set({ collection: null });
          },
        }}
      />

      <div className="lp-center">
        <Hero cover={heroCover} title={viewTitle} />

        <div className="chips lp-tabs" role="group" aria-label="Library view">
          {LIBRARY_TABS.map((t) => (
            <button key={t.key} type="button" className="chip" aria-pressed={tab === t.key} onClick={() => setTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>

        {tab === 'books' && seriesBook !== null && (
          <div className="chips lp-tabs" role="group" aria-label="Series view">
            <button type="button" className="chip" aria-pressed={seriesView === 'books'} onClick={() => setSeriesView('books')}>
              Books
            </button>
            <button type="button" className="chip" aria-pressed={seriesView === 'world'} onClick={() => setSeriesView('world')}>
              Series world &amp; notes
            </button>
          </div>
        )}

        {worldShown && <SeriesWorld key={seriesBook} bookId={seriesBook} embedded />}

        {tab === 'universes' && <UniversesTab series={library?.series ?? []} />}

        {tab === 'templates' && (
          <TemplatesTab
            onNewBook={(key) => {
              setNewTemplate(key);
              setDialog('new');
            }}
          />
        )}

        {launchpad && query === '' && <ResumeRow picks={picks.slice(0, RESUME_LIMIT)} workspace={workspace} />}

        {launchpad && query === '' && picks.length > 0 && <LibraryActivity picks={picks} />}

        {booksTab && error && (
          <div role="alert" className="library-error">
            <p className="error">{error}</p>
            {onRetry && (
              <button type="button" className="btn" onClick={onRetry}>
                Retry
              </button>
            )}
          </div>
        )}

        {booksTab && loading && !books && !error && (
          <div role="status" aria-label="Loading the library">
            <ul className="card-grid lp-grid">
              {[0, 1, 2, 3, 4, 5].map((i) => (
                <SkeletonCard key={i} />
              ))}
            </ul>
          </div>
        )}

        {booksTab && books && books.length === 0 && !error && (
          <section className="empty-state sf-card" aria-labelledby="empty-heading">
            <h2 id="empty-heading">No books here yet.</h2>
            {library?.root && (
              <p className="secondary">
                Library folder: <code>{library.root}</code>
              </p>
            )}
            {canSwitch ? (
              <p className="secondary">Use <strong>New book…</strong> from the New menu to start one, or <strong>Open folder…</strong> to open a folder that already has books.</p>
            ) : (
              <p className="secondary">Use <strong>New book…</strong> from the New menu to start one.</p>
            )}
          </section>
        )}

        {booksTab && (hasBooks || (books && books.length === 0 && !error)) && (
          <section className="sf-card lp-library" aria-labelledby="mylibrary-heading">
            <div className="sf-card-head lp-library-head">
              <h2 id="mylibrary-heading" className="sf-card-title">My Library</h2>
              {books && <span className="sf-count">{books.length}</span>}
              <span className="lp-spacer" />
              <div className="chips" role="group" aria-label="Layout">
                <button type="button" className="chip" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}>
                  Grid
                </button>
                <button type="button" className="chip" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}>
                  List
                </button>
              </div>
              <SyncNowButton onClosed={onRetry} />
              <NewMenu
                canSwitch={canSwitch}
                onChoose={(what) => {
                  setNewTemplate(null);
                  setDialog(what);
                }}
              />
            </div>

            {hasBooks && (
              <>
                <div className="lp-filters">
                  <label className="lp-field">
                    <span className="sf-card-meta">Status</span>
                    <select value={filters.status} onChange={(e) => set({ status: e.target.value })}>
                      {STATUS_FILTERS.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.key === 'all' ? 'All statuses' : s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="lp-field">
                    <span className="sf-card-meta">Series</span>
                    <select value={filters.series} onChange={(e) => set({ series: e.target.value, view: 'all' })}>
                      <option value={ALL}>All series</option>
                      <option value={STANDALONE}>Standalone</option>
                      {stats.series.map((s) => (
                        <option key={s.slug} value={s.slug}>
                          {s.title}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="lp-field">
                    <span className="sf-card-meta">Genre</span>
                    <select value={filters.genre} onChange={(e) => set({ genre: e.target.value })}>
                      <option value={ALL}>All genres</option>
                      {genres.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </label>
                  <input
                    type="search"
                    className="toolbar-filter lp-search"
                    aria-label={FILTER_LABEL}
                    placeholder={FILTER_LABEL}
                    value={filters.text}
                    onChange={(e) => set({ text: e.target.value })}
                  />
                  <label className="lp-field">
                    <span className="sf-card-meta">Sort</span>
                    <select value={filters.sort} onChange={(e) => set({ sort: e.target.value })}>
                      {SORTS.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>

                {query !== '' && <button type="button" className="btn" onClick={search?.onClear}>Clear content search “{query}” ×</button>}
                {query !== '' && search?.searching && (
                  <p role="status" className="muted">
                    Searching inside books…
                  </p>
                )}
                {query !== '' && search?.failed && (
                  <p role="status" className="error">
                    Searching inside books failed, so every book is shown.
                  </p>
                )}

                {shown.length === 0 ? (
                  <section className="empty-state" aria-labelledby="nomatch-heading">
                    <h2 id="nomatch-heading">No books match</h2>
                    <p>
                      <button type="button" className="btn" onClick={clear}>
                        Clear filters
                      </button>
                    </p>
                  </section>
                ) : (
                  <ul className={`card-grid lp-grid${layout === 'list' ? ' lp-list' : ''}`}>
                    {shown.map((b) => (
                      <CoverCard key={b.id} {...cardProps(b)} />
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        )}
      </div>

      {hasBooks && (
        <LibraryOverview
          stats={stats}
          picks={picks}
          workspace={workspace}
          onPickSeries={(slug) => {
            setSeriesView('books');
            set({ series: slug, view: 'all', collection: null });
          }}
          onOpenWorld={(slug) => {
            setTab('books');
            setSeriesView('world');
            set({ series: slug, view: 'all', collection: null });
          }}
        />
      )}

      {dialog === 'new' && <NewBookFlow initialTemplate={newTemplate} onClose={() => setDialog(null)} />}
      {dialog === 'new-series' && <NewSeriesFlow onClose={() => setDialog(null)} />}
      {dialog === 'open' && <OpenFolderFlow onClose={() => setDialog(null)} />}
      {dialog === 'restore' && <RestoreFlow onClose={() => setDialog(null)} />}
    </main>
  );
}
