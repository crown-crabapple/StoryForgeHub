import { useState } from 'react';
import { postJson, useApi } from '../api.js';
import { Link } from '../router.jsx';
import { tabHref } from '../routes.js';
import { isOwner } from '../series/model.js';
import { useSession } from '../shared/session.jsx';
import { LabelChips } from '../world/LabelChip.jsx';
import { NewUniverseDialog } from './NewUniverseDialog.jsx';
import { NO_UNIVERSES, UNIVERSES_URL, addSeriesOptions, explainUniverseFailure, movedNote, renameBody, universeRows, universeSeriesUrl, universeUrl } from './universes-model.js';

/** One universe: title, labels, counts, its series (with Remove) and, for an admin, Rename and Add series. Each action answers an error message, or null when it worked. */
function UniverseCard({ row, options, admin, onRename, onAdd, onRemove }) {
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(row.title);
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const headingId = `universe-${row.slug}`;

  async function run(action) {
    if (busy) return false;
    setBusy(true);
    setMessage(null);
    const error = await action();
    setBusy(false);
    if (error) setMessage(error);
    return !error;
  }

  async function saveRename(e) {
    e.preventDefault();
    if (title.trim() === '') return setMessage('Give the universe a title.');
    if (await run(() => onRename(row, title))) setRenaming(false);
  }

  async function add(e) {
    e.preventDefault();
    if (pick === '') return setMessage('Pick a series to add.');
    if (await run(() => onAdd(row, pick))) setPick('');
  }

  return (
    <li className="lp-universe" aria-labelledby={headingId} data-universe={row.slug}>
      <div className="lp-universe-head">
        <h3 id={headingId} className="lp-universe-title">
          {row.title}
        </h3>
        <LabelChips labels={row.labels.map((l) => l.name)} defs={row.labels} label={`Labels of ${row.title}`} />
        <span className="lp-spacer" />
        {admin && !renaming && (
          <button
            type="button"
            className="btn"
            aria-label={`Rename ${row.title}`}
            onClick={() => {
              setTitle(row.title);
              setMessage(null);
              setRenaming(true);
            }}
          >
            Rename
          </button>
        )}
      </div>
      <p className="secondary">{row.summary}</p>

      {admin && renaming && (
        <form className="lp-universe-rename" onSubmit={saveRename}>
          <label className="lp-field">
            <span className="sf-card-meta">Title</span>
            <input type="text" value={title} maxLength={120} autoComplete="off" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {busy ? 'Saving…' : 'Save'}
          </button>
          <button type="button" className="btn" onClick={() => setRenaming(false)}>
            Cancel
          </button>
        </form>
      )}

      {row.members.length === 0 ? (
        <p className="muted">No series yet.</p>
      ) : (
        <ul className="lp-universe-series" aria-label={`Series in ${row.title}`}>
          {row.members.map((m) => (
            <li key={m.slug}>
              <span>
                {m.bookId ? (
                  <Link to={tabHref(m.bookId, 'shared')} aria-label={`${m.title}: open its shared world`}>
                    {m.title}
                  </Link>
                ) : (
                  m.title
                )}
                {!m.found && <span className="muted"> not found</span>}
              </span>
              {admin && (
                <button type="button" className="btn" aria-label={`Remove ${m.title} from ${row.title}`} disabled={busy} onClick={() => run(() => onRemove(row, m.slug))}>
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {admin && options.length > 0 && (
        <form className="lp-universe-add" onSubmit={add}>
          <label className="lp-field">
            <span className="sf-card-meta">Add series</span>
            <select value={pick} aria-label={`Add a series to ${row.title}`} onChange={(e) => setPick(e.target.value)}>
              <option value="">Choose a series</option>
              {options.map((o) => (
                <option key={o.slug} value={o.slug}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Add series
          </button>
        </form>
      )}

      {message && (
        <p role="alert" className="error">
          {message}
        </p>
      )}
    </li>
  );
}

/**
 * The Universes tab's content. Presentational: the list and the library's series arrive by props; the actions (each answering an error message or null) are
 * callbacks. Without `admin` the list shows no controls.
 * @param {{
 *   universes: any[] | null, series: { slug: string, title?: string | null }[], admin: boolean, error?: string | null, loading?: boolean, notice?: string | null,
 *   onNew?: () => void, onRename?: (row: any, title: string) => Promise<string | null>, onAdd?: (row: any, seriesSlug: string) => Promise<string | null>, onRemove?: (row: any, seriesSlug: string) => Promise<string | null>,
 * }} props
 */
export function UniversesView({ universes, series, admin, error = null, loading = false, notice = null, onNew, onRename, onAdd, onRemove }) {
  const rows = universeRows(universes, series);
  return (
    <section className="sf-card lp-library" aria-labelledby="universes-heading">
      <div className="sf-card-head lp-library-head">
        <h2 id="universes-heading" className="sf-card-title">
          Universes
        </h2>
        {universes && <span className="sf-count">{rows.length}</span>}
        <span className="lp-spacer" />
        {admin && (
          <button type="button" className="btn btn-primary" onClick={onNew}>
            New universe…
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="muted">
          {notice}
        </p>
      )}
      {loading && !universes && !error && (
        <p role="status" className="muted">
          Loading&hellip;
        </p>
      )}
      {universes && rows.length === 0 && (
        <section className="empty-state" aria-labelledby="universes-empty-heading">
          <h2 id="universes-empty-heading">No universes yet.</h2>
          <p className="secondary">{NO_UNIVERSES}</p>
        </section>
      )}
      {rows.length > 0 && (
        <ul className="lp-universe-list">
          {rows.map((r) => (
            <UniverseCard key={r.slug} row={r} options={addSeriesOptions(r.slug, universes, series)} admin={admin} onRename={onRename} onAdd={onAdd} onRemove={onRemove} />
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The Universes tab, loading the list from /api/universes. Only the owner (or a personal-mode library) gets the controls, as for the series studio.
 * @param {{ series: { slug: string, title?: string | null }[] }} props
 */
export function UniversesTab({ series }) {
  const admin = isOwner(useSession());
  const [version, setVersion] = useState(0);
  const [dialog, setDialog] = useState(false);
  const [notice, setNotice] = useState(null);
  const { data, error, loading } = useApi(UNIVERSES_URL, String(version));
  const universes = Array.isArray(data) ? data : null;
  const refresh = () => setVersion((n) => n + 1);

  /** Send a write; answer an error message or null, and refresh the list when it worked. */
  async function write(url, body, fallback) {
    try {
      const { status, json } = await postJson(url, body);
      if (json?.ok) {
        refresh();
        return { result: json, error: null };
      }
      return { result: null, error: explainUniverseFailure(status, json, fallback) };
    } catch {
      return { result: null, error: explainUniverseFailure(0, null, fallback) };
    }
  }

  return (
    <>
      <UniversesView
        universes={universes}
        series={series}
        admin={admin}
        error={error}
        loading={loading}
        notice={notice}
        onNew={() => {
          setNotice(null);
          setDialog(true);
        }}
        onRename={async (row, title) => (await write(universeUrl(row.slug), renameBody(row, title), 'The universe could not be renamed.')).error}
        onAdd={async (row, seriesSlug) => {
          const { result, error: failed } = await write(universeSeriesUrl(row.slug), { add: seriesSlug }, 'The series could not be added.');
          const title = series.find((s) => s.slug === seriesSlug)?.title ?? seriesSlug;
          setNotice(result ? movedNote(result, title, universes ?? []) || null : null);
          return failed;
        }}
        onRemove={async (row, seriesSlug) => {
          setNotice(null);
          return (await write(universeSeriesUrl(row.slug), { remove: seriesSlug }, 'The series could not be removed.')).error;
        }}
      />
      {dialog && (
        <NewUniverseDialog
          onClose={() => setDialog(false)}
          onCreated={() => {
            setDialog(false);
            refresh();
          }}
        />
      )}
    </>
  );
}
