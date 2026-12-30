// Book settings -> AI: "Accept AI suggestions automatically". Saved as the `ai.auto_accept` project preference in the book's book.md. When it is on, an edit an AI
// connection (Claude through the connector, or a plugin) proposes is accepted as soon as it arrives instead of waiting in the Revise queue; Undo still works.
import { useId, useState } from 'react';
import { postJson, useApi } from '../api.js';

/** Where the setting in effect comes from, as a sentence ('' for the built-in default). @param {string | undefined} source */
export const whereText = (source) => (source === 'book' ? 'Saved in this book (book.md).' : source === 'library' ? 'This is the library default (library.md).' : source === 'profile' ? 'From your profile.' : '');

/** @param {string} bookId @param {boolean | null} on @returns {Promise<{ ok: boolean, message?: string }>} */
export async function saveAutoAccept(bookId, on) {
  try {
    const r = await postJson(`/api/books/${encodeURIComponent(bookId)}/ai-auto-accept`, { auto_accept: on, scope: 'book' });
    return r.status === 200 ? { ok: true } : { ok: false, message: r.json?.message ?? `Not saved (${r.status}).` };
  } catch {
    return { ok: false, message: 'The server could not be reached.' };
  }
}

/**
 * The section from what the server answered (also used by tests).
 * @param {{ on: boolean, source?: string, busy?: boolean, status?: string | null, onChange?: (on: boolean) => void }} props
 */
export function AiAutoAcceptView({ on, source, busy = false, status = null, onChange = () => {} }) {
  const id = useId();
  return (
    <section aria-labelledby={`${id}-heading`} className="pref-section">
      <h2 id={`${id}-heading`}>AI approval</h2>
      <div className="field">
        <label className="gr-switch">
          <input type="checkbox" checked={on} disabled={busy} aria-describedby={`${id}-line`} onChange={(e) => onChange(e.target.checked)} /> Accept AI suggestions automatically
        </label>
        <p id={`${id}-line`} className="muted">
          {on
            ? 'On: edits an AI connection suggests for this book go straight into the text. Each one still shows in AI Activity, and you can Undo it.'
            : 'Off: edits an AI connection suggests wait in the Revise queue until you accept or decline them.'}{' '}
          {whereText(source)}
        </p>
      </div>
      {status && <p role="status">{status}</p>}
    </section>
  );
}

/** Reads the book's effective setting (GET /api/preferences?book=) and saves a change to book.md. @param {{ bookId: string }} props */
export function AiAutoAccept({ bookId }) {
  const [rev, setRev] = useState(0);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(/** @type {string | null} */ (null));
  const { data } = useApi(`/api/preferences?book=${encodeURIComponent(bookId)}`, String(rev));
  return (
    <AiAutoAcceptView
      on={data?.effective?.ai?.auto_accept === true}
      source={data?.sources?.['ai.auto_accept']}
      busy={busy || !data}
      status={status}
      onChange={async (on) => {
        setBusy(true);
        const r = await saveAutoAccept(bookId, on);
        setStatus(r.ok ? (on ? 'AI suggestions are now accepted automatically in this book.' : 'AI suggestions now wait for you in the Revise queue.') : (r.message ?? 'Not saved.'));
        setRev((n) => n + 1);
        setBusy(false);
      }}
    />
  );
}
