// The explorer's own per-user sections: Pinned, the context basket and the one-line progress footer. All read the workspace document
// (and, for titles, the ref summary cache) and the activity read; nothing here writes book data.
import { parseRef, refKey } from '@storyforge/format/story-ref';
import { useId, useState } from 'react';
import { useApi } from '../api.js';
import { basketMarkdown, copyText, progressLine } from './connections-model.js';
import { RefLink } from './RefPreview.jsx';
import { useRefSummaries } from './use-refs.js';
import { useWorkspace } from './WorkspaceContext.jsx';
import { basketOf, clearBasket, pinsOf, removeFromBasket, unpinRef } from './workspace-state.js';

/** Parse stored items into refs for the book, dropping any that no longer parse. @param {{ ref: string, label: string }[]} items @param {string} bookId */
function entries(items, bookId) {
  return items.flatMap((item) => {
    const ref = parseRef(item.ref, bookId);
    return ref ? [{ item, ref }] : [];
  });
}

/** The title to show: the live summary's, else the stored label. @param {any} summary @param {string} label */
export const titleOf = (summary, label) => (summary && summary !== 'loading' && summary.state !== 'missing' && typeof summary.title === 'string' && summary.title !== '' ? summary.title : label);

/** The pinned objects of this book, each a RefLink with an unpin button. @param {{ bookId: string, workspace: any }} props */
export function PinnedSection({ bookId, workspace }) {
  const { update } = useWorkspace();
  const list = entries(pinsOf(workspace, bookId), bookId);
  const summaries = useRefSummaries(bookId, list.map((e) => e.ref));
  if (list.length === 0) return null;
  return (
    <>
      <p className="explorer-label">Pinned</p>
      <ul className="explorer-list conn-list" aria-label="Pinned">
        {list.map(({ item, ref }) => {
          const summary = summaries.get(refKey(ref));
          const title = titleOf(summary, item.label);
          return (
            <li key={item.ref} className="conn-row">
              <RefLink target={ref} label={title} missing={summary !== 'loading' && summary?.state === 'missing'} />
              <button type="button" className="conn-pin" aria-label={`Unpin ${title}`} onClick={() => update((s) => unpinRef(s, bookId, ref))}>
                Unpin
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * The context basket: collapsed by default; copy it as a Markdown list or clear it (asks first, inline).
 * `initiallyOpen` (tests): start expanded.
 * @param {{ bookId: string, workspace: any, initiallyOpen?: boolean }} props
 */
export function BasketSection({ bookId, workspace, initiallyOpen = false }) {
  const { update } = useWorkspace();
  const [open, setOpen] = useState(initiallyOpen);
  const [confirming, setConfirming] = useState(false);
  const [status, setStatus] = useState('');
  const panelId = useId();
  const items = basketOf(workspace, bookId);
  const list = entries(items, bookId);
  const summaries = useRefSummaries(bookId, open ? list.map((e) => e.ref) : []);
  if (items.length === 0) return null;

  const copy = async () => {
    const titles = new Map();
    for (const { item, ref } of list) titles.set(item.ref, titleOf(summaries.get(refKey(ref)), item.label));
    const text = basketMarkdown(items, bookId, window.location.origin, titles);
    const { message } = await copyText(text, list.length, navigator);
    setStatus(message);
  };

  return (
    <>
      <p className="explorer-label">
        <button type="button" className="conn-disclosure" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((o) => !o)}>
          Basket ({items.length})
        </button>
      </p>
      <div id={panelId} hidden={!open}>
        {open && (
          <>
            <ul className="explorer-list conn-list" aria-label="Basket">
              {list.map(({ item, ref }) => {
                const summary = summaries.get(refKey(ref));
                const title = titleOf(summary, item.label);
                return (
                  <li key={item.ref} className="conn-row">
                    <RefLink target={ref} label={title} missing={summary !== 'loading' && summary?.state === 'missing'} />
                    <button type="button" className="conn-pin" aria-label={`Remove ${title} from the basket`} onClick={() => update((s) => removeFromBasket(s, bookId, ref))}>
                      Remove
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="conn-actions">
              <button type="button" className="btn btn-small" onClick={copy}>
                Copy as list
              </button>
              {confirming ? (
                <span className="conn-confirm" role="group" aria-label="Confirm clearing the basket">
                  <span>Clear {items.length} {items.length === 1 ? 'item' : 'items'}?</span>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => {
                      update((s) => clearBasket(s, bookId));
                      setConfirming(false);
                      setStatus('');
                    }}
                  >
                    Yes
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => setConfirming(false)}>
                    No
                  </button>
                </span>
              ) : (
                <button type="button" className="btn btn-small" onClick={() => setConfirming(true)}>
                  Clear basket
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
      {status !== '' && open && (
        <p className="conn-empty" aria-hidden="true">
          {status}
        </p>
      )}
    </>
  );
}

/** "Today: N words · goal M" from the activity read; nothing while loading or when it fails. @param {{ bookId: string }} props */
export function ProgressFooter({ bookId }) {
  const { data, error } = useApi(`/api/books/${encodeURIComponent(bookId)}/activity?days=1`);
  const line = error ? null : progressLine(data);
  if (!line) return null;
  return <p className="explorer-progress">{line}</p>;
}
