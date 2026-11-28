// The Story Engine section of the AI Workspace: the book's pipeline stages, the gates the author confirms or reverts, and the engine's reports. Drawn from what
// GET /api/books/:b/engine answered (WorkspaceView.jsx fetches and writes), so a test can render it with fixture data. `readOnly` turns every control off.
import { useState } from 'react';
import { Link } from '../router.jsx';
import { engineBoard, reportBadge, workspaceHref } from './model.js';

const STATUS_TEXT = { confirmed: 'Confirmed', current: 'Current', todo: 'To do' };
const day = (/** @type {string | null | undefined} */ iso) => (iso ? String(iso).slice(0, 10) : '');

/**
 * @param {{ bookId: string, engine: any | null, readOnly?: boolean, busy?: boolean, error?: string | null, message?: string | null, onSetup?: () => void, onGate?: (gate: { stage: string, action: 'confirm' | 'revert', note?: string }) => void }} props
 * `engine`: the GET /api/books/:b/engine answer, null while it loads
 */
export function EngineSection({ bookId, engine, readOnly = false, busy = false, error = null, message = null, onSetup = () => {}, onGate = () => {} }) {
  const [notes, setNotes] = useState(/** @type {Record<string, string>} */ ({}));
  const notices = (
    <>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="muted">
          {message}
        </p>
      )}
    </>
  );
  if (engine === null) {
    return (
      <section aria-labelledby="ws-engine-h">
        <h2 id="ws-engine-h">Story Engine</h2>
        <p className="muted">Loading&hellip;</p>
      </section>
    );
  }
  if (!engine.set_up) {
    return (
      <section aria-labelledby="ws-engine-h">
        <h2 id="ws-engine-h">Story Engine</h2>
        {notices}
        <p className="muted">
          The Story Engine takes a book through planned stages, from the idea to a finished draft, with a gate you confirm between them and a report at each check. Its docs
          live in the <code>engine/</code> folder and are described in docs/story-engine.md. Nothing is set up for this book yet.
        </p>
        {!readOnly && (
          <button type="button" className="btn btn-primary" disabled={busy} onClick={onSetup}>
            Set up Story Engine docs
          </button>
        )}
      </section>
    );
  }
  const board = engineBoard(engine);
  const state = engine.state;
  const history = [...(state?.history ?? [])].reverse();
  const reports = engine.reports ?? [];
  return (
    <section aria-labelledby="ws-engine-h">
      <h2 id="ws-engine-h">Story Engine</h2>
      {notices}
      {engine.state_problem && (
        <p role="alert" className="error">
          The pipeline state could not be read: {engine.state_problem}{' '}
          <Link to={workspaceHref(bookId, { section: 'docs', doc: 'workspace/pipeline-state' })}>Open workspace/pipeline-state</Link>
        </p>
      )}
      {state && (
        <p>
          Current stage: <strong>{board.find((r) => r.id === state.stage)?.label ?? state.stage}</strong>. Revision cycle {state.cycle}. Last chapter drafted:{' '}
          {state.draft?.last_chapter ?? 'none'}. Acts read: {Array.isArray(state.draft?.acts_read) && state.draft.acts_read.length > 0 ? state.draft.acts_read.join(', ') : 'none'}.
        </p>
      )}

      <h3>Stages</h3>
      {board.length === 0 ? (
        <p className="muted">No stages are defined.</p>
      ) : (
        <ol className="workspace-list">
          {board.map((r) => (
            <li key={r.id} data-status={r.status}>
              {r.gate && <span aria-label="Gate">◆ </span>}
              {r.label} <span className={r.status === 'confirmed' ? 'badge' : 'badge badge-warn'}>{STATUS_TEXT[r.status]}</span>
              {!readOnly && state && r.canConfirm && (
                <>
                  {' '}
                  <input
                    type="text"
                    maxLength={200}
                    aria-label={`Note for ${r.label} (optional)`}
                    placeholder="Note (optional)"
                    value={notes[r.id] ?? ''}
                    onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                  />{' '}
                  <button type="button" className="btn btn-small" disabled={busy} aria-label={`Confirm ${r.label}`} onClick={() => onGate({ stage: r.id, action: 'confirm', note: (notes[r.id] ?? '').trim() || undefined })}>
                    Confirm
                  </button>
                </>
              )}
              {!readOnly && state && r.canRevert && (
                <>
                  {' '}
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy}
                    aria-label={`Revert ${r.label}`}
                    onClick={() => {
                      if (window.confirm(`Revert ${r.label}? This un-confirms ${r.label} and every later stage.`)) onGate({ stage: r.id, action: 'revert' });
                    }}
                  >
                    Revert
                  </button>
                </>
              )}
            </li>
          ))}
        </ol>
      )}

      <h3>History</h3>
      {history.length === 0 ? (
        <p className="muted">No gate has been confirmed or reverted yet.</p>
      ) : (
        <ul className="workspace-list">
          {history.map((h, i) => (
            <li key={`${h.date}|${h.stage}|${i}`}>
              {[day(h.date), board.find((r) => r.id === h.stage)?.label ?? h.stage, h.action, h.by, h.note].filter(Boolean).join(' · ')}
            </li>
          ))}
        </ul>
      )}

      <h3>Reports</h3>
      {reports.length === 0 ? (
        <p className="muted">No engine reports yet.</p>
      ) : (
        <table className="workspace-table">
          <caption className="sr-only">Engine reports</caption>
          <thead>
            <tr>
              <th scope="col">Report</th>
              <th scope="col">Type</th>
              <th scope="col">Chapter</th>
              <th scope="col">Verdict</th>
              <th scope="col">Blocking</th>
              <th scope="col">Warnings</th>
              <th scope="col">Questions</th>
              <th scope="col">Iteration</th>
              <th scope="col">Updated</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((r) => {
              const hd = r.header;
              const badge = reportBadge(hd);
              return (
                <tr key={r.path}>
                  <td>
                    <Link to={workspaceHref(bookId, { section: 'docs', doc: r.path })}>{r.title || r.path}</Link>
                    {r.title && <span className="muted"> {r.path}</span>}
                    {r.problem && (
                      <p role="alert" className="error">
                        {r.problem}
                      </p>
                    )}
                  </td>
                  <td>{hd?.report ?? ''}</td>
                  <td>{hd?.chapter ?? ''}</td>
                  <td>{hd ? <span className={badge.className}>{badge.text}</span> : ''}</td>
                  <td>{hd?.blocking ?? ''}</td>
                  <td>{hd?.warnings ?? ''}</td>
                  <td>{hd?.questions ?? ''}</td>
                  <td>{hd?.iteration ?? ''}</td>
                  <td>{day(r.updated_at)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
