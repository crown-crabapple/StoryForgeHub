// Decisions in the Studio: the card (open decisions first) and the Decision inspector. Presentational: every change goes out through `onSave(patch)`, which carries the hash.
import { useState } from 'react';
import { Link } from '../router.jsx';
import {
  addAlternative,
  addImplication,
  chooseEdit,
  chosenAlternative,
  editAlternative,
  orderedDecisions,
  removeAlternative,
  removeImplication,
  reopenEdit,
  studioHref,
} from './model.js';
import { LinkPicker } from './LinkPicker.jsx';

/** A line with a text field and an Add button; clears itself when added. @param {{ label: string, placeholder?: string, busy: boolean, onAdd: (text: string) => void }} props */
function AddLine({ label, placeholder = '', busy, onAdd }) {
  const [text, setText] = useState('');
  return (
    <form
      className="dv-add"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim() === '') return;
        onAdd(text);
        setText('');
      }}
    >
      <input type="text" aria-label={label} placeholder={placeholder} value={text} maxLength={500} onChange={(e) => setText(e.target.value)} />
      <button type="submit" className="btn" disabled={busy || text.trim() === ''}>
        Add
      </button>
    </form>
  );
}

/**
 * The Decisions card: open ones first (title, question, number of alternatives), a chip with the chosen alternative when decided, and "+ New decision".
 * @param {{ bookId: string, decisions: any[], selectedSlug: string | null, busy: boolean, error: string | null, flash: string | null, onCreate: (v: { title: string }) => Promise<boolean> }} props
 */
export function DecisionsCard({ bookId, decisions, selectedSlug, busy, error, flash, onCreate }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const list = orderedDecisions(decisions);
  return (
    <section className="sf-card dv-card" aria-label="Decisions">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Decisions</h2>
        <span className="sf-count">{list.filter((d) => d.status !== 'decided').length} open</span>
      </div>
      {adding ? (
        <form
          className="dv-add"
          onSubmit={async (e) => {
            e.preventDefault();
            if (title.trim() === '') return;
            if (await onCreate({ title })) {
              setTitle('');
              setAdding(false);
            }
          }}
        >
          <input type="text" aria-label="Decision title" placeholder="What has to be decided?" value={title} required maxLength={300} onChange={(e) => setTitle(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={busy || title.trim() === ''}>
            Create
          </button>
          <button type="button" className="btn" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <p className="dv-more">
          <button type="button" className="btn" disabled={busy} onClick={() => setAdding(true)}>
            + New decision
          </button>
        </p>
      )}
      {flash && <p role="status">{flash}</p>}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {list.length === 0 ? (
        <p className="muted">No decisions yet. Make one when a choice needs weighing.</p>
      ) : (
        <ul className="dv-rows" aria-label="Decisions">
          {list.map((d) => {
            const chosen = d.status === 'decided' ? chosenAlternative(d) : null;
            const n = (d.alternatives ?? []).length;
            const selected = d.slug === selectedSlug;
            return (
              <li key={d.slug}>
                <Link to={studioHref(bookId, { decision: d.slug })} className={selected ? 'dv-decision sf-active' : 'dv-decision'} aria-current={selected ? 'true' : undefined}>
                  <strong>{d.title}</strong>
                  {d.question && <span className="sf-card-meta">{d.question}</span>}
                  <span className="sf-card-meta">
                    {n} {n === 1 ? 'alternative' : 'alternatives'}
                    {chosen && <span className="sf-chip dv-chosen">{`Chosen: ${chosen.text}`}</span>}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** One alternative of the radio list, with its edit form. */
function AlternativeRow({ alt, decision, busy, onSave }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(alt.text);
  const [note, setNote] = useState(alt.note ?? '');
  const chosen = decision.status === 'decided' && decision.chosen === alt.key;
  return (
    <li className="dv-alt">
      {editing ? (
        <form
          className="dv-alt-edit"
          onSubmit={(e) => {
            e.preventDefault();
            const next = editAlternative(decision.alternatives, alt.key, { text, note });
            if (next) onSave({ alternatives: next });
            setEditing(false);
          }}
        >
          <input type="text" aria-label="Alternative" value={text} required maxLength={500} onChange={(e) => setText(e.target.value)} />
          <input type="text" aria-label="Note (optional)" placeholder="Note (optional)" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          <div className="dv-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || text.trim() === ''}>
              Save
            </button>
            <button type="button" className="btn" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </div>
        </form>
      ) : (
        <>
          <label className="dv-alt-main">
            <input
              type="radio"
              name={`alt-${decision.slug}`}
              checked={chosen}
              disabled={busy}
              onChange={() => {
                const edit = chooseEdit(decision, alt.key);
                if (edit) onSave(edit);
              }}
            />
            <span>
              {alt.text}
              {chosen && <span className="sf-chip dv-chosen">Current</span>}
              {alt.note && <span className="sf-card-meta dv-alt-note">{alt.note}</span>}
            </span>
          </label>
          <span className="dv-actions">
            <button type="button" className="btn" disabled={busy} aria-label={`Edit alternative ${alt.text}`} onClick={() => setEditing(true)}>
              Edit
            </button>
            <button type="button" className="btn" disabled={busy} aria-label={`Remove alternative ${alt.text}`} onClick={() => onSave({ alternatives: removeAlternative(decision.alternatives, alt.key) })}>
              Remove
            </button>
          </span>
        </>
      )}
    </li>
  );
}

/**
 * The selected decision. `onSave(patch)` sends the changed fields with the hash the decision was read at (the caller reloads after each write).
 * @param {{ decision: any, options: { id: string, label: string, kind: 'entry' | 'idea' }[], busy: boolean, error: string | null, onSave: (patch: Record<string, unknown>) => Promise<boolean> | void, onArchive: () => void }} props
 */
export function DecisionInspector({ decision, options, busy, error, onSave, onArchive }) {
  const [title, setTitle] = useState(decision.title);
  const [question, setQuestion] = useState(decision.question ?? '');
  const [rationale, setRationale] = useState(decision.rationale ?? '');
  const [newAlt, setNewAlt] = useState({ text: '', note: '' });
  const alts = decision.alternatives ?? [];
  const implications = decision.implications ?? [];
  const links = decision.links ?? [];
  const decided = decision.status === 'decided';
  return (
    <div className="dv-inspector" data-decision={decision.slug}>
      <div className="form-row">
        <label>
          <span className="form-label">Title</span>
          <input
            type="text"
            value={title}
            maxLength={300}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (title.trim() !== '' && title.trim() !== decision.title) onSave({ title: title.trim() });
              else setTitle(decision.title);
            }}
          />
        </label>
      </div>
      <p className="sf-card-meta">
        <span className="sf-chip">{decided ? 'decided' : 'open'}</span>
        {decided && (
          <button type="button" className="btn" disabled={busy || !reopenEdit(decision)} onClick={() => onSave(reopenEdit(decision))}>
            Reopen
          </button>
        )}
      </p>
      <div className="form-row">
        <label>
          <span className="form-label">Question</span>
          <textarea
            rows={2}
            value={question}
            maxLength={1000}
            onChange={(e) => setQuestion(e.target.value)}
            onBlur={() => {
              if (question.trim() !== (decision.question ?? '')) onSave({ question: question.trim() });
            }}
          />
        </label>
      </div>
      <fieldset className="dv-fieldset">
        <legend className="form-label">Alternatives</legend>
        {alts.length === 0 ? (
          <p className="muted">No alternatives yet.</p>
        ) : (
          <ul className="dv-rows dv-alts">
            {alts.map((a) => (
              <AlternativeRow key={`${a.key}|${a.text}|${a.note ?? ''}`} alt={a} decision={decision} busy={busy} onSave={onSave} />
            ))}
          </ul>
        )}
        <form
          className="dv-alt-edit"
          onSubmit={(e) => {
            e.preventDefault();
            const next = addAlternative(alts, newAlt.text, newAlt.note);
            if (next) {
              onSave({ alternatives: next });
              setNewAlt({ text: '', note: '' });
            }
          }}
        >
          <input type="text" aria-label="New alternative" placeholder="Add an alternative" value={newAlt.text} maxLength={500} onChange={(e) => setNewAlt({ ...newAlt, text: e.target.value })} />
          <input type="text" aria-label="New alternative note (optional)" placeholder="Note (optional)" value={newAlt.note} maxLength={1000} onChange={(e) => setNewAlt({ ...newAlt, note: e.target.value })} />
          <button type="submit" className="btn" disabled={busy || newAlt.text.trim() === ''}>
            Add alternative
          </button>
        </form>
      </fieldset>
      <fieldset className="dv-fieldset">
        <legend className="form-label">Implications</legend>
        {implications.length > 0 && (
          <ul className="dv-rows">
            {implications.map((text, i) => (
              <li key={`${i}|${text}`} className="dv-row">
                <span>{text}</span>
                <button type="button" className="btn" disabled={busy} aria-label={`Remove implication ${text}`} onClick={() => onSave({ implications: removeImplication(implications, i) })}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
        <AddLine
          label="New implication"
          placeholder="Add an implication"
          busy={busy}
          onAdd={(text) => {
            const next = addImplication(implications, text);
            if (next) onSave({ implications: next });
          }}
        />
      </fieldset>
      <LinkPicker label="Links" options={options} value={links} disabled={busy} onChange={(next) => onSave({ links: next })} />
      <div className="form-row">
        <label>
          <span className="form-label">Rationale</span>
          <textarea
            rows={4}
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            onBlur={() => {
              if (rationale !== (decision.rationale ?? '')) onSave({ rationale });
            }}
          />
        </label>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <div className="dv-actions">
        <button type="button" className="btn" disabled={busy} aria-label={`Archive ${decision.title}`} onClick={onArchive}>
          Archive
        </button>
      </div>
    </div>
  );
}

/** The small "Decisions" section of the Idea inspector: the decisions that link this idea, and a button that makes one from it. @param {{ bookId: string, decisions: any[], busy: boolean, onNew: () => void }} props */
export function IdeaDecisions({ bookId, decisions, busy, onNew }) {
  return (
    <section className="dv-idea-decisions" aria-label="Decisions about this idea">
      <h3 className="form-label">Decisions</h3>
      {decisions.length === 0 ? (
        <p className="muted">No decision links this idea.</p>
      ) : (
        <ul className="dv-rows">
          {decisions.map((d) => (
            <li key={d.slug}>
              <Link to={studioHref(bookId, { decision: d.slug })} className="dv-row">
                <span>{d.title}</span>
                <span className="sf-chip">{d.status === 'decided' ? 'decided' : 'open'}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      <button type="button" className="btn" disabled={busy} onClick={onNew}>
        + New decision from this idea
      </button>
    </section>
  );
}
