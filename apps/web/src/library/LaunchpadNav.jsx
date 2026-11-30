import { CollectionsNav, PinnedNav } from './CollectionsNav.jsx';
import { ALL, STANDALONE } from './filter.js';

/**
 * The left column: which slice of the library the page shows. Presentational.
 * @param {{
 *   stats: ReturnType<typeof import('./overview.js').libraryStats>, view: 'launchpad' | 'all', series: string, showArchived: boolean, onPick: (patch: { view: 'launchpad' | 'all', series: string }) => void, onToggleArchived: () => void, onRestore: () => void,
 *   pinned?: Parameters<typeof PinnedNav>[0]['pinned'], collections?: Parameters<typeof CollectionsNav>[0] | null
 * }} props
 *   `pinned`: the author's pinned books; `collections`: the props of CollectionsNav (left out: no Collections section).
 */
export function LaunchpadNav({ stats, view, series, showArchived, onPick, onToggleArchived, onRestore, pinned = [], collections = null }) {
  const item = (key, label, count, active, onClick) => (
    <li key={key}>
      <button type="button" className={`lp-nav-item${active ? ' sf-active' : ''}`} aria-current={active ? 'true' : undefined} onClick={onClick}>
        <span className="lp-nav-label">{label}</span>
        {count !== null && <span className="sf-count">{count}</span>}
      </button>
    </li>
  );
  const none = series === ALL;
  return (
    <nav aria-label="Library views" className="lp-nav sf-card">
      <p className="lp-nav-title">Library</p>
      <p className="lp-nav-sub sf-card-meta">Your books and series</p>
      <ul className="lp-nav-list">
        {item('launchpad', 'Launchpad', null, view === 'launchpad' && none, () => onPick({ view: 'launchpad', series: ALL }))}
        {item('all', 'All books', stats.books, view === 'all' && none, () => onPick({ view: 'all', series: ALL }))}
      </ul>
      <PinnedNav pinned={pinned} />
      {collections && <CollectionsNav {...collections} />}
      <p className="lp-nav-group">Series</p>
      <ul className="lp-nav-list">
        {item('standalone', 'Standalone', stats.standalone, series === STANDALONE, () => onPick({ view: 'all', series: STANDALONE }))}
        <li>
          <span className="lp-nav-item lp-nav-static">
            <span className="lp-nav-label">Series</span>
            <span className="sf-count">{stats.series.length}</span>
          </span>
        </li>
        {stats.series.map((s) => (
          <li key={s.slug} className="lp-nav-nested">
            <button type="button" className={`lp-nav-item${series === s.slug ? ' sf-active' : ''}`} aria-current={series === s.slug ? 'true' : undefined} onClick={() => onPick({ view: 'all', series: s.slug })}>
              <span className="lp-nav-label">{s.title}</span>
              <span className="sf-count">{s.count}</span>
            </button>
          </li>
        ))}
      </ul>
      <ul className="lp-nav-list lp-nav-end">
        <li>
          <button type="button" className={`lp-nav-item${showArchived ? ' sf-active' : ''}`} aria-pressed={showArchived} onClick={onToggleArchived}>
            <span className="lp-nav-label">Archived</span>
            <span className="sf-count">{stats.archived}</span>
          </button>
        </li>
      </ul>
      <button type="button" className="btn btn-quiet lp-restore" onClick={onRestore}>
        Restore from backup…
      </button>
    </nav>
  );
}
