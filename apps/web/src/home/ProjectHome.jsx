// v3 Phase 4: Project Home ("Overview"): a read-only dashboard made of reads that already exist. Each card loads on its own; one that cannot be read says so and the rest carry on.
// The attention, health and pinned facts live in the Project Inspector (HomeInspector), the rest in the cards here.
import { useState } from 'react';
import { abilities } from '../collab/model.js';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { saveDetails } from '../publish/details.js';
import { useSession } from '../shared/session.jsx';
import { useWorkspace } from '../platform/WorkspaceContext.jsx';
import { priorityPill, tasksPageHref } from '../tasks/model.js';
import { ActivityCard } from '../activity/ActivityCard.jsx';
import { Link } from '../router.jsx';
import { threadHref, workspaceHref } from '../workspace/model.js';
import { HomeHero } from './HomeHero.jsx';
import { HomeInspector } from './HomeInspector.jsx';
import { MilestoneCard } from './MilestoneCard.jsx';
import { Card, Meter, PlayIcon, nf, signed, useTile, words } from './parts.jsx';
import { plannedText } from './plan-model.js';
import { attentionModel, attentionRows, goalLabel, goalsModel, healthLines, homeUrls, insightsHref, manuscriptModel, pinsModel, prioritiesModel, questionsModel, resumeHref, resumeScene, todayModel } from './model.js';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayName = (date) => DAY[new Date(`${date}T00:00:00Z`).getUTCDay()];

function ResumeCard({ bookId, book }) {
  const { workspace } = useWorkspace();
  const r = resumeHref(workspace, bookId);
  const scene = r.remembered ? resumeScene(r.href, book) : null;
  return (
    <Card id="resume" title="Resume Workspace" icon={<PlayIcon />}>
      <p>Continue where you left off.</p>
      {scene && (
        <p className="home-note">
          <strong className="home-scene">{scene.title}</strong>
          {' · '}
          {words(scene.words)}
          {scene.status && <span className="home-badge">{scene.status}</span>}
        </p>
      )}
      <p>
        <Link to={r.href} className="home-cta">
          {r.remembered ? 'Resume writing ›' : 'Open the manuscript ›'}
        </Link>
      </p>
    </Card>
  );
}

function Stat({ label, value, sub = null }) {
  return (
    <div className="home-stat">
      <span className="home-stat-label">{label}</span>
      <span className="home-stat-value">{value}</span>
      {sub && <span className="home-stat-sub">{sub}</span>}
    </div>
  );
}

function ManuscriptCard({ model, state, planned = null }) {
  return (
    <Card id="manuscript" title="Manuscript Progress" state={state}>
      {model && (
        <>
          <div className="home-stats">
            <Stat label="Chapters" value={plannedText(model.chapters, planned?.chapters, ' / ')} />
            <Stat label="Scenes" value={plannedText(model.scenes, planned?.scenes, ' / ')} />
            <Stat label="Word count" value={nf.format(model.words)} sub={model.target !== null ? `/ ${nf.format(model.target)}` : null} />
            <Stat label="Draft" value={model.percent !== null ? `${model.percent}%` : '—'} />
          </div>
          {model.percent !== null ? <Meter label="Words toward the book target" value={model.percent} text={`${model.percent}% of ${nf.format(model.target)}`} /> : <p className="home-note">No word target set.</p>}
          {model.status.length === 0 ? (
            <p className="home-note">No scenes yet.</p>
          ) : (
            <ul className="home-list" aria-label="Scenes by status">
              {model.status.map((s) => (
                <li key={s.status}>
                  <span>{s.status}</span>
                  <span className="home-num">
                    {s.scenes} {s.scenes === 1 ? 'scene' : 'scenes'}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p>
            <Link to={insightsHref(model.bookId)}>Open Insights</Link>
          </p>
        </>
      )}
    </Card>
  );
}

function TodayCard({ model, state }) {
  return (
    <Card id="today" title="Today" state={state}>
      {model && (
        <>
          <p className="home-big">{signed(model.net)} net words</p>
          {model.goal !== null ? (
            <Meter label="Today's words toward the daily goal" value={model.percent} text={`${model.percent}% of ${nf.format(model.goal)}${model.met ? ' (goal met)' : ''}`} />
          ) : (
            <p className="home-note">No daily goal set.</p>
          )}
          <p className="home-note">
            {model.minutes} min, streak {model.streak} {model.streak === 1 ? 'day' : 'days'}
          </p>
          {model.week.length > 0 && (
            <>
              <h3 className="home-sub">Last 7 days: {signed(model.weekTotal)}</h3>
              <ul className="home-week" aria-label="Net words in the last 7 days">
                {model.week.map((d) => (
                  <li key={d.date}>
                    <span>{dayName(d.date)}</span>
                    <span className="home-num">{signed(d.net)}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
    </Card>
  );
}

function PrioritiesCard({ bookId, model, state }) {
  return (
    <Card id="priorities" title="Priorities / Next actions" count={model && model.total > 0 ? model.total : null} state={state}>
      {model &&
        (model.rows.length === 0 ? (
          <p className="home-note">No open tasks.</p>
        ) : (
          <>
            <ul className="home-list home-tasks">
              {model.rows.map((t) => (
                <li key={t.id}>
                  <span className={`home-check${t.status === 'doing' ? ' is-doing' : ''}`} aria-hidden="true" />
                  <Link to={tasksPageHref(bookId, t.id)}>{t.title}</Link>
                  {priorityPill(t.priority) && (
                    <span className="home-badge home-priority" data-priority={t.priority}>
                      {priorityPill(t.priority)}
                    </span>
                  )}
                  <span className="home-badge">{t.status === 'doing' ? 'In progress' : 'Open'}</span>
                </li>
              ))}
            </ul>
            <p>
              <Link to={tasksPageHref(bookId)}>All tasks ({model.total > model.rows.length ? `${model.total} open or in progress` : `${model.total}`})</Link>
            </p>
          </>
        ))}
    </Card>
  );
}

function QuestionsCard({ bookId, model, state }) {
  return (
    <Card id="questions" title="Open Questions" count={model ? model.total : null} state={state}>
      {model &&
        (model.rows.length === 0 ? (
          <p className="home-note">No open questions.</p>
        ) : (
          <ul className="home-list">
            {model.rows.map((q) => (
              <li key={q.id}>
                <Link to={threadHref(bookId, q.id)}>{q.title}</Link>
              </li>
            ))}
          </ul>
        ))}
      {model && (
        <p>
          <Link to={`${workspaceHref(bookId, { section: 'ledgers' })}`}>
            AI Workspace ledgers{model.total > model.rows.length ? ` (${model.total} open questions)` : ''}
          </Link>
        </p>
      )}
    </Card>
  );
}

function GoalsCard({ rows, state }) {
  return (
    <Card id="goals" title="Goals" state={state}>
      {rows &&
        (rows.length === 0 ? (
          <p className="home-note">No goals set.</p>
        ) : (
          <ul className="home-goals">
            {rows.map((g) => (
              <li key={g.id}>
                <span>{goalLabel(g)}</span>
                <Meter
                  label={goalLabel(g)}
                  value={g.percent}
                  text={`${nf.format(g.value)} of ${nf.format(g.target)}${g.met ? ' (met)' : g.onTrack === true ? ' (on track)' : g.onTrack === false ? ' (behind)' : ''}`}
                />
                {g.due && <span className="home-note">Due {g.due}</span>}
              </li>
            ))}
          </ul>
        ))}
    </Card>
  );
}

/**
 * @param {{ bookId: string, search?: string, data?: Record<string, { data?: any, error?: string | null, loading?: boolean }> }} props
 *   `data` (tests only) replaces the reads, by name: book, insights, activity, doing, open, continuity, suggestions, ledger, feed.
 */
export function ProjectHome({ bookId, data }) {
  const prefs = usePrefs();
  const { workspace } = useWorkspace();
  const on = prefs.moduleOn;
  const urls = homeUrls(bookId);
  const inj = data ?? {};
  const insightsOn = on('insights');
  const tasksOn = on('tasks');
  const continuityOn = on('continuity');
  const workspaceOn = on('workspace');
  const suggestionsOn = on('suggestions');
  const readOnly = abilities(useSession()).readOnly;
  const [version, setVersion] = useState(0);
  const book = useTile(urls.book, inj.book, String(version));
  const raw = useTile(readOnly ? null : urls.raw, inj.raw, String(version));
  const insights = useTile(insightsOn ? urls.insights : null, inj.insights);
  const activity = useTile(insightsOn ? urls.activity : null, inj.activity);
  const doing = useTile(tasksOn ? urls.doing : null, inj.doing);
  const open = useTile(tasksOn ? urls.open : null, inj.open);
  const continuity = useTile(continuityOn ? urls.continuity : null, inj.continuity);
  const suggestions = useTile(suggestionsOn ? urls.suggestions : null, inj.suggestions);
  const ledger = useTile(workspaceOn ? urls.ledger : null, inj.ledger);
  const feed = useTile(urls.feed, inj.feed);

  /** Save the whole milestones map with the sha256 of the book.md that was read; after a refusal for a stale base the latest is read again. */
  async function saveMilestones(map) {
    const sha = typeof raw.data?.sha256 === 'string' ? raw.data.sha256 : null;
    if (sha === null) return { ok: false, message: 'The book file could not be read, so nothing was saved. Reload the page and try again.' };
    const r = await saveDetails(bookId, { milestones: map }, sha);
    if (r.ok) {
      setVersion((v) => v + 1);
      return { ok: true };
    }
    if (r.conflict) {
      setVersion((v) => v + 1);
      return { ok: false, message: `${r.message} The latest milestones are loaded; make your change again.` };
    }
    return { ok: false, message: r.message };
  }

  const manuscript = insightsOn && insights.data ? { ...manuscriptModel(insights.data), bookId } : null;
  const bookData = book.data && !book.error ? book.data : null;
  const title = manuscript?.title ?? (typeof bookData?.title === 'string' && bookData.title !== '' ? bookData.title : 'Project Home');
  const tasksState = { loading: doing.loading || open.loading, error: doing.error && open.error ? doing.error : null, data: doing.data ?? open.data };
  const priorities = tasksOn && (tasksState.data || !tasksState.loading) && !tasksState.error ? prioritiesModel(doing.data, open.data) : null;
  const questions = workspaceOn && ledger.data ? questionsModel(ledger.data) : null;
  const attn = attentionModel(continuityOn ? continuity.data : null, suggestionsOn ? suggestions.data : null);
  const attention = attentionRows(bookId, { continuity: attn.continuity, suggestions: attn.suggestions, tasks: priorities ? priorities.total : null, questions: questions ? questions.total : null });
  const health = healthLines({ manuscript, continuity: attn.continuity, questions: questions ? questions.total : null });

  return (
    <main id="main" tabIndex={-1} className="page home" data-book={bookId}>
      <HomeHero title={title} book={bookData} />
      <div className="home-grid">
        <ResumeCard bookId={bookId} book={bookData} />
        {insightsOn && <ManuscriptCard model={manuscript} state={insights} planned={bookData ? { chapters: bookData.planned_chapters, scenes: bookData.planned_scenes } : null} />}
        <MilestoneCard milestones={bookData?.milestones ?? null} state={book} readOnly={readOnly || raw.data === null} onSave={saveMilestones} />
        {tasksOn && <PrioritiesCard bookId={bookId} model={priorities} state={tasksState} />}
        {insightsOn && <TodayCard model={activity.data ? todayModel(activity.data) : null} state={activity} />}
        {workspaceOn && <QuestionsCard bookId={bookId} model={questions} state={ledger} />}
        <ActivityCard state={feed} />
        {insightsOn && <GoalsCard rows={insights.data ? goalsModel(insights.data) : null} state={insights} />}
      </div>
      <HomeInspector attention={attention} health={health} pins={pinsModel(workspace, bookId)} bookId={bookId} />
    </main>
  );
}
