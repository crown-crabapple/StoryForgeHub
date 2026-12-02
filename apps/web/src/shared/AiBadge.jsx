// The small "AI" badge on an item the Story Engine made and the author has not changed (ADR 0017), and "Mark as mine", which makes the item the author's.
import { useState } from 'react';
import { aiBadgeTitle, isAiOwned, markAsMine } from './ai-owned.js';

/** Nothing unless the item is AI-owned. @param {{ item: any }} props */
export function AiBadge({ item }) {
  if (!isAiOwned(item)) return null;
  return (
    <span className="badge badge-compact ai-owned-badge" title={aiBadgeTitle(item)}>
      <span aria-hidden="true">AI</span>
      <span className="sr-only">{aiBadgeTitle(item)}</span>
    </span>
  );
}

/**
 * "Mark as mine": only for an AI-owned item the author can change. Sends the item's path, then `onDone` (the caller refreshes).
 * @param {{ bookId: string, item: any, onDone?: () => void, readOnly?: boolean }} props
 */
export function MarkAsMine({ bookId, item, onDone = () => {}, readOnly = false }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  if (readOnly || !isAiOwned(item)) return null;
  async function mark() {
    setBusy(true);
    setError(null);
    const r = await markAsMine(bookId, item);
    setBusy(false);
    if (r.ok) onDone();
    else setError(r.error);
  }
  return (
    <span className="ai-mark-mine">
      <button type="button" className="btn btn-small" disabled={busy} onClick={mark}>
        Mark as mine
      </button>
      {error && (
        <span role="alert" className="error">
          {error}
        </span>
      )}
    </span>
  );
}
