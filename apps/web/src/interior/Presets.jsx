import { useState } from 'react';
import { useWorkspace } from '../platform/WorkspaceContext.jsx';
import { deletePreset, presetsOf, savePreset } from '../platform/workspace-state.js';
import { presetChanges, presetFromLayout } from './presets.js';
import './presets.css';

/**
 * The interior presets of the author (not of one book): "Save as preset…" keeps the settings on the page under a name; "Apply preset" asks first, naming each setting that would change, then calls `onApply(interior)`.
 * @param {{ layout: Record<string, any>, problems?: { field: string, message: string }[], onApply: (interior: Record<string, any>) => void }} props
 */
export function PresetsPanel({ layout, problems = [], onApply }) {
  const { workspace, update } = useWorkspace();
  const presets = presetsOf(workspace);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [choice, setChoice] = useState('');
  const [confirm, setConfirm] = useState(/** @type {{ preset: { id: string, name: string, interior: Record<string, any> }, changes: ReturnType<typeof presetChanges> } | null} */ (null));
  const [note, setNote] = useState(/** @type {string | null} */ (null));
  const selected = presets.find((p) => p.id === choice) ?? null;
  const settings = presetFromLayout(layout);

  function save(/** @type {import('react').FormEvent} */ e) {
    e.preventDefault();
    if (!settings || name.trim() === '') return;
    const before = presetsOf(workspace);
    const id = `p-${Math.random().toString(36).slice(2, 10)}`;
    const next = savePreset(workspace, name, settings, id);
    const stored = presetsOf(next).find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
    if (!stored || next === workspace) {
      setNote('The preset could not be saved. You may have reached the limit of saved presets.');
      return;
    }
    update((s) => savePreset(s, name, settings, id));
    setNote(before.some((p) => p.id === stored.id) ? `Preset ${stored.name} was updated.` : `Preset ${stored.name} was saved.`);
    setChoice(stored.id);
    setSaving(false);
    setName('');
  }

  function ask() {
    if (!selected) return;
    setNote(null);
    setConfirm({ preset: selected, changes: presetChanges(layout, selected.interior) });
  }

  return (
    <section className="interior-presets" aria-labelledby="interior-presets-h">
      <h2 id="interior-presets-h" className="interior-presets-h">
        Presets
      </h2>
      <p className="secondary field-hint">Your presets are yours, for every book. A preset holds the page look: trim, font, spacing, margins, chapter starts, scene breaks, running heads and page numbers. The copyright, dedication and about-the-author texts stay with the book.</p>
      {saving ? (
        <form className="interior-presets-row" onSubmit={save}>
          <label className="sr-only" htmlFor="interior-preset-name">
            Preset name
          </label>
          <input id="interior-preset-name" type="text" maxLength={60} placeholder="Preset name" value={name} autoFocus onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn btn-primary" disabled={name.trim() === '' || !settings}>
            Save preset
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setSaving(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <p>
          <button
            type="button"
            className="btn"
            disabled={!settings || problems.length > 0}
            onClick={() => {
              setNote(null);
              setSaving(true);
            }}
          >
            Save as preset…
          </button>
        </p>
      )}
      {presets.length > 0 && (
        <div className="interior-presets-row">
          <label className="sr-only" htmlFor="interior-preset-choice">
            Preset to apply
          </label>
          <select
            id="interior-preset-choice"
            value={choice}
            onChange={(e) => {
              setChoice(e.target.value);
              setConfirm(null);
              setNote(null);
            }}
          >
            <option value="">Choose a preset</option>
            {presets.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn" disabled={!selected} onClick={ask}>
            Apply preset
          </button>
          <button
            type="button"
            className="btn btn-quiet"
            disabled={!selected}
            onClick={() => {
              if (!selected) return;
              update((s) => deletePreset(s, selected.id));
              setChoice('');
              setConfirm(null);
              setNote(`Preset ${selected.name} was deleted.`);
            }}
          >
            Delete preset
          </button>
        </div>
      )}
      {confirm && (
        <div role="group" aria-label={`Apply the preset ${confirm.preset.name}`} className="interior-presets-confirm">
          {confirm.changes.length === 0 ? (
            <p>This book already has the settings of {confirm.preset.name}. Nothing would change.</p>
          ) : (
            <>
              <p>Applying {confirm.preset.name} will change these settings of this book:</p>
              <ul>
                {confirm.changes.map((c) => (
                  <li key={c.key}>
                    {c.label}: {c.from}, to {c.to}
                  </li>
                ))}
              </ul>
            </>
          )}
          <p>
            {confirm.changes.length > 0 && (
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  onApply(confirm.preset.interior);
                  setNote(`Preset ${confirm.preset.name} was applied.`);
                  setConfirm(null);
                }}
              >
                Apply to this book
              </button>
            )}{' '}
            <button type="button" className="btn btn-quiet" onClick={() => setConfirm(null)}>
              {confirm.changes.length > 0 ? 'Cancel' : 'Close'}
            </button>
          </p>
        </div>
      )}
      {note && (
        <p role="status" className="secondary">
          {note}
        </p>
      )}
    </section>
  );
}
