// The Ideas page, presentational (V3 Phase 4): the capture form, the inbox as cards, the explorer filters and the Promote dialog. IdeasView fetches and writes.
import { useState } from 'react';
import { codexHref } from '../codex/model.js';
import { tintFor } from '../develop/model.js';
import { ShellExplorer, useInStudio } from '../platform/regions.jsx';
import { RefLink } from '../platform/RefPreview.jsx';
import { Link } from '../router.jsx';
import { Dialog } from '../shell/Dialog.jsx';
import { IDEA_FILTERS, defaultType, filterIdeas, ideaCounts, ideasHref, isParked, isPromoted, otherTags } from './ideas-model.js';
import { notesHref, updatedLabel } from './model.js';

/** The filters, as links with counts. @param {{ bookId: string, show: string, counts: Record<string, number> }} props */
function Filters({ bookId, show, counts }) {
  return IDEA_FILTERS.map((f) => (
    <Link key={f.key} to={ideasHref(bookId, { show: f.key })} className="codex-cat" aria-current={f.key === show ? 'true' : undefined}>
      <span>{f.label}</span>
      <span className="codex-cat-count">{counts[f.key]}</span>
    </Link>
  ));
}

/** "New idea": a title and optional text. `onSubmit` resolves true when the idea was saved (the form then clears). `compact` (the Studio inbox) is the title field alone, with no heading or text. @param {{ busy: boolean, error: string | null, onSubmit: (v: { title: string, text: string }) => Promise<boolean>, compact?: boolean }} props */
export function CaptureForm({ busy, error, onSubmit, compact = false }) {
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  async function submit(e) {
    e.preventDefault();
    if (title.trim() === '') return;
    if (await onSubmit({ title, text })) {
      setTitle('');
      setText('');
    }
  }
  return (
    <form className={compact ? 'ideas-capture ideas-capture-compact' : 'ideas-capture'} aria-label="New idea" onSubmit={submit}>
      {!compact && <h2>New idea</h2>}
      <div className="form-row">
        <label>
          <span className="form-label">Title</span>
          <input type="text" value={title} required maxLength={300} onChange={(e) => setTitle(e.target.value)} />
        </label>
      </div>
      {!compact && (
        <div className="form-row">
          <label>
            <span className="form-label">Text (optional)</span>
            <textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
        </div>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn-primary" disabled={busy || title.trim() === ''}>
        Capture idea
      </button>
    </form>
  );
}

/** The links of an idea: entries as preview links, other targets as plain text. @param {{ bookId: string, links: any[] }} props */
export function IdeaLinks({ bookId, links }) {
  if (links.length === 0) return null;
  return (
    <ul className="note-chips ideas-links" aria-label="Links">
      {links.map((l) => (
        <li key={l.ref}>
          {l.kind === 'entry' && l.id ? <RefLink target={{ kind: 'entry', bookId, id: l.id }} label={l.name ?? l.ref} /> : <span className="link-chip">{l.name ?? l.ref}</span>}
        </li>
      ))}
    </ul>
  );
}

/** @param {{ bookId: string, note: any, busy: boolean, handlers: { onPark: (n: any) => void, onPromote: (n: any) => void, onArchive: (n: any) => void } }} props */
export function IdeaCard({ bookId, note, busy, handlers }) {
  const parked = isParked(note);
  const promoted = isPromoted(note);
  const tags = otherTags(note);
  return (
    <li className="ideas-card" style={{ background: tintFor(note.id).background }} data-parked={parked ? 'true' : undefined} data-promoted={promoted ? 'true' : undefined}>
      <h3 className="ideas-card-title">{note.title}</h3>
      <p className="muted ideas-card-meta">
        {updatedLabel(note.updated_at)}
        {parked && <span className="tag">parked</span>}
        {promoted && <span className="tag">promoted</span>}
      </p>
      {note.excerpt && <p className="ideas-card-excerpt">{note.excerpt}</p>}
      {tags.length > 0 && (
        <p className="ideas-card-tags">
          {tags.map((t) => (
            <span key={t} className="tag">
              {t}
            </span>
          ))}
        </p>
      )}
      <IdeaLinks bookId={bookId} links={note.links ?? []} />
      <div className="ideas-card-actions">
        <Link className="btn" to={notesHref(bookId, { section: 'research', note: note.id })} aria-label={`Open ${note.title}`}>
          Open
        </Link>
        <button type="button" className="btn" disabled={busy} onClick={() => handlers.onPark(note)} aria-label={`${parked ? 'Unpark' : 'Park'} ${note.title}`}>
          {parked ? 'Unpark' : 'Park'}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => handlers.onPromote(note)} aria-label={`Promote to Codex: ${note.title}`}>
          Promote to Codex
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => handlers.onArchive(note)} aria-label={`Archive ${note.title}`}>
          Archive
        </button>
      </div>
    </li>
  );
}

/**
 * Promote an idea: the entry's name (the idea's title to start with) and type. `phase` 'form' asks; 'done' shows the outcome: the new entry (`entry`) and, when the
 * idea could not be linked back, the plain reason in `error`. In the form `error` is the reason nothing was created.
 * @param {{ bookId: string, note: any, types: { type: string, name?: string }[], phase: 'form' | 'done', busy: boolean, error: string | null, entry: { id: string, name: string } | null, onSubmit: (v: { name: string, type: string }) => void, onClose: () => void }} props
 */
export function PromoteDialog({ bookId, note, types, phase, busy, error, entry, onSubmit, onClose }) {
  const [name, setName] = useState(note.title ?? '');
  const [type, setType] = useState(defaultType(types));
  const options = types.length > 0 ? types : [{ type: 'character', name: 'Character' }];
  return (
    <Dialog label="Promote to Codex" onClose={onClose}>
      <h2>Promote to Codex</h2>
      {phase === 'form' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim() !== '') onSubmit({ name, type });
          }}
        >
          <p className="muted">Creates a seed entry from “{note.title}” and links the idea to it.</p>
          <div className="form-row">
            <label>
              <span className="form-label">Name</span>
              <input type="text" value={name} required maxLength={300} onChange={(e) => setName(e.target.value)} />
            </label>
          </div>
          <div className="form-row">
            <label>
              <span className="form-label">Type</span>
              <select value={type} onChange={(e) => setType(e.target.value)}>
                {options.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.name ?? t.type}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy || name.trim() === ''}>
              Promote
            </button>
          </div>
        </form>
      ) : (
        <div>
          {entry && (
            <p role="status">
              Created the seed entry <Link to={codexHref(bookId, { entry: entry.id })}>{entry.name}</Link>.
            </p>
          )}
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <button type="button" className="btn btn-primary" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** The Promote dialog while one is open, from useIdeaWrites(). @param {{ bookId: string, writes: ReturnType<typeof import('./useIdeaWrites.js').useIdeaWrites>, types: any }} props `types`: GET /codex/types */
export function PromoteHost({ bookId, writes, types }) {
  const { promo } = writes;
  if (!promo) return null;
  return (
    <PromoteDialog
      key={promo.note.id}
      bookId={bookId}
      note={promo.note}
      types={Array.isArray(types) ? types : []}
      phase={promo.phase}
      busy={writes.busy}
      error={promo.error}
      entry={promo.entry}
      onSubmit={(v) => writes.promote(promo.note, v)}
      onClose={() => writes.setPromo(null)}
    />
  );
}

/**
 * The page. `ideas` is the inbox (inboxIdeas); `show` the filter; `flash` a one-line outcome, `error` a refusal and `captureError` a refusal of the capture, all plain.
 * @param {{ bookId: string, ideas: any[], show: string, busy: boolean, error: string | null, flash: string | null, captureError: string | null, handlers: { onCapture: (v: { title: string, text: string }) => Promise<boolean>, onPark: (n: any) => void, onPromote: (n: any) => void, onArchive: (n: any) => void }, dialog?: import('react').ReactNode }} props
 */
export function IdeasPage({ bookId, ideas, show, busy, error, flash, captureError, handlers, dialog = null }) {
  const inStudio = useInStudio();
  const counts = ideaCounts(ideas);
  const shown = filterIdeas(ideas, show);
  const label = IDEA_FILTERS.find((f) => f.key === show)?.label ?? 'All';
  return (
    <>
      {inStudio ? (
        <ShellExplorer label="Idea filters">
          <h2 className="codex-sidebar-title">Ideas</h2>
          <Filters bookId={bookId} show={show} counts={counts} />
        </ShellExplorer>
      ) : null}
      <main id="main" tabIndex={-1} className="page ideas-page" data-book={bookId}>
        <h1>Ideas</h1>
        {!inStudio && (
          <nav aria-label="Idea filters" className="ideas-filters">
            <Filters bookId={bookId} show={show} counts={counts} />
          </nav>
        )}
        <CaptureForm busy={busy} error={captureError} onSubmit={handlers.onCapture} />
        {flash && <p role="status">{flash}</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <h2>{label}</h2>
        {shown.length === 0 ? (
          <p className="muted">{ideas.length === 0 ? 'No ideas yet. Capture one above.' : 'No ideas match this filter.'}</p>
        ) : (
          <ul className="ideas-list" aria-label={`${label} ideas`}>
            {shown.map((n) => (
              <IdeaCard key={n.id} bookId={bookId} note={n} busy={busy} handlers={handlers} />
            ))}
          </ul>
        )}
      </main>
      {dialog}
    </>
  );
}
