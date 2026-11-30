// Project Home: "Milestone progress", the six stages of the book as a stepper (v3 Phase 9 M1). Clicking a stage opens a small editor (Done, Done on, Target date); Save sends the whole map.
import { useId, useState } from 'react';
import { Card } from './parts.jsx';
import { STAGES, draftProblems, stageDraft, stepperModel, toggleDone, todayIso, withStage } from './plan-model.js';

/** @param {{ stage: { key: string, label: string }, milestones: any, saving: boolean, message: string | null, onSave: (key: string, draft: { done: boolean, done_at: string, target: string }) => void, onCancel: () => void }} props */
export function StageEditor({ stage, milestones, saving, message, onSave, onCancel }) {
  const id = useId();
  const [draft, setDraft] = useState(() => stageDraft(milestones, stage.key));
  const problems = draftProblems(draft);
  const invalid = Object.keys(problems).length > 0;
  return (
    <form
      className="home-stage-editor"
      aria-label={`Edit ${stage.label}`}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!invalid && !saving) onSave(stage.key, draft);
      }}
    >
      <h3 className="home-sub">{stage.label}</h3>
      <label className="home-stage-check">
        <input type="checkbox" checked={draft.done} onChange={(e) => setDraft((d) => toggleDone(d, e.target.checked, todayIso()))} />
        <span>Done</span>
      </label>
      {draft.done && (
        <div className="field">
          <label htmlFor={`${id}-done-at`}>Done on</label>
          <input id={`${id}-done-at`} type="date" value={draft.done_at} aria-invalid={problems.done_at ? 'true' : undefined} onChange={(e) => setDraft((d) => ({ ...d, done_at: e.target.value }))} />
          {problems.done_at && <p className="field-error">{problems.done_at}</p>}
        </div>
      )}
      <div className="field">
        <label htmlFor={`${id}-target`}>Target date</label>
        <input id={`${id}-target`} type="date" value={draft.target} aria-invalid={problems.target ? 'true' : undefined} onChange={(e) => setDraft((d) => ({ ...d, target: e.target.value }))} />
        {problems.target && <p className="field-error">{problems.target}</p>}
      </div>
      {message && (
        <p role="alert" className="field-error">
          {message}
        </p>
      )}
      <div className="home-stage-actions">
        <button type="submit" className="btn btn-primary" disabled={invalid || saving}>
          {saving ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * The card. `milestones` is the book summary's map (or null); `state` the read of the book (the card says "Loading" or "Not available" for it). `onSave(map)` sends the whole map and
 * resolves { ok, message }; `readOnly` (a viewer) shows the stepper without the editor. `initialOpen` (tests only) opens the editor of a stage.
 * @param {{ milestones: any, state: any, readOnly?: boolean, initialOpen?: string | null, onSave?: (map: Record<string, any>) => Promise<{ ok: boolean, message?: string }> }} props
 */
export function MilestoneCard({ milestones, state, readOnly = false, initialOpen = null, onSave = async () => ({ ok: false }) }) {
  const steps = stepperModel(milestones);
  const [open, setOpen] = useState(/** @type {string | null} */ (initialOpen));
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(/** @type {string | null} */ (null));
  const stage = STAGES.find((s) => s.key === open) ?? null;
  async function save(/** @type {string} */ key, /** @type {{ done: boolean, done_at: string, target: string }} */ draft) {
    setSaving(true);
    setMessage(null);
    const r = await onSave(withStage(milestones, key, draft));
    setSaving(false);
    if (r.ok) setOpen(null);
    else setMessage(r.message ?? 'The milestones could not be saved.');
  }
  function toggle(/** @type {string} */ key) {
    setOpen(open === key ? null : key);
    setMessage(null);
  }
  return (
    <Card id="milestones" title="Milestone progress" state={state}>
      <ol className="home-steps" aria-label="Milestones">
        {steps.map((s) => {
          const inner = (
            <>
              <span className="home-step-mark" aria-hidden="true">
                {s.state === 'done' ? '✓' : ''}
              </span>
              <span className="home-step-label">{s.label}</span>
              {s.state === 'done' && <span className="sr-only"> (done)</span>}
              <span className="home-step-date">{s.date ? (s.dateKind === 'target' ? `Target ${s.date}` : s.date) : ''}</span>
            </>
          );
          return (
            <li key={s.key} className="home-step" data-state={s.state} aria-current={s.state === 'current' ? 'step' : undefined}>
              {readOnly ? (
                <span className="home-step-body">{inner}</span>
              ) : (
                <button type="button" className="home-step-body home-step-button" aria-expanded={open === s.key} onClick={() => toggle(s.key)}>
                  {inner}
                </button>
              )}
            </li>
          );
        })}
      </ol>
      {!readOnly && stage && <StageEditor key={stage.key} stage={stage} milestones={milestones} saving={saving} message={message} onSave={save} onCancel={() => setOpen(null)} />}
    </Card>
  );
}
