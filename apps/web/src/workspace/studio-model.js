// What AI Studio's Today view and the run confirm panel show and send, worked out from the API answers. Pure: no DOM, no fetch (the two storage helpers take the storage in).
//   GET  /api/books/:b/agent/preview     -> { available, code, reason, models, default_model, ai_level, permissions, tools, engine_dir, set_up,
//                                             stage: { current, label, next, next_label } | null, limits: { default_minutes, max_minutes, default_budget_usd, max_budget_usd }, running: { run_id } | null }
//   GET  /api/books/:b/agent/runs?limit= -> { runs: [{ id, session_id, model, started_at, ended_at, status, stage, turns, duration_ms, cost_usd, input_tokens, output_tokens, limits: { minutes, budget_usd }, error }] }
//   POST /api/books/:b/agent/sessions/:id/messages { text, model?, limits?: { minutes: 1..60, budget_usd: 0.5..100 | null } }
// Both GETs answer 503 { code: 'HOSTED' } on a hosted server: the callers treat that as "the agent is not here" and show nothing.
import { formatCost, stageProgress } from './agent-model.js';
import { engineBoard, workspaceHref } from './model.js';

const enc = encodeURIComponent;
const api = (/** @type {string} */ bookId) => `/api/books/${enc(bookId)}/agent`;

export const previewUrl = (/** @type {string} */ bookId) => `${api(bookId)}/preview`;
/** @param {string} bookId @param {number} [limit] */
export const runsUrl = (bookId, limit = 20) => `${api(bookId)}/runs?limit=${limit}`;
/** How many runs Today lists. */
export const RECENT_RUNS = 5;

// ---- the limits

export const MINUTE_CHOICES = [15, 30, 60];
/** `null` is "No limit". */
export const BUDGET_CHOICES = [1, 5, 20, 50, null];
/** Where the viewer's last choice is kept (this browser only). */
export const LIMITS_KEY = 'storyforge.agent-limits';

const minutesLabel = (/** @type {number} */ n) => `${n} minutes`;
const budgetLabel = (/** @type {number | null} */ n) => (n === null ? 'No limit' : `$${n}`);

/**
 * The choices of the two limit selects, cut to what the server allows (preview.limits).
 * @param {{ limits?: { max_minutes?: number, max_budget_usd?: number } } | null | undefined} preview
 * @returns {{ minutes: { value: number, label: string }[], budgets: { value: number | null, label: string }[] }}
 */
export function limitChoices(preview) {
  const maxMin = preview?.limits?.max_minutes ?? 60;
  const maxBudget = preview?.limits?.max_budget_usd ?? 100;
  return {
    minutes: MINUTE_CHOICES.filter((n) => n <= maxMin).map((n) => ({ value: n, label: minutesLabel(n) })),
    budgets: BUDGET_CHOICES.filter((n) => n === null || n <= maxBudget).map((n) => ({ value: n, label: budgetLabel(n) })),
  };
}

/** The value of a budget select option and back: "none" is No limit. */
export const budgetValue = (/** @type {number | null} */ n) => (n === null ? 'none' : String(n));
export const budgetFromValue = (/** @type {string} */ v) => (v === 'none' ? null : Number(v));

/**
 * The limits the panel starts with: the viewer's last choice when it is still offered, else the server's defaults (60 minutes, $5), else the nearest choice.
 * @param {Parameters<typeof limitChoices>[0] & { limits?: { default_minutes?: number, default_budget_usd?: number } }} preview
 * @param {{ minutes?: number, budget_usd?: number | null } | null} [remembered]
 * @returns {{ minutes: number, budget_usd: number | null }}
 */
export function defaultLimits(preview, remembered = null) {
  const choices = limitChoices(preview);
  const minutesOk = (/** @type {any} */ n) => choices.minutes.some((c) => c.value === n);
  const budgetOk = (/** @type {any} */ n) => choices.budgets.some((c) => c.value === n);
  const wantMin = preview?.limits?.default_minutes ?? 60;
  const wantBudget = preview?.limits?.default_budget_usd ?? 5;
  const minutes = remembered && minutesOk(remembered.minutes) ? /** @type {number} */ (remembered.minutes) : minutesOk(wantMin) ? wantMin : (choices.minutes.at(-1)?.value ?? 60);
  const budget = remembered && 'budget_usd' in remembered && budgetOk(remembered.budget_usd) ? /** @type {number | null} */ (remembered.budget_usd) : budgetOk(wantBudget) ? wantBudget : 5;
  return { minutes, budget_usd: budget };
}

/** The `limits` of a message body. @param {{ minutes: number, budget_usd: number | null }} l */
export const limitsBody = (l) => ({ minutes: l.minutes, budget_usd: l.budget_usd });

/** "60 min · $5" for the header; "" when no limits are known. @param {{ minutes: number, budget_usd: number | null } | null | undefined} l */
export function limitsText(l) {
  if (!l) return '';
  return `${l.minutes} min · ${l.budget_usd === null ? 'no spend limit' : `$${l.budget_usd} spend limit`}`;
}

/** localStorage, or null where there is none (server rendering) or the browser blocks it. */
export function browserStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
/** The viewer's last choice, or null (nothing saved, bad JSON, or no storage). @param {{ getItem: (k: string) => string | null } | null | undefined} storage */
export function recallLimits(storage) {
  try {
    const v = JSON.parse(storage?.getItem(LIMITS_KEY) ?? 'null');
    if (v && typeof v === 'object' && Number.isFinite(v.minutes)) return { minutes: v.minutes, ...('budget_usd' in v ? { budget_usd: v.budget_usd === null ? null : Number(v.budget_usd) } : {}) };
  } catch {
    // unreadable: no memory
  }
  return null;
}
/** @param {{ setItem: (k: string, v: string) => void } | null | undefined} storage @param {{ minutes: number, budget_usd: number | null }} l */
export function rememberLimits(storage, l) {
  try {
    storage?.setItem(LIMITS_KEY, JSON.stringify(limitsBody(l)));
  } catch {
    // storage full or blocked: the choice is simply not remembered
  }
}

// ---- what the agent may do, in words

/** @type {Record<string, string>} */
const LEVEL_WORDS = {
  off: 'The AI level is Off, so the agent can only read the book.',
  advisor: 'The AI level is Advisor: it can suggest edits for you to accept, add tasks and run checks.',
  planner: 'The AI level is Planner: it can also change the plan, the canvas, workspace docs and ledgers.',
  cowriter: 'The AI level is Co-writer: it can also create new chapters and scenes as drafts.',
};
/** @type {Record<string, string>} */
const PERMISSION_WORDS = {
  read: 'read the book',
  propose: 'suggest edits (you accept or decline them)',
  events: 'record story events',
  canvas: 'change the canvas',
  plan: 'change the plan',
  workspace: 'write workspace docs and ledgers',
  draft: 'create new chapters and scenes as drafts',
};
/** The sentences of "What it can change". @param {{ ai_level?: string, permissions?: string[] } | null | undefined} preview @returns {string[]} */
export function abilityLines(preview) {
  const lines = [];
  if (preview?.ai_level) lines.push(LEVEL_WORDS[preview.ai_level] ?? `The AI level is ${preview.ai_level}.`);
  const perms = (preview?.permissions ?? []).map((p) => PERMISSION_WORDS[p] ?? p);
  if (perms.length > 0) lines.push(`Through the StoryForge connector it may: ${perms.join('; ')}.`);
  return lines;
}
/** "On this computer, with your Claude login; files only in engine/". @param {string | null | undefined} engineDir */
export const whereItRuns = (engineDir) => `On this computer, with your Claude login; files only in ${engineDir || 'the engine folder'}.`;

// ---- runs

/** @type {Record<string, string>} */
const STATUS_WORDS = { running: 'Running', completed: 'Completed', stopped: 'Stopped', timed_out: 'Time limit reached', over_budget: 'Spend limit reached', failed: 'Failed', interrupted: 'Interrupted' };
/** A run's status in words. @param {string | null | undefined} status */
export const runStatusWords = (status) => STATUS_WORDS[status ?? ''] ?? (status ? status.replace(/_/g, ' ') : 'Unknown');

/** @type {Record<string, string>} */
const OUTCOME_WORDS = {
  stopped: 'You stopped this run. What it did so far is kept.',
  timed_out: 'This run reached its time limit and was stopped. What it did so far is kept.',
  over_budget: 'This run reached its spend limit and was stopped. What it did so far is kept.',
  failed: 'This run failed.',
  interrupted: 'This run was interrupted before it finished (the server stopped or lost contact).',
};
/** What a stored message's `outcome` says, in a sentence; '' for a run that completed or has no outcome. @param {string | null | undefined} outcome */
export const outcomeText = (outcome) => OUTCOME_WORDS[outcome ?? ''] ?? '';

/** "42 s", "7 min", "1 h 5 min"; '' when unknown. @param {number | null | undefined} ms */
export function durationText(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const rest = min % 60;
  return rest === 0 ? `${Math.floor(min / 60)} h` : `${Math.floor(min / 60)} h ${rest} min`;
}
/** "just now", "5 min ago", "3 h ago", else the date. @param {string | null | undefined} iso @param {number} [now] */
export function whenText(iso, now = Date.now()) {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  const min = Math.floor((now - t) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ago`;
  return String(iso).slice(0, 10);
}

/**
 * The rows of "Recent runs": the newest five. @param {{ runs?: any[] } | null | undefined} data the /agent/runs answer
 * @param {{ stages?: { id: string, label: string }[] } | null | undefined} engine for the stage's name @param {number} [now]
 */
export function recentRuns(data, engine, now = Date.now()) {
  return [...(data?.runs ?? [])]
    .sort((a, b) => String(b.started_at ?? '').localeCompare(String(a.started_at ?? '')))
    .slice(0, RECENT_RUNS)
    .map((r) => ({
      id: String(r.id),
      status: String(r.status ?? ''),
      statusText: runStatusWords(r.status),
      stage: r.stage ? ((engine?.stages ?? []).find((s) => s.id === r.stage)?.label ?? String(r.stage)) : '',
      when: whenText(r.started_at, now),
      duration: durationText(r.duration_ms),
      cost: formatCost(r.cost_usd),
    }));
}

// ---- Today

/**
 * The stage, the gate and what can be done next, from the GET /engine answer.
 * @param {any} engine @param {{ agentAvailable?: boolean, readOnly?: boolean }} [opts]
 */
export function nextAction(engine, { agentAvailable = false, readOnly = false } = {}) {
  const setUp = engine?.set_up === true;
  const board = engineBoard(engine);
  const progress = stageProgress(board);
  const row = board.find((r) => r.status === 'current') ?? null;
  return {
    setUp,
    stageId: row?.id ?? null,
    stageLabel: row?.label ?? null,
    progressText: progress.text,
    canContinue: setUp && agentAvailable && !readOnly,
    gate: setUp && !readOnly && row && row.canConfirm ? { stage: row.id, label: row.label, note: `Confirming records your approval of ${row.label} in the book's pipeline state so the book can move on. You can revert it later.` } : null,
  };
}

/**
 * The instruction "Copy Claude prompt" copies: it names the book and the stage and points Claude at the connector and the engine's rules.
 * @param {{ title: string, bookId: string, stageId?: string | null, stageLabel?: string | null }} p
 */
export function claudePrompt({ title, bookId, stageId = null, stageLabel = null }) {
  const stage = stageLabel ? `${stageLabel}${stageId ? ` (${stageId})` : ''}` : 'its first stage';
  return [
    `Work on my book "${title}" (book id: ${bookId}) through the StoryForge connector.`,
    `The Story Engine is at ${stage}.`,
    'Read engine/CLAUDE.md first and follow it. Check the pipeline state in StoryForge, then carry on from the current stage and stop at the next gate for my approval.',
  ].join(' ');
}

/**
 * "Needs your attention": only things with somewhere to go (or, for the worldbuilding gap, a plain statement). `href` is null when there is no page to open.
 * @param {{ bookId: string, engine: any, openSuggestions?: number }} p
 * @returns {{ key: string, text: string, href: string | null }[]}
 */
export function attentionItems({ bookId, engine, openSuggestions = 0 }) {
  /** @type {{ key: string, text: string, href: string | null }[]} */
  const items = [];
  if (engine?.state_problem) items.push({ key: 'state', text: `The pipeline state could not be read: ${engine.state_problem}`, href: workspaceHref(bookId, { section: 'docs', doc: 'workspace/pipeline-state' }) });
  const world = engine?.state?.world;
  if (world?.blocked_chapter != null && world.blocked_chapter !== '') {
    items.push({ key: 'blocked', text: `Chapter ${world.blocked_chapter} is blocked`, href: workspaceHref(bookId, { section: 'state', chapter: world.blocked_chapter }) });
  }
  if (world?.gap_item) items.push({ key: 'gap', text: `Worldbuilding gap: ${world.gap_item}`, href: null });
  for (const r of engine?.reports ?? []) {
    const n = r?.header?.blocking;
    if (typeof n === 'number' && n > 0) items.push({ key: `report:${r.path}`, text: `${r.title || r.path}: ${n} blocking ${n === 1 ? 'finding' : 'findings'}`, href: workspaceHref(bookId, { section: 'docs', doc: r.path }) });
  }
  if (openSuggestions > 0) items.push({ key: 'suggestions', text: `${openSuggestions} open ${openSuggestions === 1 ? 'suggestion' : 'suggestions'}`, href: workspaceHref(bookId, { section: 'suggestions' }) });
  return items;
}
