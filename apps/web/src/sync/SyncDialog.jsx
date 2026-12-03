// The Sync panel, opened by "Sync now" in the Library: a preview of what each book would send and get, the conflicts to decide, then the result.
// A request goes out only when it opens (the preview), when a conflict is expanded and when Sync is pressed.
import { useCallback, useEffect, useState } from 'react';
import { postJson, useApi } from '../api.js';
import { CompareView } from '../editor/ConflictPanel.jsx';
import { Dialog } from '../shell/Dialog.jsx';
import { useSession } from '../shared/session.jsx';
import { bookTitle, buildRunRequest, conflictsOf, defaultSelection, errorText, headline, previewRows, resolve, resultLine, resultSummary, selectedCount, syncLabel, toggleSelection } from './sync-model.js';

/** The books and what each would send and get, with a checkbox per book. @param {{ rows: ReturnType<typeof previewRows>, selected: string[], onToggle: (id: string, on: boolean) => void }} props */
export function PreviewTable({ rows, selected, onToggle }) {
  if (rows.length === 0) return <p className="muted">There are no books to sync.</p>;
  return (
    <table className="sync-table">
      <caption className="sr-only">What a sync would do, book by book</caption>
      <thead>
        <tr>
          <th scope="col">Book</th>
          <th scope="col">Send to server</th>
          <th scope="col">Get from server</th>
          <th scope="col">Needs you</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.id}>
            <th scope="row">
              <label className="choice">
                <input type="checkbox" checked={selected.includes(r.id)} disabled={!r.selectable} onChange={(e) => onToggle(r.id, e.target.checked)} />
                <span>
                  {r.title}
                  {r.where === 'local-only' && <span className="muted"> (only on this computer)</span>}
                  {r.where === 'server-only' && <span className="muted"> (only on the server)</span>}
                </span>
              </label>
            </th>
            <td>{r.send}</td>
            <td>{r.get}</td>
            <td>{r.needs}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** The two versions of a conflicted file, from GET /api/sync/conflict. @param {{ detail: { text?: any, mine?: string | null, server?: string | null } }} props */
export function ConflictCompare({ detail }) {
  const isText = detail.text !== false && (typeof detail.mine === 'string' || typeof detail.server === 'string');
  if (!isText) return <p className="muted">This file is not text; compare it outside Larry.</p>;
  return <CompareView mine={detail.mine ?? ''} theirs={detail.server ?? ''} leftLabel="On this computer" rightLabel="On the server" />;
}

/**
 * One conflicted file: what happened, the two versions when expanded, and the three choices.
 * @param {{ book: { id: string, title?: string, slug?: string, can_push?: boolean }, path: string, open?: boolean, detail?: any, detailError?: string | null, choice?: 'mine' | 'server' | null,
 *   onToggle?: () => void, onChoose?: (choice: 'mine' | 'server' | 'later') => void }} props
 */
export function ConflictItem({ book, path, open = false, detail = null, detailError = null, choice = null, onToggle = () => {}, onChoose = () => {} }) {
  const canPush = book.can_push !== false;
  return (
    <li className="sync-conflict">
      <p>
        <strong>{path}</strong> <span className="muted">in {bookTitle(book)}</span>
      </p>
      <p className="muted">Changed here and on the server since the last sync.</p>
      <p>
        <button type="button" className="btn btn-small" aria-expanded={open} aria-label={`${open ? 'Hide' : 'Show'} both versions of ${path}`} onClick={onToggle}>
          {open ? 'Hide versions' : 'Show versions'}
        </button>
      </p>
      {open && detailError && (
        <p role="alert" className="field-error">
          {detailError}
        </p>
      )}
      {open && !detailError && (detail ? <ConflictCompare detail={detail} /> : <p role="status" className="muted">Loading both versions…</p>)}
      <div className="chips" role="group" aria-label={`What to do with ${path}`}>
        <button type="button" className="chip" aria-pressed={choice === 'mine'} disabled={!canPush} onClick={() => onChoose('mine')}>
          Keep mine
        </button>
        <button type="button" className="chip" aria-pressed={choice === 'server'} onClick={() => onChoose('server')}>
          Keep server&apos;s
        </button>
        <button type="button" className="chip" aria-pressed={choice === null} onClick={() => onChoose('later')}>
          Decide later
        </button>
      </div>
      {!canPush && <p className="muted">You can only get changes in this book, so Keep mine is not available.</p>}
      <p className="muted">The version you don&apos;t keep stays in Undo.</p>
    </li>
  );
}

/** A conflict that fetches its own versions when opened. @param {{ book: any, path: string, choice: 'mine' | 'server' | null, onChoose: (c: 'mine' | 'server' | 'later') => void }} props */
function LoadedConflict({ book, path, choice, onChoose }) {
  const [open, setOpen] = useState(false);
  const { data, error } = useApi(open ? `/api/sync/conflict?book=${encodeURIComponent(book.id)}&path=${encodeURIComponent(path)}` : null);
  return <ConflictItem book={book} path={path} open={open} detail={data} detailError={error ? 'The two versions could not be loaded.' : null} choice={choice} onToggle={() => setOpen((o) => !o)} onChoose={onChoose} />;
}

/** The result of a run, book by book. @param {{ results: any[] }} props */
export function ResultList({ results }) {
  const lines = (Array.isArray(results) ? results : []).map(resultLine);
  return (
    <>
      <p role="status">{resultSummary(results)}</p>
      {lines.length > 0 && (
        <ul className="sync-results" aria-label="Result for each book">
          {lines.map((l, i) => (
            <li key={`${l.title}-${i}`} className={l.ok ? '' : 'field-error'}>
              <strong>{l.title}</strong>: {l.text}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/**
 * The panel's content for one stage: 'loading', 'preview', 'running', 'done' or 'error'.
 * @param {{ stage: string, plan?: any, config?: any, selected?: string[], resolutions?: Record<string, Record<string, string>>, results?: any[], error?: string | null,
 *   onToggle?: (id: string, on: boolean) => void, onChoose?: (bookId: string, path: string, choice: 'mine' | 'server' | 'later') => void,
 *   onRun?: () => void, onCheck?: () => void, onClose?: () => void, renderConflict?: (c: { book: any, path: string, choice: 'mine' | 'server' | null, onChoose: (c: 'mine' | 'server' | 'later') => void }) => any }} props
 */
export function SyncPanel({ stage, plan = null, config = null, selected = [], resolutions = {}, results = [], error = null, onToggle = () => {}, onChoose = () => {}, onRun = () => {}, onCheck = () => {}, onClose = () => {}, renderConflict }) {
  const rows = previewRows(plan);
  const count = selectedCount(selected, plan);
  const conflicts = conflictsOf(plan).filter((c) => selected.includes(c.book.id));
  const show =
    renderConflict ??
    ((c) => (
      <LoadedConflict key={`${c.book.id}:${c.path}`} book={c.book} path={c.path} choice={c.choice} onChoose={c.onChoose} />
    ));
  return (
    <>
      <h2>Sync with server</h2>
      {stage === 'loading' && (
        <p role="status" className="muted">
          Checking what has changed…
        </p>
      )}
      {stage === 'running' && (
        <p role="status" className="muted">
          Syncing…
        </p>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {(stage === 'preview' || stage === 'running') && plan && (
        <>
          <p className="muted">{headline(plan.server, config)}</p>
          <PreviewTable rows={rows} selected={selected} onToggle={onToggle} />
          {conflicts.length > 0 && (
            <>
              <h3>Needs you</h3>
              <p className="muted">Files changed here and on the server are left alone until you choose. Files you decide later stay as they are.</p>
              <ul className="sync-conflicts" aria-label="Conflicts">
                {conflicts.map((c) =>
                  show({ book: c.book, path: c.path, choice: /** @type {any} */ (resolutions[c.book.id]?.[c.path] ?? null), onChoose: (choice) => onChoose(c.book.id, c.path, choice) }),
                )}
              </ul>
            </>
          )}
        </>
      )}
      {stage === 'done' && <ResultList results={results} />}
      <div className="dialog-actions">
        {(stage === 'done' || stage === 'error') && (
          <button type="button" className="btn" onClick={onCheck}>
            Check again
          </button>
        )}
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
        {stage === 'preview' && (
          <button type="button" className="btn btn-primary" disabled={count === 0} onClick={onRun}>
            {syncLabel(count)}
          </button>
        )}
      </div>
    </>
  );
}

/** The Sync panel as a dialog, with its requests. @param {{ config?: any, onClose: () => void }} props */
export function SyncDialog({ config = null, onClose }) {
  const [stage, setStage] = useState('loading');
  const [plan, setPlan] = useState(/** @type {any} */ (null));
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const [resolutions, setResolutions] = useState(/** @type {Record<string, Record<string, string>>} */ ({}));
  const [results, setResults] = useState(/** @type {any[]} */ ([]));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [round, setRound] = useState(0);

  useEffect(() => {
    let live = true;
    postJson('/api/sync/plan', {}).then(
      (r) => {
        if (!live) return;
        if (r.status === 200 && r.json?.books) {
          setPlan(r.json);
          setSelected(defaultSelection(r.json));
          setResolutions({});
          setStage('preview');
        } else {
          setError(errorText(r.status, r.json));
          setStage('error');
        }
      },
      () => {
        if (!live) return;
        setError(errorText(0, null));
        setStage('error');
      },
    );
    return () => {
      live = false;
    };
  }, [round]);

  const check = useCallback(() => {
    setError(null);
    setStage('loading');
    setRound((n) => n + 1);
  }, []);

  const run = async () => {
    setError(null);
    setStage('running');
    try {
      const r = await postJson('/api/sync/run', buildRunRequest(plan, selected, resolutions));
      // 200 with ok: false means some books failed; each result line says why
      if (r.status === 200 && Array.isArray(r.json?.results)) {
        setResults(r.json.results ?? []);
        setStage('done');
      } else if (r.status === 409 && r.json?.code === 'PLAN_CHANGED') {
        setError(errorText(409, r.json));
        setStage('error');
      } else {
        setError(errorText(r.status, r.json));
        setStage('preview');
      }
    } catch {
      setError(errorText(0, null));
      setStage('preview');
    }
  };

  return (
    <Dialog label="Sync with server" onClose={onClose} className="sync-dialog">
      <SyncPanel
        stage={stage}
        plan={plan}
        config={config}
        selected={selected}
        resolutions={resolutions}
        results={results}
        error={error}
        onToggle={(id, on) => setSelected((s) => toggleSelection(s, id, on, plan))}
        onChoose={(bookId, path, choice) => setResolutions((r) => resolve(r, bookId, path, choice))}
        onRun={run}
        onCheck={check}
        onClose={onClose}
      />
    </Dialog>
  );
}

/** "Sync now" for the Library toolbar: only in personal mode and only once a server is connected. It opens the Sync panel. */
/** @param {{ onClosed?: () => void }} [props] `onClosed` runs when the panel closes (the Library reloads its books: a sync may have added one). */
export function SyncNowButton({ onClosed } = {}) {
  const { mode } = useSession();
  const { data } = useApi(mode === 'personal' ? '/api/sync/config' : null);
  const [open, setOpen] = useState(false);
  if (mode !== 'personal' || data?.connected !== true) return null;
  return (
    <>
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        Sync now
      </button>
      {open && <SyncDialog config={data} onClose={() => { setOpen(false); onClosed?.(); }} />}
    </>
  );
}
