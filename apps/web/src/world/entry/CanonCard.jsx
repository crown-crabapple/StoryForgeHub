import { useState } from 'react';
import { Link } from '../../router.jsx';
import { sceneHref } from '../../codex/model.js';
import { CANON_LEVELS, FACTS_LIMIT, FACT_TEXT_MAX, addItem, checkFact, removeItem, replaceItem } from './canon-model.js';

/** The form of one fact: its text and, optionally, the scene it comes from. */
function FactForm({ fact, scenes, busy, onSubmit, onCancel }) {
  const [text, setText] = useState(fact?.text ?? '');
  const [scene, setScene] = useState(fact?.scene ?? '');
  const known = !scene || scenes.some((s) => s.id === scene);
  return (
    <form
      className="canon-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ text, scene });
      }}
    >
      <label className="canon-field">
        Fact
        <input type="text" value={text} maxLength={FACT_TEXT_MAX} onChange={(e) => setText(e.target.value)} />
      </label>
      <label className="canon-field">
        Source scene
        <select value={scene} onChange={(e) => setScene(e.target.value)}>
          <option value="">No source scene</option>
          {!known && <option value={scene}>{scene}</option>}
          {scenes.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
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
 * "Canon & world integration": the canon authority (a select that saves `canon_level`) and the list of canonical facts, each with a ✓, its source scene as a link, Edit and Remove,
 * and "+ Add fact". Every change is saved by `onSave(patch)` (the patch carries the whole facts list); it answers an error message or null. Without `onSave` the card only reads.
 * @param {{ bookId: string, entry: any, scenes?: { id: string, title: string }[], onSave?: (patch: Record<string, unknown>) => Promise<string | null> }} props
 */
export function CanonCard({ bookId, entry, scenes = [], onSave }) {
  const facts = entry.facts ?? [];
  const [editing, setEditing] = useState(/** @type {number | 'new' | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const titleOf = (/** @type {string} */ id) => scenes.find((s) => s.id === id)?.title ?? id;

  async function save(patch, done = false) {
    if (!onSave) return;
    setBusy(true);
    setError(null);
    const failure = await onSave(patch);
    setBusy(false);
    if (failure) setError(failure);
    else if (done) setEditing(null);
  }

  function submitFact(/** @type {{ text: string, scene: string }} */ form) {
    const checked = checkFact(form);
    if (checked.error || !checked.fact) return setError(checked.error ?? null);
    const next = editing === 'new' ? addItem(facts, checked.fact, FACTS_LIMIT) : replaceItem(facts, /** @type {number} */ (editing), checked.fact);
    if (!next) return setError(`An entry can hold at most ${FACTS_LIMIT} facts.`);
    return save({ facts: next }, true);
  }

  return (
    <section className="sf-card canon-card" aria-label="Canon & world integration">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Canon &amp; world integration</h2>
        {facts.length > 0 && <span className="sf-count">{facts.length}</span>}
      </div>
      <label className="canon-field canon-level">
        Canon authority
        <select value={entry.canon_level ?? ''} disabled={!onSave || busy} onChange={(e) => save({ canon_level: e.target.value === '' ? null : e.target.value })}>
          <option value="">Not set</option>
          {CANON_LEVELS.map((l) => (
            <option key={l.key} value={l.key}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <h3 className="canon-heading">Canonical facts</h3>
      {facts.length === 0 && editing !== 'new' && <p className="sf-card-meta">No canonical facts yet.</p>}
      <ul className="canon-facts">
        {facts.map((f, i) => (
          <li key={`${i}:${f.text}`} className="canon-fact">
            {editing === i ? (
              <FactForm fact={f} scenes={scenes} busy={busy} onSubmit={submitFact} onCancel={() => setEditing(null)} />
            ) : (
              <>
                <span aria-hidden="true" className="canon-check">
                  ✓
                </span>
                <span className="canon-fact-body">
                  <span className="canon-fact-text">{f.text}</span>
                  {f.scene && (
                    <Link className="canon-fact-source sf-card-meta" to={sceneHref(bookId, f.scene)}>
                      {titleOf(f.scene)}
                    </Link>
                  )}
                </span>
                {onSave && (
                  <span className="canon-fact-actions">
                    <button type="button" className="btn btn-small" disabled={busy} aria-label={`Edit fact: ${f.text}`} onClick={() => setEditing(i)}>
                      Edit
                    </button>
                    <button type="button" className="btn btn-small" disabled={busy} aria-label={`Remove fact: ${f.text}`} onClick={() => save({ facts: removeItem(facts, i) })}>
                      Remove
                    </button>
                  </span>
                )}
              </>
            )}
          </li>
        ))}
      </ul>
      {editing === 'new' && <FactForm fact={null} scenes={scenes} busy={busy} onSubmit={submitFact} onCancel={() => setEditing(null)} />}
      {onSave && editing === null && (
        <button type="button" className="btn btn-small canon-add" disabled={busy || facts.length >= FACTS_LIMIT} onClick={() => setEditing('new')}>
          + Add fact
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
