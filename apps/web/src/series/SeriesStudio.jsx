// v3 Phase 6: the Series studio (/books/:id/series). One series seen across its books: the books, the characters they share, one timeline column per book,
// the canon snapshots of the shared codex and, for the owner, the way out (detach). Each section loads on its own; one that cannot be read says so.
import { useEffect, useId, useState } from 'react';
import { postJson, useApi } from '../api.js';
import { wordDiff } from '../ai/diff.js';
import { bookRows, characterRows } from '../planner/series.js';
import { Link, useNavigate } from '../router.jsx';
import { tabHref } from '../routes.js';
import { Dialog } from '../shell/Dialog.jsx';
import { useSession } from '../shared/session.jsx';
import {
  canonBody,
  canonDeleteUrl,
  canonDiffUrl,
  canonSnapshotUrl,
  detachModel,
  detachUrl,
  driftRows,
  driftSummary,
  explainSeriesFailure,
  hiddenText,
  isOwner,
  seriesHref,
  seriesUrls,
  snapshotOfSearch,
  takenDate,
  timelineColumns,
} from './model.js';

/**
 * One read. `injected` (a { data, error, loading } state) replaces the fetch: the test seam.
 * @param {string | null} url @param {{ data?: any, error?: string | null, loading?: boolean } | undefined} injected @param {string | number} [refresh]
 */
function useRead(url, injected, refresh = '') {
  const live = useApi(injected === undefined ? url : null, String(refresh));
  if (injected !== undefined) return { data: injected.data ?? null, error: injected.error ?? null, loading: injected.loading === true };
  return live;
}

/** A labelled section; says "Loading" or "Not available" instead of its body when it has none. */
function Block({ id, title, state, children }) {
  const head = `series-${id}-h`;
  let body;
  if (state?.loading) body = <p className="muted">Loading...</p>;
  else if (state && (state.error || state.data === null)) body = <p className="muted">Not available.</p>;
  else body = children;
  return (
    <section className="ss-block" aria-labelledby={head}>
      <h2 id={head}>{title}</h2>
      {body}
    </section>
  );
}

/** The changes to one entry since a snapshot, as words: removed struck through, added underlined. Loads the old and the current text when shown. */
function EntryChanges({ bookId, slug, entry, injected }) {
  const { data, error, loading } = useRead(canonDiffUrl(bookId, slug, entry.id), injected);
  if (loading) return <p className="muted">Loading...</p>;
  if (error || !data) return <p className="muted">The changes could not be loaded.</p>;
  const parts = wordDiff(data.before ?? '', data.after ?? '');
  return (
    <div role="group" aria-label={`Changes to ${entry.slug}`}>
      <p className="muted ss-legend">
        <del>removed</del> <ins>added</ins>
      </p>
      <pre className="ss-diff">
        {parts.map((p, i) => (p.type === 'del' ? <del key={i}>{p.text}</del> : p.type === 'add' ? <ins key={i}>{p.text}</ins> : <span key={i}>{p.text}</span>))}
      </pre>
    </div>
  );
}

function DriftRow({ bookId, slug, row, diff, open: initiallyOpen = false }) {
  const [open, setOpen] = useState(initiallyOpen);
  const panel = useId();
  return (
    <li className={`ss-drift ss-drift-${row.state}`}>
      <span className="ss-drift-slug">{row.slug}</span> <span className="ss-drift-state">{row.words}</span>
      {row.canDiff && (
        <>
          {' '}
          <button type="button" className="btn btn-small" aria-expanded={open} aria-controls={panel} onClick={() => setOpen((o) => !o)}>
            {open ? 'Hide changes' : 'Show changes'}
            <span className="sr-only">{` to ${row.slug}`}</span>
          </button>
          <div id={panel} hidden={!open}>
            {open && <EntryChanges bookId={bookId} slug={slug} entry={row} injected={diff} />}
          </div>
        </>
      )}
    </li>
  );
}

function DeleteSnapshotDialog({ bookId, snapshot, onClose, onDeleted }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  async function run() {
    setBusy(true);
    setError(null);
    try {
      const { status, json } = await postJson(canonDeleteUrl(bookId, snapshot.slug), {});
      if (status >= 200 && status < 300) {
        onDeleted();
        return;
      }
      setError(explainSeriesFailure(status, json, 'The snapshot could not be deleted.'));
    } catch {
      setError(explainSeriesFailure(0, null, ''));
    }
    setBusy(false);
  }
  return (
    <Dialog label="Delete snapshot" onClose={onClose} className="series-dialog">
      <h2>Delete this snapshot?</h2>
      <p>
        &ldquo;{snapshot.title}&rdquo; is removed from the series. The shared entries themselves are not touched. The snapshot goes to the trash, so it can be recovered.
      </p>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={busy} onClick={run}>
          Delete snapshot
        </button>
      </div>
    </Dialog>
  );
}

/** One snapshot with how the shared codex differs from it now. `data`/`diffs` (tests only) replace the reads. */
export function SnapshotView({ bookId, slug, owner, data, diffs, onDeleted, open = [] }) {
  const state = useRead(canonSnapshotUrl(bookId, slug), data);
  const [confirm, setConfirm] = useState(false);
  const snap = state.data?.snapshot ?? state.data;
  const rows = driftRows(state.data?.drift ?? snap?.drift);
  return (
    <section className="ss-snapshot" aria-labelledby="series-snapshot-h">
      <h3 id="series-snapshot-h">{snap?.title ?? 'Snapshot'}</h3>
      {state.loading && <p className="muted">Loading...</p>}
      {!state.loading && (state.error || !snap) && <p className="muted">This snapshot is not available.</p>}
      {snap && !state.loading && (
        <>
          <p className="muted">
            Taken {takenDate(snap.taken)}. {driftSummary(state.data?.drift ?? snap.drift)}
          </p>
          {(snap.note ?? snap.body) && <p className="ss-note">{snap.note ?? snap.body}</p>}
          <ul className="ss-drift-list" aria-label="Shared entries compared with this snapshot">
            {rows.map((r) => (
              <DriftRow key={r.id} bookId={bookId} slug={slug} row={r} diff={diffs?.[r.id]} open={open.includes(r.id)} />
            ))}
          </ul>
          {owner && (
            <p>
              <button type="button" className="btn" onClick={() => setConfirm(true)}>
                Delete snapshot
              </button>
            </p>
          )}
          {confirm && <DeleteSnapshotDialog bookId={bookId} snapshot={{ slug, title: snap.title }} onClose={() => setConfirm(false)} onDeleted={() => onDeleted?.()} />}
        </>
      )}
    </section>
  );
}

function TakeSnapshotForm({ bookId, onTaken }) {
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const titleId = useId();
  const noteId = useId();
  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    if (title.trim() === '') {
      setError('Give the snapshot a title.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { status, json } = await postJson(seriesUrls(bookId).canon, canonBody(title, note));
      if (status >= 200 && status < 300) {
        setTitle('');
        setNote('');
        setBusy(false);
        onTaken(json?.snapshot?.slug ?? null);
        return;
      }
      setError(explainSeriesFailure(status, json, 'The snapshot could not be taken.'));
    } catch {
      setError(explainSeriesFailure(0, null, ''));
    }
    setBusy(false);
  }
  return (
    <form onSubmit={submit} noValidate className="ss-form" aria-label="Take a snapshot">
      <p className="muted">A snapshot records the shared codex as it is now, so you can see later what changed.</p>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div className="field">
        <label htmlFor={titleId}>Title</label>
        <input id={titleId} value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor={noteId}>Note (optional)</label>
        <textarea id={noteId} rows={3} value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <button type="submit" className="btn btn-primary" disabled={busy}>
        Take snapshot
      </button>
    </form>
  );
}

/**
 * The dialog behind "Leave the series": reads the preview (dryRun) and explains it, then runs the detach. `preview` (tests only) replaces the first read.
 * @param {{ bookId: string, bookTitle: string, series: { slug: string, title?: string }, onClose: () => void, onDone: () => void, preview?: any }} props
 */
export function LeaveSeriesDialog({ bookId, bookTitle, series, onClose, onDone, preview: injected }) {
  const [copyShared, setCopyShared] = useState(true);
  const [preview, setPreview] = useState(injected ?? null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const copyId = useId();
  useEffect(() => {
    if (injected !== undefined) return undefined;
    let live = true;
    postJson(detachUrl(bookId), { dryRun: true, copyShared, expectSeries: series.slug }).then(
      ({ status, json }) => {
        if (!live) return;
        if (status >= 200 && status < 300 && json?.ok) {
          setError(null);
          setPreview(json);
        } else setError(explainSeriesFailure(status, json, 'The preview could not be loaded.'));
      },
      () => live && setError(explainSeriesFailure(0, null, '')),
    );
    return () => {
      live = false;
    };
  }, [bookId, series.slug, copyShared, injected]);
  async function run() {
    setBusy(true);
    setError(null);
    try {
      const { status, json } = await postJson(detachUrl(bookId), { copyShared, expectSeries: series.slug });
      if (status >= 200 && status < 300 && json?.ok) {
        setResult(json);
        setBusy(false);
        return;
      }
      setError(explainSeriesFailure(status, json, 'The book could not leave the series.'));
    } catch {
      setError(explainSeriesFailure(0, null, ''));
    }
    setBusy(false);
  }
  const model = preview ? detachModel(preview, copyShared) : null;
  if (result) {
    const copied = result.copied?.length ?? 0;
    const broken = result.unresolved ?? [];
    return (
      <Dialog label="Leave the series" onClose={onDone} className="series-dialog">
        <h2>The book left the series</h2>
        <p role="status">
          {bookTitle} is now a standalone book.{copied > 0 ? ` ${copied === 1 ? '1 shared entry was' : `${copied} shared entries were`} copied into it.` : ''}
        </p>
        {broken.length > 0 && <p role="alert">{`${broken.length === 1 ? '1 shared entry' : `${broken.length} shared entries`} used by this book could not be reached, so some links now show a warning.`}</p>}
        <div className="dialog-actions">
          <button type="button" className="btn btn-primary" onClick={onDone}>
            Close
          </button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog label="Leave the series" onClose={onClose} className="series-dialog">
      <h2>Leave the series</h2>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {!model && !error && <p className="muted">Loading the preview...</p>}
      {model && (
        <>
          <p>{model.moves}</p>
          {model.conflict && (
            <p role="alert" className="error">
              {model.conflict}
            </p>
          )}
          <p>{model.usedNote}</p>
          {model.used.length > 0 && (
            <ul className="ss-list" aria-label="Shared entries this book uses">
              {model.used.map((u) => (
                <li key={u.id}>{u.label}</li>
              ))}
            </ul>
          )}
          <div className="field">
            <label htmlFor={copyId}>
              <input id={copyId} type="checkbox" checked={copyShared} onChange={(e) => setCopyShared(e.target.checked)} /> Copy the shared entries it uses into the book
            </label>
            <p className="muted">{model.copyConsequence}</p>
          </div>
          {model.broken.length > 0 && (
            <>
              <p>These links will break:</p>
              <ul className="ss-list" aria-label="Links that will break">
                {model.broken.map((u) => (
                  <li key={u.id}>{u.label}</li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={busy || !model || model.conflict !== null} onClick={run}>
          Leave the series
        </button>
      </div>
    </Dialog>
  );
}

/**
 * @param {{ bookId: string, search?: string, owner?: boolean, data?: Record<string, { data?: any, error?: string | null, loading?: boolean }> }} props
 *   `owner` (tests only) replaces the check of the signed-in role; `data` (tests only) replaces the reads, by name: plan, timeline, canon, snapshot.
 */
export function SeriesStudio({ bookId, search = '', owner: ownerOverride, data }) {
  const session = useSession();
  const navigate = useNavigate();
  const owner = ownerOverride ?? isOwner(session);
  const urls = seriesUrls(bookId);
  const inj = data ?? {};
  const [bump, setBump] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const plan = useRead(urls.plan, inj.plan);
  const timeline = useRead(urls.timeline, inj.timeline);
  const canon = useRead(urls.canon, inj.canon, bump);
  const selected = snapshotOfSearch(search);

  const loading = plan.loading && !plan.data;
  const series = plan.data?.series ?? timeline.data?.series ?? null;
  const settled = !loading && !(timeline.loading && !timeline.data);
  if (loading) {
    return (
      <main id="main" tabIndex={-1} className="page series-studio" data-book={bookId}>
        <h1>Series</h1>
        <p className="muted">Loading...</p>
      </main>
    );
  }
  if (!series && settled) {
    return (
      <main id="main" tabIndex={-1} className="page series-studio" data-book={bookId}>
        <h1>Series</h1>
        <p>This book is not in a series.</p>
        <p className="muted">When a book is moved into a series, this page shows the books of the series, their shared characters, one timeline, and snapshots of the shared codex.</p>
        <p>
          <Link to="/">Back to the library</Link>
        </p>
      </main>
    );
  }
  const books = plan.data ? bookRows(plan.data, bookId) : [];
  const characters = plan.data ? characterRows(plan.data) : [];
  const columns = timelineColumns(timeline.data);
  const hidden = hiddenText(plan.data?.hidden || timeline.data?.hidden);
  const snapshots = canon.data?.snapshots ?? [];
  const here = books.find((b) => b.current);

  return (
    <main id="main" tabIndex={-1} className="page series-studio" data-book={bookId}>
      <h1>{`Series: ${series?.title ?? series?.slug ?? ''}`}</h1>
      <p>
        <Link to={tabHref(bookId, 'shared')}>Open the series world</Link>
        <span className="muted"> (the characters, places and lore every book shares)</span>
      </p>
      {hidden && (
        <p className="muted" role="status">
          {hidden}.
        </p>
      )}

      <Block id="books" title="Books" state={plan}>
        <ol className="ss-books">
          {books.map((b) => (
            <li key={b.id} className="ss-book" aria-current={b.current ? 'true' : undefined}>
              <h3>
                <Link to={tabHref(b.id, 'overview')}>
                  {b.number !== null ? `${b.number}. ` : ''}
                  {b.title}
                </Link>
                {b.current && <span className="tag">{' this book'}</span>}
              </h3>
              {b.logline && <p>{b.logline}</p>}
            </li>
          ))}
        </ol>
      </Block>

      <Block id="characters" title="Characters across books" state={plan}>
        {characters.length === 0 ? (
          <p className="muted">No shared characters yet.</p>
        ) : (
          <ul className="ss-characters">
            {characters.map((c) => (
              <li key={c.id}>
                <strong>{c.name}</strong>
                <ul>
                  {c.books.map((b) => (
                    <li key={b.id}>{`${b.title}: ${b.text}`}</li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </Block>

      <Block id="timeline" title="Timeline" state={timeline}>
        {columns.length === 0 ? (
          <p className="muted">No books to show.</p>
        ) : (
          <>
            <p className="muted">One column per book, in series order. Story dates are free text, so events are not lined up across books.</p>
            <div className="ss-timeline">
              {columns.map((c) => (
                <section key={c.id} className="ss-column" aria-labelledby={`series-col-${c.id}`}>
                  <h3 id={`series-col-${c.id}`}>{c.title}</h3>
                  {c.events.length === 0 ? (
                    <p className="muted">No events.</p>
                  ) : (
                    <ol>
                      {c.events.map((e) => (
                        <li key={e.id}>
                          {e.title}
                          {e.when && <span className="muted">{` (${e.when})`}</span>}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
              ))}
            </div>
          </>
        )}
      </Block>

      <Block id="canon" title="Canon snapshots" state={canon}>
        {snapshots.length === 0 ? (
          <p className="muted">No snapshots yet.</p>
        ) : (
          <ul className="ss-snapshots">
            {snapshots.map((s) => (
              <li key={s.id}>
                <Link to={seriesHref(bookId, s.slug)} aria-current={selected === s.slug ? 'true' : undefined}>
                  {s.title}
                </Link>
                <span className="muted">{` ${takenDate(s.taken)}, ${s.entries === 1 ? '1 entry' : `${s.entries ?? 0} entries`}`}</span>
              </li>
            ))}
          </ul>
        )}
        {(canon.data?.problems ?? []).length > 0 && (
          <ul className="ss-problems" aria-label="Snapshot files that could not be read">
            {canon.data.problems.map((p, i) => (
              <li key={i} className="diag-warning">
                {typeof p === 'string' ? p : (p.message ?? p.file ?? 'A snapshot file could not be read.')}
              </li>
            ))}
          </ul>
        )}
        {selected && <SnapshotView key={selected} bookId={bookId} slug={selected} owner={owner} data={inj.snapshot} onDeleted={() => { setBump((n) => n + 1); navigate(seriesHref(bookId)); }} />}
        {owner && <TakeSnapshotForm bookId={bookId} onTaken={(slug) => { setBump((n) => n + 1); if (slug) navigate(seriesHref(bookId, slug)); }} />}
      </Block>

      {owner && (
        <section className="ss-block" aria-labelledby="series-leave-h">
          <h2 id="series-leave-h">Leave the series</h2>
          <p className="muted">Take this book out of the series and make it a standalone book again. You see what moves before anything changes.</p>
          <button type="button" className="btn" onClick={() => setLeaving(true)}>
            Leave the series...
          </button>
        </section>
      )}
      {leaving && (
        <LeaveSeriesDialog
          bookId={bookId}
          bookTitle={here?.title ?? 'This book'}
          series={series}
          onClose={() => setLeaving(false)}
          onDone={() => {
            setLeaving(false);
            navigate(tabHref(bookId, 'overview'));
          }}
        />
      )}
    </main>
  );
}
