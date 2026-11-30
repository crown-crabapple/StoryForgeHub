// v3 Phase 6: the "Used across the series" section of the entry inspector: for a shared entry, one row per book of the series.
import { useId } from 'react';
import { useApi } from '../api.js';
import { sceneHref } from '../codex/model.js';
import { Link } from '../router.jsx';
import { tabHref } from '../routes.js';
import { hiddenText, impactOf, usageGroups, usageHeading, usageUrl } from './model.js';

/**
 * Presentational. `usage` is GET /entries/:e/series-usage (null while loading).
 * @param {{ usage: any | null, error?: string | null }} props
 */
export function SeriesUsageView({ usage, error = null }) {
  const id = useId();
  const groups = usageGroups(usage);
  const rowCount = groups.reduce((n, g) => n + g.rows.length, 0);
  const hidden = hiddenText(usage?.hidden);
  const impact = impactOf(usage);
  return (
    <section className="codex-detail-section ss-usage" aria-labelledby={`${id}-h`}>
      <h3 id={`${id}-h`}>{usageHeading(usage)}</h3>
      {error && (
        <p className="muted" role="status">
          Could not load where this entry is used: {error}
        </p>
      )}
      {!error && usage === null && <p className="muted">Loading&hellip;</p>}
      {usage && rowCount === 0 && <p className="muted">No books to show.</p>}
      {groups.map((g) => (
        <div key={g.key} className="ss-usage-group" data-series={g.title ? g.key : undefined}>
          {g.title && <h4 className="ss-usage-series">{g.title}</h4>}
          <ul className="ss-usage-list">
            {g.rows.map((r) => (
              <li key={r.id}>
                <Link to={tabHref(r.id, 'overview')}>{r.number !== null ? `${r.number}. ${r.title}` : r.title}</Link>
                <span className="muted">{`: ${r.summary}`}</span>
                {!r.shadowed && r.scenes.length > 0 && (
                  <ul className="ss-usage-scenes" aria-label={`Scenes in ${r.title}`}>
                    {r.scenes.map((s) => (
                      <li key={s.id}>
                        <Link to={sceneHref(r.id, s.id)}>{s.title}</Link>
                      </li>
                    ))}
                    {r.moreScenes > 0 && <li className="muted">{`and ${r.moreScenes} more`}</li>}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {impact.text && <p className="muted">{`A change to this entry reaches ${impact.count === 1 ? '1 book' : `${impact.count} books`}. Books that use their own version are not affected.`}</p>}
      {hidden && <p className="muted">{hidden}.</p>}
    </section>
  );
}

/**
 * The section for a shared entry; nothing for the book's own entry. `usage` (tests only) replaces the read.
 * @param {{ bookId: string, entry: any | null, usage?: any }} props
 */
export function SeriesUsage({ bookId, entry, usage: injected }) {
  const show = Boolean(entry?.shared);
  const live = useApi(show && injected === undefined ? usageUrl(bookId, entry.id) : null);
  if (!show) return null;
  const usage = injected !== undefined ? injected : live.data;
  if (usage && usage.shared === false) return null;
  return <SeriesUsageView usage={usage ?? null} error={injected === undefined ? live.error : null} />;
}
