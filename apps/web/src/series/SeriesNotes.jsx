// Series notes: the main section of the Series world. Notes about the whole series that have no place in one book (themes, history, the long plan,
// ideas for later books), kept in the series folder and read by every book of it. Write, edit, file under a category, delete.
import { useId, useState } from 'react';
import { postJson } from '../api.js';
import { MarkdownView } from '../MarkdownView.jsx';
import {
  NOTE_CATEGORIES,
  NOTE_LIMITS,
  explainNoteFailure,
  filterNotes,
  noteCategories,
  noteCreateRequest,
  noteDeleteRequest,
  noteFormProblem,
  noteUpdateRequest,
  updatedText,
} from './world-model.js';

/** The write form (new note or edit). `onSave(fields)` answers an error message, or null when it worked. */
function NoteForm({ note = null, categories, onSave, onCancel }) {
  const id = useId();
  const [title, setTitle] = useState(note?.title ?? '');
  const [category, setCategory] = useState(note?.category ?? '');
  const [body, setBody] = useState(note?.body ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const offered = [...new Set([...categories, ...NOTE_CATEGORIES])];

  async function submit(e) {
    e.preventDefault();
    const f = { title, category, body };
    const problem = noteFormProblem(f);
    if (problem) return setError(problem);
    setBusy(true);
    setError(null);
    const failed = await onSave(f);
    setBusy(false);
    if (failed) setError(failed);
  }

  return (
    <form className="sn-form" onSubmit={submit} aria-label={note ? `Edit ${note.title}` : 'New series note'}>
      <div className="sw-form-row">
        <label className="sw-field sw-grow">
          <span>Title</span>
          <input type="text" value={title} maxLength={NOTE_LIMITS.title} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="sw-field">
          <span>Category</span>
          <input type="text" list={`${id}-cats`} value={category} maxLength={NOTE_LIMITS.category} autoComplete="off" placeholder="Optional" onChange={(e) => setCategory(e.target.value)} />
          <datalist id={`${id}-cats`}>
            {offered.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </label>
      </div>
      <label className="sw-field">
        <span>Note</span>
        <textarea className="sn-body" rows={10} value={body} onChange={(e) => setBody(e.target.value)} />
      </label>
      <p className="sw-hint muted">Markdown works here. Link to a shared entry with [[its-name]].</p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="sw-buttons">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Saving…' : note ? 'Save' : 'Add note'}
        </button>
        <button type="button" className="btn" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** One note: title, category, date and its text; Edit and Delete for a writer. */
function NoteCard({ note, readOnly, resolve, entryHref, categories, onUpdate, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const head = `sn-${note.slug}`;

  if (editing) {
    return (
      <li className="sn-note">
        <NoteForm
          note={note}
          categories={categories}
          onCancel={() => setEditing(false)}
          onSave={async (f) => {
            const failed = await onUpdate(note, f);
            if (!failed) setEditing(false);
            return failed;
          }}
        />
      </li>
    );
  }
  return (
    <li className="sn-note">
      <article aria-labelledby={head}>
        <header className="sn-note-head">
          <h3 id={head}>{note.title}</h3>
          {note.category && <span className="sn-chip">{note.category}</span>}
          <span className="lp-spacer" />
          <span className="sn-date">{updatedText(note.updated)}</span>
        </header>
        {note.body ? <MarkdownView source={note.body} resolve={resolve} entryHref={entryHref} headingBase={4} className="sn-text" /> : <p className="muted">No text yet.</p>}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {!readOnly &&
          (asking ? (
            <div className="sw-buttons" role="group" aria-label={`Delete ${note.title}?`}>
              <span>Delete this note? It goes to the trash, and Undo brings it back.</span>
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  const failed = await onDelete(note);
                  setBusy(false);
                  setAsking(false);
                  if (failed) setError(failed);
                }}
              >
                Delete
              </button>
              <button type="button" className="btn" onClick={() => setAsking(false)}>
                Keep
              </button>
            </div>
          ) : (
            <div className="sw-buttons sn-actions">
              <button type="button" className="btn" aria-label={`Edit ${note.title}`} onClick={() => setEditing(true)}>
                Edit
              </button>
              <button type="button" className="btn" aria-label={`Delete ${note.title}`} onClick={() => setAsking(true)}>
                Delete
              </button>
            </div>
          ))}
      </article>
    </li>
  );
}

/**
 * The Series notes section. `state` is the read of GET series-notes; `onChanged` reloads it. `resolve` / `entryHref` turn [[links]] into links to shared entries.
 * @param {{ bookId: string, state: { data: any, error: any, loading: boolean }, readOnly: boolean, onChanged: () => void, resolve?: any, entryHref?: any, initialWriting?: boolean }} props
 */
export function SeriesNotes({ bookId, state, readOnly, onChanged, resolve, entryHref, initialWriting = false }) {
  const [writing, setWriting] = useState(initialWriting);
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const notes = state.data?.notes ?? [];
  const { names, uncategorised } = noteCategories(notes);
  const shown = filterNotes(notes, category, query);

  async function send(r, fallback) {
    let res;
    try {
      res = await postJson(r.url, r.body);
    } catch {
      return explainNoteFailure(0, null, fallback);
    }
    if (!res.json?.ok) return explainNoteFailure(res.status, res.json, fallback);
    onChanged();
    return null;
  }

  return (
    <section className="sw-layer sn-section" aria-labelledby="sn-h">
      <div className="sn-head">
        <h2 id="sn-h">
          Series notes <span className="sf-count">{notes.length}</span>
        </h2>
        <span className="lp-spacer" />
        {!readOnly && !writing && (
          <button type="button" className="btn btn-primary" onClick={() => setWriting(true)}>
            New note
          </button>
        )}
      </div>
      <p className="secondary">Notes about the whole series that have no place in one book: themes, history, the long plan, ideas for later books. Every book of the series reads the same notes.</p>
      {writing && !readOnly && (
        <NoteForm
          categories={names}
          onCancel={() => setWriting(false)}
          onSave={async (f) => {
            const failed = await send(noteCreateRequest(bookId, f), 'The note could not be added.');
            if (!failed) setWriting(false);
            return failed;
          }}
        />
      )}
      {state.loading && !state.data && <p className="muted">Loading…</p>}
      {state.error && !state.data && <p className="muted">The notes could not be loaded.</p>}
      {state.data && notes.length === 0 && !writing && <p className="muted">No notes yet.</p>}
      {notes.length > 0 && (
        <>
          <div className="sn-filters">
            {(names.length > 0 || uncategorised > 0) && (
              <div className="sn-cats" role="group" aria-label="Show notes in a category">
                {[['', `All (${notes.length})`], ...names.map((n) => [n, `${n} (${notes.filter((x) => x.category === n).length})`]), ...(names.length > 0 && uncategorised > 0 ? [['—', `No category (${uncategorised})`]] : [])].map(([key, label]) => (
                  <button key={key || 'all'} type="button" className="sn-cat" aria-pressed={category === key} onClick={() => setCategory(key)}>
                    {label}
                  </button>
                ))}
              </div>
            )}
            {notes.length > 3 && (
              <label className="sw-field sn-find">
                <span className="sr-only">Find in the notes</span>
                <input type="search" value={query} placeholder="Find in the notes" onChange={(e) => setQuery(e.target.value)} />
              </label>
            )}
          </div>
          {shown.length === 0 ? (
            <p className="muted">No notes match.</p>
          ) : (
            <ul className="sn-list">
              {shown.map((n) => (
                <NoteCard
                  key={`${n.slug}:${n.sha256 ?? ''}`}
                  note={n}
                  readOnly={readOnly}
                  resolve={resolve}
                  entryHref={entryHref}
                  categories={names}
                  onUpdate={(note, f) => send(noteUpdateRequest(bookId, note, f), 'The note could not be saved.')}
                  onDelete={(note) => send(noteDeleteRequest(bookId, note), 'The note could not be deleted.')}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
