import { landingHref } from '../platform/landing.js';
import { Link } from '../router.jsx';
import { ago } from './recent.js';

const fmt = (n) => Number(n).toLocaleString('en-US');

/**
 * The right column: Overview tiles, the Series list and Recently opened. A card with nothing to show is left out.
 * @param {{ stats: ReturnType<typeof import('./overview.js').libraryStats>, picks: { book: any, r: { opened?: string, edited?: string } }[], workspace: any, onPickSeries: (slug: string) => void, onOpenWorld?: ((slug: string) => void) | null }} props
 *   `onOpenWorld`: a series' World button (its notes and shared entries, shown in the Library).
 */
export function LibraryOverview({ stats, picks, workspace, onPickSeries, onOpenWorld = null }) {
  const tiles = [
    ['Books', fmt(stats.books)],
    ['Series', fmt(stats.series.length)],
    ['Words', fmt(stats.words)],
  ];
  return (
    <aside aria-label="Library overview" className="lp-side">
      {stats.books > 0 && (
        <section className="sf-card" aria-labelledby="overview-heading">
          <div className="sf-card-head">
            <h2 id="overview-heading" className="sf-card-title">Overview</h2>
          </div>
          <dl className="lp-tiles">
            {tiles.map(([label, value]) => (
              <div key={label} className="lp-tile">
                <dt className="sf-card-meta">{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
      {stats.series.length > 0 && (
        <section className="sf-card" aria-labelledby="series-heading">
          <div className="sf-card-head">
            <h2 id="series-heading" className="sf-card-title">Series</h2>
          </div>
          <ul className="lp-plain">
            {stats.series.map((s) => (
              <li key={s.slug} className="lp-series-row">
                <button type="button" className="lp-row" onClick={() => onPickSeries(s.slug)}>
                  <span>{s.title}</span>
                  <span className="sf-card-meta">{s.count} {s.count === 1 ? 'book' : 'books'}</span>
                </button>
                {onOpenWorld && (
                  <button type="button" className="btn btn-small lp-world-btn" aria-label={`Open the world and notes of ${s.title}`} onClick={() => onOpenWorld(s.slug)}>
                    World
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {picks.length > 0 && (
        <section className="sf-card" aria-labelledby="recently-heading">
          <div className="sf-card-head">
            <h2 id="recently-heading" className="sf-card-title">Recently opened</h2>
          </div>
          <ul className="lp-plain">
            {picks.map(({ book, r }) => (
              <li key={book.id}>
                <Link to={landingHref(workspace, book.id)} className="lp-row">
                  <span>{book.title ?? book.slug ?? book.id}</span>
                  <span className="sf-card-meta">{r.edited ? `Edited ${ago(r.edited)}` : `Opened ${ago(r.opened)}`}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
