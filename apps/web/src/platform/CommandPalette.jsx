// The command palette (Ctrl/Cmd+K): a modal dialog with a search field and a listbox of commands. The logic lives in palette-model.js.
import { useEffect, useMemo, useState } from 'react';
import { Dialog } from '../shell/Dialog.jsx';
import { useShortcuts } from '../shortcuts/ShortcutsContext.jsx';
import { INPUT_ID, LISTBOX_ID, groupRows, moveActive, paletteRows } from './palette-model.js';

/**
 * Open the palette on its shortcut ('palette.open', Mod+K by default). The global listener skips key presses an editor already handled
 * (the scene editor keeps Mod+K for "Link to Codex or thread" and calls preventDefault), so the editor wins inside it.
 * @param {() => void} onOpen
 */
export function usePaletteShortcut(onOpen) {
  const { register } = useShortcuts();
  useEffect(() => register('palette.open', () => onOpen()), [register, onOpen]);
}

/**
 * @param {{
 *   open: boolean, onClose: () => void,
 *   registry: { search: Function, run: (id: string, ctx: any) => { ok: boolean, reason?: string } },
 *   ctx: any, displayShortcut?: (shortcutId: string) => string,
 * }} props
 */
export function CommandPalette({ open, onClose, registry, ctx, displayShortcut }) {
  if (!open) return null;
  return (
    <Dialog label="Command palette" onClose={onClose} className="cmdk-dialog">
      <PaletteBody onClose={onClose} registry={registry} ctx={ctx} displayShortcut={displayShortcut} />
    </Dialog>
  );
}

function PaletteBody({ onClose, registry, ctx, displayShortcut }) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const rows = useMemo(() => paletteRows(registry, query, ctx), [registry, query, ctx]);
  const index = rows.length === 0 ? -1 : Math.min(Math.max(active, 0), rows.length - 1);
  const activeRow = index === -1 ? null : rows[index];

  const activeId = activeRow ? activeRow.optionId : null;
  useEffect(() => {
    if (activeId) document.getElementById(activeId)?.scrollIntoView?.({ block: 'nearest' });
  }, [activeId]);

  const runRow = (row) => {
    if (!row || !row.enabled) return;
    const result = registry.run(row.id, ctx);
    if (result.ok) onClose();
  };

  const onKeyDown = (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      setActive(moveActive(rows, index, e.key));
    } else if (e.key === 'Tab') {
      // Focus stays in the field (the options are reached with the arrow keys); keep the dialog's own Tab trap out of it.
      e.preventDefault();
      e.stopPropagation();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      runRow(activeRow);
    }
  };

  return (
    <div className="cmdk">
      <label className="cmdk-label" htmlFor={INPUT_ID}>
        Type a command or search
      </label>
      <input
        id={INPUT_ID}
        className="cmdk-input"
        type="text"
        role="combobox"
        aria-expanded="true"
        aria-controls={LISTBOX_ID}
        aria-activedescendant={activeRow ? activeRow.optionId : undefined}
        aria-autocomplete="list"
        autoComplete="off"
        spellCheck={false}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onKeyDown={onKeyDown}
      />
      <div id={LISTBOX_ID} className="cmdk-list" role="listbox" aria-label="Commands">
        {rows.length === 0 ? (
          <p className="cmdk-empty">No matching commands</p>
        ) : (
          groupRows(rows).map((g) => (
            <div key={g.group} className="cmdk-group" role="group" aria-label={g.group}>
              <div className="cmdk-group-title" aria-hidden="true">
                {g.group}
              </div>
              {g.rows.map((row) => {
                const isActive = activeRow !== null && row.optionId === activeRow.optionId;
                return (
                  <button
                    type="button"
                    key={row.optionId}
                    id={row.optionId}
                    role="option"
                    tabIndex={-1}
                    aria-selected={isActive}
                    aria-disabled={row.enabled ? undefined : true}
                    className={`cmdk-option${isActive ? ' cmdk-active' : ''}${row.enabled ? '' : ' cmdk-disabled'}`}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => runRow(row)}
                  >
                    <span className="cmdk-option-label">{row.label}</span>
                    {!row.enabled && <span className="cmdk-reason">{row.reason}</span>}
                    {row.shortcut && displayShortcut && <kbd className="cmdk-kbd">{displayShortcut(row.shortcut)}</kbd>}
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}
