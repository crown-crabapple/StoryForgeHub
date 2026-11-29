// v3 Phase 4: the Preflight page of Publish mode (routed from App.jsx, tab 'Preflight'). "Checks": the export checks run together on load (read-only), the book and interior items, a link to the Book
// interior page and its report, and the EPUBCheck panel with its own explicit start. "Book details & edition": the form for the six book.md details, saved through PUT /api/books/:b/metadata.
// In the studio the form goes to the shell inspector; the checks stay the main content. Everything on screen is a prop of PreflightScreen, so every state can be rendered without a browser.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useApi } from '../api.js';
import { abilities } from '../collab/model.js';
import { fetchDownload, saveBlob } from '../export/requests.js';
import { ValidationPanel } from '../export/ValidationPanel.jsx';
import { cancelValidation, pollValidation, startValidation, validationUrls } from '../export/validation.js';
import { interiorUrls, layoutOf } from '../interior/requests.js';
import { ShellInspector, useInStudio } from '../platform/regions.jsx';
import { Link } from '../router.jsx';
import { useSession } from '../shared/session.jsx';
import { CHECK_GROUPS, LEVELS, bookItems, exportItems, interiorItems, interiorLink, runExportChecks, summaryOf, summaryText } from './checks.js';
import { FIELDS, detailProblems, detailsUrls, normalised, parseDetails, patchOf, saveDetails } from './details.js';

/** One item: the icon and the word (never the icon alone), then the sentence and, when there is one, the detail. @param {{ item: import('./checks.js').CheckItem }} props */
function CheckRow({ item }) {
  const level = LEVELS[item.level];
  return (
    <li className={`preflight-item preflight-${item.level}`} data-level={item.level}>
      <span className="preflight-badge">
        <span aria-hidden="true" className="preflight-icon">
          {level.icon}
        </span>
        <span className="preflight-word">{level.word}</span>
      </span>
      <span className="preflight-text">{item.text}</span>
      {item.detail ? <span className="secondary preflight-detail">{item.detail}</span> : null}
    </li>
  );
}

/**
 * The "Checks" section: the summary, the items by group, the link to the Book interior page and the button that runs the export checks again.
 * @param {{ bookId: string, items: import('./checks.js').CheckItem[], onRerun?: () => void, running?: boolean }} props
 */
export function ChecksSection({ bookId, items, onRerun = () => {}, running = false, checked = true }) {
  const n = summaryOf(items);
  return (
    <section className="preflight-checks" aria-labelledby="preflight-checks-h">
      <h2 id="preflight-checks-h">Checks</h2>
      <p role="status" className="preflight-summary" data-blocking={n.blocking}>
        {items.length === 0 ? 'Checking…' : summaryText(items)}
      </p>
      {CHECK_GROUPS.map((g) => {
        const list = items.filter((i) => i.group === g.key);
        if (list.length === 0) return null;
        return (
          <section key={g.key} aria-label={g.label} className="preflight-group">
            <h3>{g.label}</h3>
            <ul className="preflight-list">
              {list.map((i) => (
                <CheckRow key={i.id} item={i} />
              ))}
            </ul>
          </section>
        );
      })}
      <p className="preflight-links">
        <Link className="btn" to={interiorLink(bookId)}>
          Open the Book interior page
        </Link>{' '}
        <button type="button" className="btn" disabled={running} onClick={onRerun}>
          {running ? 'Checking…' : checked ? 'Run the export checks again' : 'Run the export checks'}
        </button>
      </p>
      {!checked && <p className="secondary preflight-note">The export checks build each export format on the server, so they run only when you ask.</p>}
      <p className="secondary preflight-note">
        The Book interior page lays the book out as printed pages and lists clipped text, stranded headings, widows and orphans and missing characters in its Report, after you choose Refresh preview. Nothing is exported or changed by
        these checks.
      </p>
    </section>
  );
}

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
      <h2 id="preflight-epubcheck-h">EPUB validation</h2>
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
 * The "Book details & edition" panel. Editors get the form; viewers (`readOnly`) get the values as a list.
 * @param {{
 *   values: Record<string, string> | null, loadError?: string | null, readOnly?: boolean, phase?: 'idle' | 'saving' | 'saved' | 'error' | 'conflict', message?: string | null, dirty?: boolean,
 *   onChange?: (key: string, value: string) => void, onSave?: () => void, onReload?: () => void
 * }} props
 */
export function DetailsPanel({ values, loadError = null, readOnly = false, phase = 'idle', message = null, dirty = false, onChange = () => {}, onSave = () => {}, onReload = () => {} }) {
  const problems = values ? detailProblems(values) : {};
  const invalid = Object.keys(problems).length > 0;
  return (
    <section className="preflight-details" aria-labelledby="preflight-details-h">
      <h2 id="preflight-details-h">Book details &amp; edition</h2>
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
            {FIELDS.map((f) => (
              <div key={f.key} className="preflight-readonly-row">
                <dt>{f.label}</dt>
                <dd>{values[f.key] === '' ? <span className="secondary">Not set</span> : values[f.key]}</dd>
              </div>
            ))}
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
          {FIELDS.map((f) => {
            const id = `preflight-${f.key}`;
            const problem = problems[f.key];
            return (
              <div className="field" key={f.key}>
                <label htmlFor={id}>{f.label}</label>
                <input
                  id={id}
                  type="text"
                  value={values[f.key]}
                  aria-invalid={problem ? 'true' : undefined}
                  aria-describedby={problem ? `${id}-help ${id}-error` : `${id}-help`}
                  autoComplete="off"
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
 * The page without behaviour: the checks as the main content, the details form in the inspector (studio) or below the checks (classic).
 * @param {{
 *   bookId: string, items: import('./checks.js').CheckItem[], running?: boolean, onRerun?: () => void,
 *   epub: Omit<Parameters<typeof EpubCheckSection>[0], 'bookId'>, details: Parameters<typeof DetailsPanel>[0]
 * }} props
 */
export function PreflightScreen({ bookId, items, running = false, checked = true, onRerun = () => {}, epub, details }) {
  const inStudio = useInStudio();
  return (
    <main id="main" tabIndex={-1} className={inStudio ? 'page preflight-page is-studio' : 'page preflight-page'} data-book={bookId}>
      <h1>Preflight</h1>
      <p className="secondary preflight-intro">Run the checks before you publish. Nothing here changes your manuscript; the Book details panel changes only the lines of book.md it names.</p>
      <ChecksSection bookId={bookId} items={items} running={running} checked={checked} onRerun={onRerun} />
      <EpubCheckSection bookId={bookId} {...epub} />
      <ShellInspector label="Book details">
        <DetailsPanel {...details} />
      </ShellInspector>
    </main>
  );
}

/**
 * /books/:id/preflight. Reads the book, its book.md (the six details and the sha256 a save must quote) and its interior settings; runs the export checks once on load (and again after a
 * save or when asked); EPUBCheck only when its button is pressed.
 * @param {{ bookId: string, search?: string }} props
 */
export function PreflightView({ bookId }) {
  const readOnly = abilities(useSession()).readOnly;
  const urls = detailsUrls(bookId);
  const book = useApi(urls.book);
  const [version, setVersion] = useState(0);
  const raw = useApi(urls.raw, String(version));
  const prefs = useApi(interiorUrls(bookId).preferences);

  const [saved, setSaved] = useState(/** @type {Record<string, string> | null} */ (null));
  const [form, setForm] = useState(/** @type {Record<string, string> | null} */ (null));
  const [sha, setSha] = useState(/** @type {string | null} */ (null));
  const [phase, setPhase] = useState(/** @type {'idle' | 'saving' | 'saved' | 'error' | 'conflict'} */ ('idle'));
  const [message, setMessage] = useState(/** @type {string | null} */ (null));

  // the book's own values, each time book.md is read (state set while rendering, keyed by the answer, like a reset)
  const [read, setRead] = useState(/** @type {any} */ (null));
  if (raw.data !== read && raw.data && typeof raw.data.body === 'string') {
    const values = parseDetails(raw.data.body);
    setRead(raw.data);
    setSaved(values);
    setForm(values);
    setSha(typeof raw.data.sha256 === 'string' ? raw.data.sha256 : null);
  }

  // the export checks
  const [runKey, setRunKey] = useState(0);
  const [ran, setRan] = useState(/** @type {{ key: string, results: Record<string, any>, done: boolean }} */ ({ key: '', results: {}, done: false }));
  const runId = `${bookId}#${runKey}`;
  useEffect(() => {
    // each check builds a whole export on the server, so they run only when the author asks (runKey 0 = not asked yet)
    if (runKey === 0) return undefined;
    const signal = { aborted: false };
    runExportChecks(bookId, {
      signal,
      onResult: (r) => setRan((prev) => (prev.key === runId ? { ...prev, results: { ...prev.results, [r.format]: r } } : { key: runId, results: { [r.format]: r }, done: false })),
    }).then(() => {
      if (!signal.aborted) setRan((prev) => (prev.key === runId ? { ...prev, done: true } : { key: runId, results: {}, done: true }));
    });
    return () => {
      signal.aborted = true;
    };
  }, [bookId, runId, runKey]);
  const exports = ran.key === runId ? ran.results : {};
  const running = runKey !== 0 && !(ran.key === runId && ran.done);
  const checked = runKey !== 0;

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

  const items = [
    ...exportItems(exports),
    ...bookItems({ book: book.data, details: saved }),
    ...interiorItems(prefs.data ? layoutOf(prefs.data) : null),
  ];
  return (
    <PreflightScreen
      bookId={bookId}
      items={items}
      running={running}
      checked={checked}
      onRerun={() => setRunKey((k) => k + 1)}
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
  );
}
