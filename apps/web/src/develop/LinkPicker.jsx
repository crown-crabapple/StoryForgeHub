// A small picker for links: the chosen ones as removable chips, and a select that adds one from what the Studio already loaded (Codex entries and ideas).
import { useId } from 'react';
import { linkLabel } from './model.js';

/**
 * @param {{ label: string, options: { id: string, label: string, kind: 'entry' | 'idea' }[], value: string[], disabled?: boolean, onChange: (next: string[]) => void }} props
 */
export function LinkPicker({ label, options, value, disabled = false, onChange }) {
  const id = useId();
  const free = options.filter((o) => !value.includes(o.id));
  return (
    <div className="dv-links">
      <span className="form-label" id={`${id}-l`}>
        {label}
      </span>
      {value.length > 0 && (
        <ul className="dv-chips" aria-labelledby={`${id}-l`}>
          {value.map((ref) => (
            <li key={ref} className="sf-chip">
              {linkLabel(options, ref)}
              <button type="button" className="dv-chip-x" disabled={disabled} aria-label={`Remove link ${linkLabel(options, ref)}`} onClick={() => onChange(value.filter((v) => v !== ref))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      {free.length > 0 && (
        <select
          aria-label={`Add to ${label.toLowerCase()}`}
          disabled={disabled}
          value=""
          onChange={(e) => {
            if (e.target.value) onChange([...value, e.target.value]);
          }}
        >
          <option value="">Add a link…</option>
          {['entry', 'idea'].map((kind) => {
            const group = free.filter((o) => o.kind === kind);
            return group.length > 0 ? (
              <optgroup key={kind} label={kind === 'entry' ? 'Codex entries' : 'Ideas'}>
                {group.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </optgroup>
            ) : null;
          })}
        </select>
      )}
    </div>
  );
}
