import { useState } from 'react';
import { STATES_LIMIT, STATE_NAME_MAX, STATE_NOTE_MAX, addItem, checkState, orderStates, rangeLabel, removeItem, replaceItem } from './canon-model.js';

/** The form of one state: name, the chapter it starts and ends in, a note. */
function StateForm({ state, chapters, busy, onSubmit, onCancel }) {
  const [name, setName] = useState(state?.name ?? '');
  const [from, setFrom] = useState(state?.from ?? '');
  const [to, setTo] = useState(state?.to ?? '');
  const [note, setNote] = useState(state?.note ?? '');
  const options = (/** @type {string} */ current) => (
    <>
      <option value="">Not set</option>
      {current && !chapters.some((c) => c.id === current) && <option value={current}>{current}</option>}
      {chapters.map((c) => (
        <option key={c.id} value={c.id}>
          {c.title ? `${c.label} · ${c.title}` : c.label}
        </option>
      ))}
    </>
  );
  return (
    <form
      className="canon-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ name, from, to, note });
      }}
    >
      <label className="canon-field">
        State
        <input type="text" value={name} maxLength={STATE_NAME_MAX} onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="canon-form-row">
        <label className="canon-field">
          From chapter
          <select value={from} onChange={(e) => setFrom(e.target.value)}>
            {options(from)}
          </select>
        </label>
        <label className="canon-field">
          To chapter
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            {options(to)}
          </select>
        </label>
      </div>
      <label className="canon-field">
        Note
        <input type="text" value={note} maxLength={STATE_NOTE_MAX} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="canon-form-actions">
        <button type="submit" className="btn btn-primary btn-small" disabled={busy}>
          Save
        </button>
        <button type="button" className="btn btn-small" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * "Timeline & states": the entry's states in chapter order as a vertical timeline (name, chapter range like "Ch 6–12", note), "+ Add state", Edit and Remove.
 * `chapters` is outlineChapters(book). `onSave(patch)` saves (the patch carries the whole states list) and answers an error message or null; without it the card only reads.
 * @param {{ entry: any, chapters?: { id: string, chapter: number, label: string, title: string | null }[], onSave?: (patch: Record<string, unknown>) => Promise<string | null> }} props
 */
export function TimelineCard({ entry, chapters = [], onSave }) {
  const states = entry.states ?? [];
  const [editing, setEditing] = useState(/** @type {any} */ (null)); // 'new', or the state being edited
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const ordered = orderStates(states, chapters);

  async function save(next, done = false) {
    if (!onSave) return;
    setBusy(true);
    setError(null);
    const failure = await onSave({ states: next });
    setBusy(false);
    if (failure) setError(failure);
    else if (done) setEditing(null);
  }

  function submit(/** @type {{ name: string, from: string, to: string, note: string }} */ form) {
    const checked = checkState(form, chapters);
    if (checked.error || !checked.state) return setError(checked.error ?? null);
    const at = editing === 'new' ? -1 : states.indexOf(editing);
    const next = at < 0 ? addItem(states, checked.state, STATES_LIMIT) : replaceItem(states, at, checked.state);
    if (!next) return setError(`An entry can hold at most ${STATES_LIMIT} states.`);
    return save(next, true);
  }

  return (
    <section className="sf-card canon-card" aria-label="Timeline & states">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Timeline &amp; states</h2>
        {states.length > 0 && <span className="sf-count">{states.length}</span>}
      </div>
      {states.length === 0 && editing !== 'new' && <p className="sf-card-meta">No states yet.</p>}
      <ol className="canon-timeline">
        {ordered.map((s) => (
          <li key={`${states.indexOf(s)}:${s.name}`} className="canon-state">
            {editing === s ? (
              <StateForm state={s} chapters={chapters} busy={busy} onSubmit={submit} onCancel={() => setEditing(null)} />
            ) : (
              <>
                <span className="canon-state-dot" aria-hidden="true" />
                <span className="canon-state-body">
                  <span className="canon-state-name">{s.name}</span>
                  {rangeLabel(s, chapters) && <span className="sf-chip canon-state-range">{rangeLabel(s, chapters)}</span>}
                  {s.note && <span className="sf-card-meta canon-state-note">{s.note}</span>}
                </span>
                {onSave && (
                  <span className="canon-fact-actions">
                    <button type="button" className="btn btn-small" disabled={busy} aria-label={`Edit state: ${s.name}`} onClick={() => setEditing(s)}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-small" disabled={busy} aria-label={`Remove state: ${s.name}`} onClick={() => save(removeItem(states, states.indexOf(s)))}>
                      Remove
                    </button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ol>
      {editing === 'new' && <StateForm state={null} chapters={chapters} busy={busy} onSubmit={submit} onCancel={() => setEditing(null)} />}
      {onSave && editing === null && (
        <button type="button" className="btn btn-small canon-add" disabled={busy || states.length >= STATES_LIMIT} onClick={() => setEditing('new')}>
          + Add state
        </button>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </section>
  );
}
