import { useState } from 'react';
import { useInStudio } from '../../platform/regions.jsx';
import { useMedia } from '../../shell/useDrawer.js';
import { STATUSES } from '../../structure/helpers.js';
import { formatCount, runFieldChange } from './model.js';
import './reference.css';

/**
 * A chip that is a real control: its label and a native select styled as a chip. The choice shows at once and gives way to the scene's own value as soon as that changes.
 * @param {{ field: string, label: string, value: string, options: { value: string, label: string }[], placeholder: string, onPick: (value: string) => void }} props
 */
function SelectChip({ field, label, value, options, placeholder, onPick }) {
  const known = options.some((o) => o.value === value);
  return (
    <label className="sf-fchip sf-fchip-control" data-field={field}>
      <span className="sf-fchip-key">{label}:</span>
      <select aria-label={label} value={value} onChange={(e) => onPick(e.target.value)}>
        {!known && <option value={value}>{value === '' ? placeholder : value}</option>}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <span className="sf-fchip-caret" aria-hidden="true">
        ▾
      </span>
    </label>
  );
}

/** A chip that only shows a value. @param {{ label: string, value: string, field?: string }} props */
function TextChip({ label, value, field = undefined }) {
  return (
    <span className="sf-fchip" data-field={field}>
      <span className="sf-fchip-key">{label}:</span> <span className="sf-fchip-value">{value}</span>
    </span>
  );
}

/**
 * The header card above the paper: "Chapter N – Scene M", the scene's title, and the chips for POV, Location, Status and the word count.
 * POV and Status change the same scene fields the inspector changes: `onChange(field, value)` does the saving (the page passes its existing save path) and answers whether it worked.
 * Location is shown, not edited: the scene's fields route only writes title, status, POV and summary, so it cannot be changed safely from here.
 * @param {{ line?: string | null, title: string, status: string, pov: string, povName?: string, povOptions: { value: string, label: string }[], location?: string | null,
 *   words: number, canEdit: boolean, onChange: (field: 'status' | 'pov', value: string) => Promise<boolean>, actions?: import('react').ReactNode }} props
 *   `actions`: controls drawn at the right of the first line (the chapter editor's "New scene").
 */
export function SceneHeader({ line = null, title, status, pov, povName = undefined, povOptions, location = null, words, canEdit, onChange, actions = null }) {
  const studio = useInStudio();
  const phone = useMedia('(max-width: 767px)');
  const [pending, setPending] = useState(/** @type {Record<string, { value: string, base: string } | null>} */ ({}));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const own = { status, pov };
  const shown = (field) => (pending[field] && pending[field].base === own[field] ? pending[field].value : own[field]);
  async function pick(field, value) {
    setError(null);
    setPending((p) => ({ ...p, [field]: { value, base: own[field] } }));
    const ok = await runFieldChange(onChange, field, value);
    if (!ok) {
      setPending((p) => ({ ...p, [field]: null }));
      setError(`${field === 'pov' ? 'POV' : 'Status'} was not changed.`);
    }
  }
  const statusOptions = STATUSES.map((s) => ({ value: s, label: s }));
  const chips = (
    <div className="sf-scene-chips">
      {canEdit ? (
        <SelectChip field="pov" label="POV" value={shown('pov')} options={povOptions} placeholder="Choose whose eyes…" onPick={(v) => pick('pov', v)} />
      ) : (
        <TextChip field="pov" label="POV" value={povName ?? (pov || 'none')} />
      )}
      {location && <TextChip field="location" label="Location" value={location} />}
      {canEdit ? (
        <SelectChip field="status" label="Status" value={shown('status')} options={statusOptions} placeholder="No status" onPick={(v) => pick('status', v)} />
      ) : (
        <TextChip field="status" label="Status" value={status || 'no status'} />
      )}
      <span className="sf-fchip sf-fchip-words" data-field="words">
        <span className="sf-fchip-key">Words:</span> <span className="sf-fchip-value">{formatCount(words)}</span>
      </span>
    </div>
  );
  return (
    <header className="sf-scene-head" aria-label="Scene">
      {(line || actions) && (
        <div className="sf-scene-linerow">
          <p className="sf-scene-line">{line}</p>
          {actions}
        </div>
      )}
      <h1 className="sf-scene-title">{title || 'Untitled scene'}</h1>
      {studio && phone ? (
        <details className="studio-metadata">
          <summary>{[povName || pov, shown('status')].filter(Boolean).join(' · ') || 'Scene details'} ▾</summary>
          {chips}
        </details>
      ) : chips}
      {error && (
        <p className="error sf-scene-error" role="alert">
          {error}
        </p>
      )}
    </header>
  );
}
