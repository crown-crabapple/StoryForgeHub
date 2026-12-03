// v3 Publishing studio: the 'preflight' view of Publish mode (same address, routed from App.jsx). The page: header with Export…, the edition bar, the edition configuration, the Book details form
// (saved through PUT /api/books/:b/metadata), the included content and a live preview, the cover, and Preflight & export (export checks on request, EPUBCheck with its own explicit start, one
// export button per format that opens the Export dialog). The explorer links and the Publication inspector are made from the same state. Everything on screen is a prop of PreflightScreen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../api.js';
import { abilities } from '../collab/model.js';
import { ExportDialog } from '../export/ExportDialog.jsx';
import { fetchDownload, saveBlob } from '../export/requests.js';
import { ValidationPanel } from '../export/ValidationPanel.jsx';
import { cancelValidation, pollValidation, startValidation, validateChoiceOf, validationUrls } from '../export/validation.js';
import { interiorUrls, layoutOf } from '../interior/requests.js';
import { ShellExplorer, ShellInspector, useInStudio } from '../platform/regions.jsx';
import { useSession } from '../shared/session.jsx';
import { bookItems, exportItems, interiorItems, interiorLink, runExportChecks } from './checks.js';
import { ALL_FIELDS, PLAN_KEYS, STATUS_FIELD, STATUS_KEYS, STATUS_OPTIONS, detailProblems, detailsUrls, normalised, parseDetails, patchOf, saveDetails } from './details.js';
import { EditionEditor } from './editions/EditionEditor.jsx';
import { EditionSwitcher, IsbnNotice } from './editions/EditionSwitcher.jsx';
import { ExportHistoryCard } from './editions/ExportHistoryCard.jsx';
import { editionContent, effectiveLayout, exportEditionOf, interiorEditionHref, isReal, isbnNotice } from './editions/model.js';
import { useEditions, useExportLog } from './editions/useEditions.js';
import { ConfigurationCard, CoverCard, EditionBar, IncludedContentCard, PreflightExportCard, PreviewCard, PublicationInspector, StudioExplorerList, StudioHeader } from './studio/Parts.jsx';
import { ANCHORS, checksPassed, configurationRows, explorerLinks, includedContent, metadataCompleteness, readinessList, validationNotes } from './studio/model.js';

/**
 * The EPUBCheck part: a button that starts it (it never starts by itself), then the panel for a running or finished check.
 * @param {{
 *   bookId: string, check: { phase: 'running' | 'done', id: string | null, job: any, cancelling: boolean } | null, canRun: boolean, busy?: boolean, error?: string | null,
 *   onStart?: () => void, onCancel?: () => void, onDownloadFile?: () => void, onDownloadReport?: () => void
 * }} props
 */
export function EpubCheckSection({ bookId, check, canRun, busy = false, error = null, onStart = () => {}, onCancel = () => {}, onDownloadFile = () => {}, onDownloadReport = () => {} }) {
  return (
    <section className="preflight-epubcheck" aria-labelledby="preflight-epubcheck-h">
      <h3 id="preflight-epubcheck-h">EPUB validation</h3>
      <p className="secondary" id="preflight-epubcheck-hint">
        EPUBCheck runs on this computer and checks the EPUB file against the EPUB standard. It needs Java and EPUBCheck set up in Settings, Export tools. It starts only when you choose to.
      </p>
      <p>
        <button type="button" className="btn" aria-describedby="preflight-epubcheck-hint" disabled={!canRun || busy || check?.phase === 'running'} onClick={onStart}>
          {check?.phase === 'done' ? 'Check the EPUB again' : 'Check the EPUB with EPUBCheck'}
        </button>
      </p>
      {!canRun && <p className="secondary">Your role can read this book but not start a check.</p>}
      {check && <ValidationPanel phase={check.phase} job={check.job} bookId={bookId} cancelling={check.cancelling} canCancel={check.id !== null} busy={busy} onCancel={onCancel} onDownloadFile={onDownloadFile} onDownloadReport={onDownloadReport} />}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * The "Book details" card. Editors get the form; viewers (`readOnly`) get the values as a list.
 * @param {{
 *   values: Record<string, string> | null, loadError?: string | null, readOnly?: boolean, phase?: 'idle' | 'saving' | 'saved' | 'error' | 'conflict', message?: string | null, dirty?: boolean,
 *   onChange?: (key: string, value: string) => void, onSave?: () => void, onReload?: () => void
 * }} props
 */
export function DetailsPanel({ values, loadError = null, readOnly = false, phase = 'idle', message = null, dirty = false, onChange = () => {}, onSave = () => {}, onReload = () => {} }) {
  const problems = values ? detailProblems(values) : {};
  const invalid = Object.keys(problems).length > 0;
  return (
    <section className="sf-card studio-card preflight-details" id={ANCHORS.details} tabIndex={-1} aria-labelledby="preflight-details-h">
      <div className="sf-card-head">
        <h2 className="sf-card-title" id="preflight-details-h">
          Book details
        </h2>
      </div>
      {loadError ? (
        <p role="alert" className="field-error">
          {loadError}
        </p>
      ) : values === null ? (
        <p role="status" className="secondary">
          Loading&hellip;
        </p>
      ) : readOnly ? (
        <>
          <p className="secondary">You can read these details but not change them.</p>
          <dl className="preflight-readonly">
            {ALL_FIELDS.map((f) => (
              <div key={f.key} className="preflight-readonly-row">
                <dt>{f.label}</dt>
                <dd>{(values[f.key] ?? '') === '' ? <span className="secondary">Not set</span> : values[f.key]}</dd>
              </div>
            ))}
            <div className="preflight-readonly-row">
              <dt>{STATUS_FIELD.label}</dt>
              <dd>{STATUS_OPTIONS.find((o) => o.value === values.status)?.label ?? <span className="secondary">Not set</span>}</dd>
            </div>
          </dl>
        </>
      ) : (
        <form
          aria-label="Book details and edition"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            onSave();
          }}
        >
          {ALL_FIELDS.map((f) => {
            const id = `preflight-${f.key}`;
            const problem = problems[f.key];
            return (
              <div className="field" key={f.key}>
                <label htmlFor={id}>{f.label}</label>
                <input
                  id={id}
                  type="text"
                  value={values[f.key] ?? ''}
                  aria-invalid={problem ? 'true' : undefined}
                  aria-describedby={problem ? `${id}-help ${id}-error` : `${id}-help`}
                  autoComplete="off"
                  inputMode={f.min !== undefined ? 'numeric' : undefined}
                  spellCheck={f.key === 'subtitle' || f.key === 'edition'}
                  onChange={(e) => onChange(f.key, e.target.value)}
                />
                <p className="secondary field-hint" id={`${id}-help`}>
                  {f.help}
                </p>
                {problem && (
                  <p className="field-error" id={`${id}-error`}>
                    {problem}
                  </p>
                )}
              </div>
            );
          })}
          <div className="field">
            <label htmlFor="preflight-status">{STATUS_FIELD.label}</label>
            <select
              id="preflight-status"
              value={values.status ?? ''}
              aria-invalid={problems.status ? 'true' : undefined}
              aria-describedby={problems.status ? 'preflight-status-help preflight-status-error' : 'preflight-status-help'}
              onChange={(e) => onChange(STATUS_FIELD.key, e.target.value)}
            >
              {(values.status ?? '') === '' && <option value="">Not set</option>}
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <p className="secondary field-hint" id="preflight-status-help">
              {STATUS_FIELD.help}
            </p>
            {problems.status && (
              <p className="field-error" id="preflight-status-error">
                {problems.status}
              </p>
            )}
          </div>
          <div className="preflight-save">
            <button type="submit" className="btn btn-primary" disabled={!dirty || invalid || phase === 'saving'}>
              {phase === 'saving' ? 'Saving…' : 'Save book details'}
            </button>
          </div>
          <p role="status" className="secondary preflight-status">
            {phase === 'saved' ? 'Saved' : phase === 'saving' ? 'Saving…' : ''}
          </p>
          {(phase === 'error' || phase === 'conflict') && message && (
            <p role="alert" className="field-error">
              {message}
            </p>
          )}
          {phase === 'conflict' && (
            <p>
              <button type="button" className="btn" onClick={onReload}>
                Load the latest details
              </button>
            </p>
          )}
        </form>
      )}
    </section>
  );
}

/**
 * The page without behaviour: the Publishing studio. In the studio the explorer links and the Publication inspector go to the shell's regions (the classic shell has neither).
 * @param {{
 *   bookId: string, book?: any, layout?: Record<string, any> | null, items: import('./checks.js').CheckItem[], running?: boolean, checked?: boolean, lastRunAt?: number | string | null,
 *   onRerun?: () => void, onExport?: (format: string | null) => void, epub: Omit<Parameters<typeof EpubCheckSection>[0], 'bookId'>, details: Parameters<typeof DetailsPanel>[0],
 *   isbn?: Parameters<typeof IsbnNotice>[0] | null,
 *   editions?: (Parameters<typeof EditionSwitcher>[0] & { selected: any, onSave?: any, onPrimary?: any, onArchive?: any }) | null, exportLog?: { state: 'loading' | 'ready' | 'damaged' | 'error', rows: any[] } | null
 * }} props
 *   `editions` is what useEditions answers (without it the page shows the book's one edition text, as before); `exportLog` is the export history (without it the card is left out).
 */
export function PreflightScreen({ bookId, book = null, layout = null, items, running = false, checked = true, lastRunAt = null, onRerun = () => {}, onExport = () => {}, epub, details, editions = null, exportLog = null, isbn = null }) {
  const inStudio = useInStudio();
  const run = { checked, running };
  const interiorTo = interiorLink(bookId);
  const values = details.values ?? null;
  const picked = editions?.selected && isReal(editions.selected) ? editions.selected : null; // the selected real edition; the virtual one shows the book's own values
  const shownLayout = effectiveLayout(layout, picked);
  const editionTo = interiorEditionHref(interiorTo, picked);
  return (
    <main id="main" tabIndex={-1} className={inStudio ? 'page preflight-page studio-page is-studio' : 'page preflight-page studio-page'} data-book={bookId}>
      <StudioHeader book={book} onExport={onExport} />
      {isbn && <IsbnNotice {...isbn} />}
      {editions ? <EditionSwitcher {...editions} error={editions.selected ? null : editions.error} /> : <EditionBar edition={values ? values.edition : null} />}
      {editions?.selected && <EditionEditor bookId={bookId} {...editions} edition={editions.selected} readOnly={editions.readOnly ?? false} />}
      <div className="studio-columns">
        <div className="studio-col">
          <ConfigurationCard rows={configurationRows(shownLayout)} interiorTo={editionTo} />
          <DetailsPanel {...details} />
          <IncludedContentCard content={editions ? editionContent({ layout, book, edition: picked }) : includedContent({ layout, book })} />
        </div>
        <div className="studio-col">
          <PreviewCard key={picked?.slug ?? ''} bookId={bookId} interiorTo={editionTo} edition={picked?.slug ?? null} />
        </div>
      </div>
      <div className="studio-columns">
        <CoverCard book={book} onChanged={details?.onReload} />
        <PreflightExportCard items={items} running={running} checked={checked} onRerun={onRerun} onExport={onExport}>
          <EpubCheckSection bookId={bookId} {...epub} />
        </PreflightExportCard>
      </div>
      {exportLog && <ExportHistoryCard state={exportLog.state} rows={exportLog.rows} editions={editions?.editions ?? []} />}
      {inStudio && (
        <ShellExplorer label="Publish studio">
          <StudioExplorerList links={explorerLinks({ interiorTo, checksPassed: checksPassed(items, run) })} />
        </ShellExplorer>
      )}
      {inStudio && (
        <ShellInspector label="Publication inspector">
          <PublicationInspector
            book={book}
            edition={picked ? picked.name : values ? values.edition : null}
            isbn={picked ? (picked.isbn ?? '') : values ? values.isbn : null}
            checked={checked}
            running={running}
            lastRunAt={lastRunAt}
            notes={validationNotes(items, run)}
            completeness={metadataCompleteness(values)}
            readiness={readinessList({ items, run, book, details: values, layout })}
          />
        </ShellInspector>
      )}
    </main>
  );
}

/**
 * /books/:id/preflight. Reads the book, its book.md (the six details and the sha256 a save must quote) and its interior settings; runs the export checks once on load (and again after a
 * save or when asked); EPUBCheck only when its button is pressed.
 * @param {{ bookId: string, search?: string }} props
 */
export function PreflightView({ bookId, search = '' }) {
  const readOnly = abilities(useSession()).readOnly;
  const urls = detailsUrls(bookId);
  const book = useApi(urls.book);
  const [version, setVersion] = useState(0);
  const raw = useApi(urls.raw, String(version));
  const prefs = useApi(interiorUrls(bookId).preferences);
  const editions = useEditions(bookId, search);
  const [logBump, setLogBump] = useState(0);
  const [isbnBusy, setIsbnBusy] = useState(false);
  const [isbnMessage, setIsbnMessage] = useState(/** @type {string | null} */ (null));
  const exportLog = useExportLog(bookId, logBump);

  const [saved, setSaved] = useState(/** @type {Record<string, string> | null} */ (null));
  const [form, setForm] = useState(/** @type {Record<string, string> | null} */ (null));
  const [sha, setSha] = useState(/** @type {string | null} */ (null));
  const [phase, setPhase] = useState(/** @type {'idle' | 'saving' | 'saved' | 'error' | 'conflict'} */ ('idle'));
  const [message, setMessage] = useState(/** @type {string | null} */ (null));

  // the book's own values, each time book.md is read (state set while rendering, keyed by the answer, like a reset)
  const [read, setRead] = useState(/** @type {any} */ (null));
  if (raw.data !== read && raw.data && typeof raw.data.body === 'string') {
    const values = { ...parseDetails(raw.data.body), ...parseDetails(raw.data.body, PLAN_KEYS), ...parseDetails(raw.data.body, STATUS_KEYS) };
    setRead(raw.data);
    setSaved(values);
    setForm(values);
    setSha(typeof raw.data.sha256 === 'string' ? raw.data.sha256 : null);
  }

  // the export checks
  const [runKey, setRunKey] = useState(0);
  const [ran, setRan] = useState(/** @type {{ key: string, results: Record<string, any>, done: boolean, at?: number }} */ ({ key: '', results: {}, done: false }));
  const runId = `${bookId}#${runKey}`;
  useEffect(() => {
    // each check builds a whole export on the server, so they run only when the author asks (runKey 0 = not asked yet)
    if (runKey === 0) return undefined;
    const signal = { aborted: false };
    runExportChecks(bookId, {
      signal,
      onResult: (r) => setRan((prev) => (prev.key === runId ? { ...prev, results: { ...prev.results, [r.format]: r } } : { key: runId, results: { [r.format]: r }, done: false })),
    }).then(() => {
      if (!signal.aborted) setRan((prev) => (prev.key === runId ? { ...prev, done: true, at: Date.now() } : { key: runId, results: {}, done: true, at: Date.now() }));
    });
    return () => {
      signal.aborted = true;
    };
  }, [bookId, runId, runKey]);
  const exports = ran.key === runId ? ran.results : {};
  const running = runKey !== 0 && !(ran.key === runId && ran.done);
  const checked = runKey !== 0;
  const lastRunAt = ran.key === runId && ran.done ? (ran.at ?? null) : null;
  const [exportFormat, setExportFormat] = useState(/** @type {string | null | undefined} */ (undefined)); // undefined: the dialog is closed; null: open on its default format

  const dirty = saved !== null && form !== null && Object.keys(patchOf(saved, form)).length > 0;

  function change(/** @type {string} */ key, /** @type {string} */ value) {
    setForm((f) => ({ ...(f ?? {}), [key]: value }));
    if (phase !== 'saving') setPhase('idle');
  }

  async function save() {
    if (!saved || !form || sha === null || phase === 'saving' || readOnly) return;
    if (Object.keys(detailProblems(form)).length > 0) return;
    const patch = patchOf(saved, form);
    if (Object.keys(patch).length === 0) return;
    setPhase('saving');
    setMessage(null);
    const r = await saveDetails(bookId, patch, sha);
    if (r.ok) {
      const now = normalised(form);
      setSaved(now);
      setForm(now);
      if (r.sha256) setSha(r.sha256);
      setPhase('saved');
      setRunKey((k) => (k === 0 ? 0 : k + 1)); // the details are part of every export, so check again (only if the author already ran the checks)
    } else {
      setPhase(r.conflict ? 'conflict' : 'error');
      setMessage(r.message);
    }
  }

  function reload() {
    setPhase('idle');
    setMessage(null);
    setVersion((v) => v + 1);
  }

  // EPUBCheck: only when asked
  const [check, setCheck] = useState(/** @type {{ phase: 'running' | 'done', id: string | null, job: any, cancelling: boolean } | null} */ (null));
  const [checkError, setCheckError] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const live = useRef(new AbortController());
  const checkRef = useRef(check);
  useEffect(() => {
    checkRef.current = check;
  });
  useEffect(() => {
    const ctrl = live.current;
    return () => {
      ctrl.abort();
      const c = checkRef.current;
      if (c?.phase === 'running' && c.id) void cancelValidation(bookId, c.id);
    };
  }, [bookId]);

  const startCheck = useCallback(async () => {
    setCheckError(null);
    setCheck({ phase: 'running', id: null, job: null, cancelling: false });
    const started = await startValidation(bookId, {});
    if (live.current.signal.aborted) return;
    if (!started.ok) {
      setCheck(null);
      setCheckError(started.message);
      return;
    }
    setCheck({ phase: 'running', id: started.id, job: null, cancelling: false });
    const done = await pollValidation(bookId, started.id, { signal: live.current.signal });
    if (done === null) return;
    if (!done.ok) {
      setCheck(null);
      setCheckError(done.message);
      return;
    }
    setCheck({ phase: 'done', id: started.id, job: done.job, cancelling: false });
  }, [bookId]);

  async function cancelCheck() {
    if (!check?.id) return;
    setCheck((c) => (c ? { ...c, cancelling: true } : c));
    await cancelValidation(bookId, check.id);
  }

  /** @param {'file' | 'report'} which @param {string} fallback */
  async function downloadCheck(which, fallback) {
    if (busy || !check?.id) return;
    setBusy(true);
    setCheckError(null);
    const r = await fetchDownload(validationUrls(bookId)[which](check.id), fallback);
    setBusy(false);
    if (!r.ok) setCheckError(r.message);
    else saveBlob(r.blob, r.filename);
  }

  const notice = isbnNotice({ editions: editions.editions, virtual: editions.virtual, bookIsbn: saved ? (saved.isbn ?? '') : null });

  /** Copy the primary edition's ISBN into book.md (ADR 0012), then read the details again. */
  async function updateIsbn() {
    if (!notice || sha === null || isbnBusy || readOnly) return;
    setIsbnBusy(true);
    setIsbnMessage(null);
    const r = await saveDetails(bookId, { isbn: notice.primaryIsbn }, sha);
    setIsbnBusy(false);
    if (r.ok) reload();
    else {
      setIsbnMessage(r.message);
      if (r.conflict) reload();
    }
  }

  const layout = prefs.data ? layoutOf(prefs.data) : null;
  const items = [
    ...exportItems(exports),
    ...bookItems({ book: book.data, details: saved }),
    ...interiorItems(layout),
  ];
  return (
    <>
    <PreflightScreen
      bookId={bookId}
      book={book.data ?? null}
      layout={layout}
      items={items}
      running={running}
      checked={checked}
      lastRunAt={lastRunAt}
      onRerun={() => setRunKey((k) => k + 1)}
      onExport={setExportFormat}
      editions={{ ...editions, readOnly }}
      isbn={notice ? { notice, busy: isbnBusy, dirty, readOnly, message: isbnMessage, onUpdate: updateIsbn } : null}
      exportLog={exportLog}
      epub={{
        check,
        canRun: !readOnly,
        busy,
        error: checkError,
        onStart: startCheck,
        onCancel: cancelCheck,
        onDownloadFile: () => downloadCheck('file', 'book.epub'),
        onDownloadReport: () => downloadCheck('report', 'epubcheck-report.json'),
      }}
      details={{ values: form, loadError: raw.error ? 'The book details could not be read. Reload the page to try again.' : !raw.loading && raw.data === null ? 'This book was not found in the library.' : null, readOnly, phase, message, dirty, onChange: change, onSave: save, onReload: reload }}
    />
    {exportFormat !== undefined && book.data && <ExportDialog book={book.data} edition={exportEditionOf(editions.selected)} onExported={() => setLogBump((n) => n + 1)} onClose={() => { setExportFormat(undefined); setLogBump((n) => n + 1); }} initialValidate={validateChoiceOf(prefs.data)} {...(exportFormat ? { initialFormat: exportFormat } : {})} />}
    </>
  );
}
