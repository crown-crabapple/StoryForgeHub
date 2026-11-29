// v3 Phase 4: Project Home ("Overview"): a read-only dashboard made of reads that already exist. Each tile loads on its own; one that cannot be read says so and the rest carry on.
import { useApi } from '../api.js';
import { continuityHref } from '../continuity/model.js';
import { usePrefs } from '../prefs/PrefsContext.jsx';
import { useWorkspace } from '../platform/WorkspaceContext.jsx';
import { RefLink } from '../platform/RefPreview.jsx';
import { tasksPageHref } from '../tasks/model.js';
import { Link } from '../router.jsx';
import { threadHref, workspaceHref } from '../workspace/model.js';
import { attentionModel, goalLabel, goalsModel, homeUrls, insightsHref, manuscriptModel, pinsModel, prioritiesModel, queueHref, questionsModel, resumeHref, todayModel } from './model.js';

const nf = new Intl.NumberFormat('en-US');
const words = (n) => `${nf.format(n)} ${n === 1 ? 'word' : 'words'}`;
const signed = (n) => (n > 0 ? `+${nf.format(n)}` : nf.format(n));
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const dayName = (date) => DAY[new Date(`${date}T00:00:00Z`).getUTCDay()];

/**
 * One read. `injected` (a { data, error, loading } state) replaces the fetch: the test seam.
 * @param {string | null} url @param {{ data?: any, error?: string | null, loading?: boolean } | undefined} injected
 */
function useTile(url, injected) {
  const live = useApi(injected === undefined ? url : null);
  if (injected !== undefined) return { data: injected.data ?? null, error: injected.error ?? null, loading: injected.loading === true };
  return live;
}

/** A tile: a labelled section; says "Loading" or "Not available" instead of its body when it has none. */
function Tile({ id, title, state, wide = false, children }) {
  const head = `home-${id}-h`;
  let body;
  if (state?.loading) body = <p className="home-note">Loading...</p>;
  else if (state && (state.error || state.data === null)) body = <p className="home-note">Not available.</p>;
  else body = children;
  return (
    <section className={`home-tile${wide ? ' is-wide' : ''}`} aria-labelledby={head}>
      <h2 id={head}>{title}</h2>
      {body}
    </section>
  );
}

function Meter({ label, value, text }) {
  return (
    <div className="home-meter">
      <progress max={100} value={value} aria-label={label} />
      <span className="home-meter-text">{text}</span>
    </div>
  );
}

function ResumeTile({ bookId }) {
  const { workspace } = useWorkspace();
  const r = resumeHref(workspace, bookId);
  return (
    <Tile id="resume" title="Resume">
      <p>
        <Link to={r.href} className="home-cta">
          {r.remembered ? 'Continue writing where you left off' : 'Open the manuscript'}
        </Link>
      </p>
    </Tile>
  );
}

function ManuscriptTile({ model, state }) {
  return (
    <Tile id="manuscript" title="Manuscript progress" state={state}>
      {model && (
        <>
          <p className="home-big">{words(model.words)}</p>
          {model.percent !== null ? <Meter label="Words toward the book target" value={model.percent} text={`${model.percent}% of ${nf.format(model.target)}`} /> : <p className="home-note">No word target set.</p>}
          <p className="home-note">
            {model.scenes} {model.scenes === 1 ? 'scene' : 'scenes'} in {model.chapters} {model.chapters === 1 ? 'chapter' : 'chapters'}
          </p>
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
    </Tile>
  );
}

function TodayTile({ model, state }) {
  return (
    <Tile id="today" title="Today" state={state}>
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
    </Tile>
  );
}

function PrioritiesTile({ bookId, model, state }) {
  return (
    <Tile id="priorities" title="Priorities" state={state}>
      {model &&
        (model.rows.length === 0 ? (
          <p className="home-note">No open tasks.</p>
        ) : (
          <>
            <ul className="home-list">
              {model.rows.map((t) => (
                <li key={t.id}>
                  <Link to={tasksPageHref(bookId, t.id)}>{t.title}</Link>
                  <span className="home-badge">{t.status === 'doing' ? 'In progress' : 'Open'}</span>
                </li>
              ))}
            </ul>
            <p>
              <Link to={tasksPageHref(bookId)}>
                All tasks ({model.total > model.rows.length ? `${model.total} open or in progress` : `${model.total}`})
              </Link>
            </p>
          </>
        ))}
    </Tile>
  );
}

function AttentionTile({ bookId, model, state }) {
  const c = model?.continuity;
  return (
    <Tile id="attention" title="Needs attention" state={state}>
      {model && (
        <>
          <ul className="home-list">
            {c && (
              <li>
                <Link to={continuityHref(bookId)}>Continuity findings</Link>
                <span className="home-num">
                  {c.total === 0 ? 'None' : `${c.error} errors, ${c.warning} warnings, ${c.info} info`}
                </span>
              </li>
            )}
            {model.suggestions !== null && (
              <li>
                <Link to={queueHref(bookId)}>Open suggestions</Link>
                <span className="home-num">{model.suggestions === 0 ? 'None' : model.suggestions}</span>
              </li>
            )}
          </ul>
          <p>
            <Link to={queueHref(bookId)}>Review queue</Link>
          </p>
        </>
      )}
    </Tile>
  );
}

function QuestionsTile({ bookId, model, state }) {
  return (
    <Tile id="questions" title="Open questions" state={state}>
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
    </Tile>
  );
}

function PinnedTile({ bookId }) {
  const { workspace } = useWorkspace();
  const pins = pinsModel(workspace, bookId);
  return (
    <Tile id="pinned" title="Pinned">
      {pins.length === 0 ? (
        <p className="home-note">Nothing pinned yet.</p>
      ) : (
        <ul className="home-list">
          {pins.map((p) => (
            <li key={`${p.target.kind}:${p.target.id}`}>
              <RefLink target={p.target} label={p.label} />
            </li>
          ))}
        </ul>
      )}
    </Tile>
  );
}

function GoalsTile({ rows, state }) {
  return (
    <Tile id="goals" title="Goals" state={state}>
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
    </Tile>
  );
}

/**
 * @param {{ bookId: string, search?: string, data?: Record<string, { data?: any, error?: string | null, loading?: boolean }> }} props
 *   `data` (tests only) replaces the reads, by name: insights, activity, doing, open, continuity, suggestions, ledger.
 */
export function ProjectHome({ bookId, data }) {
  const prefs = usePrefs();
  const on = prefs.moduleOn;
  const urls = homeUrls(bookId);
  const inj = data ?? {};
  const insightsOn = on('insights');
  const tasksOn = on('tasks');
  const continuityOn = on('continuity');
  const workspaceOn = on('workspace');
  const suggestionsOn = on('suggestions');
  const insights = useTile(insightsOn ? urls.insights : null, inj.insights);
  const activity = useTile(insightsOn ? urls.activity : null, inj.activity);
  const doing = useTile(tasksOn ? urls.doing : null, inj.doing);
  const open = useTile(tasksOn ? urls.open : null, inj.open);
  const continuity = useTile(continuityOn ? urls.continuity : null, inj.continuity);
  const suggestions = useTile(suggestionsOn ? urls.suggestions : null, inj.suggestions);
  const ledger = useTile(workspaceOn ? urls.ledger : null, inj.ledger);

  const manuscript = insightsOn && insights.data ? { ...manuscriptModel(insights.data), bookId } : null;
  const title = manuscript?.title ?? 'Project Home';
  const tasksState = { loading: doing.loading || open.loading, error: doing.error && open.error ? doing.error : null, data: doing.data ?? open.data };
  const attentionState = {
    loading: (continuityOn && continuity.loading) || (suggestionsOn && suggestions.loading),
    error: (!continuityOn || continuity.error || continuity.data === null) && (!suggestionsOn || suggestions.error || suggestions.data === null) ? 'unavailable' : null,
    data: true,
  };

  return (
    <main id="main" tabIndex={-1} className="page home" data-book={bookId}>
      <h1>{title}</h1>
      {manuscript && manuscript.percent !== null && <p className="home-lede">{manuscript.percent}% of the word target, {words(manuscript.words)}</p>}
      <div className="home-grid">
        <ResumeTile bookId={bookId} />
        {insightsOn && <ManuscriptTile model={manuscript} state={insights} />}
        {insightsOn && <TodayTile model={activity.data ? todayModel(activity.data) : null} state={activity} />}
        {tasksOn && <PrioritiesTile bookId={bookId} model={tasksState.data || !tasksState.loading ? prioritiesModel(doing.data, open.data) : null} state={tasksState} />}
        {(continuityOn || suggestionsOn) && (
          <AttentionTile bookId={bookId} model={attentionState.error || attentionState.loading ? null : attentionModel(continuityOn ? continuity.data : null, suggestionsOn ? suggestions.data : null)} state={attentionState} />
        )}
        {workspaceOn && <QuestionsTile bookId={bookId} model={ledger.data ? questionsModel(ledger.data) : null} state={ledger} />}
        <PinnedTile bookId={bookId} />
        {insightsOn && <GoalsTile rows={insights.data ? goalsModel(insights.data) : null} state={insights} />}
      </div>
    </main>
  );
}
