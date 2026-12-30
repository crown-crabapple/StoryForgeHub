// The Reference panel beside the manuscript paper: a pinned Codex entry as a card ("Reference"), the open scene's author notes ("Notes"), and the focus timer.
// It reads the workspace's pins and GET /entries/:id; it writes nothing except unpinning (the same workspace update the explorer's Pinned list uses).
import { parseRef } from '@storyforge/format/story-ref';
import { useContext, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ShellRegionsContext } from '../../platform/regions.jsx';
import { useApi } from '../../api.js';
import { codexHref } from '../../codex/model.js';
import { entryUrl } from '../../codex/requests.js';
import { EntryPortrait } from '../../platform/EntryPortrait.jsx';
import { InspectorTabs } from '../../platform/InspectorTabs.jsx';
import { useWorkspace } from '../../platform/WorkspaceContext.jsx';
import { pinsOf, unpinRef } from '../../platform/workspace-state.js';
import { Link } from '../../router.jsx';
import { useFocus } from '../FocusContext.jsx';
import { TimerPanel } from '../TimerPanel.jsx';
import { firstPinnedEntry, readPanelShown, referenceFacts, referenceSummary, typeLine, writePanelShown } from './model.js';
import './reference.css';

const storage = () => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

const pinIcon = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': 'true', focusable: 'false' };

function PinIcon() {
  return (
    <svg {...pinIcon}>
      <path d="M12 17v5M9 3h6l-1 7 3 3v2H7v-2l3-3z" />
    </svg>
  );
}

/** The pinned entry as a card. @param {{ bookId: string, entry: any }} props */
export function ReferenceCard({ bookId, entry }) {
  const summary = referenceSummary(entry);
  const facts = referenceFacts(entry);
  return (
    <article className="sf-card sf-ref-card" aria-label={`Reference: ${entry.name ?? entry.slug ?? entry.id}`}>
      <div className="sf-ref-portrait">
        <EntryPortrait bookId={bookId} entry={entry} size={176} shape="rounded" />
      </div>
      <h3 className="sf-ref-name">{entry.name ?? entry.slug ?? entry.id}</h3>
      <p className="sf-card-meta sf-ref-type">{typeLine(entry)}</p>
      {summary !== '' && <p className="sf-ref-summary">{summary}</p>}
      {facts.length > 0 && (
        <dl className="sf-ref-facts">
          {facts.map((f) => (
            <div key={f.label}>
              <dt>{f.label}</dt>
              <dd>{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <Link className="sf-ref-open" to={codexHref(bookId, { entry: entry.id })}>
        Full entry in Codex →
      </Link>
    </article>
  );
}

/** The Notes tab: the scene's author notes, each a button that moves the caret to it. @param {{ notes: { key: string | number, text: string, label?: string, onPick?: () => void }[] }} props */
function NotesList({ notes }) {
  if (notes.length === 0) return <p className="muted sf-ref-empty">No notes in this scene. Add one with the Note button above the text.</p>;
  return (
    <ul className="sf-ref-notes">
      {notes.map((n) => (
        <li key={n.key}>
          <button type="button" className="sf-ref-note" onClick={n.onPick}>
            {n.label && <span className="sf-ref-note-line">{n.label}</span>} {n.text}
          </button>
        </li>
      ))}
    </ul>
  );
}

/**
 * The panel itself. Presentational: the container below supplies the pinned entry.
 * @param {{ bookId: string, pinned: { id: string, label: string } | null, entry?: any | null, loading?: boolean, notes?: { key: string | number, text: string, label?: string, onPick?: () => void }[],
 *   onHide?: () => void, onUnpin?: () => void, initialTab?: 'reference' | 'notes' }} props
 */
export function ReferencePanel({ bookId, pinned, entry = null, loading = false, notes = [], onHide = undefined, onUnpin = undefined, initialTab = 'reference' }) {
  const [tab, setTab] = useState(initialTab);
  const reference = () => {
    if (!pinned) return <p className="muted sf-ref-empty">Pin a Codex entry to keep it here.</p>;
    if (loading) return <p className="muted sf-ref-empty" role="status">Loading…</p>;
    if (!entry) return <p className="muted sf-ref-empty">{pinned.label || 'That entry'} is not available. It may have been archived or removed.</p>;
    return <ReferenceCard bookId={bookId} entry={entry} />;
  };
  return (
    <aside className="sf-ref" aria-label="Reference panel">
      <h2 className="sr-only">Reference</h2>
      <div className="sf-ref-bar">
        {pinned && onUnpin ? (
          <button type="button" className="sf-ref-icon" aria-label={`Unpin ${pinned.label || 'this entry'}`} title="Unpin" onClick={onUnpin}>
            <PinIcon />
          </button>
        ) : (
          <span className="sf-ref-icon" role="img" aria-label="Pinned entry" title="Pin an entry in the Codex or the explorer to show it here">
            <PinIcon />
          </span>
        )}
        {onHide && (
          <button type="button" className="sf-ref-icon sf-ref-hide" aria-label="Hide the Reference panel" title="Hide the Reference panel" onClick={onHide}>
            <span aria-hidden="true">×</span>
          </button>
        )}
      </div>
      <InspectorTabs
        label="Reference panel"
        value={tab}
        onChange={setTab}
        tabs={[
          { id: 'reference', label: 'Reference', render: reference },
          { id: 'notes', label: 'Notes', render: () => <NotesList notes={notes} /> },
        ]}
      />
      <div className="sf-ref-timer">
        <TimerPanel bookId={bookId} />
      </div>
    </aside>
  );
}

/**
 * The panel as the Write screen uses it: the first pinned Codex entry of the book (workspace document), its data, a Hide button remembered in localStorage.
 * Not drawn in Focus mode; a CSS container query drops it when the centre column is narrower than about 900px. `forceShown` (tests): ignore the remembered choice.
 * @param {{ bookId: string, notes?: { key: string | number, text: string, label?: string, onPick?: () => void }[], forceShown?: boolean }} props
 */
export function ReferenceAside({ bookId, notes = [], forceShown = false }) {
  const focus = useFocus();
  const regions = useContext(ShellRegionsContext);
  const register = regions?.setHasReference;
  useEffect(() => {
    if (!register) return undefined;
    register(true);
    return () => register(false);
  }, [register]);
  const { workspace, update } = useWorkspace();
  const [shown, setShown] = useState(() => forceShown || readPanelShown(storage()));
  const pinned = firstPinnedEntry(pinsOf(workspace, bookId), bookId);
  const { data: entry, loading } = useApi(pinned ? entryUrl(bookId, pinned.id) : null);
  if (focus.active) return null;
  const setVisible = (next) => {
    setShown(next);
    writePanelShown(storage(), next);
  };
  if (!regions && !shown) {
    return (
      <div className="sf-ref sf-ref-collapsed">
        <button type="button" className="btn btn-small" aria-expanded="false" onClick={() => setVisible(true)}>
          Show Reference
        </button>
      </div>
    );
  }
  const unpin = pinned ? () => update((s) => unpinRef(s, bookId, parseRef(`entry:${pinned.id}`, bookId))) : undefined;
  const panel = <ReferencePanel bookId={bookId} pinned={pinned} entry={entry} loading={loading} notes={notes} onHide={regions ? undefined : () => setVisible(false)} onUnpin={unpin} />;
  if (!regions) return panel;
  return regions.referenceEl ? createPortal(panel, regions.referenceEl) : null;
}

/** The paper and the panel side by side. The wrapper is the size container the panel's width rule asks about. @param {{ aside: import('react').ReactNode, children: import('react').ReactNode }} props */
export function ReferenceLayout({ aside, children }) {
  return (
    <div className="sf-write-layout">
      <div className="sf-write-main">{children}</div>
      {aside}
    </div>
  );
}
