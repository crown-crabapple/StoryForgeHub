// The left column of the AI Workspace: the book, the Story Engine's stages in groups (each with its agent, the current one with a Continue card and the gate
// buttons), and a compact list of the workspace's other sections. Presentational: WorkspaceView.jsx fetches and writes. Below 768 px the column folds behind a button.
import { useId, useRef, useState } from 'react';
import { useCurrentInView } from './WorkspaceShell.jsx';
import { Link } from '../router.jsx';
import { agentHue, groupStages, stageProgress } from './agent-model.js';
import { engineBoard, workspaceHref } from './model.js';

const StageIcon = ({ status }) => (
  <span className="aw-stage-icon" aria-hidden="true">
    {status === 'confirmed' ? (
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" focusable="false">
        <path d="M20 6 9 17l-5-5" />
      </svg>
    ) : status === 'current' ? (
      <svg width="8" height="8" viewBox="0 0 24 24" fill="currentColor" focusable="false">
        <path d="M6 4.5v15l13-7.5-13-7.5Z" />
      </svg>
    ) : null}
  </span>
);
const STATUS_WORDS = { confirmed: 'confirmed', current: 'current stage', todo: 'to do' };

/** The dot beside an agent's name; its colour comes from the theme's own tokens. @param {{ name: string }} props */
export const AgentDot = ({ name }) => <i className="aw-dot" data-hue={agentHue(name)} aria-hidden="true" />;

/**
 * @param {{ bookId: string, title: string, levelLabel?: string | null, words?: number | null, engine: any | null, links: { key: string, label: string, chip?: string, state?: string }[], section: string,
 *   readOnly?: boolean, busy?: boolean, running?: boolean, error?: string | null, message?: string | null, onSetup?: () => void, onGate?: (g: { stage: string, action: 'confirm' | 'revert' }) => void, onContinue?: () => void }} props
 * `engine`: the GET /engine answer, null while it loads; `links`: the sections under "Workspace"; `section`: the open one ('chat' for the conversation)
 */
export function AgentPipeline({ bookId, title, levelLabel = null, words = null, engine, links, section, readOnly = false, busy = false, running = false, error = null, message = null, onSetup = () => {}, onGate = () => {}, onContinue = () => {} }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const nav = useRef(/** @type {HTMLElement | null} */ (null));
  useCurrentInView(nav, section);
  const board = engineBoard(engine);
  const progress = stageProgress(board);
  const groups = groupStages(board);
  const state = engine?.state ?? null;
  return (
    <>
      <nav ref={nav} aria-label="AI Studio sections" className="aw-links">
        <ul>
          {links.map((l) => (
            <li key={l.key}>
              <Link to={workspaceHref(bookId, { section: l.key })} className="aw-link" aria-current={l.key === section ? 'page' : undefined} data-state={l.state}>
                <span>{l.label}</span>
                {l.chip && <span className="aw-link-chip">{l.chip}</span>}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <aside className="aw-pipeline" aria-label="AI pipeline" data-open={open ? 'true' : 'false'}>
        <div className="aw-book">
          <p className="aw-book-title">{title}</p>
          <p className="aw-book-meta">
            {levelLabel && <span className="aw-chip">{levelLabel}</span>}
            {typeof words === 'number' && <span>{words.toLocaleString('en-US')} words</span>}
          </p>
          <button type="button" className="aw-pipeline-toggle btn btn-small" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((o) => !o)}>
            Pipeline · {progress.text}
          </button>
        </div>
        <div className="aw-pipeline-body" id={bodyId}>
          <div className="aw-pipe-head">
            <span>Pipeline</span>
            <span>{engine?.set_up ? progress.text : ''}</span>
          </div>
          {engine?.set_up && progress.total > 0 && (
            <span className="aw-bar" role="progressbar" aria-label="Pipeline" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.index ?? 0} aria-valuetext={progress.text}>
              <span className="aw-bar-fill" style={{ width: `${Math.round(((progress.index ?? 0) / progress.total) * 100)}%` }} />
            </span>
          )}
          {error && (
            <p role="alert" className="error aw-note">
              {error}
            </p>
          )}
          {message && (
            <p role="status" className="muted aw-note">
              {message}
            </p>
          )}
          {engine === null ? (
            <p className="muted aw-note">Loading&hellip;</p>
          ) : !engine.set_up ? (
            <div className="aw-note">
              <p className="muted">The Story Engine takes the book from the idea to a finished draft, stage by stage. Nothing is set up for this book yet.</p>
              {!readOnly && (
                <button type="button" className="btn btn-primary" disabled={busy} onClick={onSetup}>
                  Set up Story Engine docs
                </button>
              )}
            </div>
          ) : (
            <>
              {engine.state_problem && (
                <p role="alert" className="error aw-note">
                  The pipeline state could not be read: {engine.state_problem}
                </p>
              )}
              {groups.map((g) => (
                <div key={g.key} className="aw-group" role="group" aria-label={g.label}>
                  <p className="aw-group-label" aria-hidden="true">
                    {g.label}
                  </p>
                  <ol className="aw-stages">
                    {g.rows.map((r) => (
                      <li key={r.id} className="aw-stage" data-status={r.status}>
                        <div className="aw-stage-row">
                          <StageIcon status={r.status} />
                          <span className="aw-stage-name">{r.label}</span>
                          <span className="aw-agent">
                            <AgentDot name={r.agent} />
                            {r.agent}
                          </span>
                          <span className="sr-only">, {STATUS_WORDS[r.status]}</span>
                        </div>
                        {r.status === 'current' && (
                          <div className="aw-stage-card">
                            <p className="aw-stage-card-text">
                              {running ? 'The agent is working' : r.gate ? 'Gate stage' : 'Current stage'}
                              {state && r.id === 'S4' && state.draft?.last_chapter != null ? ` · chapter ${state.draft.last_chapter} drafted` : ''}
                            </p>
                            {!readOnly && (
                              <>
                                <button type="button" className="btn btn-primary aw-continue" disabled={running || busy} onClick={onContinue}>
                                  Continue
                                </button>
                                {r.canConfirm && (
                                  <button type="button" className="btn btn-small" disabled={busy} aria-label={`Confirm ${r.label}`} onClick={() => onGate({ stage: r.id, action: 'confirm' })}>
                                    Confirm
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        )}
                        {!readOnly && state && r.canRevert && r.gate && (
                          <button
                            type="button"
                            className="btn btn-small aw-revert"
                            disabled={busy}
                            aria-label={`Revert ${r.label}`}
                            onClick={() => {
                              if (window.confirm(`Revert ${r.label}? This un-confirms ${r.label} and every later stage.`)) onGate({ stage: r.id, action: 'revert' });
                            }}
                          >
                            Revert
                          </button>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </>
          )}
        </div>
      </aside>
    </>
  );
}
