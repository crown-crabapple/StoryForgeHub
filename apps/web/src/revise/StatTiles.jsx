import { ModeIcon } from '../shell/icons.jsx';

/**
 * The header card of the page (icon, "Editorial studio", the title and subline) and the stat tiles under it. The tiles are real counts (see statTiles in model.js).
 * @param {{ tiles: { key: string, label: string, value: number, meta: string }[], loading?: boolean }} props
 */
export function QueueHeader({ tiles, loading = false }) {
  return (
    <header className="sf-card rq-header">
      <div className="rq-header-title">
        <span className="rq-header-icon" aria-hidden="true">
          <ModeIcon name="check" width={22} height={22} />
        </span>
        <div>
          <p className="rq-eyebrow">Editorial studio</p>
          <h1>Review queue</h1>
          <p className="muted rq-subline">Continuity findings, suggested changes and tasks in one place.</p>
        </div>
      </div>
      <ul className="rq-tiles" aria-label="Review totals" aria-busy={loading ? 'true' : undefined}>
        {tiles.map((t) => (
          <li key={t.key} className="rq-tile" data-tile={t.key}>
            <span className="rq-tile-label">{t.label}</span>
            <span className="rq-tile-value">{loading ? '…' : t.value}</span>
            <span className="sf-card-meta">{loading ? '' : t.meta}</span>
          </li>
        ))}
      </ul>
    </header>
  );
}
