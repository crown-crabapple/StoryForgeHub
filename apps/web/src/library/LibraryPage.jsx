import { useState } from 'react';
import { landingHref } from '../platform/landing.js';
import { useWorkspace } from '../platform/WorkspaceContext.jsx';
import { Link } from '../router.jsx';
import { useStatus } from '../status.jsx';
import { Cover, CoverCard, SkeletonCard, WordProgress } from './CoverCard.jsx';
import { ago, continueBook, readRecent } from './recent.js';
import { SORTS, STATUS_FILTERS, filterBooks, groupBooks } from './filter.js';
import { NewBookFlow, NewSeriesFlow, OpenFolderFlow, RestoreFlow } from './StartFlows.jsx';

const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const FILTER_LABEL = 'Filter by title, series or pen name';
const DEFAULT_FILTERS = { text: '', status: 'all', showArchived: false, sort: 'series' };

const fmtWords = (n) => `${Number(n).toLocaleString('en-US')} ${n === 1 ? 'word' : 'words'}`;

function Section({ id, title, status, count, words = null, children }) {
  return (
    <section className="library-section" aria-labelledby={id}>
      <div className="section-head">
        <h2 id={id}>{title}</h2>
        {status && <span className="badge">{status}</span>}
        <span className="secondary">
          {plural(count, 'book')}
          {words !== null ? ` · ${fmtWords(words)}` : ''}
        </span>
      </div>
      <ul className="card-grid">{children}</ul>
    </section>
  );
}

/** The book you were last working on here, with one clear way back in. */
function ContinueCard({ pick }) {
  const { book, r } = pick;
  const title = book.title ?? book.slug ?? book.id;
  const when = r.edited ? `Edited ${ago(r.edited)}` : `Opened ${ago(r.opened)}`;
  const { workspace } = useWorkspace();
  return (
    <section className="continue-card" aria-labelledby="continue-heading">
      <div className="continue-cover">
        <Cover book={book} />
      </div>
      <div className="continue-body">
        <h2 id="continue-heading" className="continue-eyebrow">
          Continue writing
        </h2>
        <p className="continue-title">{title}</p>
        <p className="continue-meta secondary">
          {book.status && <span className="stage">{book.status}</span>}
          <span>{when} on this device</span>
        </p>
        <WordProgress words={book.word_count ?? 0} target={book.word_target} />
        <p>
          <Link to={landingHref(workspace, book.id)} className="btn continue-open">
            Open {title}
          </Link>
        </p>
      </div>
    </section>
  );
}

/**
 * The library page. Presentational: everything arrives by props, so tests can render it with fixtures.
 * @param {{
 *   books: any[] | null,
 *   library?: { root?: string, series?: { slug: string, title: string | null, status: string | null }[] } | null,
 *   error?: string | null,
 *   loading?: boolean,
 *   onRetry?: () => void,
 *   search?: { query: string, hits: Record<string, any> | null, searching?: boolean, failed?: boolean, onClear?: () => void } | null,
 *   initial?: Partial<typeof DEFAULT_FILTERS>,
 * }} props
 *   `search`: the top-bar query and its per-book content matches (see mergeSearchHits); null when no search is active.
 *   `initial`: starting filter state (for tests; the page owns the state).
 */
export function LibraryPage({ books, library = null, error = null, loading = false, onRetry, search = null, initial }) {
  const [filters, setFilters] = useState({ ...DEFAULT_FILTERS, ...initial });
  /** Which Start dialog is open: null, 'new' or 'open'. */
  const [dialog, setDialog] = useState(null);
  const [recent] = useState(readRecent); // when each book was last opened or edited in this browser
  const canSwitch = !useStatus().status?.database; // serve --database serves one library: no "Open folder…"
  const set = (patch) => setFilters((f) => ({ ...f, ...patch }));
  const query = search?.query ?? '';
  const hits = query !== '' ? (search?.hits ?? null) : null;
  const shown = books ? filterBooks(books, { query: filters.text, status: filters.status, showArchived: filters.showArchived, sort: filters.sort, hits, recent }) : [];
  // "Recently edited" is one list in that order; the other sorts group by series
  const { sections, standalone } = filters.sort === 'recent' ? { sections: [], standalone: shown } : groupBooks(shown, library?.series ?? [], filters.sort);
  const pick = books && query === '' ? continueBook(books, recent) : null;
  const sumWords = (list) => list.reduce((n, b) => n + (b.word_count ?? 0), 0);
  const clear = () => {
    setFilters({ ...DEFAULT_FILTERS });
    search?.onClear?.();
  };
  const cardProps = (b) => ({ book: b, match: hits ? hits[b.id] : null, query, recent: recent[b.id] ?? null });
  const hasBooks = books !== null && books !== undefined && books.length > 0;

  return (
    <main id="main" tabIndex={-1} className="page library-page">
      <header className="page-head library-head">
        <h1>Library</h1>
        {books && <span className="secondary">{plural(books.length, 'book')}</span>}
        <button type="button" className="btn btn-quiet page-head-action" onClick={() => setDialog('restore')}>
          Restore from backup…
        </button>
      </header>
      <section aria-labelledby="start-heading" className="start-section">
        <h2 id="start-heading" className="start-heading">Start something new</h2>
        <div className="start-actions">
          <button type="button" className="btn btn-primary" onClick={() => setDialog('new')}>
            New book…
          </button>
          <button type="button" className="btn" onClick={() => setDialog('new-series')}>
            New series…
          </button>
          {canSwitch && (
            <button type="button" className="btn" onClick={() => setDialog('open')}>
              Open folder…
            </button>
          )}
        </div>
      </section>

      {pick && <ContinueCard pick={pick} />}

      {error && (
        <div role="alert" className="library-error">
          <p className="error">{error}</p>
          {onRetry && (
            <button type="button" className="btn" onClick={onRetry}>
              Retry
            </button>
          )}
        </div>
      )}

      {loading && !books && !error && (
        <div role="status" aria-label="Loading the library">
          <ul className="card-grid">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <SkeletonCard key={i} />
            ))}
          </ul>
        </div>
      )}

      {books && books.length === 0 && !error && (
        <section className="empty-state" aria-labelledby="empty-heading">
          <h2 id="empty-heading">No books here yet.</h2>
          {library?.root && (
            <p className="secondary">
              Library folder: <code>{library.root}</code>
            </p>
          )}
          {canSwitch ? (
            <p className="secondary">Use <strong>New book…</strong> above to start one, or <strong>Open folder…</strong> to open a folder that already has books.</p>
          ) : (
            <p className="secondary">Use <strong>New book…</strong> above to start one.</p>
          )}
        </section>
      )}

      {hasBooks && (
        <>
          <div className="toolbar">
            <input
              type="search"
              className="toolbar-filter"
              aria-label={FILTER_LABEL}
              placeholder={FILTER_LABEL}
              value={filters.text}
              onChange={(e) => set({ text: e.target.value })}
            />
            <div className="chips" role="group" aria-label="Filter by status">
              {STATUS_FILTERS.map((s) => (
                <button key={s.key} type="button" className="chip" aria-pressed={filters.status === s.key} onClick={() => set({ status: s.key })}>
                  {s.label}
                </button>
              ))}
            </div>
            <label className="toolbar-check">
              <input type="checkbox" checked={filters.showArchived} onChange={(e) => set({ showArchived: e.target.checked })} /> Show archived
            </label>
            <label className="toolbar-sort">
              <span className="secondary">Sort</span>
              <select value={filters.sort} onChange={(e) => set({ sort: e.target.value })}>
                {SORTS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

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
            <>
              {sections.map((s) => (
                <Section key={s.slug} id={`series-${s.slug}`} title={s.title} status={s.status} count={s.books.length} words={sumWords(s.books)}>
                  {s.books.map((b) => (
                    <CoverCard key={b.id} {...cardProps(b)} />
                  ))}
                </Section>
              ))}
              {standalone.length > 0 && (
                <Section id="standalone-heading" title={filters.sort === 'recent' ? 'Most recent first' : 'Standalone'} count={standalone.length}>
                  {standalone.map((b) => (
                    <CoverCard key={b.id} {...cardProps(b)} />
                  ))}
                </Section>
              )}
            </>
          )}
        </>
      )}

      {dialog === 'new' && <NewBookFlow onClose={() => setDialog(null)} />}
      {dialog === 'new-series' && <NewSeriesFlow onClose={() => setDialog(null)} />}
      {dialog === 'open' &&<OpenFolderFlow onClose={() => setDialog(null)} />}
      {dialog === 'restore' && <RestoreFlow onClose={() => setDialog(null)} />}
    </main>
  );
}
