// The in-app agent's routes (AI Workspace chat): the session store, the run manager and the handlers around agent-runner.mjs. Decided 2026-11-28
// (docs/decisions/0015-in-app-agent.md): local only (every route answers 503 HOSTED in shared mode and nothing is ever spawned there); the agent reaches the book
// only through this server's own POST /mcp with a short-lived grant for that one book, issued for one run and revoked when it ends, whatever the outcome.
// Sessions are JSON per book in the user config folder (never in a library). The CLI's own session id (`claude_session_id`) stays inside the store.
import { randomUUID } from 'node:crypto';
import { changesSince, formatDigest } from '@storyforge/core';
import { aiLevelReaches } from '@storyforge/format';
import { ENGINE_STAGES, ENGINE_STAGE_LABELS, parseEngineState } from '@storyforge/manuscript';
import { readUserConfig, writeUserConfig } from '@storyforge/store';
import { AGENT_MODELS, AGENT_TOOLS, agentAvailability, engineDir, startAgentRun } from './agent-runner.mjs';
import { aiLevelOf } from './preferences.mjs';

const MAX_TEXT = 20_000;
const MAX_TITLE = 60;
const MAX_RUNS = 2;
/** How long a finished run's events stay readable. */
const KEEP_MS = 10 * 60 * 1000;
/** The grant outlives the longest run (an hour) by a few minutes; it is revoked when the run ends anyway. */
const GRANT_MS = 65 * 60 * 1000;
const PERMISSIONS = ['read', 'propose', 'workspace', 'plan', 'draft', 'canvas'];
const DEFAULT_MODEL = 'opus';
/** The lowest book AI level each grant permission works at (plugin-policy.mjs): the book's level caps the grant. */
const PERMISSION_LEVELS = { read: 'off', propose: 'advisor', workspace: 'planner', plan: 'planner', draft: 'cowriter', canvas: 'planner' };
/** Per-run limits: what a message gets without `limits`, and the most it may ask for. */
const LIMITS = Object.freeze({ default_minutes: 60, max_minutes: 60, default_budget_usd: 5, min_budget_usd: 0.5, max_budget_usd: 100 });
const ENGINE_STATE_PATH = 'workspace/pipeline-state';
const RUN_ERROR_MAX = 200;
/** The most run rows one book keeps (packages/shared/src/agent-runs.mjs): undo looks through all of them. */
const AGENT_RUNS_LIMIT = 100;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = new RegExp('[\u0000-\u001f\u007f-\u009f\u2028\u2029]', 'g');

const NOT_FOUND = { status: 404, body: { error: 'not_found' } };
/** @param {string} message @param {string} [code] */
const badRequest = (message, code = 'BAD_ARGS') => ({ status: 400, body: { error: 'bad_request', code, message } });
/** @param {string} field @param {string} message */
const badField = (field, message) => ({ status: 400, body: { error: 'bad_request', code: 'BAD_ARGS', field, message } });
/** @param {number} status @param {string} code @param {string} message */
const refuse = (status, code, message) => ({ status, body: { error: code, code, message } });
/** @param {string} code @param {string} reason */
const unavailable = (code, reason) => ({ status: 503, body: { error: 'unavailable', code, reason, message: reason } });

// ------------------------------------------------------------------ session store

/** @typedef {{ id: string, role: 'user' | 'agent', text: string, at: string, model?: string, thinking?: string, tools?: { id: string, name: string, summary: string, ok: boolean | null, parent: string | null }[], cost?: number | null, error?: string | null, outcome?: string }} AgentMessage */
/** @typedef {{ id: string, title: string, auto_title: boolean, created_at: string, updated_at: string, claude_session_id: string | null, messages: AgentMessage[] }} StoredSession */

const BOOK_ID_RE = /^[A-Za-z0-9_-]{1,100}$/;

/**
 * One user-settings file per book (`<user config>/agent-sessions-<bookId>.json`), replaced atomically by the store; changes of one book run one at a time.
 * A missing or unreadable file reads as an empty list (it is a working log, not book data).
 */
export function createSessionStore() {
  /** @type {Map<string, Promise<unknown>>} */
  const chains = new Map();
  /** @param {string} bookId */
  const nameOf = (bookId) => {
    if (!BOOK_ID_RE.test(bookId)) throw new Error('bad book id');
    return `agent-sessions-${bookId}.json`;
  };
  /** @param {string} bookId @returns {Promise<{ sessions: StoredSession[] }>} */
  async function load(bookId) {
    const j = await readUserConfig(nameOf(bookId));
    return j && Array.isArray(j.sessions) ? { sessions: j.sessions } : { sessions: [] };
  }
  /** @param {string} bookId @param {{ sessions: StoredSession[] }} data */
  async function save(bookId, data) {
    const r = await writeUserConfig(nameOf(bookId), { version: 1, sessions: data.sessions });
    if (!r.ok) throw new Error(r.message);
  }
  /** Run `fn` on the book's data after every earlier change of that book; it returns whether to save and the answer. @template T @param {string} bookId @param {(data: { sessions: StoredSession[] }) => { save: boolean, value: T }} fn @returns {Promise<T>} */
  function change(bookId, fn) {
    const prev = chains.get(bookId) ?? Promise.resolve();
    const next = prev.catch(() => {}).then(async () => {
      const data = await load(bookId);
      const r = fn(data);
      if (r.save) await save(bookId, data);
      return r.value;
    });
    chains.set(bookId, next);
    next.catch(() => {}).then(() => {
      if (chains.get(bookId) === next) chains.delete(bookId);
    });
    return next;
  }
  const clip = (/** @type {string} */ s) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
  return {
    /** @param {string} bookId @returns {Promise<StoredSession[]>} newest first */
    async list(bookId) {
      const { sessions } = await change(bookId, (d) => ({ save: false, value: d }));
      return [...sessions].sort((a, b) => (a.updated_at < b.updated_at ? 1 : a.updated_at > b.updated_at ? -1 : 0));
    },
    /** @param {string} bookId @param {string} id @returns {Promise<StoredSession | null>} */
    async get(bookId, id) {
      return change(bookId, (d) => ({ save: false, value: d.sessions.find((s) => s.id === id) ?? null }));
    },
    /** @param {string} bookId @param {string | undefined} title */
    async create(bookId, title) {
      const given = typeof title === 'string' ? clip(title) : '';
      const at = new Date().toISOString();
      /** @type {StoredSession} */
      const s = { id: randomUUID(), title: given || 'New chat', auto_title: given === '', created_at: at, updated_at: at, claude_session_id: null, messages: [] };
      await change(bookId, (d) => {
        d.sessions.push(s);
        return { save: true, value: null };
      });
      return s;
    },
    /** @param {string} bookId @param {string} id @param {string} text @param {string} model @returns {Promise<{ claude_session_id: string | null } | null>} null for an unknown session */
    async addUserMessage(bookId, id, text, model) {
      return change(bookId, (d) => {
        const s = d.sessions.find((x) => x.id === id);
        if (!s) return { save: false, value: null };
        const at = new Date().toISOString();
        s.messages.push({ id: randomUUID(), role: 'user', text, at, model });
        if (s.auto_title && s.messages.filter((m) => m.role === 'user').length === 1) s.title = clip(text) || 'New chat';
        s.updated_at = at;
        return { save: true, value: { claude_session_id: s.claude_session_id } };
      });
    },
    /** @param {string} bookId @param {string} id @param {AgentMessage} message @param {string | null} claudeSessionId */
    async addAgentMessage(bookId, id, message, claudeSessionId) {
      await change(bookId, (d) => {
        const s = d.sessions.find((x) => x.id === id);
        if (!s) return { save: false, value: null };
        s.messages.push(message);
        if (claudeSessionId) s.claude_session_id = claudeSessionId;
        s.updated_at = message.at;
        return { save: true, value: null };
      });
    },
    /**
     * After a restart: the agent's note that its run did not finish, added only when the chat's last message is still the author's.
     * @param {string} bookId @param {string} id @param {string} at
     */
    async addInterruptedMessage(bookId, id, at) {
      await change(bookId, (d) => {
        const s = d.sessions.find((x) => x.id === id);
        if (!s || s.messages.at(-1)?.role !== 'user') return { save: false, value: null };
        s.messages.push({ id: randomUUID(), role: 'agent', text: '', error: 'The server stopped during this run, so it did not finish.', outcome: 'interrupted', at });
        s.updated_at = at;
        return { save: true, value: null };
      });
    },
  };
}

// ------------------------------------------------------------------ run manager

/**
 * The agent state of one server process.
 * @param {{ shared: boolean, integrations: ReturnType<typeof import('./plugin-service.mjs').createPluginService> | null, port: () => number, env?: NodeJS.ProcessEnv, startRun?: typeof startAgentRun, keepMs?: number,
 *   runLog?: () => Promise<Awaited<ReturnType<typeof import('@storyforge/shared').openAgentRuns>>> }} p
 *   `port` is the port this server listens on (for the MCP address the CLI is given); `startRun` and `keepMs` are test seams. `runLog` opens the run record
 *   (agent-runs.json); in personal mode, creating the service marks every run the last process left `running` as interrupted and says so in its chat (`ready`).
 */
export function createAgentService({ shared, integrations, port, env = process.env, startRun = startAgentRun, keepMs = KEEP_MS, runLog }) {
  /** @type {Map<string, any>} run id -> run */
  const runs = new Map();
  /** @type {Map<string, string>} book id -> its running run id */
  const byBook = new Map();
  const store = createSessionStore();
  /** Resolves once the restart sweep is done; never rejects. */
  const ready = !shared && runLog ? markInterruptedRuns(runLog, store) : Promise.resolve();
  return { shared, integrations, port, env, startRun, keepMs, runs, byBook, store, runLog: runLog ?? null, ready };
}

/** The restart sweep (ADR 0015 amendment): runs still `running` in the record belong to a process that is gone. @param {NonNullable<Parameters<typeof createAgentService>[0]['runLog']>} runLog @param {ReturnType<typeof createSessionStore>} store */
async function markInterruptedRuns(runLog, store) {
  try {
    const swept = await (await runLog()).markInterrupted();
    if (!swept.ok) return;
    for (const row of swept.rows) await store.addInterruptedMessage(row.book, row.session_id, row.ended_at).catch(() => {});
  } catch {
    // the record could not be read or written; the agent works without it
  }
}

/** @typedef {ReturnType<typeof createAgentService>} AgentService */

/** The author-facing state of the agent for one book: the runner's availability, then whether the integrations module (the MCP route's gate) is on. */
async function availabilityFor(agent, repository, state, bookId) {
  const a = await agentAvailability({ env: agent.env, shared: agent.shared });
  if (!a.ok) return a;
  if (state?.moduleOn && !(await state.moduleOn(repository, 'integrations', { bookId }))) {
    return { ok: /** @type {const} */ (false), code: 'INTEGRATIONS_OFF', reason: 'The agent reaches your book through StoryForge\'s own connection, and the "integrations" module is turned off for this book. Turn it on in the book\'s settings (Modules), then try again.' };
  }
  return a;
}

/** The pipeline state of a book: whether the Story Engine is set up and the stage it is at. Never throws. @param {any} repository @param {string} bookId @returns {Promise<{ set_up: boolean, stage: string | null }>} */
async function engineStageOf(repository, bookId) {
  try {
    const doc = await repository.getWorkspaceDoc(bookId, ENGINE_STATE_PATH);
    if (!doc) return { set_up: false, stage: null };
    const { state } = parseEngineState(doc.body);
    return { set_up: true, stage: state ? state.stage : null };
  } catch {
    return { set_up: false, stage: null };
  }
}

const runningRunOf = (agent, bookId) => {
  const id = agent.byBook.get(bookId);
  return id !== undefined ? agent.runs.get(id) ?? null : null;
};

// ------------------------------------------------------------------ reads

/**
 * GET /api/books/:b/agent, .../agent/sessions/:id, .../agent/runs?limit=N, .../agent/preview, .../agent/runs/:run/events?from=N
 * @param {any} repository @param {any} state @param {string} bookId @param {string | undefined} d @param {string | undefined} e @param {string | undefined} f @param {URLSearchParams} params
 */
export async function handleAgentRead(repository, state, bookId, d, e, f, params) {
  /** @type {AgentService | undefined} */
  const agent = state?.agent;
  if (!agent) return unavailable('AGENT_UNAVAILABLE', 'The agent is not set up in this server.');
  if (agent.shared) return unavailable('HOSTED', (await agentAvailability({ env: agent.env, shared: true })).reason ?? '');
  if (!(await repository.getBook(bookId))) return NOT_FOUND;
  await agent.ready;

  if (d === undefined) {
    const a = await availabilityFor(agent, repository, state, bookId);
    const run = runningRunOf(agent, bookId);
    const sessions = await agent.store.list(bookId);
    return {
      status: 200,
      body: {
        available: a.ok,
        code: a.ok ? null : a.code,
        reason: a.ok ? null : a.reason,
        models: [...AGENT_MODELS],
        default_model: DEFAULT_MODEL,
        running: run ? { run_id: run.id, session_id: run.sessionId } : null,
        sessions: sessions.map((s) => ({ id: s.id, title: s.title, updated_at: s.updated_at })),
      },
    };
  }
  if (d === 'sessions' && e !== undefined && f === undefined) {
    const s = await agent.store.get(bookId, e);
    if (!s) return NOT_FOUND;
    const run = runningRunOf(agent, bookId);
    return { status: 200, body: { id: s.id, title: s.title, created_at: s.created_at, updated_at: s.updated_at, running_run: run && run.sessionId === s.id ? run.id : null, messages: s.messages } };
  }
  if (d === 'runs' && e === undefined) {
    const raw = params.get('limit');
    const limit = raw === null ? 20 : /^\d{1,4}$/.test(raw) ? Number(raw) : 0;
    if (limit < 1 || limit > 100) return badField('limit', 'limit must be a whole number from 1 to 100');
    if (!agent.runLog) return unavailable('AGENT_UNAVAILABLE', 'The agent is not set up in this server.');
    const listed = (await agent.runLog()).list(bookId, { limit });
    if (!listed.ok) return unavailable(listed.code, listed.message);
    return { status: 200, body: { runs: listed.rows } };
  }
  if (d === 'preview' && e === undefined) {
    const a = await availabilityFor(agent, repository, state, bookId);
    const level = await aiLevelOf(repository, state, { bookId });
    const engine = await engineStageOf(repository, bookId);
    const at = engine.stage === null ? -1 : ENGINE_STAGES.indexOf(engine.stage);
    const next = at >= 0 && at + 1 < ENGINE_STAGES.length ? ENGINE_STAGES[at + 1] : null;
    const run = runningRunOf(agent, bookId);
    return {
      status: 200,
      body: {
        available: a.ok,
        code: a.ok ? null : a.code,
        reason: a.ok ? null : a.reason,
        models: [...AGENT_MODELS],
        default_model: DEFAULT_MODEL,
        ai_level: level,
        permissions: PERMISSIONS.filter((p) => aiLevelReaches(level, /** @type {Record<string, string>} */ (PERMISSION_LEVELS)[p])),
        tools: [...AGENT_TOOLS],
        engine_dir: a.ok ? a.engine : engineDir(agent.env),
        set_up: engine.set_up,
        stage: engine.stage === null ? null : {
          current: engine.stage,
          label: /** @type {Record<string, string>} */ (ENGINE_STAGE_LABELS)[engine.stage] ?? null,
          next,
          next_label: next === null ? null : /** @type {Record<string, string>} */ (ENGINE_STAGE_LABELS)[next] ?? null,
        },
        limits: { default_minutes: LIMITS.default_minutes, max_minutes: LIMITS.max_minutes, default_budget_usd: LIMITS.default_budget_usd, max_budget_usd: LIMITS.max_budget_usd },
        running: run ? { run_id: run.id } : null,
      },
    };
  }
  if (d === 'runs' && e !== undefined && f === 'events') {
    const run = agent.runs.get(e);
    if (!run || run.bookId !== bookId) return NOT_FOUND;
    const from = Math.max(0, Number.parseInt(params.get('from') ?? '0', 10) || 0);
    return { status: 200, body: { events: run.events.slice(from), next: run.events.length, done: run.done } };
  }
  return NOT_FOUND;
}

// ------------------------------------------------------------------ writes

/**
 * POST /api/books/:b/agent/sessions, .../sessions/:id/messages, .../runs/:run/cancel
 * @param {any} repository @param {{ route: string, bookId?: string, sessionId?: string, runId?: string }} match @param {Record<string, any>} body @param {any} state
 */
export async function handleAgentWrite(repository, match, body, state) {
  /** @type {AgentService | undefined} */
  const agent = state?.agent;
  if (!agent) return unavailable('AGENT_UNAVAILABLE', 'The agent is not set up in this server.');
  if (agent.shared) return unavailable('HOSTED', (await agentAvailability({ env: agent.env, shared: true })).reason ?? '');
  const bookId = /** @type {string} */ (match.bookId);
  const book = await repository.getBook(bookId);
  if (!book) return NOT_FOUND;

  if (match.route === 'agent-session-create') {
    if (body.title !== undefined && typeof body.title !== 'string') return badRequest('title must be text');
    const s = await agent.store.create(bookId, body.title);
    return { status: 201, body: { id: s.id, title: s.title } };
  }
  if (match.route === 'agent-cancel') {
    const run = agent.runs.get(/** @type {string} */ (match.runId));
    if (!run || run.bookId !== bookId) return NOT_FOUND;
    if (!run.done) run.abort.abort();
    return { status: 200, body: { ok: true } };
  }
  if (match.route === 'agent-undo') return undoRun(agent, repository, bookId, /** @type {string} */ (match.runId));
  if (match.route === 'agent-message') return sendMessage(agent, repository, state, book, bookId, /** @type {string} */ (match.sessionId), body);
  return NOT_FOUND;
}

/** @param {AgentService} agent @param {any} repository @param {any} state @param {any} book @param {string} bookId @param {string} sessionId @param {Record<string, any>} body */
async function sendMessage(agent, repository, state, book, bookId, sessionId, body) {
  const a = await availabilityFor(agent, repository, state, bookId);
  if (!a.ok) return unavailable(a.code, a.reason);
  const text = body.text;
  if (typeof text !== 'string' || text.trim() === '' || text.length > MAX_TEXT) return badRequest(`text is required (1 to ${MAX_TEXT} characters)`);
  const model = body.model ?? DEFAULT_MODEL;
  if (typeof model !== 'string' || !AGENT_MODELS.includes(model)) return badRequest(`model must be one of: ${AGENT_MODELS.join(', ')}`);
  await agent.ready; // the restart sweep must be done before a new run is recorded
  const limits = parseLimits(body.limits);
  if (!limits.ok) return limits.refusal;
  const session = await agent.store.get(bookId, sessionId);
  if (!session) return NOT_FOUND;
  if ((await aiLevelOf(repository, state, { bookId })) === 'off') return refuse(409, 'AI_OFF', 'AI is turned off for this book (its AI level is "off"). Raise the AI level in the book\'s settings to use the agent.');

  // one run per book and at most MAX_RUNS at once; the slot is taken here, with no await between the check and the claim
  if (agent.byBook.has(bookId)) return refuse(409, 'BUSY', 'The agent is already working on this book. Wait for it to finish or stop it.');
  if ([...agent.runs.values()].filter((r) => !r.done).length >= MAX_RUNS) return refuse(409, 'BUSY', 'The agent is busy with other books. Try again in a moment.');
  const run = { id: randomUUID(), bookId, sessionId, events: /** @type {Record<string, any>[]} */ ([]), done: false, abort: new AbortController() };
  agent.runs.set(run.id, run);
  agent.byBook.set(bookId, run.id);
  const release = () => {
    run.done = true;
    if (agent.byBook.get(bookId) === run.id) agent.byBook.delete(bookId);
    const timer = setTimeout(() => agent.runs.delete(run.id), agent.keepMs);
    timer.unref?.();
  };

  /** @type {{ revoke: () => void, token: string } | null} */
  let grant = null;
  try {
    const stored = await agent.store.addUserMessage(bookId, sessionId, text, model);
    if (!stored) {
      release();
      return NOT_FOUND;
    }
    const slug = String(book.slug ?? bookId);
    grant = agent.integrations
      ? agent.integrations.issueEphemeral({ plugin: 'story-engine', permissions: PERMISSIONS, book: slug, ttlMs: GRANT_MS, aiMadeRun: run.id }) // ADR 0017: this grant's writes are the run's (marked, protected, undoable)
      : null;
    if (!grant) throw new Error('no plugin service');
    const startedAt = new Date();
    const digest = await digestFor(agent, repository, bookId); // before this run's own row exists, so the cut-off is the last run that ended
    const recorded = await recordStart(agent, repository, run, { bookId, sessionId, model, startedAt, limits: limits.limits, grantId: /** @type {any} */ (grant).id });
    void runTurn(agent, run, { cli: a.cli, engine: a.engine, prompt: digest === '' ? text : `${digest}\n\n${text}`, model, resume: stored.claude_session_id, book: { slug, title: String(book.title ?? slug) }, grant, release, limits: limits.limits, recorded, startedMs: startedAt.getTime() });
  } catch (err) {
    grant?.revoke();
    release();
    throw err;
  }
  return { status: 202, body: { run_id: run.id } };
}

/**
 * ADR 0017: the `Author changes since the last run` block for a new run: what the author changed in the book since the latest `ended_at` among its earlier runs, from the op journal. '' when
 * there is no earlier run, nothing changed, or it cannot be read (a digest never stops a run). The watcher's outside-the-app changes are not included: the server keeps no list of them.
 * @param {AgentService} agent @param {any} repository @param {string} bookId @returns {Promise<string>}
 */
async function digestFor(agent, repository, bookId) {
  try {
    if (!agent.runLog) return '';
    const listed = (await agent.runLog()).list(bookId, { limit: 100 });
    if (!listed.ok) return '';
    const ended = listed.rows.map((/** @type {any} */ r) => r.ended_at).filter((/** @type {unknown} */ x) => typeof x === 'string').sort();
    const cutoff = ended.at(-1);
    if (!cutoff) return '';
    const root = await repository.bookRoot(bookId);
    if (!root) return '';
    return formatDigest(await changesSince({ root, since: cutoff }), { max: 60 });
  } catch {
    return '';
  }
}

/**
 * POST /api/books/:b/agent/runs/:run/undo (ADR 0017): undo the writes of one run, newest first, through its grant id kept in the run's row. Stops, and says where, at the first op that cannot be undone.
 * @param {AgentService} agent @param {any} repository @param {string} bookId @param {string} runId
 */
async function undoRun(agent, repository, bookId, runId) {
  if (!agent.runLog) return unavailable('AGENT_UNAVAILABLE', 'The agent is not set up in this server.');
  const listed = (await agent.runLog()).list(bookId, { limit: AGENT_RUNS_LIMIT });
  if (!listed.ok) return unavailable(listed.code, listed.message);
  const row = listed.rows.find((/** @type {any} */ r) => r.id === runId);
  if (!row) return NOT_FOUND;
  if (row.status === 'running' || agent.runs.get(runId)?.done === false) return refuse(409, 'RUN_ACTIVE', 'This run is still going. Stop it first, then undo it.');
  if (typeof row.grant_id !== 'string') return refuse(409, 'NO_WRITES_RECORDED', 'This run was made before runs could be undone, so its writes cannot be found.');
  const r = await repository.undoActorOps(bookId, row.grant_id);
  if (!r.ok) return r.code === 'NOT_FOUND' ? NOT_FOUND : badRequest(r.message ?? 'the run could not be undone', r.code);
  return { status: 200, body: { ok: true, code: r.code, undone: r.undone, opIds: r.opIds, skipped: r.skipped, stopped_at: r.stopped_at } };
}

/**
 * The optional `limits` of a message: { minutes: whole 1..60, budget_usd: 0.5..100 | null }, each defaulting to LIMITS' defaults.
 * @param {unknown} v
 * @returns {{ ok: true, limits: { minutes: number, budget_usd: number | null } } | { ok: false, refusal: ReturnType<typeof badField> }}
 */
function parseLimits(v) {
  const limits = { minutes: LIMITS.default_minutes, budget_usd: /** @type {number | null} */ (LIMITS.default_budget_usd) };
  if (v === undefined) return { ok: true, limits };
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return { ok: false, refusal: badField('limits', 'limits must be an object: { minutes, budget_usd }') };
  const o = /** @type {Record<string, unknown>} */ (v);
  for (const k of Object.keys(o)) if (k !== 'minutes' && k !== 'budget_usd') return { ok: false, refusal: badField(`limits.${k}`, 'limits may only hold minutes and budget_usd') };
  if (o.minutes !== undefined) {
    if (typeof o.minutes !== 'number' || !Number.isInteger(o.minutes) || o.minutes < 1 || o.minutes > LIMITS.max_minutes) {
      return { ok: false, refusal: badField('limits.minutes', `limits.minutes must be a whole number from 1 to ${LIMITS.max_minutes}`) };
    }
    limits.minutes = o.minutes;
  }
  if (o.budget_usd !== undefined) {
    if (o.budget_usd !== null && (typeof o.budget_usd !== 'number' || !Number.isFinite(o.budget_usd) || o.budget_usd < LIMITS.min_budget_usd || o.budget_usd > LIMITS.max_budget_usd)) {
      return { ok: false, refusal: badField('limits.budget_usd', `limits.budget_usd must be a number from ${LIMITS.min_budget_usd} to ${LIMITS.max_budget_usd}, or null for no spending limit`) };
    }
    limits.budget_usd = o.budget_usd;
  }
  return { ok: true, limits };
}

/**
 * Write the `running` row of a run. Best effort: a record that cannot be written never stops the run (false says there is no row to finish).
 * @param {AgentService} agent @param {any} repository @param {{ id: string }} run
 * @param {{ bookId: string, sessionId: string, model: string, startedAt: Date, limits: { minutes: number, budget_usd: number | null }, grantId?: string }} p
 */
async function recordStart(agent, repository, run, { bookId, sessionId, model, startedAt, limits, grantId }) {
  if (!agent.runLog) return false;
  try {
    const { stage } = await engineStageOf(repository, bookId);
    const r = await (await agent.runLog()).start({
      id: run.id, book: bookId, session_id: sessionId, model, started_at: startedAt.toISOString(), ended_at: null, status: 'running', stage: stage !== null && /^[A-Za-z0-9]{1,10}$/.test(stage) ? stage : null,
      turns: null, duration_ms: null, cost_usd: null, input_tokens: null, output_tokens: null, limits, error: null, ...(grantId ? { grant_id: grantId } : {}),
    });
    return r.ok;
  } catch {
    return false;
  }
}

/** @param {AgentService} agent @param {string} bookId @param {string} id @param {Record<string, any>} patch */
async function recordFinish(agent, bookId, id, patch) {
  try {
    const log = await /** @type {NonNullable<AgentService['runLog']>} */ (agent.runLog)();
    const r = await log.finish(bookId, id, patch);
    if (!r.ok && patch.error !== null) await log.finish(bookId, id, { ...patch, error: null }); // an odd error text must not leave the row `running`
  } catch {
    // the record could not be written; the chat still has the reply
  }
}

/**
 * The background half of a turn: run the CLI, build the agent's message from its events, save it. Never throws; always revokes the grant and ends the run.
 * @param {AgentService} agent @param {any} run
 * @param {{ cli: string, engine: string, prompt: string, model: string, resume: string | null, book: { slug: string, title: string }, grant: { token: string, revoke: () => void }, release: () => void,
 *   limits: { minutes: number, budget_usd: number | null }, recorded: boolean, startedMs: number }} t
 */
async function runTurn(agent, run, { cli, engine, prompt, model, resume, book, grant, release, limits, recorded, startedMs }) {
  /** @type {{ text: string, thinking: string, tools: { id: string, name: string, summary: string, ok: boolean | null, parent: string | null }[] }} */
  const built = { text: '', thinking: '', tools: [] };
  /** @param {Record<string, any>} e */
  const onEvent = (e) => {
    run.events.push(e);
    if (e.kind === 'text' && e.parent === null) built.text += e.delta;
    else if (e.kind === 'thinking' && e.parent === null) built.thinking += e.delta;
    else if (e.kind === 'tool') built.tools.push({ id: e.id, name: e.name, summary: e.summary, ok: null, parent: e.parent ?? null });
    else if (e.kind === 'tool_result') {
      const t = built.tools.find((x) => x.id === e.id);
      if (t) t.ok = e.ok === true;
    }
  };
  /** @type {{ ok: boolean, sessionId: string | null, cost: number | null, error: string | null, usage?: any, outcome?: string, turns?: number | null, durationMs?: number | null }} */
  let result;
  try {
    const mcpUrl = `http://127.0.0.1:${agent.port()}/mcp`;
    result = await agent.startRun({ cli, engine, prompt, model, resume, book, mcpUrl, token: grant.token, onEvent, signal: run.abort.signal, timeoutMs: limits.minutes * 60_000, budgetUsd: limits.budget_usd, env: agent.env });
  } catch {
    result = { ok: false, sessionId: null, cost: null, error: 'the agent could not be started', outcome: 'failed' };
    run.events.push({ kind: 'done', ok: false, cost: null, usage: null, error: result.error, outcome: 'failed', turns: null, duration_ms: null });
  } finally {
    grant.revoke();
  }
  const outcome = result.outcome ?? (result.ok ? 'completed' : 'failed');
  if (recorded) {
    const endedAt = new Date();
    const count = (/** @type {unknown} */ n) => (Number.isInteger(n) && /** @type {number} */ (n) >= 0 ? /** @type {number} */ (n) : null);
    await recordFinish(agent, run.bookId, run.id, {
      ended_at: endedAt.toISOString(), status: outcome, turns: count(result.turns), duration_ms: count(result.durationMs) ?? Math.max(0, endedAt.getTime() - startedMs),
      cost_usd: typeof result.cost === 'number' && Number.isFinite(result.cost) && result.cost >= 0 ? result.cost : null,
      input_tokens: count(result.usage?.input_tokens), output_tokens: count(result.usage?.output_tokens),
      error: result.error ? result.error.replace(CONTROL_RE, ' ').replace(/\s+/g, ' ').trim().slice(0, RUN_ERROR_MAX) || null : null,
    });
  }
  try {
    /** @type {AgentMessage} */
    const message = {
      id: randomUUID(), role: 'agent', text: built.text, at: new Date().toISOString(), model,
      ...(built.thinking !== '' ? { thinking: built.thinking } : {}),
      ...(built.tools.length > 0 ? { tools: built.tools } : {}),
      cost: result.cost, error: result.error, outcome,
    };
    await agent.store.addAgentMessage(run.bookId, run.sessionId, message, result.sessionId);
  } catch {
    // the reply could not be saved; the run's events still carry it until they are dropped
  }
  release();
}
