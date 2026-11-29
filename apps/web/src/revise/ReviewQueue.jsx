import { useApi } from '../api.js';
import { RefLink } from '../platform/RefPreview.jsx';
import { ShellExplorer } from '../platform/regions.jsx';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { Link, useNavigate } from '../router.jsx';
import { bookVersion, useStatus } from '../status.jsx';
import { SEVERITIES, SEVERITY_ICON, SEVERITY_LABEL, SOURCES, SOURCE_ERROR, SOURCE_LABEL, SOURCE_PLURAL, buildQueue, countItems, filterItems, parseQueueSearch, queueSearch, styleHref, summaryText, toggleValue } from './model.js';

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
  const suggestions = useApi(`${base(bookId)}/suggestions?state=open`, version);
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
  return <ReviewQueueView bookId={bookId} search={search} sources={sources} onFilter={onFilter} />;
}

/**
 * The page itself, from already-loaded sources (the data side is ReviewQueue above; this is what the tests render).
 * @param {{ bookId: string, search?: string, sources: Record<'continuity' | 'suggestion' | 'task', { on: boolean, loading: boolean, error: string | null, data: any }>, onFilter?: (f: { source: string[], severity: string[] }) => void }} props
 */
export function ReviewQueueView({ bookId, search = '', sources, onFilter = () => {} }) {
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
      {!loading && shown.length === 0 && failed.length < active.length && <p className="muted rq-empty">Nothing to review</p>}
      {shown.length > 0 && (
        <ul className="rq-list" aria-label="Items to review">
          {shown.map((i) => (
            <li key={i.key} className={`rq-item rq-${i.source}`}>
              <p className="rq-meta">
                <span className="rq-source">{SOURCE_LABEL[i.source]}</span>
                {i.severity && (
                  <span className={`rq-severity rq-sev-${i.severity}`}>
                    <span aria-hidden="true">{SEVERITY_ICON[i.severity]}</span> {SEVERITY_LABEL[i.severity]}
                  </span>
                )}
              </p>
              <p className="rq-title">{i.title}</p>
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
