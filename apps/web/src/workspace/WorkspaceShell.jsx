// The AI Workspace layout (2026-11 design): a pipeline rail of the page's sections in four stages, a header for the step that is open, the AI workshop beside
// the step's own views, and a status line with the latest AI change and an Activity drawer. Presentational: every part takes its data by props, so a test
// can render it with fixtures. WorkspaceView.jsx fetches and writes.
import { useEffect, useId, useRef, useState } from 'react';
import { AiActivityView, actorName, whenText } from '../insights/AiActivityPanel.jsx';
import { ShellExplorer, useInStudio } from '../platform/regions.jsx';
import { Link } from '../router.jsx';
import { STEP_LABEL, STEP_LEVEL, levelAllows } from './pipeline.js';
import { workspaceHref } from './model.js';
import { bookSettingsHref } from '../routes.js';

const CheckIcon = () => (
  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

const STATE_WORDS = { done: 'set up', attention: 'needs you', idle: '' };

/**
 * Scrolls a sideways row (the steps on a phone, a long run of tabs) so its current item is in view. Only the row scrolls, never the page; a row that fits does nothing.
 * @param {{ current: HTMLElement | null }} ref the element holding the row (an `ul` or `ol`) @param {unknown} key run again when this changes
 */
export function useCurrentInView(ref, key) {
  useEffect(() => {
    const row = ref.current?.querySelector('ol, ul');
    const cur = ref.current?.querySelector('[aria-current="page"]')?.closest('li');
    if (!(row instanceof HTMLElement) || !(cur instanceof HTMLElement) || row.scrollWidth <= row.clientWidth) return;
    row.scrollLeft = cur.offsetLeft - row.offsetLeft - (row.clientWidth - cur.offsetWidth) / 2;
  }, [ref, key]);
}

/**
 * The left rail: the book, how far set-up is, and every step as a real link, grouped by stage. A step's node says done (a tick), needs you (a ring) or nothing;
 * the words are there for screen readers too, so colour is never the only signal.
 * @param {{ bookId: string, title: string, levelLabel: string | null, steps: ReturnType<typeof import('./pipeline.js').pipelineSteps>, active: string,
 *   progress: { done: number, total: number, percent: number }, waiting: number }} props
 */
export function PipelineRail({ bookId, title, levelLabel, steps, active, progress, waiting }) {
  const nav = useRef(/** @type {HTMLElement | null} */ (null));
  // on a phone the steps are a sideways row: keep the open one in view (only the row scrolls, never the page)
  useCurrentInView(nav, active);
  const inStudio = useInStudio();
  const rail = (
    <>
      <div className="ws-pipeline-head">
        <p className="ws-book-title">{title}</p>
        <p className="ws-book-meta">
          {levelLabel && <span className="ws-level-pill">{levelLabel}</span>}
          <span>{waiting === 0 ? 'Nothing waits for you' : `${waiting} ${waiting === 1 ? 'step needs' : 'steps need'} you`}</span>
        </p>
        <div className="ws-progress-line">
          <span>Set up</span>
          <span>
            {progress.done} of {progress.total}
          </span>
        </div>
        <span className="ws-progress" role="progressbar" aria-label="Workspace set up" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-valuetext={`${progress.done} of ${progress.total} steps set up`}>
          <span className="ws-progress-fill" style={{ width: `${progress.percent}%` }} />
        </span>
      </div>
      <nav aria-label="AI Studio sections" className="ws-steps" ref={nav}>
        <ol>
          {steps.map((s, i) => {
            const head = i === 0 || s.stage !== steps[i - 1].stage;
            return (
              <li key={s.key} className="ws-step-item" data-last={i === steps.length - 1 ? 'true' : 'false'}>
                {head && <p className="ws-stage">{s.stage}</p>}
                <Link to={workspaceHref(bookId, { section: s.key })} className="ws-step" aria-current={s.key === active ? 'page' : undefined} data-state={s.state}>
                  <span className="ws-node" aria-hidden="true">
                    {s.state === 'done' && <CheckIcon />}
                  </span>
                  <span className="ws-step-name">{s.label}</span>
                  {s.chip && <span className="ws-step-chip">{s.chip}</span>}
                  {STATE_WORDS[s.state] && <span className="sr-only">, {STATE_WORDS[s.state]}</span>}
                </Link>
              </li>
            );
          })}
        </ol>
      </nav>
    </>
  );
  return inStudio ? (
    <ShellExplorer label="AI pipeline">{rail}</ShellExplorer>
  ) : (
    <aside className="ws-pipeline" aria-label="AI pipeline">
      {rail}
    </aside>
  );
}

/**
 * The open step: its name, which level the AI needs to work here (and whether this book's level allows it), the files it keeps, and one real action.
 * @param {{ step: string, level: string, levelLabel: (id: string) => string, files?: string[], action?: import('react').ReactNode }} props
 */
export function StepHeader({ step, level, levelLabel, files = [], action = null }) {
  const need = STEP_LEVEL[step] ?? null;
  const allowed = levelAllows(step, level);
  return (
    <header className="ws-step-head">
      <div className="ws-step-title">
        <h1>{STEP_LABEL[step]}</h1>
        <p className="ws-step-who">
          {need === null ? (
            'Read by every AI connection'
          ) : (
            <>
              The AI works here at <strong>{levelLabel(need)}</strong> or above.{' '}
              <span data-allowed={allowed ? 'true' : 'false'} className="ws-allowed">
                {allowed ? `This book is ${levelLabel(level)}.` : `This book is ${levelLabel(level)}, so the AI only reads here.`}
              </span>
            </>
          )}
        </p>
      </div>
      {files.length > 0 && (
        <ul className="ws-files" aria-label="Files this step keeps">
          {files.map((f) => (
            <li key={f}>
              <code>{f}</code>
            </li>
          ))}
        </ul>
      )}
      {action && <div className="ws-step-action">{action}</div>}
    </header>
  );
}

/**
 * The tabs above the step's view. Each is a real link (the address keeps the doc, chapter or ledger part), the current one marked.
 * @param {{ label: string, tabs: { key: string, label: string, href: string, current: boolean }[] }} props
 */
export function CompanionTabs({ label, tabs }) {
  const box = useRef(/** @type {HTMLElement | null} */ (null));
  useCurrentInView(box, tabs.find((t) => t.current)?.key ?? null);
  if (tabs.length === 0) return null;
  return (
    <nav aria-label={label} className="ws-tabs" ref={box}>
      <ul>
        {tabs.map((t) => (
          <li key={t.key}>
            <Link to={t.href} className="ws-tab" aria-current={t.current ? 'page' : undefined}>
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * The workshop column: the AI workshop when the book has an AI provider, else what to do to get one. The AI connections (Claude Desktop, the connector) work
 * through the book itself, so their work shows up in the steps and in AI activity, not here.
 * @param {{ panel?: import('react').ReactNode, aiOn?: boolean, bookId?: string }} props `panel`: the workshop, null when there is no provider
 */
export function WorkshopPane({ panel = null, aiOn = true, bookId = '' }) {
  return (
    <section className="ws-chat" aria-label="AI workshop">
      {panel ?? (
        <div className="ws-chat-empty">
          <h2>AI workshop</h2>
          <p>
            {aiOn
              ? 'Talk to an AI about this book here once it has an AI provider: an OpenAI-compatible service, or the Claude CLI when this server offers it. Nothing is sent until you click Send, and replies are never written to the book.'
              : 'The AI module is off, so the workshop is not shown.'}
          </p>
          <p className="muted">AI connections such as Claude Desktop work on the book directly; what they change shows in the steps and under AI activity.</p>
          {aiOn && (
            <p>
              <Link to={bookId ? bookSettingsHref(bookId, 'ai') : '/settings/ai'} className="btn">
                Set up an AI provider
              </Link>
            </p>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * The status line at the foot of the page: the latest change an AI connection made, and the Activity drawer (the whole list, with Undo).
 * @param {{ items: any[] | null, drawer: import('react').ReactNode }} props `items`: GET /ai-activity (null while loading); `drawer`: the activity list to show when open
 */
export function StatusBar({ items, drawer }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const latest = items && items.length > 0 ? items[0] : null;
  return (
    <>
      {open && (
        <div id={id} className="ws-drawer" role="region" aria-label="AI activity">
          {drawer}
        </div>
      )}
      <footer className="ws-status">
        <span className="ws-status-latest">
          {items === null ? (
            'Loading AI activity…'
          ) : latest ? (
            <>
              <span className="ws-status-dot" aria-hidden="true" />
              Last AI change: <strong>{actorName(latest.actor)}</strong> · {latest.summary} <span className="ws-status-when">{whenText(latest.at)}</span>
            </>
          ) : (
            'No AI connection has changed this book yet.'
          )}
        </span>
        <button type="button" className="ws-drawer-toggle" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen((o) => !o)}>
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" focusable="false" className={open ? 'ws-chev ws-chev-open' : 'ws-chev'}>
            <path d="m18 15-6-6-6 6" />
          </svg>
          Activity{items ? ` (${items.length})` : ''}
        </button>
      </footer>
    </>
  );
}

export { AiActivityView };
