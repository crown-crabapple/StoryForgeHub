// The right column of the AI Workspace: the reader. Tabs for the chapter (in a serif reading layout), the plan, the codex and the engine's reports.
// ReaderPane is presentational (a test renders it from fixtures); useChapterScenes fetches the scenes of the open chapter.
import { useEffect, useRef, useState } from 'react';
import { MarkdownView } from '../MarkdownView.jsx';
import { RichView } from '../rich/RichView.jsx';
import { Link } from '../router.jsx';
import { buildModel } from '../planning/model.js';
import { reportBadge, workspaceHref } from './model.js';

export const READER_TABS = [
  { key: 'chapter', label: 'Chapter' },
  { key: 'plan', label: 'Plan' },
  { key: 'codex', label: 'Codex' },
  { key: 'reports', label: 'Reports' },
];

/** The chapters of the book tree that have scenes, in order: { number, name, sceneIds }. @param {any} book GET /api/books/:b */
export function chapterList(book) {
  return (book?.acts ?? []).flatMap((a) =>
    (a.chapters ?? [])
      .filter((c) => (c.scenes ?? []).length > 0)
      .map((c) => ({ number: c.chapter, name: c.title ? `${c.label}: ${c.title}` : c.label, sceneIds: c.scenes.map((s) => s.id), words: c.scenes.reduce((n, s) => n + (s.word_count ?? 0), 0) })),
  );
}
/** The chapter the reader opens on: the one the engine last drafted, else the last one. @param {ReturnType<typeof chapterList>} chapters @param {number | null | undefined} lastDrafted @param {number | null} [picked] */
export function defaultChapter(chapters, lastDrafted, picked = null) {
  const has = (/** @type {number | null | undefined} */ n) => n != null && chapters.some((c) => c.number === n);
  if (has(picked)) return /** @type {number} */ (picked);
  if (has(lastDrafted)) return /** @type {number} */ (lastDrafted);
  return chapters.length > 0 ? chapters[chapters.length - 1].number : null;
}

/**
 * The scenes of one chapter, fetched (GET /scenes/:id) again when `version` changes; the old text stays on screen meanwhile.
 * @param {string} bookId @param {string[]} ids @param {string} version @returns {Record<string, any> | null} scene id -> the scene, or { failed: true }; null before the first answer
 */
export function useChapterScenes(bookId, ids, version) {
  const [state, setState] = useState(/** @type {{ key: string, scenes: Record<string, any> } | null} */ (null));
  const key = ids.join(',');
  useEffect(() => {
    if (key === '') return undefined;
    const ctrl = new AbortController();
    Promise.all(
      key.split(',').map((id) =>
        fetch(`/api/books/${encodeURIComponent(bookId)}/scenes/${encodeURIComponent(id)}`, { signal: ctrl.signal, headers: { accept: 'application/json' } }).then(
          (r) => (r.ok ? r.json() : { failed: true }),
          (e) => (e?.name === 'AbortError' ? null : { failed: true }),
        ),
      ),
    ).then((rows) => {
      if (!ctrl.signal.aborted) setState({ key, scenes: Object.fromEntries(key.split(',').map((id, i) => [id, rows[i]])) });
    });
    return () => ctrl.abort();
  }, [bookId, key, version]);
  return state && state.key === key ? state.scenes : null;
}

function ChapterPanel({ chapters, chapter, onChapter, scenes, sceneTitles }) {
  if (chapters.length === 0) return <p className="muted">No chapters yet. What the agent drafts appears here.</p>;
  const current = chapters.find((c) => c.number === chapter) ?? chapters[chapters.length - 1];
  return (
    <>
      <div className="aw-reader-pick">
        <label htmlFor="aw-chapter-pick">Chapter</label>
        <select id="aw-chapter-pick" value={current.number} onChange={(e) => onChapter(Number(e.target.value))}>
          {chapters.map((c) => (
            <option key={c.number} value={c.number}>
              {c.name}
            </option>
          ))}
        </select>
        <span className="muted">{current.words.toLocaleString('en-US')} words</span>
      </div>
      <article className="aw-prose" aria-label={current.name}>
        <h2 className="aw-prose-title">{current.name}</h2>
        {scenes === null ? (
          <p className="muted">Loading&hellip;</p>
        ) : (
          current.sceneIds.map((id, i) => {
            const s = scenes[id];
            return (
              <section key={id} aria-label={sceneTitles?.[id] || `Scene ${i + 1}`}>
                {!s || s.failed ? <p className="error">This scene could not be loaded.</p> : <RichView source={s.body ?? ''} />}
              </section>
            );
          })
        )}
      </article>
    </>
  );
}

function PlanPanel({ book, planning }) {
  const chapters = buildModel(book, planning).chapters.filter((c) => c.scenes.length > 0);
  if (chapters.length === 0) return <p className="muted">No scenes are planned yet.</p>;
  return (
    <div className="aw-plan">
      {chapters.map((c) => (
        <section key={`${c.act}-${c.chapter}`} aria-label={c.name}>
          <h3>{c.name}</h3>
          <ul>
            {c.scenes.map((s) => (
              <li key={s.id} className="aw-plan-scene">
                <strong>{s.title || 'Untitled scene'}</strong>
                {s.summary && <span>{s.summary}</span>}
                <span className="aw-plan-meta">
                  {[s.status, s.pov ? `POV ${s.pov}` : null, `${s.word_count} words`].filter(Boolean).join(' · ')}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function CodexPanel({ entries, entryId, onEntry }) {
  const list = (entries ?? []).filter((e) => !e.archived);
  const entry = entryId ? list.find((e) => e.id === entryId) : null;
  if (entries === null) return <p className="muted">Loading&hellip;</p>;
  if (entry) {
    return (
      <article className="aw-entry" aria-label={entry.name}>
        <button type="button" className="btn btn-small" onClick={() => onEntry(null)}>
          All entries
        </button>
        <h3>{entry.name}</h3>
        <p className="muted">{entry.type}</p>
        {(entry.sections ?? []).length === 0 && <p className="muted">Nothing written yet.</p>}
        {(entry.sections ?? []).map((s, i) => (
          <section key={`${s.heading}|${i}`}>
            {s.heading && <h4>{s.heading}</h4>}
            <MarkdownView source={s.markdown ?? s.text ?? ''} headingBase={5} />
          </section>
        ))}
      </article>
    );
  }
  if (list.length === 0) return <p className="muted">The codex has no entries yet.</p>;
  return (
    <ul className="aw-list" aria-label="Codex entries">
      {list.map((e) => (
        <li key={e.id}>
          <button type="button" className="aw-list-item" onClick={() => onEntry(e.id)}>
            <span>{e.name}</span>
            <span className="muted">{e.type}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function ReportsPanel({ bookId, reports, reportPath, onReport, doc }) {
  const list = reports ?? [];
  if (reportPath) {
    const report = list.find((r) => r.path === reportPath);
    return (
      <article className="aw-entry" aria-label={report?.title || reportPath}>
        <button type="button" className="btn btn-small" onClick={() => onReport(null)}>
          All reports
        </button>
        <h3>{report?.title || reportPath}</h3>
        <p>
          <Link to={workspaceHref(bookId, { section: 'docs', doc: reportPath })}>Open in Docs</Link>
        </p>
        {doc === null ? <p className="muted">Loading&hellip;</p> : <MarkdownView source={doc.body ?? ''} headingBase={4} />}
      </article>
    );
  }
  if (list.length === 0) return <p className="muted">No engine reports yet.</p>;
  return (
    <ul className="aw-list" aria-label="Engine reports">
      {list.map((r) => {
        const badge = reportBadge(r.header);
        return (
          <li key={r.path}>
            <button type="button" className="aw-list-item" onClick={() => onReport(r.path)}>
              <span>{r.title || r.path}</span>
              {r.header ? <span className={badge.className}>{badge.text}</span> : <span className="muted">no verdict</span>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * @param {{ bookId: string, tab: string, onTab: (key: string) => void, open?: boolean, onClose?: () => void,
 *   chapters: ReturnType<typeof chapterList>, chapter: number | null, onChapter: (n: number) => void, scenes: Record<string, any> | null, sceneTitles?: Record<string, string>,
 *   book: any, entries: any[] | null, entryId: string | null, onEntry: (id: string | null) => void, reports: any[], reportPath: string | null, onReport: (path: string | null) => void, reportDoc: any | null }} props
 */
export function ReaderPane({ bookId, tab, onTab, open = false, onClose = () => {}, chapters, chapter, onChapter, scenes, sceneTitles, book, planning = null, entries, entryId, onEntry, reports, reportPath, onReport, reportDoc }) {
  const list = useRef(/** @type {HTMLDivElement | null} */ (null));
  function onKeyDown(/** @type {import('react').KeyboardEvent} */ e) {
    const i = READER_TABS.findIndex((t) => t.key === tab);
    const next = e.key === 'ArrowRight' ? (i + 1) % READER_TABS.length : e.key === 'ArrowLeft' ? (i + READER_TABS.length - 1) % READER_TABS.length : -1;
    if (next === -1) return;
    e.preventDefault();
    onTab(READER_TABS[next].key);
    list.current?.querySelectorAll('[role="tab"]')[next]?.focus();
  }
  return (
    <aside className="aw-reader" aria-label="Reader" data-open={open ? 'true' : 'false'}>
      <div className="aw-reader-head">
        <div role="tablist" aria-label="Reader" className="aw-tabs" ref={list} onKeyDown={onKeyDown}>
          {READER_TABS.map((t) => (
            <button key={t.key} type="button" role="tab" id={`aw-tab-${t.key}`} aria-selected={t.key === tab} aria-controls={`aw-panel-${t.key}`} tabIndex={t.key === tab ? 0 : -1} className="aw-tab" onClick={() => onTab(t.key)}>
              {t.label}
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-small aw-reader-close" onClick={onClose}>
          Close reader
        </button>
      </div>
      <div role="tabpanel" id={`aw-panel-${tab}`} aria-labelledby={`aw-tab-${tab}`} className="aw-reader-body">
        {tab === 'chapter' && <ChapterPanel chapters={chapters} chapter={chapter} onChapter={onChapter} scenes={scenes} sceneTitles={sceneTitles} />}
        {tab === 'plan' && (book ? <PlanPanel book={book} planning={planning} /> : <p className="muted">Loading&hellip;</p>)}
        {tab === 'codex' && <CodexPanel entries={entries} entryId={entryId} onEntry={onEntry} />}
        {tab === 'reports' && <ReportsPanel bookId={bookId} reports={reports} reportPath={reportPath} onReport={onReport} doc={reportDoc} />}
      </div>
    </aside>
  );
}
