import { useEffect, useMemo, useState } from 'react';
import { useApi } from '../api.js';
import { abilities } from '../collab/model.js';
import { uploadAsset } from '../notes/upload.js';
import { useSession } from '../shared/session.jsx';
import { Link, useNavigate } from '../router.jsx';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { ArcPanel } from '../planner/ArcPanel.jsx';
import { useWrites } from '../shell/writes.jsx';
import { bookVersion, useStatus } from '../status.jsx';
import { send } from '../structure/helpers.js';
import { PreviewDialog } from '../structure/PreviewDialog.jsx';
import { RailSuggestions } from '../suggestions/RailSuggestions.jsx';
import { suggestionsUrl } from '../suggestions/model.js';
import { impactOf, usageUrl } from '../series/model.js';
import { Dialog } from '../shell/Dialog.jsx';
import { crossBookTarget, sharedNotice } from '../world/model.js';
import { CodexPage } from './CodexPage.jsx';
import { ChangeSlugDialog, EditFieldsDialog, NewEntryDialog, NewTypeDialog } from './dialogs.jsx';
import { EntryBodyEditor } from './EntryBodyEditor.jsx';
import { codexHref, defaultTypeKey, parseCodexSearch, placesHref, sidebarRows } from './model.js';
import { archiveRequest, copyToBookRequest, explainCodexFailure, fieldsRequest, moveToSeriesRequest, restoreRequest } from './requests.js';

const enc = encodeURIComponent;
const SEARCH_DELAY_MS = 250;

/**
 * /books/:id/codex. Fetches the entries, keeps the selection in the URL (?type= and ?entry=) and runs the write flows: a form, the dry-run
 * preview with its diffs, and only then the real write.
 * `places` (M04-J04): the Places tab, the same page locked to the location type, with its own URL (/books/:id/places?entry=).
 * @param {{ bookId: string, search?: string, places?: boolean }} props `search` is the query string of the URL
 */
export function CodexView({ bookId, search = '', places = false }) {
  const { status } = useStatus();
  const navigate = useNavigate();
  const { track } = useWrites();
  const readOnly = abilities(useSession()).readOnly;
  const prefs = usePrefs();
  const [bump, setBump] = useState(0);
  const version = `${bookVersion(status, bookId)}|${bump}`;
  const api = `/api/books/${enc(bookId)}`;
  const { data: types } = useApi(`${api}/codex/types`, version);
  const { data: list, error, loading } = useApi(`${api}/codex/entries`, version);
  const { data: objects } = useApi(`${api}/objects?kinds=entry,thread,event`, version);
  const { data: notesData } = useApi(`${api}/notes`, version);
  const { data: outline } = useApi(api, version); // the chapters and scenes the canon and state cards name
  const { data: books } = useApi('/api/books'); // the World explorer's heading names the book
  const { data: labelData } = useApi(`${api}/labels`, version); // the label chips and the label filter
  const { data: targets } = useApi(`${api}/link-targets`, version); // where a link into another book leads
  const suggestionsOn = prefs.moduleOn('suggestions');
  const { data: openSuggestions } = useApi(suggestionsOn ? suggestionsUrl(bookId, { state: 'open' }) : null, version); // one list per book: the badges on the cards

  const [query, setQuery] = useState('');
  const [statusKey, setStatusKey] = useState('all');
  const [sort, setSort] = useState('name');
  const [searchText, setSearchText] = useState(false);
  const [scope, setScope] = useState('all'); // All / This book / Shared (books in a series)
  const [labelFilter, setLabelFilter] = useState('');
  const [banner, setBanner] = useState(null); // what the last change reported (the W309 of a copy)
  const [textIds, setTextIds] = useState(null);
  const [dialog, setDialog] = useState(null); // { kind: 'new' | 'type' } or { kind: 'edit' | 'slug', entry }
  const [flow, setFlow] = useState(null); // the preview: { title, requests, changes, notes, error, then }
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null); // id of the entry whose text is open in the editor
  const [impactAsk, setImpactAsk] = useState(null); // { entry, text }: the confirm before the text of a shared entry opens

  const entries = useMemo(() => list?.entries ?? [], [list]);
  const chapters = list?.chapters ?? [];
  const series = list?.series ?? null;
  const universe = list?.universe ?? null; // the book's series is in a universe (ADR 0014)
  const labelDefs = useMemo(
    () => (labelData ? [...labelData.book.labels.map((l) => ({ ...l, scope: 'book' })), ...(labelData.series?.labels ?? []).map((l) => ({ ...l, scope: 'series' }))] : null),
    [labelData],
  );
  const typeList = types ?? [];
  const url = parseCodexSearch(search);
  const urlEntry = url.entry ? (entries.find((e) => e.id === url.entry || e.slug === url.entry) ?? null) : null;
  const rows = sidebarRows(typeList, entries);
  const typeKey = places ? 'location' : (url.type ?? (urlEntry ? (urlEntry.archived ? 'archived' : (urlEntry.type ?? 'all')) : defaultTypeKey(rows)));
  const selectedId = urlEntry?.id ?? null;

  // the full-text half of the search: what /api/search finds in the entries' text
  useEffect(() => {
    if (!searchText || query.trim() === '') return undefined;
    const ctrl = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${enc(query.trim())}&book=${enc(bookId)}&kinds=entry&limit=100`, { signal: ctrl.signal, headers: { accept: 'application/json' } })
        .then((r) => (r.ok ? r.json() : []))
        .then((hits) => setTextIds(new Set(hits.map((h) => h.id))))
        .catch(() => {});
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [searchText, query, bookId]);

  const resolve = (ref) => {
    const e = entries.find((x) => x.slug === ref || x.id === ref);
    return e ? { id: e.id, name: e.name } : null;
  };
  const takenSlugs = new Set((objects ?? []).map((o) => o.slug).filter(Boolean));
  const sharedSlugs = new Set(entries.filter((e) => e.shared && e.scope !== 'universe').map((e) => e.slug).filter(Boolean));
  const universeSlugs = new Set(entries.filter((e) => e.scope === 'universe').map((e) => e.slug).filter(Boolean));
  const linkOf = (ref) => crossBookTarget(ref, targets, bookId, (b, id) => codexHref(b, { entry: id }));
  const go = (next) => navigate(places ? placesHref(bookId, { entry: next.entry ?? null }) : codexHref(bookId, next));

  /** "This changes N books: ..." for a shared entry (the books that do not have their own version); null when it reaches none or cannot be read. */
  async function impactText(entryId) {
    try {
      const res = await fetch(usageUrl(bookId, entryId), { headers: { accept: 'application/json' } });
      return res.ok ? impactOf(await res.json()).text : null;
    } catch {
      return null;
    }
  }

  /** Dry-run every request, then show the preview. `entryId` (with `shared`): the shared entry changed, whose impact on the other books is said first. */
  async function startPreview(title, requests, then = {}, { shared = false, entryId = null, scope = null } = {}) {
    setBusy(true);
    const impact = shared && entryId ? await impactText(entryId) : null;
    const changes = [];
    const sources = [];
    const warnings = [];
    let failure = null;
    for (const r of requests) {
      const { status: code, json } = await send(r.url, { ...r.body, dryRun: true });
      if (code !== 200) {
        failure = explainCodexFailure(code, json);
        break;
      }
      changes.push(...(json.changes ?? []));
      for (const s of json.linked_from ?? []) if (!sources.includes(s.path)) sources.push(s.path);
      for (const w of json.warnings ?? []) if (!warnings.includes(w.message)) warnings.push(`${w.code}: ${w.message}`);
    }
    setBusy(false);
    setFlow({
      title,
      requests,
      changes,
      notes: sources.length > 0 ? [{ heading: 'These scenes and entries link to it. They keep working, but will show a warning (W303):', items: sources }] : [],
      error: failure,
      notice: shared ? (impact ? `${sharedNotice({ scope })} ${impact}` : sharedNotice({ scope })) : null,
      warnings,
      then,
    });
  }

  async function apply() {
    if (!flow) return;
    setBusy(true);
    let last = null;
    for (const r of flow.requests) {
      const res = await track(bookId, () => send(r.url, r.body));
      if (res.status < 200 || res.status >= 300) {
        setBusy(false);
        setFlow((f) => ({ ...f, error: explainCodexFailure(res.status, res.json) }));
        setBump((n) => n + 1);
        return;
      }
      last = res.json;
    }
    const then = flow.then;
    setBanner(last?.warnings?.length > 0 ? last.warnings.map((w) => `${w.code}: ${w.message}`).join(' ') : null);
    setBusy(false);
    setFlow(null);
    setDialog(null);
    setBump((n) => n + 1);
    const entry = then.entry === 'result' ? (last?.id ?? null) : (then.entry ?? null);
    if (then.entry !== undefined || then.type !== undefined) go({ type: then.type ?? null, entry });
  }

  if (loading && !list) {
    return (
      <main id="main" tabIndex={-1} className="page muted">
        Loading…
      </main>
    );
  }
  if (error) {
    return (
      <main id="main" tabIndex={-1} className="page error">
        {error}
      </main>
    );
  }
  if (!list) {
    return (
      <main id="main" tabIndex={-1} className="page">
        <h1>Book not found</h1>
        <p>
          <Link to="/">Back to the library</Link>
        </p>
      </main>
    );
  }

  const pendingByEntry = {};
  for (const s of openSuggestions?.suggestions ?? []) if (s.target) pendingByEntry[s.target] = (pendingByEntry[s.target] ?? 0) + 1;
  const editor = editing && entries.find((e) => e.id === editing && !e.archived);
  /** The buttons of the inspector for the entry it shows (the page decides which one that is). */
  const actionsFor = (entry) => ({
    onEdit: () => setDialog({ kind: 'edit', entry }),
    onEditText: async () => {
      if (!entry.shared) {
        setEditing(entry.id);
        return;
      }
      const text = await impactText(entry.id);
      if (text) setImpactAsk({ entry, text });
      else setEditing(entry.id);
    },
    onChangeSlug: () => setDialog({ kind: 'slug', entry }),
    /** The portrait: upload the image (null: none), then set it in the entry. Answers an error message, or null when it worked. */
    onPortrait: readOnly
      ? undefined
      : async (file) => {
          let image = null;
          if (file) {
            const up = await uploadAsset(bookId, file, 'entry', undefined, { where: entry.shared ? (entry.scope ?? 'series') : null });
            if (!up.ok) return up.message;
            image = up.path;
          }
          const r = fieldsRequest(bookId, entry.id, { image });
          const res = await track(bookId, () => send(r.url, r.body));
          setBump((n) => n + 1);
          return res.status >= 200 && res.status < 300 ? null : explainCodexFailure(res.status, res.json);
        },
    /** Canon level, facts or states: save the patch (whole lists) at once. Answers an error message, or null when it worked. */
    onSaveFields: readOnly
      ? undefined
      : async (patch) => {
          const r = fieldsRequest(bookId, entry.id, patch);
          const res = await track(bookId, () => send(r.url, r.body));
          setBump((n) => n + 1);
          return res.status >= 200 && res.status < 300 ? null : explainCodexFailure(res.status, res.json);
        },
    onArchive: () => startPreview(`Archive ${entry.name}`, [archiveRequest(bookId, entry.id)], { entry: null, type: typeKey }, { shared: entry.shared, entryId: entry.id, scope: entry.scope }),
    onRestore: () => startPreview(`Restore ${entry.name}`, [restoreRequest(bookId, entry.id)], { entry: entry.id, type: entry.type }, { shared: entry.shared, entryId: entry.id, scope: entry.scope }),
    // a book's own entry can move into its series' codex; a shared one can be copied into the book (it then shadows the shared entry, W309)
    onMoveToSeries: series && !entry.shared ? () => startPreview(`Move ${entry.name} to the series`, [moveToSeriesRequest(bookId, entry.id)], { entry: entry.id, type: entry.type }) : undefined,
    onCopyIntoBook: entry.shared ? () => startPreview(`Copy ${entry.name} into this book`, [copyToBookRequest(bookId, entry.id)], { entry: 'result', type: entry.type }) : undefined,
  });

  return (
    <>
      <CodexPage
        bookId={bookId}
        bookTitle={(Array.isArray(books) ? books.find((b) => b.id === bookId)?.title : null) ?? null}
        types={typeList}
        entries={entries}
        chapters={chapters}
        typeKey={typeKey}
        selectedId={selectedId}
        query={query}
        status={statusKey}
        sort={sort}
        searchText={searchText}
        textIds={textIds}
        onTypeChange={(key) => go({ type: key })}
        onSelect={(id) => {
          // keep the sidebar row when the entry is in it; an entry of another type (a relationship) opens in its own row
          const e = entries.find((x) => x.id === id);
          const inRow = e && (typeKey === 'archived' ? e.archived : !e.archived && (typeKey === 'all' || e.type === typeKey));
          go({ type: inRow ? typeKey : null, entry: id });
        }}
        onQuery={setQuery}
        onStatus={setStatusKey}
        onSort={setSort}
        onSearchText={setSearchText}
        onNewEntry={() => setDialog({ kind: 'new' })}
        onNewType={() => setDialog({ kind: 'type' })}
        resolve={resolve}
        linkOf={linkOf}
        series={series}
        scope={scope}
        onScope={setScope}
        labelDefs={labelDefs}
        label={labelFilter}
        onLabel={setLabelFilter}
        banner={
          banner && (
            <p className="banner banner-warning" role="status">
              {banner}
            </p>
          )
        }
        notes={notesData?.notes ?? null}
        lockedType={places ? 'location' : null}
        actions={actionsFor}
        outline={outline && !Array.isArray(outline) ? outline : null}
        suggestionsPanel={
          suggestionsOn
            ? (entry) => (
                <RailSuggestions key={entry.id} book={{ id: bookId }} target={{ id: entry.id, kind: 'entry', title: entry.name }} version={version} onChanged={() => setBump((n) => n + 1)} />
              )
            : null
        }
        pendingByEntry={suggestionsOn ? pendingByEntry : null}
        onMarkedMine={readOnly ? undefined : () => setBump((n) => n + 1)}
        arcPanel={prefs.moduleOn('planner') ? (entry) => (entry.type === 'character' ? <ArcPanel key={entry.id} bookId={bookId} entry={entry} /> : null) : null}
        editor={
          editor ? (
            <EntryBodyEditor
              key={editor.id}
              bookId={bookId}
              entry={editor}
              types={typeList}
              objects={objects}
              onDone={() => {
                setEditing(null);
                setBump((n) => n + 1);
              }}
            />
          ) : null
        }
      />
      {dialog?.kind === 'new' && (
        <NewEntryDialog
          bookId={bookId}
          types={typeList}
          takenSlugs={takenSlugs}
          series={series}
          sharedSlugs={sharedSlugs}
          universe={universe}
          universeSlugs={universeSlugs}
          defaultType={typeKey !== 'all' && typeKey !== 'archived' ? typeKey : null}
          onClose={() => setDialog(null)}
          onPreview={(title, requests, then) => startPreview(title, requests, { entry: 'result', type: null, ...then }, { shared: then?.where === 'series' || then?.where === 'universe', scope: then?.where })}
        />
      )}
      {dialog?.kind === 'type' && <NewTypeDialog bookId={bookId} types={typeList} onClose={() => setDialog(null)} onPreview={(title, requests) => startPreview(title, requests, {})} />}
      {dialog?.kind === 'edit' && (
        <EditFieldsDialog
          bookId={bookId}
          entry={dialog.entry}
          entries={entries}
          types={typeList}
          labelDefs={labelDefs}
          onClose={() => setDialog(null)}
          onPreview={(title, requests) => startPreview(title, requests, {}, { shared: dialog.entry.shared, entryId: dialog.entry.id, scope: dialog.entry.scope })}
        />
      )}
      {dialog?.kind === 'slug' && (
        <ChangeSlugDialog
          bookId={bookId}
          entry={dialog.entry}
          takenSlugs={dialog.entry.scope === 'universe' ? universeSlugs : dialog.entry.shared ? sharedSlugs : takenSlugs}
          onClose={() => setDialog(null)}
          onPreview={(title, requests) => startPreview(title, requests, {}, { shared: dialog.entry.shared, entryId: dialog.entry.id, scope: dialog.entry.scope })}
        />
      )}
      {impactAsk && (
        <Dialog label={`Change the text of ${impactAsk.entry.name}`} onClose={() => setImpactAsk(null)} className="series-dialog">
          <h2>{`Change the text of ${impactAsk.entry.name}?`}</h2>
          <p className="shared-notice" role="note">
            {`${sharedNotice(impactAsk.entry)} ${impactAsk.text}`}
          </p>
          <p className="muted">The text saves automatically while you type, and each save can be undone.</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={() => setImpactAsk(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditing(impactAsk.entry.id);
                setImpactAsk(null);
              }}
            >
              Edit the text
            </button>
          </div>
        </Dialog>
      )}
      {flow && <PreviewDialog preview={flow} busy={busy} onApply={apply} onCancel={() => setFlow(null)} />}
    </>
  );
}
