// The in-app agent's routes (AI Workspace chat): the session store, the run manager and the handlers around agent-runner.mjs. Decided 2026-11-28
// (docs/decisions/0006-in-app-agent.md): local only (every route answers 503 HOSTED in shared mode and nothing is ever spawned there); the agent reaches the book
// only through this server's own POST /mcp with a short-lived grant for that one book, issued for one run and revoked when it ends, whatever the outcome.
// Sessions are JSON per book in the user config folder (never in a library). The CLI's own session id (`claude_session_id`) stays inside the store.
import { randomUUID } from 'node:crypto';
import { readUserConfig, writeUserConfig } from '@storyforge/store';
import { AGENT_MODELS, agentAvailability, startAgentRun } from './agent-runner.mjs';
import { aiLevelOf } from './preferences.mjs';

const MAX_TEXT = 20_000;
const MAX_TITLE = 60;
const MAX_RUNS = 2;
/** How long a finished run's events stay readable. */
const KEEP_MS = 10 * 60 * 1000;
/** The grant outlives the longest run (an hour) by a few minutes; it is revoked when the run ends anyway. */
const GRANT_MS = 65 * 60 * 1000;
const PERMISSIONS = ['read', 'propose', 'workspace', 'plan', 'draft'];
const DEFAULT_MODEL = 'opus';

const NOT_FOUND = { status: 404, body: { error: 'not_found' } };
/** @param {string} message @param {string} [code] */
const badRequest = (message, code = 'BAD_ARGS') => ({ status: 400, body: { error: 'bad_request', code, message } });
/** @param {number} status @param {string} code @param {string} message */
const refuse = (status, code, message) => ({ status, body: { error: code, code, message } });
/** @param {string} code @param {string} reason */
const unavailable = (code, reason) => ({ status: 503, body: { error: 'unavailable', code, reason, message: reason } });

// ------------------------------------------------------------------ session store

/** @typedef {{ id: string, role: 'user' | 'agent', text: string, at: string, model?: string, thinking?: string, tools?: { id: string, name: string, summary: string, ok: boolean | null, parent: string | null }[], cost?: number | null, error?: string | null }} AgentMessage */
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
  };
}

// ------------------------------------------------------------------ run manager

/**
 * The agent state of one server process.
 * @param {{ shared: boolean, integrations: ReturnType<typeof import('./plugin-service.mjs').createPluginService> | null, port: () => number, env?: NodeJS.ProcessEnv, startRun?: typeof startAgentRun, keepMs?: number }} p
 *   `port` is the port this server listens on (for the MCP address the CLI is given); `startRun` and `keepMs` are test seams.
 */
export function createAgentService({ shared, integrations, port, env = process.env, startRun = startAgentRun, keepMs = KEEP_MS }) {
  /** @type {Map<string, any>} run id -> run */
  const runs = new Map();
  /** @type {Map<string, string>} book id -> its running run id */
  const byBook = new Map();
  return { shared, integrations, port, env, startRun, keepMs, runs, byBook, store: createSessionStore() };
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

const runningRunOf = (agent, bookId) => {
  const id = agent.byBook.get(bookId);
  return id !== undefined ? agent.runs.get(id) ?? null : null;
};

// ------------------------------------------------------------------ reads

/**
 * GET /api/books/:b/agent, .../agent/sessions/:id, .../agent/runs/:run/events?from=N
 * @param {any} repository @param {any} state @param {string} bookId @param {string | undefined} d @param {string | undefined} e @param {string | undefined} f @param {URLSearchParams} params
 */
export async function handleAgentRead(repository, state, bookId, d, e, f, params) {
  /** @type {AgentService | undefined} */
  const agent = state?.agent;
  if (!agent) return unavailable('AGENT_UNAVAILABLE', 'The agent is not set up in this server.');
  if (agent.shared) return unavailable('HOSTED', (await agentAvailability({ env: agent.env, shared: true })).reason ?? '');
  if (!(await repository.getBook(bookId))) return NOT_FOUND;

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
      ? agent.integrations.issueEphemeral({ plugin: 'story-engine', permissions: PERMISSIONS, book: slug, ttlMs: GRANT_MS })
      : null;
    if (!grant) throw new Error('no plugin service');
    void runTurn(agent, run, { cli: a.cli, engine: a.engine, text, model, resume: stored.claude_session_id, book: { slug, title: String(book.title ?? slug) }, grant, release });
  } catch (err) {
    grant?.revoke();
    release();
    throw err;
  }
  return { status: 202, body: { run_id: run.id } };
}

/**
 * The background half of a turn: run the CLI, build the agent's message from its events, save it. Never throws; always revokes the grant and ends the run.
 * @param {AgentService} agent @param {any} run
 * @param {{ cli: string, engine: string, text: string, model: string, resume: string | null, book: { slug: string, title: string }, grant: { token: string, revoke: () => void }, release: () => void }} t
 */
async function runTurn(agent, run, { cli, engine, text, model, resume, book, grant, release }) {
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
  /** @type {{ ok: boolean, sessionId: string | null, cost: number | null, error: string | null }} */
  let result;
  try {
    const mcpUrl = `http://127.0.0.1:${agent.port()}/mcp`;
    result = await agent.startRun({ cli, engine, prompt: text, model, resume, book, mcpUrl, token: grant.token, onEvent, signal: run.abort.signal, env: agent.env });
  } catch {
    result = { ok: false, sessionId: null, cost: null, error: 'the agent could not be started' };
    run.events.push({ kind: 'done', ok: false, cost: null, usage: null, error: result.error });
  } finally {
    grant.revoke();
  }
  try {
    /** @type {AgentMessage} */
    const message = {
      id: randomUUID(), role: 'agent', text: built.text, at: new Date().toISOString(), model,
      ...(built.thinking !== '' ? { thinking: built.thinking } : {}),
      ...(built.tools.length > 0 ? { tools: built.tools } : {}),
      cost: result.cost, error: result.error,
    };
    await agent.store.addAgentMessage(run.bookId, run.sessionId, message, result.sessionId);
  } catch {
    // the reply could not be saved; the run's events still carry it until they are dropped
  }
  release();
}
