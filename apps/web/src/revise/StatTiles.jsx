import { ModeIcon } from '../shell/icons.jsx';

/**
 * The header card of the page (icon, "Editorial studio", the title and subline) and the stat tiles under it. The tiles are real counts (see statTiles in model.js).
 * With a pass selected the page passes its own `title` and `trailing` (status chip and menu), and a tile with a `progress` draws a bar.
 * @param {{ tiles: { key: string, label: string, value: number | string, meta: string, progress?: number }[], loading?: boolean, title?: import('react').ReactNode, subline?: string, trailing?: import('react').ReactNode }} props
 */
export function QueueHeader({ tiles, loading = false, title = 'Review queue', subline = 'Continuity findings, suggested changes and tasks in one place.', trailing = null }) {
  return (
    <header className="sf-card rq-header">
      <div className="rq-header-title">
        <span className="rq-header-icon" aria-hidden="true">
          <ModeIcon name="check" width={22} height={22} />
        </span>
        <div>
          <p className="rq-eyebrow">Editorial studio</p>
          <h1>{title}</h1>
          <p className="muted rq-subline">{subline}</p>
        </div>
        {trailing && <div className="rq-header-trailing">{trailing}</div>}
      </div>
      <ul className="rq-tiles" aria-label="Review totals" aria-busy={loading ? 'true' : undefined}>
        {tiles.map((t) => (
          <li key={t.key} className="rq-tile" data-tile={t.key}>
            <span className="rq-tile-label">{t.label}</span>
            <span className="rq-tile-value">{loading ? '…' : t.value}</span>
            {t.progress !== undefined && !loading && (
              <span className="sf-progress" role="progressbar" aria-label={t.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={t.progress}>
                <span className="sf-progress-fill" style={{ display: 'block', width: `${t.progress}%` }} />
              </span>
            )}
            <span className="sf-card-meta">{loading ? '' : t.meta}</span>
          </li>
        ))}
      </ul>
    </header>
  );
}
