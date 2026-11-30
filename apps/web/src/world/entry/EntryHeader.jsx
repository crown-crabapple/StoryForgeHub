import { useState } from 'react';
import { chooseImage } from '../../notes/upload.js';
import { Link } from '../../router.jsx';
import { EntryPortrait } from '../../platform/EntryPortrait.jsx';
import { LabelChips } from '../LabelChip.jsx';
import { StatusChip } from '../../codex/CodexCard.jsx';
import { explicitScenes, sceneHref } from '../../codex/model.js';
import { factsStrip, typeLine } from './entry-model.js';
import { LinkedText } from '../../codex/LinkedText.jsx';
import { ArcStepper, CanonChip } from './CanonChip.jsx';

/**
 * The portrait with "Change portrait…" and (when it has an image) "Remove portrait". `onPortrait(file | null)` makes the change and answers an error message, or null when it worked.
 * @param {{ bookId: string, entry: any, onPortrait: (file: File | null) => Promise<string | null> }} props
 */
function PortraitControl({ bookId, entry, onPortrait }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  async function run(/** @type {File | null} */ file) {
    setBusy(true);
    setError(null);
    const failure = await onPortrait(file);
    setBusy(false);
    if (failure) setError(failure);
  }
  return (
    <div className="entry-header-portrait">
      <EntryPortrait bookId={bookId} entry={entry} size={150} shape="rounded" />
      <div className="entry-portrait-actions">
        <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => chooseImage((file) => void run(file))}>
          {busy ? 'Working…' : 'Change portrait…'}
        </button>
        {(entry.image || entry.image_url) && (
          <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => run(null)}>
            Remove portrait
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="field-error entry-portrait-error">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The header card of an open entry (studio): a large portrait, "<Type> · <role>", the name as the page heading, chips for its labels and status, a strip of up to five of
 * its typed fields, and the actions. "Edit" is the fields editor; "⋯" holds the rest of the buttons the page gives (and "Open in manuscript").
 * @param {{ bookId: string, entry: any, types?: any[], labelDefs?: any[] | null, onEdit?: () => void, onEditText?: () => void, onChangeSlug?: () => void, onArchive?: () => void,
 *   onRestore?: () => void, onMoveToSeries?: () => void, onCopyIntoBook?: () => void, onPortrait?: (file: File | null) => Promise<string | null>,
 *   resolve?: (ref: string) => any, linkOf?: (ref: string) => any, stateChapters?: { id: string, chapter: number }[], currentChapterId?: string | null }} props
 * `stateChapters` / `currentChapterId`: the outline's chapters and the open chapter, for the arc stepper of the entry's states. `resolve` / `linkOf`: as LinkedText, so a fact holding a [[link]] shows the entry's name. `onPortrait`: given, the portrait can be changed or removed (a role that cannot write gets none).
 */
export function EntryHeader({ bookId, entry, types = [], labelDefs = null, onEdit, onEditText, onChangeSlug, onArchive, onRestore, onMoveToSeries, onCopyIntoBook, onPortrait, resolve, linkOf, stateChapters = [], currentChapterId = null }) {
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
      {onPortrait ? <PortraitControl bookId={bookId} entry={entry} onPortrait={onPortrait} /> : <EntryPortrait bookId={bookId} entry={entry} size={150} shape="rounded" />}
      <div className="entry-header-body">
        <p className="entry-header-type">{typeLine(entry, types)}</p>
        <h1 className="entry-header-name">{entry.name}</h1>
        <div className="entry-header-chips">
          {(entry.status || entry.archived) && <StatusChip entry={entry} />}
          <CanonChip level={entry.canon_level} />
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
        <ArcStepper states={entry.states} chapters={stateChapters} currentChapterId={currentChapterId} />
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
