// v3 Phase 4: Project Home, worked out from the answers of reads that already exist. Pure: no DOM, no fetch.
//   GET /api/books/:b/insights | activity?days=14 | tasks?status=open|doing | continuity | suggestions?state=open | ledger
import { parseRef } from '@storyforge/format/story-ref';
import { isSafeUrl, pinsOf } from '../platform/workspace-state.js';
import { continuityHref } from '../continuity/model.js';
import { priorityPill, sortByPriority, tasksPageHref } from '../tasks/model.js';
import { workspaceHref } from '../workspace/model.js';

const enc = encodeURIComponent;

export const PRIORITY_LIMIT = 5;
export const QUESTION_LIMIT = 5;
export const WEEK_DAYS = 7;

/** The reads, by tile. @param {string} bookId */
export const homeUrls = (bookId) => {
  const b = `/api/books/${enc(bookId)}`;
  return {
    book: b,
    raw: `${b}/raw?path=book.md`,
    insights: `${b}/insights`,
    activity: `${b}/activity?days=14`,
    doing: `${b}/tasks?status=doing`,
    open: `${b}/tasks?status=open`,
    continuity: `${b}/continuity`,
    suggestions: `${b}/suggestions?state=open`,
    ledger: `${b}/ledger`,
    feed: `${b}/activity/feed?limit=15`,
  };
};

/** Where the Review queue is. @param {string} bookId */
export const queueHref = (bookId) => `/books/${enc(bookId)}/queue`;
/** Where the Insights page is. @param {string} bookId */
export const insightsHref = (bookId) => `/books/${enc(bookId)}/insights`;

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
const list = (v) => (Array.isArray(v) ? v : []);

/**
 * The Resume link: the last place the author wrote in, when it is a safe address of this app, else the manuscript.
 * @param {any} workspace @param {string} bookId
 */
export function resumeHref(workspace, bookId) {
  const own = Object.hasOwn(workspace?.books ?? {}, bookId) ? workspace.books[bookId] : null;
  const last = own?.lastByMode && Object.hasOwn(own.lastByMode, 'write') ? own.lastByMode.write : null;
  return isSafeUrl(last) ? { href: last, remembered: true } : { href: `/books/${enc(bookId)}`, remembered: false };
}

/**
 * Header and manuscript progress. `percent` is null when the book has no word target.
 * @param {any} insights
 */
export function manuscriptModel(insights) {
  const book = insights?.book ?? {};
  const words = num(book.words);
  const target = num(book.word_target);
  const status = list(insights?.manuscript?.status)
    .map((r) => ({ status: String(r.status), scenes: num(r.scenes), words: num(r.words) }))
    .filter((r) => r.scenes > 0);
  return {
    title: typeof book.title === 'string' && book.title !== '' ? book.title : null,
    words,
    target: target > 0 ? target : null,
    percent: target > 0 ? Math.min(100, Math.floor((100 * words) / target)) : null,
    scenes: num(book.scenes),
    chapters: list(insights?.manuscript?.chapters).length,
    status,
  };
}

/** @param {string} date YYYY-MM-DD @param {number} n */
function addDays(date, n) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Today's net words against the daily goal, and the last seven days (a day with no writing is 0).
 * @param {any} activity
 */
export function todayModel(activity) {
  const today = activity?.today ?? {};
  const net = num(today.net);
  const goal = num(activity?.goal) > 0 ? num(activity.goal) : null;
  const byDate = new Map(list(activity?.days).map((d) => [d.date, num(d.net)]));
  const end = typeof today.date === 'string' ? today.date : list(activity?.days).at(-1)?.date;
  const week = [];
  if (typeof end === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(end)) {
    for (let i = WEEK_DAYS - 1; i >= 0; i--) {
      const date = addDays(end, -i);
      week.push({ date, net: byDate.get(date) ?? 0 });
    }
  }
  return {
    net,
    added: num(today.added),
    removed: num(today.removed),
    minutes: num(today.minutes),
    aiWords: num(today.ai_words),
    goal,
    percent: goal ? Math.min(100, Math.max(0, Math.floor((100 * net) / goal))) : null,
    met: goal !== null && net >= goal,
    streak: num(activity?.streak),
    week,
    weekTotal: week.reduce((n, d) => n + d.net, 0),
  };
}

/**
 * The top priorities: tasks being worked on first, then open ones; each group newest first, then by priority (high, medium, low, none; the order within a priority is kept); at most `limit`.
 * @param {any} doing the answer for ?status=doing @param {any} open the answer for ?status=open
 */
export function prioritiesModel(doing, open, limit = PRIORITY_LIMIT) {
  const newest = (a, b) => (a.created ?? '') < (b.created ?? '') ? 1 : (a.created ?? '') > (b.created ?? '') ? -1 : 0;
  const rows = (answer, status) => sortByPriority(list(answer?.tasks).filter((t) => t && typeof t.id === 'string').slice().sort(newest)).map((t) => ({ id: t.id, title: t.title || t.slug || t.id, status, priority: priorityPill(t.priority) ? t.priority : null }));
  const all = [...rows(doing, 'doing'), ...rows(open, 'open')];
  return { rows: all.slice(0, limit), total: all.length, doing: list(doing?.tasks).length, open: list(open?.tasks).length };
}

/**
 * What needs attention: continuity findings by severity and open suggestions. A part that was not read is null.
 * @param {any | null} continuity @param {any | null} suggestions
 */
export function attentionModel(continuity, suggestions) {
  const findings = continuity ? list(continuity.findings) : null;
  const count = (s) => (findings ? findings.filter((f) => f.severity === s).length : 0);
  return {
    continuity: findings ? { error: count('error'), warning: count('warning'), info: count('info'), total: findings.length } : null,
    suggestions: suggestions ? list(suggestions.suggestions).length : null,
  };
}

/**
 * The open questions of the ledger (at most `limit`).
 * @param {any} ledger
 */
export function questionsModel(ledger, limit = QUESTION_LIMIT) {
  const open = list(ledger?.questions).filter((q) => q && q.open === true);
  return { rows: open.slice(0, limit).map((q) => ({ id: q.id, title: q.title || q.slug || q.id })), total: open.length, openPromises: list(ledger?.promises).filter((p) => p && p.open === true).length };
}

/**
 * Pinned objects of the book whose refs parse.
 * @param {any} workspace @param {string} bookId
 */
export function pinsModel(workspace, bookId) {
  const out = [];
  for (const pin of pinsOf(workspace, bookId)) {
    const target = parseRef(pin?.ref, bookId);
    if (target) out.push({ target, label: typeof pin.label === 'string' && pin.label !== '' ? pin.label : pin.ref });
  }
  return out;
}

/**
 * The goals of Insights, as rows.
 * @param {any} insights
 */
export function goalsModel(insights) {
  return list(insights?.progress?.goals).map((g) => ({
    id: String(g.id),
    kind: String(g.kind),
    period: String(g.period),
    target: num(g.target),
    value: num(g.value),
    percent: Math.min(100, Math.max(0, num(g.percent))),
    met: g.met === true,
    scope: typeof g.scope_name === 'string' ? g.scope_name : null,
    due: typeof g.due === 'string' ? g.due : null,
    onTrack: typeof g.on_track === 'boolean' ? g.on_track : null,
    finish: typeof g.projected_finish === 'string' ? g.projected_finish : null,
  }));
}

/** A readable name for a goal. @param {{ kind: string, period: string, scope: string | null }} g */
export function goalLabel(g) {
  const per = g.period === 'total' ? 'total' : `per ${g.period}`;
  return `${g.kind === 'words' ? 'Words' : g.kind === 'scenes' ? 'Scenes' : g.kind === 'chapters' ? 'Chapters' : g.kind} ${per}${g.scope ? `, ${g.scope}` : ''}`;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The hero's facts from the book's summary (GET /api/books/:b). Series line only with a series title, "Book N" only with a number; blurb only when non-empty.
 * @param {any} book
 */
export function heroModel(book) {
  if (!book || typeof book !== 'object') return null;
  const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v.trim() : null);
  const title = str(book.series_title) ?? str(typeof book.series === 'string' ? book.series : null);
  const n = typeof book.series_number === 'number' && Number.isFinite(book.series_number) ? book.series_number : null;
  return {
    series: title ? (n !== null ? `${title} — Book ${n}` : title) : null,
    genre: list(book.genre).filter((g) => typeof g === 'string' && g !== ''),
    status: str(book.status),
    blurb: str(book.blurb),
    coverImage: book.cover_state === 'image' && typeof book.cover_url === 'string' && book.cover_url !== '' ? book.cover_url : null,
  };
}

/**
 * The scene the Resume link points at, found in the book's tree by the `scene` query of the remembered address. Null when there is none to name.
 * @param {string | null} href @param {any} book
 */
export function resumeScene(href, book) {
  if (typeof href !== 'string' || !book) return null;
  const q = href.indexOf('?');
  const id = q < 0 ? null : new URLSearchParams(href.slice(q + 1)).get('scene');
  if (!id) return null;
  for (const a of list(book.acts)) {
    for (const c of list(a?.chapters)) {
      for (const sc of list(c?.scenes)) {
        if (sc && sc.id === id) return { title: sc.title || id, words: num(sc.word_count), status: typeof sc.status === 'string' && sc.status !== '' ? sc.status : null };
      }
    }
  }
  return null;
}

const AREA_WORDS = {
  continuity: ['continuity finding', 'continuity findings'],
  suggestions: ['open suggestion', 'open suggestions'],
  tasks: ['open task', 'open tasks'],
  questions: ['open question', 'open questions'],
};

/**
 * The "Needs attention" rows, by area; an area with 0 (or not read: null) is left out.
 * @param {string} bookId @param {{ continuity: { error: number, warning: number, info: number, total: number } | null, suggestions: number | null, tasks: number | null, questions: number | null }} c
 */
export function attentionRows(bookId, c) {
  const rows = [];
  const add = (key, label, count, href, detail = null) => {
    if (typeof count === 'number' && count > 0) rows.push({ key, label, count, href, detail });
  };
  const k = c.continuity;
  add('continuity', 'Continuity', k ? k.total : null, continuityHref(bookId), k ? `${plural(k.error, 'error')}, ${plural(k.warning, 'warning')}, ${k.info} info` : null);
  add('suggestions', 'Suggestions', c.suggestions, queueHref(bookId));
  add('tasks', 'Tasks', c.tasks, tasksPageHref(bookId));
  add('questions', 'Questions', c.questions, workspaceHref(bookId, { section: 'ledgers' }));
  const total = rows.reduce((n, r) => n + r.count, 0);
  const parts = rows.map((r) => `${r.count} ${AREA_WORDS[r.key][r.count === 1 ? 0 : 1]}`);
  const summary = total === 0 ? 'Nothing needs attention right now.' : `${plural(total, 'item')} to look at: ${parts.join(', ')}.`;
  return { rows, total, summary };
}

/**
 * Project health lines, derived only from what was read. `ok` true is a tick, false a warning. A fact that was not read gives no line.
 * @param {{ manuscript: ReturnType<typeof manuscriptModel> | null, continuity: { error: number, warning: number, info: number, total: number } | null, questions: number | null }} c
 */
export function healthLines(c) {
  const out = [];
  const m = c.manuscript;
  if (m) {
    out.push(m.percent !== null ? { key: 'target', ok: true, text: `${m.percent}% of the word target written` } : { key: 'target', ok: false, text: 'No word target set' });
    if (m.scenes > 0) {
      const draft = m.status.find((s) => s.status === 'draft')?.scenes ?? 0;
      out.push(draft > 0 ? { key: 'draft', ok: false, text: `${plural(draft, 'scene')} still in draft` } : { key: 'draft', ok: true, text: 'No scenes left in draft' });
    }
  }
  const k = c.continuity;
  if (k) {
    if (k.error > 0) out.push({ key: 'continuity', ok: false, text: `${plural(k.error, 'continuity error')}, ${plural(k.warning, 'warning')}` });
    else if (k.warning > 0) out.push({ key: 'continuity', ok: false, text: `No continuity errors, ${plural(k.warning, 'warning')}` });
    else out.push({ key: 'continuity', ok: true, text: 'No continuity errors or warnings' });
  }
  if (typeof c.questions === 'number') out.push(c.questions > 0 ? { key: 'questions', ok: false, text: plural(c.questions, 'open question') } : { key: 'questions', ok: true, text: 'No open questions' });
  return out.slice(0, 5);
}
