// Settings -> Workspace -> Custom modes: the author's own modes, each made of built-in views ("My revision desk": Manuscript, Continuity, Tasks). They live in the
// author's workspace document (saved through the same update path as the rest of the workspace) and follow the module gates: a view whose module is off is not shown.
import { useId, useState } from 'react';
import { MODES, MODE_ICONS, viewLabel } from './mode-registry.js';
import { CUSTOM_MODE_ID, MODE_LIMITS, customModesOf, fitsSize, setCustomModes } from './workspace-state.js';
import { useWorkspace } from './WorkspaceContext.jsx';
import { ModeIcon } from '../shell/icons.jsx';

export const ICON_LABELS = Object.freeze({ home: 'House', bulb: 'Idea', globe: 'Globe', layers: 'Layers', pen: 'Pen', check: 'Check mark', upload: 'Upload', notes: 'Notes', search: 'Magnifier', tasks: 'Task list', timeline: 'Timeline', spark: 'Spark' });

/** The first id my-mode-<n> that no mode uses. @param {{ id: string }[]} modes */
export function newModeId(modes) {
  for (let n = 1; n <= MODE_LIMITS.modes + 1; n += 1) {
    const id = `my-mode-${n}`;
    if (CUSTOM_MODE_ID.test(id) && !modes.some((m) => m.id === id)) return id;
  }
  return `my-mode-${modes.length + 1}`;
}

/** What is wrong with a draft list, in plain words, or null when it can be saved. @param {{ label: string }[]} modes @returns {string | null} */
export function draftProblem(modes) {
  if (modes.some((m) => m.label.trim() === '')) return 'Give every mode a name. Nothing is saved until each one has a name.';
  if (modes.some((m) => m.label.trim().length > MODE_LIMITS.label)) return `A mode name can have up to ${MODE_LIMITS.label} characters.`;
  return null;
}

/**
 * The editor, from the saved modes. Each change is checked and handed to `onSave`; a draft with an empty name is held back (and says so) rather than saved, because a mode without a name is not valid.
 * @param {{ initial: { id: string, label: string, icon: string, views: string[] }[], onSave: (modes: any[]) => { ok: boolean, message?: string }, canSave?: boolean }} props
 */
export function CustomModesEditor({ initial, onSave, canSave = true }) {
  const id = useId();
  const [modes, setModes] = useState(initial);
  const [note, setNote] = useState(/** @type {string | null} */ (null));

  function commit(next) {
    setModes(next);
    const problem = draftProblem(next);
    if (problem) {
      setNote(problem);
      return;
    }
    const r = onSave(next);
    setNote(r.ok ? 'Saved.' : (r.message ?? 'Not saved.'));
  }
  const edit = (i, patch) => commit(modes.map((m, j) => (j === i ? { ...m, ...patch } : m)));
  const move = (list, at, by) => {
    const to = at + by;
    if (to < 0 || to >= list.length) return list;
    const next = [...list];
    next.splice(to, 0, ...next.splice(at, 1));
    return next;
  };

  return (
    <section aria-labelledby={`${id}-h`} className="pref-section">
      <h2 id={`${id}-h`}>Custom modes</h2>
      <p className="muted">
        A custom mode is a set of the pages StoryForge already has, such as Manuscript, Continuity and Tasks together. It appears after the built-in modes, only for you. A page whose feature is turned off is left out, and a mode with no page left is hidden.
      </p>
      {!canSave && <p className="field-warning">Your saved workspace could not be read, so changes here are kept only until you close the page.</p>}
      {modes.length === 0 && <p className="muted">You have no custom modes yet.</p>}
      <ul className="ai-profile-list">
        {modes.map((m, i) => {
          const rest = MODES.map((mode) => ({ mode, views: mode.views.filter((v) => !m.views.includes(v.key)) })).filter((g) => g.views.length > 0);
          return (
            <li key={m.id} className="ai-profile-row">
              <fieldset className="field">
                <legend>
                  <ModeIcon name={m.icon} width={14} height={14} /> {m.label.trim() === '' ? 'Unnamed mode' : m.label}
                </legend>
                <div className="field">
                  <label htmlFor={`${id}-${m.id}-label`}>Name</label>
                  <input id={`${id}-${m.id}-label`} type="text" value={m.label} maxLength={MODE_LIMITS.label} onChange={(e) => edit(i, { label: e.target.value })} autoComplete="off" />
                </div>
                <div className="field">
                  <label htmlFor={`${id}-${m.id}-icon`}>Icon</label>
                  <select id={`${id}-${m.id}-icon`} value={m.icon} onChange={(e) => edit(i, { icon: e.target.value })}>
                    {MODE_ICONS.map((n) => (
                      <option key={n} value={n}>
                        {ICON_LABELS[n] ?? n}
                      </option>
                    ))}
                  </select>
                </div>
                <p id={`${id}-${m.id}-views`}>Pages, in order:</p>
                <ol className="pref-pins" aria-labelledby={`${id}-${m.id}-views`}>
                  {m.views.map((key, v) => (
                    <li key={key}>
                      {viewLabel(key)}{' '}
                      <button type="button" className="btn btn-small" disabled={v === 0} onClick={() => edit(i, { views: move(m.views, v, -1) })} aria-label={`Move ${viewLabel(key)} up in ${m.label}`}>
                        Up
                      </button>{' '}
                      <button type="button" className="btn btn-small" disabled={v === m.views.length - 1} onClick={() => edit(i, { views: move(m.views, v, 1) })} aria-label={`Move ${viewLabel(key)} down in ${m.label}`}>
                        Down
                      </button>{' '}
                      <button type="button" className="btn btn-small" disabled={m.views.length === 1} onClick={() => edit(i, { views: m.views.filter((k) => k !== key) })} aria-label={`Remove ${viewLabel(key)} from ${m.label}`}>
                        Remove
                      </button>
                    </li>
                  ))}
                </ol>
                {m.views.length < MODE_LIMITS.views ? (
                  <div className="field">
                    <label htmlFor={`${id}-${m.id}-add`}>Add a page</label>
                    <select
                      id={`${id}-${m.id}-add`}
                      value=""
                      onChange={(e) => {
                        if (e.target.value !== '') edit(i, { views: [...m.views, e.target.value] });
                      }}
                    >
                      <option value="">Choose a page</option>
                      {rest.map((g) => (
                        <optgroup key={g.mode.id} label={g.mode.label}>
                          {g.views.map((v) => (
                            <option key={v.key} value={v.key}>
                              {v.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </div>
                ) : (
                  <p className="muted">A mode can have up to {MODE_LIMITS.views} pages.</p>
                )}
                <button type="button" className="btn" onClick={() => commit(modes.filter((_, j) => j !== i))} aria-label={`Delete the mode ${m.label.trim() === '' ? 'with no name' : m.label}`}>
                  Delete mode
                </button>
              </fieldset>
            </li>
          );
        })}
      </ul>
      <p>
        <button type="button" className="btn" disabled={modes.length >= MODE_LIMITS.modes} onClick={() => commit([...modes, { id: newModeId(modes), label: 'New mode', icon: 'spark', views: ['manuscript'] }])}>
          Add a custom mode
        </button>
        {modes.length >= MODE_LIMITS.modes && <span className="muted"> You can have up to {MODE_LIMITS.modes} custom modes.</span>}
      </p>
      <p role="status">{note}</p>
    </section>
  );
}

/** Settings -> Workspace: the editor, saving into the workspace document. */
export function CustomModesSettings() {
  const { workspace, loaded, canSave, update } = useWorkspace();
  function save(list) {
    const next = setCustomModes(workspace, list);
    if (!fitsSize(next)) return { ok: false, message: 'Your workspace is too large to save this change.' };
    update((s) => setCustomModes(s, list));
    return { ok: true };
  }
  // the editor starts from the saved modes once they have been read
  return <CustomModesEditor key={loaded ? 'loaded' : 'loading'} initial={customModesOf(workspace)} onSave={save} canSave={canSave} />;
}
