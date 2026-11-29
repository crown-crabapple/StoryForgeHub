import { formatRef, refKey } from '@storyforge/format/story-ref';
import { useEffect, useState } from 'react';
import { Link } from '../router.jsx';
import { capRows, linkRows, linkTargetId, loadLinks, LIST_CAP } from './connections-model.js';
import { RefLink } from './RefPreview.jsx';
import { refHref } from './ref-href.js';
import { useRefSummaries } from './use-refs.js';
import { useWorkspace } from './WorkspaceContext.jsx';
import { pinRef, pinsOf, unpinRef } from './workspace-state.js';

/**
 * One list of connections. Shows at most LIST_CAP rows until "Show all".
 * @param {{ label: string, rows: import('./connections-model.js').LinkRow[], pinned: Set<string>, bookId: string, onPin: (ref: any, title: string) => void, onUnpin: (ref: any) => void }} props
 */
export function ConnectionList({ label, rows, pinned, bookId, onPin, onUnpin }) {
  const [all, setAll] = useState(false);
  const shown = capRows(rows, all);
  return (
    <>
      <p className="explorer-label">{label}</p>
      {rows.length === 0 ? (
        <p className="conn-empty">Nothing yet.</p>
      ) : (
        <ul className="explorer-list conn-list" aria-label={label}>
          {shown.map((row) => (
            <li key={row.key} className="conn-row">
              <ConnectionRow row={row} bookId={bookId} pinned={row.ref ? pinned.has(formatRef(row.ref)) : false} onPin={onPin} onUnpin={onUnpin} />
            </li>
          ))}
        </ul>
      )}
      {rows.length > LIST_CAP && !all && (
        <button type="button" className="link-button conn-more" onClick={() => setAll(true)}>
          Show all ({rows.length})
        </button>
      )}
    </>
  );
}

function ConnectionRow({ row, pinned, onPin, onUnpin }) {
  if (row.kind === 'link') {
    return (
      <>
        <RefLink target={row.ref} label={row.title} />
        <button type="button" className="conn-pin" aria-label={`${pinned ? 'Unpin' : 'Pin'} ${row.title}`} onClick={() => (pinned ? onUnpin(row.ref) : onPin(row.ref, row.title))}>
          {pinned ? 'Unpin' : 'Pin'}
        </button>
      </>
    );
  }
  if (row.kind === 'broken') {
    const href = row.sourceRef ? refHref(row.sourceRef) : null;
    return (
      <>
        <span className="conn-text">{row.title}</span> <span className="conn-note">broken link</span>
        {href && (
          <Link to={href} className="conn-fix" aria-label={`Open the source to fix the link ${row.title}`}>
            Open source
          </Link>
        )}
      </>
    );
  }
  return (
    <>
      <span className="conn-text">{row.title}</span> {row.note && <span className="conn-note">{row.note}</span>}
    </>
  );
}

/**
 * The panel body, from already-loaded data (so it renders without a network): `links` is { out, back }, each { status, rows } or null while loading.
 * @param {{ bookId: string, links: { out: { status: string, rows: any[] } | null, back: { status: string, rows: any[] } | null }, pinned: Set<string>, onPin: (ref: any, title: string) => void, onUnpin: (ref: any) => void, onRetry: () => void }} props
 */
export function ConnectionsView({ bookId, links, pinned, onPin, onUnpin, onRetry }) {
  const { out, back } = links;
  if (out?.status === 'not_ready' || back?.status === 'not_ready') {
    return (
      <>
        <p className="explorer-label">Connections</p>
        <p role="status" className="conn-empty">
          Connections are being indexed…
        </p>
        <button type="button" className="btn btn-small" onClick={onRetry}>
          Try again
        </button>
      </>
    );
  }
  if (out?.status === 'error' || back?.status === 'error') {
    return (
      <>
        <p className="explorer-label">Connections</p>
        <p role="status" className="conn-empty">
          Connections could not be loaded.
        </p>
        <button type="button" className="btn btn-small" onClick={onRetry}>
          Try again
        </button>
      </>
    );
  }
  if (!out || !back) {
    return (
      <>
        <p className="explorer-label">Connections</p>
        <p role="status" className="conn-empty">
          Loading connections…
        </p>
      </>
    );
  }
  return (
    <>
      <ConnectionList label="Links to" rows={linkRows(out.rows, 'out', bookId)} pinned={pinned} bookId={bookId} onPin={onPin} onUnpin={onUnpin} />
      <ConnectionList label="Linked from" rows={linkRows(back.rows, 'back', bookId)} pinned={pinned} bookId={bookId} onPin={onPin} onUnpin={onUnpin} />
    </>
  );
}

/**
 * The Connections panel of the explorer: what the selected object links to and what links to it (from the link index; no AI, nothing stored).
 * @param {{ bookId: string, selection: { kind: string, bookId: string, id: string } }} props
 */
export function Connections({ bookId, selection }) {
  const { workspace, update } = useWorkspace();
  const summaries = useRefSummaries(bookId, [selection]);
  const summary = summaries.get(refKey(selection));
  const id = linkTargetId(selection, summary);
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState({ key: '', out: null, back: null });
  const key = `${bookId}/${selection.kind}:${id}#${retry}`;
  useEffect(() => {
    if (id === null) return undefined;
    let cancelled = false;
    Promise.all([loadLinks(bookId, 'outlinks', id), loadLinks(bookId, 'backlinks', id)]).then(([out, back]) => {
      if (!cancelled) setLoaded({ key, out, back });
    });
    return () => {
      cancelled = true;
    };
  }, [bookId, id, key]);
  const current = loaded.key === key;
  // a slug that resolves to nothing: the object is missing, so there is nothing to connect
  const none = id === null && summary !== undefined && summary !== 'loading';
  const links = none ? { out: { status: 'ready', rows: [] }, back: { status: 'ready', rows: [] } } : { out: current ? loaded.out : null, back: current ? loaded.back : null };
  const pinned = new Set(pinsOf(workspace, bookId).map((p) => p.ref));
  return (
    <ConnectionsView
      bookId={bookId}
      links={links}
      pinned={pinned}
      onPin={(ref, title) => update((s) => pinRef(s, bookId, ref, title))}
      onUnpin={(ref) => update((s) => unpinRef(s, bookId, ref))}
      onRetry={() => setRetry((n) => n + 1)}
    />
  );
}
