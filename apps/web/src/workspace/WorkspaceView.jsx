import { useState } from 'react';
import { bookSettingsHref } from '../routes.js';
import { useApi } from '../api.js';
import { AiPanel } from '../ai/AiPanel.jsx';
import { aiUrl } from '../ai/requests.js';
import { AI_LEVEL_CHOICES, DEFAULT_LEVEL } from '../prefs/AiLevelSettings.jsx';
import { aiActivityUrl } from '../insights/AiActivityPanel.jsx';
import { tasksPageHref } from '../tasks/model.js';
import { CompanionTabs, PipelineRail, StatusBar, StepHeader, WorkshopPane } from './WorkspaceShell.jsx';
import { LEDGER_PARTS, STEP_LABEL as STEP_NAMES, attentionCount, pipelineSteps, setupProgress, stateChapterCount } from './pipeline.js';
import { abilities } from '../collab/model.js';
import { sendRequest } from '../continuity/requests.js';
import { AiActivityPanel } from '../insights/AiActivityPanel.jsx';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { Link, useNavigate } from '../router.jsx';
import { useSession } from '../shared/session.jsx';
import { useWrites } from '../shell/writes.jsx';
import { bookVersion, useStatus } from '../status.jsx';
import { SuggestionDialog } from '../suggestions/RailSuggestions.jsx';
import { suggestionsUrl } from '../suggestions/model.js';
import { useSuggestionActions } from '../suggestions/useSuggestionActions.jsx';
import { statusRequest } from '../tasks/model.js';
import { AiTasksSection, DocEditor, LedgersSection, OverviewSection, StateSection, SuggestionsSection } from './WorkspacePage.jsx';
import { EngineSection } from './EngineSection.jsx';
import {
  STATE_DOCS, aiTasksUrl, archiveDocRequest, castUrl, chapterNumbers, docUrl, docsUrl, engineUrl, explainWorkspaceFailure, gateRequest, findingsUrl, knowledgeUrl, ledgerUrl, levelUrl, lockRequest, overdueThreadIds,
  groupDocs, missingStarters, parseWorkspaceSearch, saveDocRequest, setupRequest, stateAddress, stateEventsUrl, statePrefix, workspaceHref,
} from './model.js';

const levelLabel = (/** @type {string} */ id) => AI_LEVEL_CHOICES.find((c) => c.id === id)?.label ?? id;
/** The Ledgers step's address with its tab (?part=). @param {string} bookId @param {string} part */
const ledgerPartHref = (bookId, part) => `${workspaceHref(bookId, { section: 'ledgers' })}&part=${encodeURIComponent(part)}`;

/**
 * /books/:id/workspace (M12 W8). One page with sections (?section=); each section loads only what it shows. Writes go through the same routes the AI's tools use, so the
 * locks and the sha checks apply to the author too; nothing here is writable for a viewer or reviewer.
 * @param {{ bookId: string, search?: string, books?: any[] | null }} props `search` is the query string of the URL; `books` (GET /api/books) names the book in the rail
 */
export function WorkspaceView({ bookId, search = '', books = null }) {
  const { status } = useStatus();
  const { track } = useWrites();
  const navigate = useNavigate();
  const can = abilities(useSession());
  const readOnly = can.readOnly;
  const prefsCtx = usePrefs();
  const suggestionsOn = prefsCtx.moduleOn('suggestions');
  const aiOn = prefsCtx.moduleOn('ai');
  const [bump, setBump] = useState(0);
  const version = `${bookVersion(status, bookId)}|${bump}`;
  const url = parseWorkspaceSearch(search);
  const section = url.section;
  const partParam = new URLSearchParams(search).get('part');
  const ledgerPart = LEDGER_PARTS.some((p) => p.key === partParam) ? /** @type {string} */ (partParam) : 'promises';
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(/** @type {{ error: boolean, text: string } | null} */ (null));
  const [castChapter, setCastChapter] = useState(/** @type {number | null} */ (null));
  const [eventsChapter, setEventsChapter] = useState(/** @type {number | null} */ (null));
  const [character, setCharacter] = useState(/** @type {string | null} */ (null));
  const [knowledgeAt, setKnowledgeAt] = useState(/** @type {number | null} */ (null));
  const [reviewId, setReviewId] = useState(/** @type {string | null} */ (null));
  const suggestionActions = useSuggestionActions({ bookId, onChanged: () => setBump((n) => n + 1) });

  const { data: list, error: listError } = useApi(docsUrl(bookId), version);
  // the rail's counts load on every step (each is small); the step's own data loads only when it is open
  const { data: prefs } = useApi(levelUrl(bookId), version);
  const docTabs = list ? [...groupDocs(list).workspace, ...groupDocs(list).development] : [];
  const openDoc = url.doc ?? docTabs[0]?.path ?? null;
  const { data: opened } = useApi(section === 'docs' && openDoc ? docUrl(bookId, openDoc) : null, version);
  const { data: activity } = useApi(aiActivityUrl(bookId), version);
  const { data: aiStatus } = useApi(aiOn ? aiUrl.bookStatus(bookId) : null, version);
  const aiActive = aiOn ? (aiStatus?.active ?? null) : null;
  const { data: bookTree } = useApi(aiActive ? `/api/books/${encodeURIComponent(bookId)}` : null, version);
  const { data: castAll } = useApi(section === 'state' || section === 'ledgers' ? castUrl(bookId) : null, version);
  const chapters = chapterNumbers(castAll, list);
  const stateChapter = url.chapter ?? chapters[0] ?? null;
  const stateDocs = STATE_DOCS.map((n) => ({ name: n, addr: stateChapter === null ? null : stateAddress(stateChapter, n) }));
  const live = (/** @type {string | null} */ addr) => (section === 'state' && addr !== null && (list?.docs ?? []).some((d) => d.path === addr) ? docUrl(bookId, addr) : null);
  const s0 = useApi(live(stateDocs[0].addr), version).data;
  const s1 = useApi(live(stateDocs[1].addr), version).data;
  const s2 = useApi(live(stateDocs[2].addr), version).data;
  const s3 = useApi(live(stateDocs[3].addr), version).data;
  const ledgerOn = section === 'ledgers';
  const { data: ledger } = useApi(ledgerOn ? ledgerUrl(bookId) : null, version);
  const { data: findings } = useApi(findingsUrl(bookId), version);
  const { data: entriesData } = useApi(ledgerOn ? `/api/books/${encodeURIComponent(bookId)}/codex/entries` : null, version);
  const { data: cast } = useApi(ledgerOn ? castUrl(bookId, castChapter) : null, version);
  const { data: knowledge } = useApi(ledgerOn && character ? knowledgeUrl(bookId, character, knowledgeAt) : null, version);
  const { data: stateEvents } = useApi(ledgerOn ? stateEventsUrl(bookId, eventsChapter) : null, version);
  const { data: engine } = useApi(section === 'engine' ? engineUrl(bookId) : null, version);
  const { data: tasks } = useApi(aiTasksUrl(bookId), version);
  const { data: openSuggestions } = useApi(suggestionsOn ? suggestionsUrl(bookId, { state: 'open' }) : null, `${version}|${suggestionActions.stamp}`);

  if (listError) {
    return (
      <main id="main" tabIndex={-1} className="page error">
        {listError}
      </main>
    );
  }
  if (list === null) {
    return (
      <main id="main" tabIndex={-1} className="page muted">
        Loading&hellip;
      </main>
    );
  }

  /** Send one write, say what happened, and load everything again. */
  async function write(/** @type {{ method: string, url: string, body: unknown }} */ request, /** @type {string} */ done, /** @type {string} */ fail) {
    setBusy(true);
    setNotice(null);
    const { status: st, json } = await track(bookId, () => sendRequest(request));
    setBusy(false);
    setNotice(st === 200 || st === 201 ? { error: false, text: done } : { error: true, text: `${fail}: ${explainWorkspaceFailure(st, json)}` });
    setBump((n) => n + 1);
    return st;
  }
  const errorOf = (/** @type {string} */ s) => (notice?.error && section === s ? notice.text : null);
  const messageOf = (/** @type {string} */ s) => (notice && !notice.error && section === s ? notice.text : null);
  const entries = (entriesData?.entries ?? []).filter((/** @type {any} */ e) => !e.archived && e.type === 'character');
  const stateDocMap = Object.fromEntries(STATE_DOCS.map((n, i) => [n, [s0, s1, s2, s3][i] ?? null]));

  // ---- the open step: its tabs, its view, the files it keeps and its one action
  const level = prefs ? (prefs.effective?.ai?.level ?? DEFAULT_LEVEL) : DEFAULT_LEVEL;
  const pendingList = openSuggestions ? openSuggestions.suggestions.filter((/** @type {any} */ x) => x.pending > 0) : null;
  /** @type {{ key: string, label: string, href: string, current: boolean }[]} */
  let tabs = [];
  /** @type {string[]} */
  let files = [];
  /** @type {import('react').ReactNode} */
  let action = null;
  let body;
  if (section === 'docs') {
    tabs = docTabs.map((d) => ({ key: d.path, label: d.title, href: workspaceHref(bookId, { section: 'docs', doc: d.path }), current: d.path === openDoc }));
    // a state doc opened from Chapter state ("Edit in Docs") gets its own tab while it is open
    if (openDoc && !docTabs.some((d) => d.path === openDoc)) tabs.push({ key: openDoc, label: openDoc, href: workspaceHref(bookId, { section: 'docs', doc: openDoc }), current: true });
    files = openDoc ? [openDoc] : [];
    if (!readOnly && missingStarters(list).length > 0) {
      action = (
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => write(setupRequest(bookId), 'Starter docs created.', 'Not set up')}>
          Set up workspace
        </button>
      );
    }
    body = (
      <section aria-labelledby="ws-docs-h">
        <h2 id="ws-docs-h">Docs</h2>
        {errorOf('docs') && (
          <p role="alert" className="error">
            {errorOf('docs')}
          </p>
        )}
        {messageOf('docs') && (
          <p role="status" className="muted">
            {messageOf('docs')}
          </p>
        )}
        {openDoc === null ? (
          <p className="muted">No workspace docs yet. Set up the workspace to add the book bible and the style guide.</p>
        ) : !opened ? (
          <p className="muted">Loading&hellip;</p>
        ) : (
          <DocEditor
            key={`${opened.path}|${opened.sha256}`}
            doc={opened}
            readOnly={readOnly}
            busy={busy}
            onSave={(text) => write(saveDocRequest(bookId, { path: opened.path, body: text, base_sha256: opened.sha256 }), 'Saved.', 'Not saved')}
            onLock={(locked) => write(lockRequest(bookId, { path: opened.path }, locked), locked ? 'Locked.' : 'Unlocked.', locked ? 'Not locked' : 'Not unlocked')}
            onArchive={async () => {
              const st = await write(archiveDocRequest(bookId, opened.path), 'Archived. The file is in the archive folder; nothing was deleted.', 'Not archived');
              if (st === 200) navigate(workspaceHref(bookId, { section: 'docs' }));
            }}
          />
        )}
      </section>
    );
  } else if (section === 'engine') {
    body = (
      <EngineSection
        bookId={bookId}
        engine={engine ?? null}
        readOnly={readOnly}
        busy={busy}
        error={errorOf('engine')}
        message={messageOf('engine')}
        onSetup={() => write(setupRequest(bookId, { profile: 'engine' }), 'Story Engine docs created.', 'Not set up')}
        onGate={(g) => write(gateRequest(bookId, { ...g, base_sha256: engine?.state_sha256 ?? null }), g.action === 'confirm' ? 'Gate confirmed.' : 'Gate reverted.', 'Gate not changed')}
      />
    );
  } else if (section === 'state') {
    tabs = chapters.map((n) => ({ key: String(n), label: `Chapter ${n}`, href: workspaceHref(bookId, { section: 'state', chapter: n }), current: n === stateChapter }));
    files = stateChapter === null ? [] : [`${statePrefix(stateChapter)}/`];
    body = (
      <StateSection
        bookId={bookId}
        chapters={chapters}
        chapter={stateChapter}
        docs={stateDocMap}
        readOnly={readOnly}
        busy={busy}
        error={errorOf('state')}
        message={messageOf('state')}
        onChapter={(n) => navigate(workspaceHref(bookId, { section: 'state', chapter: n }))}
        onLockChapter={(locked) => stateChapter !== null && write(lockRequest(bookId, { prefix: statePrefix(stateChapter) }, locked), locked ? 'Chapter state locked.' : 'Chapter state unlocked.', 'Not changed')}
        picker={false}
      />
    );
  } else if (section === 'ledgers') {
    tabs = LEDGER_PARTS.map((p) => ({ key: p.key, label: p.label, href: ledgerPartHref(bookId, p.key), current: p.key === ledgerPart }));
    action = (
      <Link to={`/books/${encodeURIComponent(bookId)}/continuity`} className="btn">
        Open Continuity
      </Link>
    );
    body = (
      <LedgersSection
        bookId={bookId}
        ledger={ledger}
        overdue={overdueThreadIds(findings)}
        chapters={chapters}
        entries={entries}
        cast={cast}
        castChapter={castChapter}
        knowledge={knowledge}
        character={character}
        knowledgeAt={knowledgeAt}
        stateEvents={stateEvents}
        eventsChapter={eventsChapter}
        onCastChapter={setCastChapter}
        onCharacter={setCharacter}
        onKnowledgeAt={setKnowledgeAt}
        onEventsChapter={setEventsChapter}
        part={ledgerPart}
      />
    );
  } else if (section === 'tasks') {
    action = (
      <Link to={tasksPageHref(bookId)} className="btn">
        Open the Tasks page
      </Link>
    );
    body = (
      <AiTasksSection
        bookId={bookId}
        data={tasks}
        readOnly={readOnly}
        busy={busy}
        error={errorOf('tasks')}
        message={messageOf('tasks')}
        onStatus={(t, to) => write(statusRequest(bookId, t.id, to), 'Status changed.', 'Not changed')}
      />
    );
  } else if (section === 'suggestions' && suggestionsOn) {
    if (pendingList && pendingList.length > 0) {
      action = (
        <button type="button" className="btn btn-primary" onClick={() => setReviewId(pendingList[0].id)}>
          Review the first
        </button>
      );
    }
    body = <SuggestionsSection bookId={bookId} data={openSuggestions ?? null} onReview={setReviewId} />;
  } else if (section === 'activity') {
    body = <AiActivityPanel bookId={bookId} version={version} readOnly={readOnly} />;
  } else {
    action = (
      <Link to={bookSettingsHref(bookId, 'ai')} className="btn">
        Change level in Book settings
      </Link>
    );
    body = (
      <OverviewSection
        bookId={bookId}
        pending={pendingList ? pendingList.length : null}
        level={prefs ? (prefs.effective?.ai?.level ?? null) : null}
        source={prefs?.sources?.['ai.level']}
        list={list}
        readOnly={readOnly}
        busy={busy}
        error={errorOf('overview')}
        message={messageOf('overview')}
        onSetup={() => write(setupRequest(bookId), 'Starter docs created.', 'Not set up')}
      />
    );
  }
  // ---- the rail
  const overdue = findings ? overdueThreadIds(findings).size : null;
  const steps = pipelineSteps({
    level: prefs ? level : null,
    levelLabel,
    docs: list?.docs ?? null,
    missingStarters: list ? missingStarters(list).length : null,
    stateChapters: stateChapterCount(list),
    overdue,
    tasksOpen: tasks ? (tasks.tasks ?? []).filter((/** @type {any} */ t) => t.status === 'open' || t.status === 'doing').length : null,
    waiting: pendingList ? pendingList.length : null,
    changes: activity ? (activity.activity ?? []).length : null,
    suggestionsOn,
  });
  const activeStep = section === 'suggestions' && !suggestionsOn ? 'overview' : section;
  const bookTitle = (books ?? []).find((/** @type {any} */ b) => b.id === bookId)?.title ?? bookTree?.title ?? 'This book';
  const tabLabel = { docs: 'Docs', state: 'Chapters', ledgers: 'Ledgers' }[section] ?? 'Views';

  return (
    <main id="main" tabIndex={-1} className="workspace-page ws-shell">
      <div className="ws-body">
        <PipelineRail bookId={bookId} title={bookTitle} levelLabel={prefs ? levelLabel(level) : null} steps={steps} active={activeStep} progress={setupProgress(steps)} waiting={attentionCount(steps)} />
        <div className="ws-bench">
          <StepHeader step={activeStep} level={level} levelLabel={levelLabel} files={files} action={action} />
          <div className="ws-split">
            <WorkshopPane bookId={bookId} aiOn={aiOn} panel={aiActive && bookTree ? <AiPanel book={bookTree} active={aiActive} records={aiStatus?.records === true} scene={null} onClose={() => {}} embedded /> : null} />
            <section className="ws-companion" aria-label={`${STEP_NAMES[activeStep] ?? 'Step'} details`}>
              <CompanionTabs label={tabLabel} tabs={tabs} />
              <div className="ws-companion-body">{body}</div>
            </section>
          </div>
        </div>
      </div>
      <StatusBar items={activity ? (activity.activity ?? []) : null} drawer={<AiActivityPanel bookId={bookId} version={version} readOnly={readOnly} />} />
      {reviewId && <SuggestionDialog key={reviewId} bookId={bookId} suggestionId={reviewId} version={version} actions={suggestionActions} canDecide={can.decide} onClose={() => setReviewId(null)} />}
      {suggestionActions.ui}
    </main>
  );
}
