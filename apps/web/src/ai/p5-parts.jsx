// Phase 5 pieces of the AI workshop: the role picker, the task choice, the context chips with "Add from", the findings list and the recent runs.
import { useState } from 'react';
import { sendRequest } from '../continuity/requests.js';
import { useSelection } from '../platform/selection.js';
import { useRefSummaries } from '../platform/use-refs.js';
import { titleOf } from '../platform/Collections.jsx';
import { useWorkspace } from '../platform/WorkspaceContext.jsx';
import { basketOf, pinsOf } from '../platform/workspace-state.js';
import { createTaskRequest, explainTaskFailure, tasksPageHref } from '../tasks/model.js';
import { Link } from '../router.jsx';
import { refKey } from '@storyforge/format/story-ref';
import { addChips, chipOf, chipsFromItems, findingsView, removeChip, runRow, taskTitleFrom, TASKS } from './p5-model.js';

/** "No role" by default; the value is the role's slug. @param {{ id: string, roles: { slug: string, name: string }[], value: string, onChange: (slug: string) => void }} props */
export function RolePicker({ id, roles, value, onChange }) {
  return (
    <div className="ai-field">
      <label className="ai-label" htmlFor={id}>
        Role
      </label>
      <select id={id} className="form-select" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">No role</option>
        {roles.map((r) => (
          <option key={r.slug} value={r.slug}>
            {r.name}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Chat or Review. @param {{ id: string, value: string, onChange: (task: string) => void }} props */
export function TaskSelect({ id, value, onChange }) {
  return (
    <div className="ai-field">
      <label className="ai-label" htmlFor={id}>
        Task
      </label>
      <select id={id} className="form-select" value={value} onChange={(e) => onChange(e.target.value)}>
        {TASKS.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
      </select>
    </div>
  );
}

/**
 * Story objects in the context: removable chips and "Add from" the open object, Pinned and the Basket.
 * @param {{ bookId: string, chips: import('./p5-model.js').Chip[], onChange: (next: import('./p5-model.js').Chip[]) => void }} props
 */
export function ContextChips({ bookId, chips, onChange }) {
  const selection = useSelection();
  const { workspace } = useWorkspace();
  const here = selection && selection.bookId === bookId ? selection : null;
  const summaries = useRefSummaries(bookId, here ? [here] : []);
  const pins = chipsFromItems(pinsOf(workspace, bookId), bookId);
  const basket = chipsFromItems(basketOf(workspace, bookId), bookId);
  const hereChip = here ? chipOf(here, titleOf(summaries.get(refKey(here)), `${here.kind} ${here.id}`)) : null;
  return (
    <div className="ai-objects">
      <p className="ai-label" id="ai-add-from">
        Add from
      </p>
      <div className="ai-actions" role="group" aria-labelledby="ai-add-from">
        <button type="button" className="btn" disabled={!hereChip} onClick={() => hereChip && onChange(addChips(chips, [hereChip]))}>
          Open object
        </button>
        <button type="button" className="btn" disabled={pins.length === 0} onClick={() => onChange(addChips(chips, pins))}>
          Pinned ({pins.length})
        </button>
        <button type="button" className="btn" disabled={basket.length === 0} onClick={() => onChange(addChips(chips, basket))}>
          Basket ({basket.length})
        </button>
      </div>
      {chips.length > 0 && (
        <ul className="ai-chosen" aria-label="Story objects in the context">
          {chips.map((c) => (
            <li key={c.ref}>
              <span>{c.title}</span>{' '}
              <button type="button" className="btn ai-chip-remove" aria-label={`Remove ${c.title}`} onClick={() => onChange(removeChip(chips, c.ref))}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** "Make a task" for one finding: an inline title (from the finding, editable); the task is only made on the author's click on Save. @param {{ bookId: string, text: string }} props */
function MakeFindingTask({ bookId, text }) {
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(() => taskTitleFrom(text));
  const [state, setState] = useState(/** @type {null | { kind: 'made' | 'error', id?: string, text: string }} */ (null));
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const { status, json } = await sendRequest(createTaskRequest(bookId, { title: title.trim(), notes: text }));
    setBusy(false);
    if (status === 201) {
      setState({ kind: 'made', id: json?.id, text: 'Task made. Your text was not changed.' });
      setOpen(false);
    } else setState({ kind: 'error', text: explainTaskFailure(status, json) });
  }
  return (
    <div className="ai-finding-task">
      {!open && (
        <button type="button" className="btn" aria-label={`Make a task: ${taskTitleFrom(text)}`} onClick={() => setOpen(true)}>
          Make a task
        </button>
      )}
      {open && (
        <div className="ai-field">
          <label className="ai-label">
            Task title
            <input type="text" value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className="ai-actions">
            <button type="button" className="btn btn-primary" disabled={busy || title.trim() === ''} onClick={save}>
              Save task
            </button>
            <button type="button" className="btn" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {state && (
        <p className={state.kind === 'error' ? 'error' : 'muted'} role={state.kind === 'error' ? 'alert' : 'status'}>
          {state.text}
          {state.id && (
            <>
              {' '}
              <Link to={tasksPageHref(bookId, state.id)}>Open it</Link>
            </>
          )}
        </p>
      )}
    </div>
  );
}

/**
 * What a review found. Evidence names the object and links to it; a ref the server did not have in the context is struck through and says so. Lines the reply
 * had that were not findings are shown as plain text. Nothing here is written to the book.
 * @param {{ bookId: string, result: any, refs?: { ref: string, title: string | null }[] }} props
 */
export function FindingsList({ bookId, result, refs = [] }) {
  const { findings, unparsed } = findingsView(result, bookId, refs);
  return (
    <div className="ai-findings">
      {findings.length === 0 ? (
        <p className="muted">The review found nothing it could cite.</p>
      ) : (
        <ul className="ai-finding-list" aria-label="Findings">
          {findings.map((f) => (
            <li key={f.key} className="ai-finding" data-confidence={f.confidence}>
              <p>
                {f.text} <span className="badge">Confidence: {f.confidence}</span>
              </p>
              {f.noSource && <p className="muted">No source in the context</p>}
              {f.evidence.length > 0 && (
                <ul className="ai-evidence" aria-label="Evidence">
                  {f.evidence.map((e) => (
                    <li key={e.ref}>
                      {e.cited && e.href ? (
                        <Link to={e.href} aria-label={`Evidence: ${e.title}`}>
                          {e.title}
                        </Link>
                      ) : e.cited ? (
                        <span>{e.title}</span>
                      ) : (
                        <>
                          <del>{e.title}</del> <span className="muted">not in the context</span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <MakeFindingTask bookId={bookId} text={f.text} />
            </li>
          ))}
        </ul>
      )}
      {unparsed.length > 0 && (
        <div className="ai-unparsed">
          <p className="muted">Other lines of the reply:</p>
          {unparsed.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      )}
    </div>
  );
}

/** The recent runs, as a table. @param {{ runs: any[] }} props */
export function RunsTable({ runs }) {
  if (runs.length === 0) return <p className="muted">No runs yet.</p>;
  return (
    <table className="ai-files ai-runs">
      <caption className="sr-only">Recent AI runs</caption>
      <thead>
        <tr>
          <th scope="col">When</th>
          <th scope="col">Task</th>
          <th scope="col">Prompt or role</th>
          <th scope="col">Model</th>
          <th scope="col">Tokens</th>
          <th scope="col">Outcome</th>
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => {
          const row = runRow(r);
          return (
            <tr key={row.id}>
              <td>{row.time}</td>
              <td>{row.task}</td>
              <td>{row.what}</td>
              <td>{row.model}</td>
              <td data-estimated={row.estimated ? 'true' : 'false'}>{row.tokens}</td>
              <td>
                {row.outcome}
                {row.findings ? `, ${row.findings}` : ''}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
