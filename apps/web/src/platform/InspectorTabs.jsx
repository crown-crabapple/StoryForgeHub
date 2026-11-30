import { useId, useRef, useState } from 'react';
import './project-card.css';

/** The tab index an arrow, Home or End key moves to from index `i` of `n` (arrows wrap), or -1 for any other key. @param {string} key @param {number} i @param {number} n */
export function nextTabIndex(key, i, n) {
  if (n === 0) return -1;
  if (key === 'ArrowRight' || key === 'ArrowDown') return (i + 1) % n;
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (i - 1 + n) % n;
  if (key === 'Home') return 0;
  if (key === 'End') return n - 1;
  return -1;
}

/**
 * An accessible tab set for inspector panels. Controlled with `value` + `onChange`, or uncontrolled (starts on the first tab).
 * Arrow keys move between tabs (wrapping), Home and End jump to the ends.
 * @param {{ label: string, tabs: { id: string, label: string, render: () => any }[], value?: string, onChange?: (id: string) => void }} props
 */
export function InspectorTabs({ label, tabs, value = undefined, onChange = undefined }) {
  const base = useId();
  const [inner, setInner] = useState(tabs[0]?.id);
  const refs = useRef(/** @type {Record<string, HTMLElement | null>} */ ({}));
  const current = value !== undefined ? value : inner;
  const active = tabs.find((t) => t.id === current) ?? tabs[0];
  if (!active) return null;
  const select = (id) => {
    if (value === undefined) setInner(id);
    onChange?.(id);
  };
  const onKeyDown = (e) => {
    const i = tabs.findIndex((t) => t.id === active.id);
    const next = nextTabIndex(e.key, i, tabs.length);
    if (next < 0) return;
    e.preventDefault();
    const id = tabs[next].id;
    select(id);
    refs.current[id]?.focus();
  };
  const tabId = (id) => `${base}-tab-${id}`;
  const panelId = (id) => `${base}-panel-${id}`;
  return (
    <div className="inspector-tabs">
      <div role="tablist" aria-label={label} className="inspector-tablist" onKeyDown={onKeyDown}>
        {tabs.map((t) => (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[t.id] = el;
            }}
            type="button"
            role="tab"
            id={tabId(t.id)}
            aria-selected={t.id === active.id}
            aria-controls={panelId(t.id)}
            tabIndex={t.id === active.id ? 0 : -1}
            className="inspector-tab"
            onClick={() => select(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" id={panelId(active.id)} aria-labelledby={tabId(active.id)} tabIndex={0} className="inspector-tabpanel">
        {active.render()}
      </div>
    </div>
  );
}
