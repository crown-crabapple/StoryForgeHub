// The confirm-before-run panel of AI Studio: shown before the first run of a conversation and from Today's "Continue with the agent". It says what the agent may change,
// where it runs, and lets the author pick the model, a time limit and a spend limit; Start sends the message with those limits, Cancel sends nothing.
// Presentational: WorkspaceView.jsx fetches GET /agent/preview and does the sending, so a test can render it from a fixture.
import { useId, useState } from 'react';
import { Dialog } from '../shell/Dialog.jsx';
import { modelOptions } from './model.js';
import { abilityLines, budgetFromValue, budgetValue, defaultLimits, limitChoices, whereItRuns } from './studio-model.js';

/** @param {string} text */
const short = (text) => (text.length > 200 ? `${text.slice(0, 199).trimEnd()}…` : text);

/**
 * The form once the preview is known (its own component, so the selects start from the preview's defaults).
 * @param {{ preview: any, model: string, remembered: { minutes?: number, budget_usd?: number | null } | null, text: string, busy: boolean, onStart: (choice: { model: string, limits: { minutes: number, budget_usd: number | null } }) => void, onCancel: () => void }} props
 */
function RunForm({ preview, model: current, remembered, text, busy, onStart, onCancel }) {
  const modelId = useId();
  const minutesId = useId();
  const budgetId = useId();
  const models = modelOptions(preview.models);
  const choices = limitChoices(preview);
  const start = defaultLimits(preview, remembered);
  const [model, setModel] = useState(models.some((m) => m.id === current) ? current : (preview.default_model ?? models[0]?.id ?? ''));
  const [minutes, setMinutes] = useState(start.minutes);
  const [budget, setBudget] = useState(/** @type {number | null} */ (start.budget_usd));
  const working = preview.running != null;
  return (
    <>
      <h2>Start the agent</h2>
      {text && (
        <p className="aw-confirm-ask">
          It will be asked: <q>{short(text)}</q>
        </p>
      )}
      <dl className="aw-confirm-facts">
        <dt>What it can change</dt>
        <dd>
          <ul>
            {abilityLines(preview).map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </dd>
        <dt>Where it runs</dt>
        <dd>{whereItRuns(preview.engine_dir)}</dd>
      </dl>
      {working && (
        <p role="alert" className="error">
          The agent is already working on this book. Wait for it to finish, or stop it first.
        </p>
      )}
      <div className="aw-confirm-fields">
        {models.length > 0 && (
          <div className="field">
            <label htmlFor={modelId}>Model</label>
            <select id={modelId} value={model} onChange={(e) => setModel(e.target.value)}>
              {models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor={minutesId}>Time limit</label>
          <select id={minutesId} value={String(minutes)} onChange={(e) => setMinutes(Number(e.target.value))}>
            {choices.minutes.map((c) => (
              <option key={c.value} value={String(c.value)}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor={budgetId}>Spend limit</label>
          <select id={budgetId} value={budgetValue(budget)} onChange={(e) => setBudget(budgetFromValue(e.target.value))}>
            {choices.budgets.map((c) => (
              <option key={budgetValue(c.value)} value={budgetValue(c.value)}>
                {c.label}
              </option>
            ))}
          </select>
        </div>
      </div>
      <p className="muted aw-confirm-note">The run stops by itself when it reaches either limit. What it did so far is kept.</p>
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={busy || working} onClick={() => onStart({ model, limits: { minutes, budget_usd: budget } })}>
          Start
        </button>
      </div>
    </>
  );
}

/**
 * @param {{ preview: any | null, loading?: boolean, model?: string, remembered?: { minutes?: number, budget_usd?: number | null } | null, text?: string, busy?: boolean,
 *   onStart: (choice: { model: string, limits: { minutes: number, budget_usd: number | null } }) => void, onCancel: () => void }} props
 * `preview`: the GET /agent/preview answer (null while it loads or when the server has no agent); `model`: the model picked in the composer; `remembered`: the viewer's last limits; `text`: the message that will be sent
 */
export function RunConfirm({ preview, loading = false, model = '', remembered = null, text = '', busy = false, onStart, onCancel }) {
  const ready = preview !== null && preview.available === true;
  return (
    <Dialog label="Start the agent" onClose={onCancel} className="aw-confirm">
      {ready ? (
        <RunForm preview={preview} model={model} remembered={remembered} text={text} busy={busy} onStart={onStart} onCancel={onCancel} />
      ) : (
        <>
          <h2>Start the agent</h2>
          {loading && preview === null ? <p className="muted">Checking what the agent can do&hellip;</p> : <p role="alert">{preview?.reason ?? 'The agent is not available right now.'}</p>}
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
