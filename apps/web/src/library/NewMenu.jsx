import { useState } from 'react';
import { ChevronDownIcon } from '../shell/icons.jsx';

/**
 * The "New" menu button of My Library: New book, New series and (when this library can switch) Open folder.
 * @param {{ canSwitch: boolean, onChoose: (dialog: 'new' | 'new-series' | 'open') => void }} props
 */
export function NewMenu({ canSwitch, onChoose }) {
  const [open, setOpen] = useState(false);
  const pick = (what) => {
    setOpen(false);
    onChoose(what);
  };
  return (
    <div
      className="lp-menu"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          setOpen(false);
          e.currentTarget.querySelector('.lp-menu-button')?.focus();
        }
      }}
    >
      <button type="button" className="btn btn-primary lp-menu-button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        New <ChevronDownIcon />
      </button>
      {open && (
        <ul className="lp-menu-list" role="menu" aria-label="Start something new">
          <li role="none">
            <button type="button" role="menuitem" onClick={() => pick('new')}>New book…</button>
          </li>
          <li role="none">
            <button type="button" role="menuitem" onClick={() => pick('new-series')}>New series…</button>
          </li>
          {canSwitch && (
            <li role="none">
              <button type="button" role="menuitem" onClick={() => pick('open')}>Open folder…</button>
            </li>
          )}
        </ul>
      )}
    </div>
  );
}
