// The cards of the Studio view. Presentational: each takes what develop/model.js worked out and is drawn only when it has something to show.
import { Link } from '../router.jsx';
import { canvasHref } from '../canvas/model.js';
import { questionsModel } from '../home/model.js';
import { CaptureForm, IdeaChips, IdeaLinks, IdeaPrioritySelect, StageTrack } from '../notes/ideas-page.jsx';
import { ideasHref, isParked, isPromoted, otherTags } from '../notes/ideas-model.js';
import { NoteProse } from '../notes/NoteProse.jsx';
import { notesHref, updatedLabel } from '../notes/model.js';
import { workspaceHref } from '../workspace/model.js';
import { IdeaDecisions } from './DecisionParts.jsx';
import { studioHref, tintFor } from './model.js';
import '../theme/cards.css';
import './develop.css';

/** A cube, the Studio's mark (decorative). */
function CubeIcon(props) {
  return (
    <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false" {...props}>
      <path d="M12 2.5 20.5 7v10L12 21.5 3.5 17V7z" />
      <path d="M3.5 7 12 11.5 20.5 7M12 11.5v10" />
    </svg>
  );
}

/** The title and the links to the other ways into the same material; Studio is the current one. @param {{ bookId: string, title: string, links: { key: string, label: string, to: string }[] }} props */
export function StudioHeader({ bookId, title, links }) {
  return (
    <header className="sf-card dv-header">
      <CubeIcon className="dv-mark" />
      <div className="dv-head-text">
        <h1 className="dv-title">Creative Studio</h1>
        <p className="sf-card-meta">{title ? `Develop, connect, and evolve ideas for ${title}.` : 'Develop, connect, and evolve ideas.'}</p>
      </div>
      <nav aria-label="Develop views" className="dv-tabs" data-book={bookId}>
        <ul>
          {links.map((l) => (
            <li key={l.key}>
              <Link to={l.to} className="dv-tab">
                {l.label}
              </Link>
            </li>
          ))}
          <li>
            <Link to={studioHref(bookId)} className="dv-tab sf-active" aria-current="page">
              Studio
            </Link>
          </li>
        </ul>
      </nav>
    </header>
  );
}

/** One open idea as a sticky note; clicking it selects it (?idea=), which writes nothing. @param {{ bookId: string, note: any, selected: boolean, tag?: string | null }} props */
function StickyIdea({ bookId, note, selected, tag }) {
  const tags = otherTags(note);
  return (
    <li>
      <Link to={studioHref(bookId, { idea: note.id, tag })} className={selected ? 'dv-sticky sf-active' : 'dv-sticky'} style={{ background: tintFor(note.id).background }} aria-current={selected ? 'true' : undefined}>
        <strong className="dv-sticky-title">{note.title}</strong>
        <IdeaChips note={note} />
        {tags.length > 0 && (
          <span className="dv-sticky-tags">
            {tags.map((t) => (
              <span key={t} className="sf-chip">
                {t}
              </span>
            ))}
          </span>
        )}
      </Link>
    </li>
  );
}

/**
 * The idea inbox: the capture field (the Ideas page's own form and save path) and the open ideas as sticky notes.
 * @param {{ bookId: string, ideas: any[], total: number, selectedId: string | null, busy: boolean, error: string | null, flash: string | null, captureError: string | null, onCapture: (v: { title: string, text: string }) => Promise<boolean>, tag?: string | null }} props `tag`: the development thread the inbox is filtered to
 */
export function IdeaInbox({ bookId, ideas, total, selectedId, busy, error, flash, captureError, onCapture, tag = null }) {
  return (
    <section className="sf-card dv-card" aria-label="Idea inbox">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Idea inbox</h2>
        <span className="sf-count">{ideas.length} open</span>
      </div>
      {tag && (
        <p className="sf-card-meta" role="status">
          Showing ideas tagged <span className="sf-chip">{tag}</span> <Link to={studioHref(bookId)}>Show all</Link>
        </p>
      )}
      <CaptureForm compact busy={busy} error={captureError} onSubmit={onCapture} />
      {flash && <p role="status">{flash}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {ideas.length === 0 ? (
        <p className="muted">{tag ? `No open ideas are tagged ${tag}.` : 'No open ideas. Capture one above.'}</p>
      ) : (
        <ul className="dv-sticky-list" aria-label="Open ideas">
          {ideas.map((n) => (
            <StickyIdea key={n.id} bookId={bookId} note={n} selected={n.id === selectedId} tag={tag} />
          ))}
        </ul>
      )}
      <p className="dv-more">
        <Link to={ideasHref(bookId)}>View all {total} ideas →</Link>
      </p>
    </section>
  );
}

/** @param {{ bookId: string, rows: { slug: string, title: string, nodes: number | null }[] }} props */
export function CanvasesCard({ bookId, rows }) {
  return (
    <section className="sf-card dv-card" aria-label="Canvases">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Canvases</h2>
        {rows.length > 0 && <span className="sf-count">{rows.length}</span>}
      </div>
      {rows.length === 0 ? (
        <p className="muted">
          No canvases yet. <Link to={canvasHref(bookId)}>Open the Plan canvas</Link>
        </p>
      ) : (
        <ul className="dv-rows">
          {rows.map((c) => (
            <li key={c.slug}>
              <Link to={canvasHref(bookId, c.slug)} className="dv-row">
                <span>{c.title}</span>
                {c.nodes !== null && <span className="sf-card-meta">{`${c.nodes} ${c.nodes === 1 ? 'card' : 'cards'}`}</span>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** The open questions of the ledger; nothing when there are none. @param {{ bookId: string, ledger: any }} props */
export function QuestionsCard({ bookId, ledger }) {
  const q = questionsModel(ledger);
  if (q.total === 0) return null;
  return (
    <section className="sf-card dv-card" aria-label="Open questions">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Open questions</h2>
        <span className="sf-count">{q.total}</span>
      </div>
      <ul className="dv-rows">
        {q.rows.map((r) => (
          <li key={r.id} className="dv-row">
            <span>{r.title}</span>
          </li>
        ))}
      </ul>
      <p className="dv-more">
        <Link to={workspaceHref(bookId, { section: 'ledgers' })}>Open in AI Workspace →</Link>
      </p>
    </section>
  );
}

/**
 * The most recently updated note, read-only on the paper. `note` is the list entry (null: no notes); `full` is GET /notes/:id (null while it loads).
 * @param {{ bookId: string, note: any | null, full: any | null, sources?: Map<string, string> }} props
 */
export function NotebookCard({ bookId, note, full, sources }) {
  return (
    <section className="sf-card dv-card" aria-label="Notebook">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Notebook</h2>
      </div>
      {note === null ? (
        <p className="muted">
          No notes yet. <Link to={notesHref(bookId)}>New note</Link>
        </p>
      ) : (
        <>
          <article className="dv-paper">
            <h3 className="dv-paper-title">{note.title}</h3>
            {updatedLabel(note.updated_at) && <p className="dv-paper-meta">Updated {updatedLabel(note.updated_at)}</p>}
            {typeof full?.body !== 'string' ? (
              <p className="dv-paper-meta">{full === null ? 'Loading…' : 'This note has no text to show.'}</p>
            ) : full.body.trim() !== '' ? (
              <NoteProse source={full.body} notePath={full.rel ?? full.path ?? note.path ?? ''} bookId={bookId} sources={sources} />
            ) : (
              <p className="dv-paper-meta">This note is empty.</p>
            )}
          </article>
          <p className="dv-more">
            <Link to={notesHref(bookId, { section: note.kind === 'doc' ? 'docs' : 'research', note: note.id })}>Open in Notes →</Link>
          </p>
        </>
      )}
    </section>
  );
}

/** The research notes; nothing when there are none. @param {{ bookId: string, notes: any[] }} props */
export function ResearchCard({ bookId, notes }) {
  if (notes.length === 0) return null;
  return (
    <section className="sf-card dv-card" aria-label="Research">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Research</h2>
        <span className="sf-count">{notes.length}</span>
      </div>
      <ul className="dv-rows">
        {notes.map((n) => (
          <li key={n.id}>
            <Link to={notesHref(bookId, { section: 'research', note: n.id })} className="dv-row">
              <span>{n.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * The selected idea: title, date, state, text, links and the Ideas page's own actions (the same functions, the same Promote dialog).
 * `full` is GET /notes/:id (null while it loads: the list's excerpt shows meanwhile).
 * @param {{ bookId: string, idea: any, full: any | null, busy: boolean, handlers: { onPark: (n: any) => void, onPromote: (n: any) => void, onArchive: (n: any) => void, onStage?: (n: any, stage: string | null) => void, onPriority?: (n: any, priority: string | null) => void }, decisions?: any[] | null, onNewDecision?: (idea: any) => void }} props
 * `decisions` (the decisions that link this idea) and `onNewDecision` add the small Decisions section.
 */
export function IdeaInspector({ bookId, idea, full, busy, handlers, decisions = null, onNewDecision = undefined }) {
  const parked = isParked(idea);
  const promoted = isPromoted(idea);
  const state = promoted ? 'promoted' : parked ? 'parked' : 'open';
  const created = updatedLabel(idea.created ?? idea.created_at ?? null);
  const body = typeof full?.body === 'string' ? full.body : null;
  return (
    <div className="dv-inspector">
      <h2 className="dv-inspector-title">{idea.title}</h2>
      <p className="sf-card-meta">
        {created ? `Created ${created}` : updatedLabel(idea.updated_at) ? `Updated ${updatedLabel(idea.updated_at)}` : null} <span className="sf-chip">{state}</span>
      </p>
      {body !== null && body.trim() !== '' ? (
        <NoteProse source={body} notePath={full.rel ?? full.path ?? idea.path ?? ''} bookId={bookId} />
      ) : (
        idea.excerpt && <p>{idea.excerpt}</p>
      )}
      <IdeaLinks bookId={bookId} links={idea.links ?? []} />
      {(handlers.onStage || handlers.onPriority) && (
        <div className="dv-triage">
          {handlers.onStage && <StageTrack note={idea} busy={busy} onStage={handlers.onStage} />}
          {handlers.onPriority && <IdeaPrioritySelect note={idea} busy={busy} onPriority={handlers.onPriority} />}
        </div>
      )}
      {decisions && onNewDecision && <IdeaDecisions bookId={bookId} decisions={decisions} busy={busy} onNew={() => onNewDecision(idea)} />}
      <div className="dv-actions">
        <button type="button" className="btn" disabled={busy} onClick={() => handlers.onPark(idea)} aria-label={`${parked ? 'Unpark' : 'Park'} ${idea.title}`}>
          {parked ? 'Unpark' : 'Park'}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => handlers.onArchive(idea)} aria-label={`Archive ${idea.title}`}>
          Archive
        </button>
        <button type="button" className="btn" disabled={busy} onClick={() => handlers.onPromote(idea)} aria-label={`Promote to Codex: ${idea.title}`}>
          Promote to Codex
        </button>
      </div>
      <p>
        <Link to={notesHref(bookId, { section: 'research', note: idea.id })}>Open in Notes →</Link>
      </p>
    </div>
  );
}
