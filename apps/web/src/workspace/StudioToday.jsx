// AI Studio's landing view: where the book stands in the Story Engine, the next action (continue with the agent, or copy a prompt for Claude), the gate to confirm,
// what needs the author, and the agent's recent runs. Presentational: WorkspaceView.jsx fetches and writes, so a test can render every state from fixtures.
import { useEffect, useRef, useState } from 'react';
import { Link } from '../router.jsx';
import { UndoRunDialog } from './UndoRun.jsx';
import { attentionItems, claudePrompt, nextAction, recentRuns } from './studio-model.js';

/**
 * "Copy Claude prompt": copies the instruction with the clipboard; when the browser refuses (or has none) the text is shown in a read-only box, selected, to copy by hand.
 * @param {{ text: string }} props
 */
export function CopyPrompt({ text }) {
  const [state, setState] = useState(/** @type {'idle' | 'copied' | 'manual'} */ ('idle'));
  const area = useRef(/** @type {HTMLTextAreaElement | null} */ (null));
  useEffect(() => {
    if (state === 'manual') area.current?.select();
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      setState('manual');
    }
  }
  return (
    <>
      <button type="button" className="btn" onClick={copy}>
        Copy Claude prompt
      </button>
      {state === 'copied' && (
        <span role="status" className="muted aw-today-copied">
          Copied.
        </span>
      )}
      {state === 'manual' && (
        <div className="aw-today-manual">
          <label htmlFor="aw-prompt-text" className="muted">
            Copy this into Claude:
          </label>
          <textarea id="aw-prompt-text" ref={area} className="aw-today-prompt" readOnly rows={4} value={text} onFocus={(e) => e.target.select()} />
        </div>
      )}
    </>
  );
}

/**
 * @param {{ bookId: string, title: string, engine: any | null, readOnly?: boolean, busy?: boolean, running?: boolean, agentAvailable?: boolean, openSuggestions?: number,
 *   runs?: { runs?: any[] } | null, error?: string | null, message?: string | null, readerToggle?: import('react').ReactNode,
 *   onContinue?: () => void, onRefresh?: () => void, onSetup?: () => void, onGate?: (g: { stage: string, action: 'confirm' }) => void,
 *   onUndoRun?: ((runId: string) => Promise<{ status: number, json: any }>) | null }} props
 * `onUndoRun` (ADR 0017): sends "Undo this run"; without it, or for a reader, a finished run has no Undo button
 * `engine`: the GET /engine answer, null while it loads; `runs`: the GET /agent/runs answer, null when the agent is not available (the list is left out then)
 */
export function StudioToday({ bookId, title, engine, readOnly = false, busy = false, running = false, agentAvailable = false, openSuggestions = 0, runs = null, error = null, message = null, readerToggle = null, onContinue = () => {}, onRefresh = () => {}, onSetup = () => {}, onGate = () => {}, onUndoRun = null }) {
  const [undoing, setUndoing] = useState(/** @type {any} */ (null));
  const next = nextAction(engine, { agentAvailable, readOnly });
  const items = attentionItems({ bookId, engine, openSuggestions });
  const rows = runs ? recentRuns(runs, engine) : null;
  const heading = engine === null ? 'Today' : next.setUp ? (next.stageLabel ?? 'Story Engine') : 'Story Engine is not set up';
  return (
    <section className="aw-today" aria-labelledby="aw-today-h">
      <header className="aw-today-head">
        <div>
          <p className="aw-today-kicker">Today · {title}</p>
          <h1 id="aw-today-h">{heading}</h1>
          {engine !== null && next.setUp && <p className="muted aw-today-stage">{next.progressText}</p>}
        </div>
        <div className="aw-today-actions">
          {engine !== null && next.setUp && (
            <button type="button" className="btn" disabled={busy} onClick={onRefresh}>
              Refresh
            </button>
          )}
          {readerToggle}
        </div>
      </header>
      {error && (
        <p role="alert" className="error aw-today-note">
          {error}
        </p>
      )}
      {message && (
        <p role="status" className="muted aw-today-note">
          {message}
        </p>
      )}
      {engine === null ? (
        <p className="muted aw-today-note">Loading&hellip;</p>
      ) : !next.setUp ? (
        <div className="aw-today-card">
          <p className="muted">The Story Engine takes the book from the idea to a finished draft, stage by stage. Nothing is set up for this book yet.</p>
          {!readOnly && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onSetup}>
              Set up Story Engine docs
            </button>
          )}
        </div>
      ) : (
        <>
          <section className="aw-today-card aw-next" aria-labelledby="aw-next-h">
            <h2 id="aw-next-h">Next action</h2>
            {!next.stageLabel && <p>No stage is in progress.</p>}
            <div className="aw-today-actions">
              {next.canContinue && (
                <button type="button" className="btn btn-primary" disabled={running || busy} onClick={onContinue}>
                  Continue with the agent
                </button>
              )}
              <CopyPrompt text={claudePrompt({ title, bookId, stageId: next.stageId, stageLabel: next.stageLabel })} />
            </div>
            {running && <p className="muted aw-today-note">The agent is working on this book now.</p>}
            {!agentAvailable && <p className="muted aw-today-note">The in-app agent is not available here. Copy the prompt to carry on in Claude.</p>}
          </section>
          {next.gate && (
            <section className="aw-today-card aw-gate" aria-labelledby="aw-gate-h">
              <h2 id="aw-gate-h">Gate approval</h2>
              <p>{next.gate.note}</p>
              <button type="button" className="btn" disabled={busy} aria-label={`Confirm ${next.gate.label}`} onClick={() => onGate({ stage: next.gate.stage, action: 'confirm' })}>
                Confirm
              </button>
            </section>
          )}
        </>
      )}
      <section className="aw-today-card" aria-labelledby="aw-attention-h">
        <h2 id="aw-attention-h">Needs your attention</h2>
        {items.length === 0 ? (
          <p className="muted">Nothing needs you right now.</p>
        ) : (
          <ul className="aw-today-list">
            {items.map((i) => (
              <li key={i.key}>{i.href ? <Link to={i.href}>{i.text}</Link> : i.text}</li>
            ))}
          </ul>
        )}
      </section>
      {rows && (
        <section className="aw-today-card" aria-labelledby="aw-runs-h">
          <h2 id="aw-runs-h">Recent runs</h2>
          {rows.length === 0 ? (
            <p className="muted">The agent has not run on this book yet.</p>
          ) : (
            <ul className="aw-today-list aw-runs">
              {rows.map((r) => (
                <li key={r.id} data-status={r.status}>
                  <strong>{r.statusText}</strong>
                  {[r.stage, r.when, r.duration, r.cost].filter(Boolean).map((part, i) => (
                    <span key={i} className="muted">
                      {' · '}
                      {part}
                    </span>
                  ))}
                  {r.canUndo && onUndoRun && !readOnly && (
                    <button type="button" className="btn btn-small aw-run-undo" aria-label={`Undo this run: ${[r.stage, r.when].filter(Boolean).join(', ') || r.id}`} onClick={() => setUndoing(r)}>
                      Undo this run
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {undoing && onUndoRun && <UndoRunDialog run={undoing} onUndo={onUndoRun} onClose={() => setUndoing(null)} />}
    </section>
  );
}
