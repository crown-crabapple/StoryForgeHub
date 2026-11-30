// The Publishing studio's cards, explorer and inspector (the 'preflight' view of Publish mode). Presentational: every state is a prop, so each can be rendered without a browser.
// The one exception is PreviewCard, which asks for a preview snapshot when the author presses its button (the same request the Book interior page makes).
import { useEffect, useRef, useState } from 'react';
import { BookCover } from '../../platform/BookCover.jsx';
import { abilities } from '../../collab/model.js';
import { chooseImage, uploadAsset } from '../../notes/upload.js';
import { useSession } from '../../shared/session.jsx';
import { Link } from '../../router.jsx';
import { CoverDraftsButton } from '../../ai/CoverDrafts.jsx';
import { createSnapshot, interiorUrls } from '../../interior/requests.js';
import { LEVELS } from '../checks.js';
import { detailsUrls, saveDetails } from '../details.js';
import { ANCHORS, EXPORT_BUTTONS, checkSummary, timeText } from './model.js';

/** Scroll a card of this page into view and move focus to it. @param {string} id */
export function goTo(id) {
  const el = typeof document === 'undefined' ? null : document.getElementById(id);
  if (!el) return;
  el.scrollIntoView?.({ block: 'start' });
  el.focus?.({ preventScroll: true });
}

/** The explorer list. @param {{ links: ReturnType<typeof import('./model.js').explorerLinks> }} props */
export function StudioExplorerList({ links }) {
  return (
    <nav aria-label="Publish studio">
      <ul className="studio-nav-list">
        {links.map((l) => (
          <li key={l.key}>
            {l.kind === 'current' ? (
              <span className="studio-nav-item sf-active" aria-current="page">
                {l.label}
              </span>
            ) : l.kind === 'link' ? (
              <Link className="studio-nav-item" to={l.to}>
                {l.label}
              </Link>
            ) : (
              <button type="button" className="studio-nav-item" onClick={() => goTo(l.anchor)}>
                {l.label}
              </button>
            )}
            {l.done ? (
              <span className="studio-nav-done" role="img" aria-label="Checks passed">
                ✓
              </span>
            ) : null}
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** The page header: the title, the subline and the Export… button. @param {{ book: any, onExport: (format: string | null) => void }} props */
export function StudioHeader({ book, onExport }) {
  const title = String(book?.title ?? '').trim();
  return (
    <header className="studio-header">
      <div className="studio-head-text">
        <h1 className="studio-title">{title ? `Publishing studio — ${title}` : 'Publishing studio'}</h1>
        <p className="secondary">Prepare, validate and export your book.</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={() => onExport(null)}>
        Export…
      </button>
    </header>
  );
}

/** The edition bar: the book has one edition, the `edition` value of its details. @param {{ edition: string | null }} props */
export function EditionBar({ edition }) {
  const text = String(edition ?? '').trim();
  return (
    <p className="studio-edition">
      <span className="studio-edition-label">Edition:</span> <span className="sf-chip">{text === '' ? 'No edition set' : text}</span>
    </p>
  );
}

/** @param {{ title: string, id?: string, meta?: string | null, children?: import('react').ReactNode }} props */
export function Card({ title, id, meta = null, children }) {
  const heading = id ? `${id}-h` : undefined;
  return (
    <section className="sf-card studio-card" id={id} tabIndex={id ? -1 : undefined} aria-labelledby={heading}>
      <div className="sf-card-head">
        <h2 className="sf-card-title" id={heading}>
          {title}
        </h2>
        {meta ? <span className="sf-card-meta">{meta}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** The interior settings read-out. @param {{ rows: ReturnType<typeof import('./model.js').configurationRows>, interiorTo: string }} props */
export function ConfigurationCard({ rows, interiorTo }) {
  return (
    <Card title="Edition configuration" id="studio-config">
      {rows.length === 0 ? (
        <p role="status" className="secondary">
          Loading&hellip;
        </p>
      ) : (
        <dl className="studio-facts">
          {rows.map((r) => (
            <div key={r.key} className="studio-fact">
              <dt>{r.label}</dt>
              <dd>{r.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="studio-card-link">
        <Link to={interiorTo}>Change in Typography &amp; layout →</Link>
      </p>
    </Card>
  );
}

/** Front matter, chapters and back matter that are set. @param {{ content: ReturnType<typeof import('./model.js').includedContent> }} props */
export function IncludedContentCard({ content }) {
  const groups = [
    content.front.length > 0 && { key: 'front', label: 'Front matter', items: content.front },
    content.chapters !== null && { key: 'chapters', label: 'Chapters', items: [content.chapters === 1 ? '1 chapter' : `${content.chapters} chapters`] },
    content.back.length > 0 && { key: 'back', label: 'Back matter', items: content.back },
  ].filter(Boolean);
  return (
    <Card title="Included content" id="studio-content">
      {groups.length === 0 ? (
        <p className="secondary">Nothing to list yet.</p>
      ) : (
        <dl className="studio-facts">
          {groups.map((g) => (
            <div key={g.key} className="studio-fact">
              <dt>{g.label}</dt>
              <dd>{g.items.join(', ')}</dd>
            </div>
          ))}
        </dl>
      )}
    </Card>
  );
}

/**
 * The live preview: the interior preview in the same sandboxed frame the Book interior page uses, made when the author presses the button (a snapshot of the book as it is).
 * The settings, the report and the layout summary stay on the Book interior page.
 * @param {{ bookId: string, interiorTo: string, initialSnapshotId?: string | null, edition?: string | null }} props `edition` is the slug of the edition to lay out (none: the primary).
 */
export function PreviewCard({ bookId, interiorTo, initialSnapshotId = null, edition = null }) {
  const [snapshotId, setSnapshotId] = useState(/** @type {string | null} */ (initialSnapshotId));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  async function make() {
    setBusy(true);
    setError(null);
    const r = await createSnapshot(bookId, undefined, edition);
    if (!alive.current) return;
    setBusy(false);
    if (r.ok) setSnapshotId(r.snapshotId);
    else setError(r.message);
  }
  return (
    <Card title="Live preview" id="studio-preview">
      <div className="studio-preview-bar">
        <button type="button" className="btn" disabled={busy} onClick={make}>
          {busy ? 'Preparing…' : snapshotId ? 'Refresh preview' : 'Show preview'}
        </button>
        <Link to={interiorTo}>Open full preview</Link>
      </div>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {snapshotId ? (
        <iframe key={snapshotId} className="interior-frame studio-preview-frame" title="Book interior preview" src={interiorUrls(bookId).preview(snapshotId)} sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer" />
      ) : (
        <div className="interior-frame interior-frame-empty studio-preview-frame" />
      )}
    </Card>
  );
}

/** The sha256 of the book's book.md as it is now, or null when it cannot be read. @param {string} bookId */
async function readBookSha(bookId) {
  try {
    const res = await fetch(detailsUrls(bookId).raw, { headers: { accept: 'application/json' } });
    const json = res.ok ? await res.json() : null;
    return typeof json?.sha256 === 'string' ? json.sha256 : null;
  } catch {
    return null;
  }
}

/**
 * The cover card: the cover, "Upload cover…" (an image goes to the book's assets, then book.md names it) and "Remove cover". The card shows the new cover itself; `onChanged` tells the page that book.md changed.
 * @param {{ book: any, onChanged?: () => void }} props
 */
export function CoverCard({ book, onChanged = undefined }) {
  const readOnly = abilities(useSession()).readOnly;
  const [override, setOverride] = useState(/** @type {{ cover_state: string, cover_url: string | null } | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [note, setNote] = useState(/** @type {string | null} */ (null));
  if (!book) return null;
  const shown = override ? { ...book, ...override } : book;
  const image = shown.cover_state === 'image';
  const hasCover = shown.cover_state !== 'none' && shown.cover_state !== undefined;

  /** Point book.md at `path` (null: no cover) and show the result. */
  async function setCover(path) {
    const sha = await readBookSha(book.id);
    if (sha === null) return 'The book could not be read, so the cover was not changed.';
    const r = await saveDetails(book.id, { cover: path }, sha);
    if (!r.ok) return r.message;
    setOverride(path === null ? { cover_state: 'none', cover_url: null } : { cover_state: 'image', cover_url: `/api/books/${encodeURIComponent(book.id)}/cover?v=${Date.now()}` });
    onChanged?.();
    return null;
  }

  async function onPick(/** @type {File} */ file) {
    setBusy(true);
    setError(null);
    setNote(null);
    const up = await uploadAsset(book.id, file, 'cover');
    const failure = up.ok ? await setCover(up.path) : up.message;
    setBusy(false);
    if (failure) setError(failure);
    else setNote('The cover was changed.');
  }

  async function remove() {
    setBusy(true);
    setError(null);
    setNote(null);
    const failure = await setCover(null);
    setBusy(false);
    if (failure) setError(failure);
    else setNote('The cover was removed.');
  }

  return (
    <Card title="Cover" id={ANCHORS.cover}>
      <div className="studio-cover">
        <div aria-hidden={image ? undefined : 'true'}>
          <BookCover book={shown} width={110} height={150} />
        </div>
        <div className="studio-cover-text">
          <p>{image ? 'A cover image is set.' : 'No cover image yet. A cover is drawn from the title.'}</p>
          {!readOnly && (
            <p className="studio-cover-actions">
              <button type="button" className="btn" disabled={busy} onClick={() => chooseImage(onPick)}>
                {busy ? 'Working…' : 'Upload cover…'}
              </button>{' '}
              {hasCover && (
                <button type="button" className="btn btn-quiet" disabled={busy} onClick={remove}>
                  Remove cover
                </button>
              )}
            </p>
          )}
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          {note && (
            <p role="status" className="secondary">
              {note}
            </p>
          )}
          <CoverDraftsButton book={book} />
        </div>
      </div>
    </Card>
  );
}

/** One check row: the icon and the word, then the sentence. @param {{ item: import('../checks.js').CheckItem }} props */
export function CheckRow({ item }) {
  const level = LEVELS[item.level];
  return (
    <li className={`preflight-item preflight-${item.level}`} data-level={item.level}>
      <span className="preflight-badge">
        <span aria-hidden="true" className="preflight-icon">
          {level.icon}
        </span>
        <span className="preflight-word">{level.word}</span>
      </span>
      <span className="preflight-text">{item.text}</span>
      {item.detail ? <span className="secondary preflight-detail">{item.detail}</span> : null}
    </li>
  );
}

/**
 * The "Preflight & export" card: the run button, the result summary, the check rows, the EPUB validation (`children`) and one export button per format.
 * @param {{
 *   items: import('../checks.js').CheckItem[], running: boolean, checked: boolean, onRerun: () => void, onExport: (format: string | null) => void, children?: import('react').ReactNode
 * }} props
 */
export function PreflightExportCard({ items, running, checked, onRerun, onExport, children }) {
  const s = checkSummary(items, { checked, running });
  return (
    <Card title="Preflight & export" id={ANCHORS.preflight}>
      <div className="studio-run">
        <button type="button" className="btn btn-primary" disabled={running} onClick={onRerun}>
          {running ? 'Checking…' : checked ? 'Run the export checks again' : 'Run the export checks'}
        </button>
        <p role="status" className="preflight-summary" data-blocking={s.errors} data-state={s.state}>
          {s.text}
        </p>
      </div>
      {!checked && <p className="secondary preflight-note">The export checks build each export format on the server, so they run only when you ask.</p>}
      {checked && items.length > 0 && (
        <ul className="preflight-list">
          {items.map((i) => (
            <CheckRow key={i.id} item={i} />
          ))}
        </ul>
      )}
      {children}
      <div className="studio-exports" role="group" aria-label="Export">
        {EXPORT_BUTTONS.map((f) => (
          <button key={f.key} type="button" className="btn" onClick={() => onExport(f.key)}>
            Export {f.label}…
          </button>
        ))}
      </div>
    </Card>
  );
}

/** A ✓ / ○ / ✕ mark with its word for a reader who does not see the shape. @param {{ ok: boolean | null }} props */
function Mark({ ok }) {
  return (
    <span className={`studio-mark studio-mark-${ok === true ? 'ok' : ok === false ? 'no' : 'todo'}`}>
      <span aria-hidden="true">{ok === true ? '✓' : ok === false ? '✕' : '○'}</span>
      <span className="sr-only">{ok === true ? 'Done' : ok === false ? 'Needs attention' : 'Not yet'}</span>
    </span>
  );
}

/**
 * The Publication inspector body. A section is left out when it has no data.
 * @param {{
 *   book: any, edition: string | null, isbn: string | null, checked: boolean, running: boolean, lastRunAt: number | string | null,
 *   notes: import('../checks.js').CheckItem[], completeness: ReturnType<typeof import('./model.js').metadataCompleteness>, readiness: ReturnType<typeof import('./model.js').readinessList>
 * }} props
 */
export function PublicationInspector({ book, edition, isbn, checked, running, lastRunAt, notes, completeness, readiness }) {
  const at = timeText(lastRunAt);
  const words = book && Number.isFinite(Number(book.word_count)) ? Number(book.word_count) : null;
  return (
    <div className="studio-inspector">
      {book && (
        <div className="studio-mini">
          <div aria-hidden="true">
            <BookCover book={book} width={48} height={66} />
          </div>
          <div className="studio-mini-text">
            <p className="studio-mini-title">{book.title}</p>
            <p className="secondary">{String(edition ?? '').trim() || 'No edition set'}</p>
            {String(isbn ?? '').trim() !== '' && <p className="secondary">ISBN {isbn}</p>}
            {words !== null && <p className="secondary">{words.toLocaleString('en-US')} words</p>}
          </div>
        </div>
      )}
      <section aria-labelledby="pub-status-h" className="studio-insp-section">
        <h3 id="pub-status-h">Status</h3>
        <p>{checked ? (running ? 'Checks running…' : 'Checks run this session') : 'Checks not run this session'}</p>
        {checked && !running && at !== '' && <p className="secondary">Last result at {at}</p>}
      </section>
      {notes.length > 0 && (
        <section aria-labelledby="pub-notes-h" className="studio-insp-section">
          <h3 id="pub-notes-h">Validation notes</h3>
          <ul className="studio-insp-list">
            {notes.map((n) => (
              <li key={n.id}>
                <span className="studio-insp-word">{LEVELS[n.level].word}:</span> {n.text}
              </li>
            ))}
          </ul>
        </section>
      )}
      {completeness && (
        <section aria-labelledby="pub-meta-h" className="studio-insp-section">
          <h3 id="pub-meta-h">Metadata completeness</h3>
          <p>{completeness.percent}%</p>
          <div className="sf-progress" role="progressbar" aria-label="Metadata completeness" aria-valuemin={0} aria-valuemax={100} aria-valuenow={completeness.percent}>
            <div className="sf-progress-fill" style={{ width: `${completeness.percent}%` }} />
          </div>
          <ul className="studio-insp-list">
            {completeness.rows.map((r) => (
              <li key={r.key}>
                <Mark ok={r.filled ? true : null} /> {r.label}
              </li>
            ))}
          </ul>
        </section>
      )}
      {readiness.length > 0 && (
        <section aria-labelledby="pub-ready-h" className="studio-insp-section">
          <h3 id="pub-ready-h">Export readiness</h3>
          <ul className="studio-insp-list">
            {readiness.map((r) => (
              <li key={r.id}>
                <Mark ok={r.ok} /> {r.label}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
