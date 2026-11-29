import { useState } from 'react';
import { useApi } from '../api.js';
import { RefLink } from '../platform/RefPreview.jsx';
import { ShellExplorer } from '../platform/regions.jsx';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { sendRequest } from '../continuity/requests.js';
import { Link, useNavigate } from '../router.jsx';
import { useWrites } from '../shell/writes.jsx';
import { bookVersion, useStatus } from '../status.jsx';
import { SEVERITIES, SEVERITY_ICON, SEVERITY_LABEL, SOURCES, SOURCE_ERROR, SOURCE_LABEL, SOURCE_PLURAL, batchRequest, batchSummary, buildQueue, countItems, filterItems, parseQueueSearch, queueSearch, styleHref, summaryText, toggleValue } from './model.js';

const enc = encodeURIComponent;
const base = (bookId) => `/api/books/${enc(bookId)}`;

/**
 * The Review queue page (v3 Phase 4): open continuity findings, open suggestions and open revision tasks in one list, each linking to where it is acted on.
 * Read-mostly: nothing is written here and no check or scan is started. A source whose module is off is left out; each source loads and fails on its own.
 * @param {{ bookId: string, search?: string }} props `search` is the query string of the URL (?source=, ?severity=)
 */
export function ReviewQueue({ bookId, search = '' }) {
  const { moduleOn } = usePrefs();
  const { status } = useStatus();
  const navigate = useNavigate();
  const version = bookVersion(status, bookId);
  const continuityOn = moduleOn('continuity');
  const tasksOn = moduleOn('tasks');
  const continuity = useApi(continuityOn ? `${base(bookId)}/continuity` : null, version);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const [batch, setBatch] = useState(/** @type {{ busy: boolean, summary: { headline: string, failed: { id: string, title: string, reason: string }[] } | null }} */ ({ busy: false, summary: null }));
  const { track } = useWrites();
  const suggestions = useApi(`${base(bookId)}/suggestions?state=open`, `${version}:${reload}`);
  const open = useApi(tasksOn ? `${base(bookId)}/tasks?status=open` : null, version);
  const doing = useApi(tasksOn ? `${base(bookId)}/tasks?status=doing` : null, version);
  const tasks = {
    loading: open.loading || doing.loading,
    error: open.error ?? doing.error,
    data: open.data && doing.data ? [open.data, doing.data] : null,
  };
  const sources = {
    continuity: { on: continuityOn, loading: continuity.loading, error: continuity.error ?? (continuityOn && !continuity.loading && !continuity.data ? 'missing' : null), data: continuity.data },
    suggestion: { on: true, loading: suggestions.loading, error: suggestions.error ?? (!suggestions.loading && !suggestions.data ? 'missing' : null), data: suggestions.data },
    task: { on: tasksOn, loading: tasks.loading, error: tasks.error ?? (tasksOn && !tasks.loading && !tasks.data ? 'missing' : null), data: tasks.data },
  };
  const onFilter = (next) => navigate(`${window.location.pathname}${queueSearch(next)}`);
  const onSelect = (id, on) => setSelected((cur) => (on ? (cur.includes(id) ? cur : [...cur, id]) : cur.filter((x) => x !== id)));
  async function onBatch(decision) {
    const ids = selected;
    if (ids.length === 0 || batch.busy) return;
    if (decision === 'accept' && !window.confirm(`Accept ${ids.length} ${ids.length === 1 ? 'suggestion' : 'suggestions'}? Each one changes your text; you can undo them one at a time.`)) return;
    const titles = Object.fromEntries(buildQueue(bookId, { suggestions: suggestions.data }).map((i) => [i.suggestionId, i.title]));
    setBatch({ busy: true, summary: null });
    const { status, json } = await track(bookId, () => sendRequest(batchRequest(bookId, ids, decision)));
    const summary = status === 200 && Array.isArray(json?.results) ? batchSummary(decision, json.results, titles) : { headline: `Nothing was ${decision === 'accept' ? 'accepted' : 'declined'}. ${json?.message ?? 'The request did not go through.'}`, failed: [] };
    setBatch({ busy: false, summary });
    setSelected([]);
    setReload((n) => n + 1);
  }
  return <ReviewQueueView bookId={bookId} search={search} sources={sources} onFilter={onFilter} selected={selected} onSelect={onSelect} onBatch={onBatch} batch={batch} />;
}

/**
 * The page itself, from already-loaded sources (the data side is ReviewQueue above; this is what the tests render).
 * Suggestion rows have a checkbox; "Accept selected" / "Decline selected" act on the checked ones (batch review). `batch.summary` is the result of the last call.
 * @param {{ bookId: string, search?: string, sources: Record<'continuity' | 'suggestion' | 'task', { on: boolean, loading: boolean, error: string | null, data: any }>, onFilter?: (f: { source: string[], severity: string[] }) => void,
 *   selected?: string[], onSelect?: (id: string, on: boolean) => void, onBatch?: (decision: 'accept' | 'decline') => void, batch?: { busy: boolean, summary: { headline: string, failed: { id: string, title: string, reason: string }[] } | null } }} props
 */
export function ReviewQueueView({ bookId, search = '', sources, onFilter = () => {}, selected = [], onSelect = () => {}, onBatch = () => {}, batch = { busy: false, summary: null } }) {
  const filter = parseQueueSearch(search);
  const items = buildQueue(bookId, {
    continuity: sources.continuity.on ? sources.continuity.data : null,
    suggestions: sources.suggestion.on ? sources.suggestion.data : null,
    tasks: sources.task.on ? sources.task.data : null,
  });
  const shown = filterItems(items, filter);
  const counts = countItems(items);
  const active = SOURCES.filter((s) => sources[s].on);
  const loading = active.some((s) => sources[s].loading);
  const failed = active.filter((s) => !sources[s].loading && sources[s].error);
  const hasSuggestions = shown.some((i) => i.source === 'suggestion');
  const none = selected.length === 0 || batch.busy;
  const filtered = filter.source.length > 0 || filter.severity.length > 0;
  return (
    <main id="main" tabIndex={-1} className="page review-queue" data-book={bookId}>
      <ShellExplorer label="Queue filters">
        <div className="rq-filters">
          <fieldset className="rq-group">
            <legend>Source</legend>
            {active.map((s) => (
              <label key={s} className="rq-check">
                <input type="checkbox" checked={filter.source.length === 0 || filter.source.includes(s)} onChange={(e) => onFilter({ ...filter, source: toggleValue(filter.source, active, s, e.target.checked) })} />{' '}
                {SOURCE_PLURAL[s]} <span className="muted">({counts.bySource[s]})</span>
              </label>
            ))}
          </fieldset>
          <fieldset className="rq-group">
            <legend>Severity</legend>
            {SEVERITIES.map((v) => (
              <label key={v} className="rq-check">
                <input type="checkbox" checked={filter.severity.length === 0 || filter.severity.includes(v)} onChange={(e) => onFilter({ ...filter, severity: toggleValue(filter.severity, SEVERITIES, v, e.target.checked) })} />{' '}
                {SEVERITY_LABEL[v]} <span className="muted">({counts.bySeverity[v]})</span>
              </label>
            ))}
            <p className="muted rq-note">Severity applies to continuity findings. Suggestions and tasks have none and always show.</p>
          </fieldset>
        </div>
      </ShellExplorer>
      <h1>Review queue</h1>
      <p className="rq-summary" role="status">
        {loading ? 'Loading…' : filtered ? `${shown.length} of ${summaryText(items)}` : summaryText(items)}
      </p>
      {failed.map((s) => (
        <p key={s} className="error rq-error" role="alert">
          {SOURCE_ERROR[s]}
        </p>
      ))}
      <p className="muted rq-style">
        <strong>Style checks:</strong> style and grammar run from the <Link to={styleHref(bookId)}>Style page</Link>, not from this queue.
      </p>
      {hasSuggestions && (
        <div className="rq-batch" role="group" aria-label="Batch review of suggestions">
          <button type="button" className="rq-batch-accept" disabled={none} onClick={() => onBatch('accept')}>
            Accept selected
          </button>{' '}
          <button type="button" className="rq-batch-decline" disabled={none} onClick={() => onBatch('decline')}>
            Decline selected
          </button>{' '}
          <span className="muted rq-batch-count">{selected.length} selected</span>
        </div>
      )}
      <div className="rq-batch-result" role="status">
        {batch.summary && (
          <>
            <p>{batch.summary.headline}</p>
            {batch.summary.failed.length > 0 && (
              <ul>
                {batch.summary.failed.map((f) => (
                  <li key={f.id}>
                    {f.title}: {f.reason}.
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
      {!loading && shown.length === 0 && failed.length < active.length && <p className="muted rq-empty">Nothing to review</p>}
      {shown.length > 0 && (
        <ul className="rq-list" aria-label="Items to review">
          {shown.map((i) => (
            <li key={i.key} className={`rq-item rq-${i.source}`}>
              <p className="rq-meta">
                <span className="rq-source">{SOURCE_LABEL[i.source]}</span>
                {i.badge && <span className="rq-badge">{i.badge}</span>}
                {i.severity && (
                  <span className={`rq-severity rq-sev-${i.severity}`}>
                    <span aria-hidden="true">{SEVERITY_ICON[i.severity]}</span> {SEVERITY_LABEL[i.severity]}
                  </span>
                )}
              </p>
              <p className="rq-title">
                {i.source === 'suggestion' ? (
                  <label className="rq-select">
                    <input type="checkbox" checked={selected.includes(i.suggestionId)} onChange={(e) => onSelect(i.suggestionId, e.target.checked)} /> {i.title}
                  </label>
                ) : (
                  i.title
                )}
              </p>
              {i.detail && <p className="rq-detail muted">{i.detail}</p>}
              <p className="rq-actions">
                {i.target && <RefLink target={i.target} label={i.targetLabel} />}
                <Link to={i.href} className="rq-open" aria-label={`Open: ${i.title}`}>
                  Open
                </Link>
              </p>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
