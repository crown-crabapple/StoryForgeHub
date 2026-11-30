import { Link } from '../../router.jsx';
import { EntryPortrait } from '../../platform/EntryPortrait.jsx';
import { LabelChips } from '../LabelChip.jsx';
import { StatusChip } from '../../codex/CodexCard.jsx';
import { explicitScenes, sceneHref } from '../../codex/model.js';
import { factsStrip, typeLine } from './entry-model.js';
import { LinkedText } from '../../codex/LinkedText.jsx';

/**
 * The header card of an open entry (studio): a large portrait, "<Type> · <role>", the name as the page heading, chips for its labels and status, a strip of up to five of
 * its typed fields, and the actions. "Edit" is the fields editor; "⋯" holds the rest of the buttons the page gives (and "Open in manuscript").
 * @param {{ bookId: string, entry: any, types?: any[], labelDefs?: any[] | null, onEdit?: () => void, onEditText?: () => void, onChangeSlug?: () => void, onArchive?: () => void,
 *   onRestore?: () => void, onMoveToSeries?: () => void, onCopyIntoBook?: () => void,
 *   resolve?: (ref: string) => any, linkOf?: (ref: string) => any }} props
 * `resolve` / `linkOf`: as LinkedText, so a fact holding a [[link]] shows the entry's name.
 */
export function EntryHeader({ bookId, entry, types = [], labelDefs = null, onEdit, onEditText, onChangeSlug, onArchive, onRestore, onMoveToSeries, onCopyIntoBook, resolve, linkOf }) {
  const facts = factsStrip(entry);
  const first = entry.archived ? null : explicitScenes(entry)[0];
  const menu = [
    onEditText && ['Edit text…', onEditText],
    onChangeSlug && ['Change slug…', onChangeSlug],
    onMoveToSeries && ['Move to series…', onMoveToSeries],
    onCopyIntoBook && ['Copy into this book…', onCopyIntoBook],
    onArchive && ['Archive…', onArchive],
    onRestore && ['Restore…', onRestore],
  ].filter(Boolean);
  return (
    <header className="sf-card entry-header">
      <EntryPortrait bookId={bookId} entry={entry} size={150} shape="rounded" />
      <div className="entry-header-body">
        <p className="entry-header-type">{typeLine(entry, types)}</p>
        <h1 className="entry-header-name">{entry.name}</h1>
        <div className="entry-header-chips">
          {(entry.status || entry.archived) && <StatusChip entry={entry} />}
          <LabelChips labels={entry.labels} defs={labelDefs} />
        </div>
        {facts.length > 0 && (
          <dl className="entry-facts">
            {facts.map((f) => (
              <div key={f.label} className="entry-fact">
                <dt>{f.label}</dt>
                <dd>
                  <LinkedText text={f.value} bookId={bookId} resolve={resolve} linkOf={linkOf} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="entry-header-actions">
        {onEdit && (
          <button type="button" className="btn btn-primary" onClick={onEdit}>
            Edit
          </button>
        )}
        {(menu.length > 0 || first) && (
          <details className="entry-menu">
            <summary className="btn" aria-label="More actions">
              ⋯
            </summary>
            <div className="entry-menu-list">
              {first && (
                <Link className="btn" to={sceneHref(bookId, first.scene_id)}>
                  Open in manuscript
                </Link>
              )}
              {menu.map(([label, fn]) => (
                <button type="button" className="btn" key={label} onClick={fn}>
                  {label}
                </button>
              ))}
            </div>
          </details>
        )}
      </div>
    </header>
  );
}
