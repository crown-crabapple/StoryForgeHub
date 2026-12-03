import { useState } from 'react';
import { BookCover } from '../platform/BookCover.jsx';
import { landingHref } from '../platform/landing.js';
import { useWorkspace } from '../platform/WorkspaceContext.jsx';
import { addToCollection, collectionsOf, isPinned, removeFromCollection, togglePin } from '../platform/workspace-state.js';
import { Link } from '../router.jsx';
import { highlight } from '../SearchBox.jsx';
import { bookLabel } from './filter.js';
import { kindLine } from './ResumeRow.jsx';
import { ago } from './recent.js';
import { archiveQuestion, toggleArchived } from './archive-model.js';

const fmt = (n) => Number(n).toLocaleString('en-US');
const plural = (n, one, many = `${one}s`) => `${fmt(n)} ${n === 1 ? one : many}`;

/** What the badge says and what to fix, for a cover that is set but cannot be shown. */
const COVER_PROBLEMS = {
  missing: {
    label: 'Cover not found',
    hint: 'The image named by cover: in book.md is not in the book. Add the file or fix the path in book.md.',
  },
  unsupported: {
    label: 'Cover type not supported',
    hint: 'Covers must be .png, .jpg, .jpeg, .webp or .gif files under 10 MB (SVG is never shown). Change cover: in book.md.',
  },
  outside: {
    label: 'Cover must be in assets/',
    hint: "cover: in book.md must name a file inside the book's assets/ folder. Change the path in book.md.",
  },
};

/** The 2:3 cover; the one implementation is platform/BookCover.jsx. */
export function Cover({ book }) {
  return <BookCover book={book} />;
}

export function WordProgress({ words, target }) {
  if (!(target > 0)) return <span className="card-words">{plural(words, 'word')}</span>;
  const label = `${fmt(words)} of ${fmt(target)} words`;
  const now = Math.min(words, target);
  const percent = Math.round((now / target) * 100);
  return (
    <span className="card-progress" data-done={percent >= 100 ? 'true' : 'false'}>
      <span className="progress" role="progressbar" aria-label="Words written toward the target" aria-valuemin={0} aria-valuemax={target} aria-valuenow={now} aria-valuetext={label}>
        <span className="progress-fill" style={{ width: `${percent}%` }} />
      </span>
      <span className="card-words">
        {label}
        <span className="card-percent"> · {percent}%</span>
      </span>
    </span>
  );
}

/**
 * The pin button and the "Add to collection…" menu of a book card. They sit next to the card's link, never inside it. Pins and collections are the author's own (the workspace document).
 * It also holds "Archive book" / "Restore book": one save of the book's status, `onChanged` is called after it worked so the library lists the new state.
 * @param {{ book: any, title: string, onChanged?: () => void }} props
 */
function CardActions({ book, title, onChanged = undefined }) {
  const { workspace, update } = useWorkspace();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(/** @type {string | null} */ (null));
  async function archive() {
    if (!book.archived && !window.confirm(archiveQuestion(title))) return;
    setOpen(false);
    setBusy(true);
    setProblem(null);
    const r = await toggleArchived(book);
    setBusy(false);
    if (r.ok) onChanged?.();
    else setProblem(r.message);
  }
  const pinned = isPinned(workspace, book.id);
  const collections = collectionsOf(workspace);
  return (
    <div
      className="card-actions"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          e.currentTarget.querySelector('.card-more')?.focus();
        }
      }}
    >
      <button type="button" className="card-action card-pin" aria-pressed={pinned} aria-label={`Pin ${title}`} onClick={() => update((s) => togglePin(s, book.id))}>
        <span aria-hidden="true">{pinned ? '★' : '☆'}</span>
      </button>
      <div className="lp-menu">
        <button type="button" className="card-action card-more" aria-haspopup="menu" aria-expanded={open} aria-label={`More actions for ${title}`} onClick={() => setOpen((o) => !o)}>
          <span aria-hidden="true">⋯</span>
        </button>
        {open && (
          <ul className="lp-menu-list" role="menu" aria-label={`Add ${title} to a collection`}>
            <li role="presentation" className="lp-menu-head">
              Add to collection…
            </li>
            {collections.length === 0 && (
              <li role="presentation" className="lp-menu-empty secondary">
                No collections yet. Use + under Collections in the left column.
              </li>
            )}
            {collections.map((c) => {
              const has = c.books.includes(book.id);
              return (
                <li role="none" key={c.id}>
                  <button type="button" role="menuitemcheckbox" aria-checked={has} onClick={() => update((s) => (has ? removeFromCollection(s, c.id, book.id) : addToCollection(s, c.id, book.id)))}>
                    <span aria-hidden="true">{has ? '✓ ' : ''}</span>
                    {c.name}
                  </button>
                </li>
              );
            })}
            <li role="separator" className="lp-menu-sep" />
            <li role="none">
              <button type="button" role="menuitem" disabled={busy} onClick={archive}>
                {book.archived ? 'Restore book' : 'Archive book'}
              </button>
            </li>
          </ul>
        )}
      </div>
      {problem && (
        <p role="alert" className="field-error card-action-error">
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * One book. The card's link holds no controls: the pin button and the collection menu are its siblings.
 * @param {{ book: any, match?: { count: number, snippet: string | null, indexing: boolean } | null, query?: string, onChanged?: () => void }} props
 *   `match` is the book's content-search result while a search is active. `recent` (recent.js): when it was last opened or edited in this browser.
 */
export function CoverCard({ book, match = null, query = '', recent = null, onChanged = undefined }) {
  const title = book.title ?? book.slug ?? book.id;
  const problem = COVER_PROBLEMS[book.cover_state];
  const attention = book.index_state === 'invalid' || book.error_count > 0;
  const seriesName = book.series ? (book.series_title ?? book.series) : null;
  const label = book.series ? bookLabel(book) : null;
  const titleId = `card-title-${book.id}`;
  const { workspace } = useWorkspace();
  return (
    <li className="card-item">
      <Link to={landingHref(workspace, book.id)} className="cover-card" aria-labelledby={titleId}>
        <Cover book={book} />
        <span className="card-body">
          <span id={titleId} className="card-title">
            {title}
          </span>
          <span className="card-kind secondary">{kindLine(book)}</span>
          {seriesName && <span className="card-label">{label ? `${seriesName} · ${label}` : seriesName}</span>}
          {book.subtitle && <span className="card-subtitle">{book.subtitle}</span>}
          {book.pen_name_display && <span className="card-pen secondary">{book.pen_name_display}</span>}
          <span className="card-badges">
            {book.status && <span className={`badge status-${book.status}`}>{book.status}</span>}
            {book.archived && <span className="badge">Archived</span>}
            {attention && <span className="badge badge-error">Needs attention</span>}
            {book.error_count > 0 && <span className="badge badge-error">{plural(book.error_count, 'error')}</span>}
            {book.warning_count > 0 && <span className="badge badge-warn">{plural(book.warning_count, 'warning')}</span>}
            {problem && (
              <span className="badge badge-warn" title={problem.hint}>
                {problem.label}
              </span>
            )}
          </span>
          <WordProgress words={book.word_count ?? 0} target={book.word_target} />
          <span className="card-scenes secondary">{plural(book.scene_count ?? 0, 'scene')}</span>
          {recent?.edited && <span className="card-recent secondary">Edited {ago(recent.edited)}</span>}
          {match && (
            <span className="card-match">
              {match.indexing ? (
                <span className="muted">Indexing…</span>
              ) : (
                <>
                  <span className="card-match-count">{plural(match.count, 'match', 'matches')}</span>
                  {match.snippet && (
                    <span className="card-snippet muted">
                      {highlight(match.snippet, query).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
                    </span>
                  )}
                </>
              )}
            </span>
          )}
        </span>
      </Link>
      <CardActions book={book} title={title} onChanged={onChanged} />
    </li>
  );
}

/** A placeholder card of the same size while the library loads. */
export function SkeletonCard() {
  return (
    <li className="card-item skeleton" aria-hidden="true">
      <span className="cover-card">
        <span className="cover" />
        <span className="card-body">
          <span className="skeleton-line" />
          <span className="skeleton-line skeleton-short" />
        </span>
      </span>
    </li>
  );
}
