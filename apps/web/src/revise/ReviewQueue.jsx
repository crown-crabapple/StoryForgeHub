import { useMemo, useState } from 'react';
import { useApi } from '../api.js';
import { contextUrl, sendRequest } from '../continuity/requests.js';
import { useContinuityActions } from '../continuity/useContinuityActions.jsx';
import { ShellExplorer, useInStudio } from '../platform/regions.jsx';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { Link, useNavigate } from '../router.jsx';
import { useWrites } from '../shell/writes.jsx';
import { bookVersion, useStatus } from '../status.jsx';
import { suggestionUrl, suggestionsUrl } from '../suggestions/model.js';
import { useInlineSuggestions } from '../suggestions/useInlineSuggestions.js';
import { useSuggestionActions } from '../suggestions/useSuggestionActions.jsx';
import { EditorialInspector } from './EditorialInspector.jsx';
import { ItemDetail } from './ItemDetail.jsx';
import { ItemList } from './ItemList.jsx';
import { ManuscriptPane } from './ManuscriptPane.jsx';
import { itemSceneId } from './manuscript.js';
import { QueueHeader } from './StatTiles.jsx';
import { ChaptersReviewed, PassHeaderControls, PassObjectives, PassesExplorer } from './PassPanels.jsx';
import { createActions, createPassActions } from './actions.js';
import { SEVERITIES, SEVERITY_LABEL, SOURCES, SOURCE_ERROR, SOURCE_PLURAL, batchRequest, batchSummary, buildQueueModel, contextSource, countItems, deferRequest, deferredUrl, filterItems, findItem, outlineChapters, parseQueueSearch, passTiles, passesUrl, queuePath, queueSearch, reopenRequest, scopeModel, splitPasses, statTiles, styleHref, suggestionPager, summaryText, tabCounts, tabItems, toggleValue } from './model.js';

const enc = encodeURIComponent;
const base = (bookId) => `/api/books/${enc(bookId)}`;

/** The items of the current tab that the source and severity filters keep. @param {{ open: any[], resolved: any[] }} model @param {{ source: string[], severity: string[], tab: string }} filter */
export const visibleItems = (model, filter) => filterItems(tabItems(model, filter.tab), filter);

// A deep link always wins, even if its target has gone away. Wait for all sources
// before choosing a default and keep that preview stable across background refreshes.
export function previewKey(model, filter, previous, loading) {
  if (filter.item) return filter.item;
  if (loading) return null;
  const visible = visibleItems(model, filter);
  return findItem(visible, previous)?.key ?? visible[0]?.key ?? null;
}

const loaded = (r) => ({ loading: r.loading, data: r.data });

/**
 * The Review queue page (editorial studio): open continuity findings, open suggestions and open revision tasks (and, under Resolved, what was decided, dismissed or finished) in one tabbed list, with the selected item
 * as a detail on the left and the Editorial inspector on the right. Selecting an item only changes the URL (?item=); nothing is written until a button is used.
 * A source whose module is off is left out; each source loads and fails on its own.
 * @param {{ bookId: string, search?: string }} props `search` is the query string of the URL (?source=, ?severity=, ?item=, ?tab=, ?pass=, ?inpass=0)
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
  const deferredList = useApi(deferredUrl(bookId), key);
  const passList = useApi(passesUrl(bookId), key);
  const outline = useApi(`${base(bookId)}`, key);
  const [passBusy, setPassBusy] = useState(false);
  const [passMessage, setPassMessage] = useState(/** @type {string | null} */ (null));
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
    deferred: loaded(deferredList),
  };
  const filter = parseQueueSearch(search);
  const passes = Array.isArray(passList.data?.passes) ? passList.data.passes : [];
  const pass = filter.pass ? (passes.find((p) => p.slug === filter.pass) ?? null) : null;
  const model = useMemo(
    () =>
      buildQueueModel(bookId, {
        continuity: sources.continuity.on ? sources.continuity.data : null,
        suggestions: sources.suggestion.data,
        tasks: sources.task.on ? sources.task.data : null,
        decided: sources.suggestionDecided.data,
        done: sources.taskDone.data,
        deferred: deferredList.data,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookId, continuity.data, suggestions.data, open.data, doing.data, decided.data, done.data, deferredList.data, continuityOn, tasksOn],
  );
  const scoped = useMemo(() => scopeModel(model, pass, filter.inPass), [model, pass, filter.inPass]);
  const studio = useInStudio();
  const [preview, setPreview] = useState({ scope: '', key: null });
  const scope = `${bookId}|${search}`;
  const loading = Object.values(sources).some((s) => s.loading) || (filter.pass && passList.loading);
  const selectedKey = studio ? previewKey(scoped, filter, preview.scope === scope ? preview.key : null, loading) : filter.item;
  if (preview.scope !== scope || preview.key !== selectedKey) setPreview({ scope, key: selectedKey });
  const item = findItem(model.all, selectedKey);
  const source = item ? contextSource(item) : null;
  const context = useApi(source ? contextUrl(bookId, source) : null, key);
  const suggestionOne = useApi(item?.source === 'suggestion' ? suggestionUrl(bookId, item.id) : null, key);
  // the inline manuscript: the selected item's scene, and the pending hunks of every suggestion on it
  const sceneId = itemSceneId(item);
  const sceneApi = useApi(sceneId ? `${base(bookId)}/scenes/${enc(sceneId)}` : null, key);
  const inline = useInlineSuggestions({ bookId, target: sceneId ? { id: sceneId, kind: 'scene' } : null, enabled: Boolean(sceneId), version: key });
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
        list: () => visibleItems(scoped, filter),
        select: (k) => navigate(hrefFor(k)),
        onChanged,
        copy: (text) => navigator.clipboard.writeText(text),
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [bookId, sg.decide, cf.acknowledge, track, scoped, search],
  );
  const passActs = useMemo(
    () => createPassActions({ bookId, send: sendRequest, track, onChanged }),
    [bookId, track],
  );
  /** Run a pass write: the controls are off meanwhile and a refusal is shown. @param {() => Promise<any>} run */
  const guarded = async (run) => {
    setPassBusy(true);
    setPassMessage(null);
    const r = await run();
    setPassBusy(false);
    if (!r.ok && r.error) setPassMessage(r.error);
    return r;
  };
  const passActions = {
    create: async (title) => {
      const r = await guarded(() => passActs.create(title));
      if (r.ok && r.slug) navigate(`${queuePath(bookId)}${queueSearch({ pass: r.slug })}`);
      return r;
    },
    update: (p, patch) => guarded(() => passActs.update(p, patch)),
    archive: async (p) => {
      if (!window.confirm(`Archive the pass "${p.title}"? It leaves the list and its file moves to the trash.`)) return { ok: false, error: null };
      const r = await guarded(() => passActs.archive(p));
      if (r.ok) navigate(`${queuePath(bookId)}${queueSearch({ ...filter, pass: null })}`);
      return r;
    },
    addItem: (p, it) => guarded(() => passActs.addItem(p, it)),
    removeItem: (p, it) => guarded(() => passActs.removeItem(p, it)),
  };
  const doneAction = async (it) => {
    setTaskError(null);
    const r = await actions.done(it);
    if (!r.ok) setTaskError(r.error);
  };
  const deferAction = async (it) => {
    setTaskError(null);
    const r = await actions.defer(it);
    if (!r.ok) setTaskError(r.error);
  };
  const reopenAction = async (it) => {
    setTaskError(null);
    const r = await actions.reopen(it);
    if (!r.ok) setTaskError(r.error);
  };

  const onFilter = (next) => navigate(`${queuePath(bookId)}${queueSearch({ ...next, item: null })}`);
  const onCheck = (id, on) => setSelected((cur) => (on ? (cur.includes(id) ? cur : [...cur, id]) : cur.filter((x) => x !== id)));
  async function onBatch(decision) {
    const ids = selected;
    if (ids.length === 0 || batch.busy) return;
    if (decision === 'defer' || decision === 'reopen') {
      setBatch({ busy: true, summary: null });
      let n = 0;
      for (const id of ids) {
        const request = decision === 'defer' ? deferRequest(bookId, `suggestion:${id}`) : reopenRequest(bookId, `suggestion:${id}`);
        const r = await track(bookId, () => sendRequest(request));
        if (r.status === 200) n += 1;
      }
      setBatch({ busy: false, summary: { headline: `${decision === 'defer' ? 'Deferred' : 'Reopened'} ${n} of ${ids.length} ${ids.length === 1 ? 'suggestion' : 'suggestions'}.`, failed: [] } });
      setSelected([]);
      setReload((x) => x + 1);
      return;
    }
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
        selectedKey={selectedKey}
        sources={sources}
        onFilter={onFilter}
        selected={selected}
        onSelect={onCheck}
        onBatch={onBatch}
        batch={batch}
        suggestion={{ ...loaded(suggestionOne), error: suggestionOne.error }}
        context={context.data}
        actions={{ ...actions, done: doneAction, defer: deferAction, reopen: reopenAction }}
        passes={passes}
        chapters={outlineChapters(outline.data)}
        passActions={passActions}
        passBusy={passBusy}
        passMessage={passMessage}
        busy={sg.busy}
        error={sg.error ?? taskError}
        compare={compare}
        onCompare={() => setCompare((c) => !c)}
        manuscript={sceneId ? { sceneId, scene: { loading: sceneApi.loading, data: sceneApi.data, error: sceneApi.error }, suggestionMarks: inline.marks } : null}
      />
      {sg.ui}
      {cf.ui}
    </>
  );
}

const NO_ACTIONS = { accept: () => {}, decline: () => {}, applyNext: () => {}, dismiss: () => {}, done: () => {}, defer: () => {}, reopen: () => {}, copy: () => {} };
const NO_PASS_ACTIONS = { create: async () => ({ ok: false }), update: async () => ({ ok: false }), archive: async () => ({ ok: false }), addItem: async () => ({ ok: false }), removeItem: async () => ({ ok: false }) };
const NO_SUGGESTION = { data: null, loading: false, error: null };

/**
 * The page itself, from already-loaded sources (the data side is ReviewQueue above; this is what the tests render).
 * `sources` holds the three lists (and optionally `suggestionDecided` and `taskDone`, what the Resolved tab lists, and `deferred`, GET /review/deferred). Suggestion rows have a checkbox; "Accept selected" / "Decline selected"
 * act on the checked ones (batch review). `batch.summary` is the result of the last call. `suggestion` is the opened suggestion of the selected item, `context` the lines around a finding's evidence.
 * @param {{ bookId: string, search?: string, selectedKey?: string | null, sources: Record<string, { on?: boolean, loading: boolean, error?: string | null, data: any }>, onFilter?: (f: { source: string[], severity: string[] }) => void,
 *   selected?: string[], onSelect?: (id: string, on: boolean) => void, onBatch?: (decision: 'accept' | 'decline' | 'defer' | 'reopen') => void, batch?: { busy: boolean, summary: { headline: string, failed: { id: string, title: string, reason: string }[] } | null },
 *   suggestion?: { data: any, loading: boolean, error: string | null }, context?: any, actions?: any, busy?: boolean, error?: string | null, compare?: boolean, onCompare?: () => void,
 *   passes?: any[], chapters?: { id: string, label: string, title: string }[], passActions?: any, passBusy?: boolean, passMessage?: string | null,
 *   manuscript?: { sceneId: string, scene: { loading: boolean, data: any, error?: string | null }, suggestionMarks?: any[] } | null }} props `passes` is GET /passes; with ?pass=<slug> the page is that pass's studio.
 *   `manuscript`: the selected item's scene; when given, the centre shows the scene with the items marked inline and the item's panel docked under it
 */
export function ReviewQueueView({
  bookId,
  search = '',
  sources,
  selectedKey = null,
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
  passes = [],
  chapters = [],
  passActions = NO_PASS_ACTIONS,
  passBusy = false,
  passMessage = null,
  manuscript = null,
}) {
  const filter = parseQueueSearch(search);
  const model = buildQueueModel(bookId, {
    continuity: sources.continuity.on ? sources.continuity.data : null,
    suggestions: sources.suggestion.on ? sources.suggestion.data : null,
    tasks: sources.task.on ? sources.task.data : null,
    decided: sources.suggestionDecided?.data ?? null,
    done: sources.taskDone?.data ?? null,
    deferred: sources.deferred?.data ?? null,
  });
  const pass = filter.pass ? (passes.find((p) => p.slug === filter.pass) ?? null) : null;
  const scoped = scopeModel(model, pass, filter.inPass);
  const items = scoped.open;
  const shown = visibleItems(scoped, filter);
  const split = splitPasses({ passes });
  const counts = countItems(items);
  const passCtx = { pass, active: split.active, onAdd: passActions.addItem, onRemove: passActions.removeItem };
  const active = SOURCES.filter((s) => sources[s].on);
  const loading = active.some((s) => sources[s].loading);
  const failed = active.filter((s) => !sources[s].loading && sources[s].error);
  const filtered = filter.source.length > 0 || filter.severity.length > 0;
  const studio = useInStudio();
  const item = findItem(model.all, filter.item ?? selectedKey);
  const hrefFor = (k, tab = filter.tab) => `${queuePath(bookId)}${queueSearch({ ...filter, item: k, tab })}`;
  const pager = item ? suggestionPager(visibleItems(scoped, { ...filter, tab: 'open' }), item.key) : { n: 0, total: 0, prev: null, next: null };
  const list = (
    <div className="rq-side-col">
      <ItemList
        tab={filter.tab}
        counts={tabCounts(scoped, filter)}
        items={shown}
        selectedKey={item?.key ?? null}
        hrefFor={hrefFor}
        selected={selected}
        onCheck={onSelect}
        onBatch={onBatch}
        batch={batch}
        loading={loading}
        emptyOk={failed.length < active.length}
        pass={pass}
        inPass={filter.inPass}
        onInPass={(on) => onFilter({ ...filter, inPass: on })}
      />
    </div>
  );
  return (
    <main id="main" tabIndex={-1} className="page review-queue" data-book={bookId}>
      {studio && <ShellExplorer label="Review items"><div className="review-queue">{list}</div></ShellExplorer>}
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
        <PassesExplorer bookId={bookId} passes={split} chapters={chapters} selected={pass?.slug ?? null} busy={passBusy} onCreate={passActions.create} />
      </ShellExplorer>
      {pass ? (
        <QueueHeader
          tiles={passTiles(model, pass, chapters)}
          loading={loading}
          title={pass.title}
          subline={`${(pass.items ?? []).length} ${(pass.items ?? []).length === 1 ? 'item' : 'items'} in this pass`}
          trailing={
            <PassHeaderControls
              key={pass.sha256}
              pass={pass}
              busy={passBusy}
              onToggleStatus={() => passActions.update(pass, { status: pass.status === 'done' ? 'active' : 'done' })}
              onRename={(title) => passActions.update(pass, { title })}
              onArchive={() => passActions.archive(pass)}
            />
          }
        />
      ) : (
        <QueueHeader tiles={statTiles(model, active)} loading={loading} />
      )}
      {passMessage && (
        <p className="error rq-error" role="alert">
          {passMessage}
        </p>
      )}
      {pass && (
        <div className="rq-pass-cards">
          <PassObjectives key={`goals-${pass.sha256}`} pass={pass} busy={passBusy} onSave={(goals) => passActions.update(pass, { goals })} />
          <ChaptersReviewed pass={pass} chapters={chapters} busy={passBusy} onSave={(ids) => passActions.update(pass, { chapters_reviewed: ids })} />
        </div>
      )}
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
          {studio && !item && !loading && (
            <p role="status">{filter.item ? 'This review item is unavailable.' : 'No items match this view.'} {shown[0] && <Link to={hrefFor(shown[0].key)}>Open first result</Link>}</p>
          )}
          {item && manuscript ? (
            <ManuscriptPane
              item={item}
              items={filterItems(items, filter)}
              scene={manuscript.scene}
              sceneId={manuscript.sceneId}
              suggestionMarks={manuscript.suggestionMarks ?? []}
              pager={pager}
              hrefFor={hrefFor}
              detail={{ suggestion, context, busy, error, actions, compare, onCompare, passCtx }}
            />
          ) : (item || !studio) && (
            <ItemDetail item={item} suggestion={suggestion} context={context} pager={pager} hrefFor={hrefFor} busy={busy} error={error} actions={actions} compare={compare} onCompare={onCompare} passCtx={passCtx} />
          )}
        </div>
        {!studio && list}
      </div>
      <EditorialInspector item={item} suggestionData={suggestion.data} busy={busy || passBusy} actions={actions} passCtx={passCtx} />
    </main>
  );
}
