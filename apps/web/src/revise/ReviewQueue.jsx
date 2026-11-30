import { useMemo, useState } from 'react';
import { useApi } from '../api.js';
import { contextUrl, sendRequest } from '../continuity/requests.js';
import { useContinuityActions } from '../continuity/useContinuityActions.jsx';
import { ShellExplorer } from '../platform/regions.jsx';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { Link, useNavigate } from '../router.jsx';
import { useWrites } from '../shell/writes.jsx';
import { bookVersion, useStatus } from '../status.jsx';
import { suggestionUrl, suggestionsUrl } from '../suggestions/model.js';
import { useSuggestionActions } from '../suggestions/useSuggestionActions.jsx';
import { EditorialInspector } from './EditorialInspector.jsx';
import { ItemDetail } from './ItemDetail.jsx';
import { ItemList } from './ItemList.jsx';
import { QueueHeader } from './StatTiles.jsx';
import { createActions } from './actions.js';
import { SEVERITIES, SEVERITY_LABEL, SOURCES, SOURCE_ERROR, SOURCE_PLURAL, batchRequest, batchSummary, buildQueueModel, contextSource, countItems, filterItems, findItem, parseQueueSearch, queuePath, queueSearch, statTiles, styleHref, suggestionPager, summaryText, tabCounts, tabItems, toggleValue } from './model.js';

const enc = encodeURIComponent;
const base = (bookId) => `/api/books/${enc(bookId)}`;

/** The items of the current tab that the source and severity filters keep. @param {{ open: any[], resolved: any[] }} model @param {{ source: string[], severity: string[], tab: string }} filter */
export const visibleItems = (model, filter) => filterItems(tabItems(model, filter.tab), filter);

const loaded = (r) => ({ loading: r.loading, data: r.data });

/**
 * The Review queue page (editorial studio): open continuity findings, open suggestions and open revision tasks (and, under Resolved, what was decided, dismissed or finished) in one tabbed list, with the selected item
 * as a detail on the left and the Editorial inspector on the right. Selecting an item only changes the URL (?item=); nothing is written until a button is used.
 * A source whose module is off is left out; each source loads and fails on its own.
 * @param {{ bookId: string, search?: string }} props `search` is the query string of the URL (?source=, ?severity=, ?item=, ?tab=)
 */
export function ReviewQueue({ bookId, search = '' }) {
  const { moduleOn } = usePrefs();
  const { status } = useStatus();
  const navigate = useNavigate();
  const version = bookVersion(status, bookId);
  const continuityOn = moduleOn('continuity');
  const tasksOn = moduleOn('tasks');
  const [reload, setReload] = useState(0);
  const key = `${version}:${reload}`;
  const continuity = useApi(continuityOn ? `${base(bookId)}/continuity` : null, key);
  const [selected, setSelected] = useState(/** @type {string[]} */ ([]));
  const [batch, setBatch] = useState(/** @type {{ busy: boolean, summary: { headline: string, failed: { id: string, title: string, reason: string }[] } | null }} */ ({ busy: false, summary: null }));
  const [compare, setCompare] = useState(false);
  const [taskError, setTaskError] = useState(/** @type {string | null} */ (null));
  const { track } = useWrites();
  const suggestions = useApi(suggestionsUrl(bookId, { state: 'open' }), key);
  const decided = useApi(suggestionsUrl(bookId, { state: 'decided' }), key);
  const open = useApi(tasksOn ? `${base(bookId)}/tasks?status=open` : null, key);
  const doing = useApi(tasksOn ? `${base(bookId)}/tasks?status=doing` : null, key);
  const done = useApi(tasksOn ? `${base(bookId)}/tasks?status=done` : null, key);
  const tasks = {
    loading: open.loading || doing.loading,
    error: open.error ?? doing.error,
    data: open.data && doing.data ? [open.data, doing.data] : null,
  };
  const sources = {
    continuity: { on: continuityOn, loading: continuity.loading, error: continuity.error ?? (continuityOn && !continuity.loading && !continuity.data ? 'missing' : null), data: continuity.data },
    suggestion: { on: true, loading: suggestions.loading, error: suggestions.error ?? (!suggestions.loading && !suggestions.data ? 'missing' : null), data: suggestions.data },
    task: { on: tasksOn, loading: tasks.loading, error: tasks.error ?? (tasksOn && !tasks.loading && !tasks.data ? 'missing' : null), data: tasks.data },
    // the resolved side: a source that cannot be listed is simply left out of Resolved
    suggestionDecided: loaded(decided),
    taskDone: loaded(done),
  };
  const filter = parseQueueSearch(search);
  const model = useMemo(
    () =>
      buildQueueModel(bookId, {
        continuity: sources.continuity.on ? sources.continuity.data : null,
        suggestions: sources.suggestion.data,
        tasks: sources.task.on ? sources.task.data : null,
        decided: sources.suggestionDecided.data,
        done: sources.taskDone.data,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookId, continuity.data, suggestions.data, open.data, doing.data, decided.data, done.data, continuityOn, tasksOn],
  );
  const item = findItem(model.all, filter.item);
  const source = item ? contextSource(item) : null;
  const context = useApi(source ? contextUrl(bookId, source) : null, key);
  const suggestionOne = useApi(item?.source === 'suggestion' ? suggestionUrl(bookId, item.id) : null, key);
  const hrefFor = (k, tab = filter.tab) => `${queuePath(bookId)}${queueSearch({ ...filter, item: k, tab })}`;

  const onChanged = () => setReload((n) => n + 1);
  const sg = useSuggestionActions({ bookId, onChanged });
  const cf = useContinuityActions({ bookId, onChanged });
  const actions = useMemo(
    () =>
      createActions({
        bookId,
        decide: sg.decide,
        acknowledge: cf.acknowledge,
        send: sendRequest,
        track,
        list: () => visibleItems(model, filter),
        select: (k) => navigate(hrefFor(k)),
        onChanged,
        copy: (text) => navigator.clipboard.writeText(text),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookId, sg.decide, cf.acknowledge, track, model, search],
  );
  const doneAction = async (it) => {
    setTaskError(null);
    const r = await actions.done(it);
    if (!r.ok) setTaskError(r.error);
  };

  const onFilter = (next) => navigate(`${queuePath(bookId)}${queueSearch(next)}`);
  const onCheck = (id, on) => setSelected((cur) => (on ? (cur.includes(id) ? cur : [...cur, id]) : cur.filter((x) => x !== id)));
  async function onBatch(decision) {
    const ids = selected;
    if (ids.length === 0 || batch.busy) return;
    if (decision === 'accept' && !window.confirm(`Accept ${ids.length} ${ids.length === 1 ? 'suggestion' : 'suggestions'}? Each one changes your text; you can undo them one at a time.`)) return;
    const titles = Object.fromEntries(model.open.filter((i) => i.source === 'suggestion').map((i) => [i.suggestionId, i.title]));
    setBatch({ busy: true, summary: null });
    const { status: code, json } = await track(bookId, () => sendRequest(batchRequest(bookId, ids, decision)));
    const summary = code === 200 && Array.isArray(json?.results) ? batchSummary(decision, json.results, titles) : { headline: `Nothing was ${decision === 'accept' ? 'accepted' : 'declined'}. ${json?.message ?? 'The request did not go through.'}`, failed: [] };
    setBatch({ busy: false, summary });
    setSelected([]);
    setReload((n) => n + 1);
  }
  return (
    <>
      <ReviewQueueView
        bookId={bookId}
        search={search}
        sources={sources}
        onFilter={onFilter}
        selected={selected}
        onSelect={onCheck}
        onBatch={onBatch}
        batch={batch}
        suggestion={{ ...loaded(suggestionOne), error: suggestionOne.error }}
        context={context.data}
        actions={{ ...actions, done: doneAction }}
        busy={sg.busy}
        error={sg.error ?? taskError}
        compare={compare}
        onCompare={() => setCompare((c) => !c)}
      />
      {sg.ui}
      {cf.ui}
    </>
  );
}

const NO_ACTIONS = { accept: () => {}, decline: () => {}, applyNext: () => {}, dismiss: () => {}, done: () => {}, copy: () => {} };
const NO_SUGGESTION = { data: null, loading: false, error: null };

/**
 * The page itself, from already-loaded sources (the data side is ReviewQueue above; this is what the tests render).
 * `sources` holds the three lists (and optionally `suggestionDecided` and `taskDone`, what the Resolved tab lists). Suggestion rows have a checkbox; "Accept selected" / "Decline selected"
 * act on the checked ones (batch review). `batch.summary` is the result of the last call. `suggestion` is the opened suggestion of the selected item, `context` the lines around a finding's evidence.
 * @param {{ bookId: string, search?: string, sources: Record<string, { on?: boolean, loading: boolean, error?: string | null, data: any }>, onFilter?: (f: { source: string[], severity: string[] }) => void,
 *   selected?: string[], onSelect?: (id: string, on: boolean) => void, onBatch?: (decision: 'accept' | 'decline') => void, batch?: { busy: boolean, summary: { headline: string, failed: { id: string, title: string, reason: string }[] } | null },
 *   suggestion?: { data: any, loading: boolean, error: string | null }, context?: any, actions?: any, busy?: boolean, error?: string | null, compare?: boolean, onCompare?: () => void }} props
 */
export function ReviewQueueView({
  bookId,
  search = '',
  sources,
  onFilter = () => {},
  selected = [],
  onSelect = () => {},
  onBatch = () => {},
  batch = { busy: false, summary: null },
  suggestion = NO_SUGGESTION,
  context = null,
  actions = NO_ACTIONS,
  busy = false,
  error = null,
  compare = false,
  onCompare = () => {},
}) {
  const filter = parseQueueSearch(search);
  const model = buildQueueModel(bookId, {
    continuity: sources.continuity.on ? sources.continuity.data : null,
    suggestions: sources.suggestion.on ? sources.suggestion.data : null,
    tasks: sources.task.on ? sources.task.data : null,
    decided: sources.suggestionDecided?.data ?? null,
    done: sources.taskDone?.data ?? null,
  });
  const items = model.open;
  const shown = visibleItems(model, filter);
  const counts = countItems(items);
  const active = SOURCES.filter((s) => sources[s].on);
  const loading = active.some((s) => sources[s].loading);
  const failed = active.filter((s) => !sources[s].loading && sources[s].error);
  const filtered = filter.source.length > 0 || filter.severity.length > 0;
  const item = findItem(model.all, filter.item);
  const hrefFor = (k, tab = filter.tab) => `${queuePath(bookId)}${queueSearch({ ...filter, item: k, tab })}`;
  const pager = item ? suggestionPager(visibleItems(model, { ...filter, tab: 'open' }), item.key) : { n: 0, total: 0, prev: null, next: null };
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
      <QueueHeader tiles={statTiles(model, active)} loading={loading} />
      <p className="rq-summary" role="status">
        {loading ? 'Loading…' : filtered ? `${filterItems(items, filter).length} of ${summaryText(items)}` : summaryText(items)}
      </p>
      {failed.map((s) => (
        <p key={s} className="error rq-error" role="alert">
          {SOURCE_ERROR[s]}
        </p>
      ))}
      <p className="muted rq-style">
        <strong>Style checks:</strong> style and grammar run from the <Link to={styleHref(bookId)}>Style page</Link>, not from this queue.
      </p>
      <div className="rq-layout">
        <div className="rq-main">
          <ItemDetail item={item} suggestion={suggestion} context={context} pager={pager} hrefFor={hrefFor} busy={busy} error={error} actions={actions} compare={compare} onCompare={onCompare} />
        </div>
        <div className="rq-side-col">
          <ItemList
            tab={filter.tab}
            counts={tabCounts(model, filter)}
            items={shown}
            selectedKey={item?.key ?? null}
            hrefFor={hrefFor}
            selected={selected}
            onCheck={onSelect}
            onBatch={onBatch}
            batch={batch}
            loading={loading}
            emptyOk={failed.length < active.length}
          />
        </div>
      </div>
      <EditorialInspector item={item} suggestionData={suggestion.data} busy={busy} actions={actions} />
    </main>
  );
}
