// The in-app agent (AI Workspace chat): one run of the local Claude CLI as the Story Engine orchestrator, working in the engine/ folder and on the book only
// through this server's own MCP endpoint. Decided 2026-11-28 (docs/decisions/0015-in-app-agent.md):
//   - local only: never in shared (hosted) mode, and only when the operator set STORYFORGE_CLAUDE_CLI to an absolute path;
//   - the book is reached only through a short-lived grant for that one book (issued per run, revoked when the run ends), so every change goes through
//     /api/v1 policy, the book's AI level, the op journal and Undo, exactly as for any AI connection;
//   - files: read anywhere under engine/, write only under engine/.work/ and engine/voice/; the only shell command is the engine's style checker; no web.
// Pure helpers are exported for tests. The process itself is started by @storyforge/ai runClaudeAgent; the temp MCP config goes through @storyforge/store.
import { extname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cliPath, runClaudeAgent } from '@storyforge/ai';
import { pathExists, withPrivateTempFile } from '@storyforge/store';

/** The engine folder: STORYFORGE_ENGINE_DIR when it is an absolute path, else engine/ at the repository root. */
export function engineDir(env = process.env) {
  const own = env.STORYFORGE_ENGINE_DIR;
  if (typeof own === 'string' && own !== '' && isAbsolute(own)) return own;
  return fileURLToPath(new URL('../../../engine', import.meta.url));
}

/**
 * Can the agent run here? `reason` says why not, in words for the author.
 * @param {{ env?: NodeJS.ProcessEnv, shared: boolean }} p
 * @returns {Promise<{ ok: true, cli: string, engine: string } | { ok: false, code: string, reason: string }>}
 */
export async function agentAvailability({ env = process.env, shared }) {
  if (shared) return { ok: false, code: 'HOSTED', reason: 'The live agent runs only when StoryForge runs on your own computer. It is off on a shared server.' };
  const cli = cliPath(env);
  if (cli === null) return { ok: false, code: 'CLI_NOT_CONFIGURED', reason: 'Set STORYFORGE_CLAUDE_CLI to the full path of your claude program (for example claude.exe) and restart StoryForge.' };
  const ext = extname(cli).toLowerCase();
  if (ext === '.cmd' || ext === '.bat' || ext === '.ps1') return { ok: false, code: 'CLI_WRAPPER', reason: 'STORYFORGE_CLAUDE_CLI points at a script wrapper. Point it at claude.exe (or the CLI\'s cli.js) instead.' };
  const engine = engineDir(env);
  if (!(await pathExists(join(engine, 'CLAUDE.md')))) return { ok: false, code: 'NO_ENGINE', reason: `The Story Engine folder was not found (${engine}). Set STORYFORGE_ENGINE_DIR to it.` };
  return { ok: true, cli, engine };
}

/** The CLI models the author may pick. */
export const AGENT_MODELS = Object.freeze(['opus', 'sonnet', 'haiku']);

/** Tools the agent has at all (everything else in Claude Code is absent). */
const TOOLS = 'Read,Write,Edit,Glob,Grep,Task,Bash,Skill,TodoWrite';
/** The tool names the agent has (for the preview). */
export const AGENT_TOOLS = Object.freeze(TOOLS.split(','));
/** What runs without asking; with --permission-mode dontAsk anything else is refused. Paths are relative to engine/. */
const ALLOWED = [
  'mcp__storyforge',
  'Read(./**)', 'Glob', 'Grep', 'Task', 'Skill', 'TodoWrite',
  'Write(./.work/**)', 'Edit(./.work/**)', 'Write(./voice/**)', 'Edit(./voice/**)',
  'Bash(python scripts/style/style_checker.py:*)', 'Bash(python3 scripts/style/style_checker.py:*)', 'Bash(py scripts/style/style_checker.py:*)',
];

/** @param {{ slug: string, title: string }} book */
export function systemNote(book) {
  return [
    `You are the Story Engine orchestrator running inside StoryForge's AI Workspace chat, for the book "${book.title}" (book id ${book.slug}).`,
    'Follow CLAUDE.md in this folder. The StoryForge MCP server is named "storyforge"; use it for every read and write of the book.',
    'You cannot ask questions with a tool: when you need the author, ask in your reply and stop; their answer arrives as the next message.',
    'The author may also confirm or revert stage gates with buttons in the app, so read workspace/pipeline-state again at the start of every turn.',
    'Keep replies short. Say what you changed, what is waiting for the author, and what you will do next.',
  ].join(' ');
}

/**
 * The CLI arguments of one run.
 * @param {{ model: string, mcpConfig: string, resume?: string | null, book: { slug: string, title: string }, budgetUsd?: number | null }} p `budgetUsd` becomes --max-budget-usd
 */
export function agentArgs({ model, mcpConfig, resume = null, book, budgetUsd = null }) {
  if (!AGENT_MODELS.includes(model)) throw new Error(`unknown model ${model}`);
  if (resume !== null && !/^[0-9a-f-]{36}$/i.test(resume)) throw new Error('bad session id');
  if (budgetUsd !== null && !(typeof budgetUsd === 'number' && Number.isFinite(budgetUsd) && budgetUsd > 0)) throw new Error('bad budget');
  return [
    '-p',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--model', model,
    '--tools', TOOLS,
    '--allowedTools', ...ALLOWED,
    '--permission-mode', 'dontAsk',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--mcp-config', mcpConfig,
    '--disable-slash-commands',
    ...(budgetUsd !== null ? ['--max-budget-usd', String(budgetUsd)] : []),
    '--append-system-prompt', systemNote(book),
    ...(resume ? ['--resume', resume] : []),
  ];
}

/** The child's environment: what the CLI needs to find its login and run (incl. Windows), nothing else of the server's. @param {NodeJS.ProcessEnv} env */
export function agentEnv(env = process.env) {
  /** @type {Record<string, string>} */
  const out = { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1' };
  const keep = ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TZ', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR',
    'USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'SYSTEMROOT', 'PATHEXT', 'TEMP', 'TMP', 'ComSpec', 'HOMEDRIVE', 'HOMEPATH'];
  for (const k of keep) if (typeof env[k] === 'string' && env[k] !== '') out[k] = /** @type {string} */ (env[k]);
  return out;
}

/** Shorten a tool input for display: a path, a pattern or a tool's own short fields; never more than 200 characters. @param {string} name @param {any} input */
export function toolSummary(name, input) {
  if (!input || typeof input !== 'object') return '';
  const pick = input.file_path ?? input.path ?? input.pattern ?? input.command ?? input.description ?? input.skill ?? input.book ?? input.chapter ?? null;
  const text = pick !== null ? String(pick) : name.startsWith('mcp__') ? Object.entries(input).filter(([k]) => k !== 'body' && k !== 'text').map(([k, v]) => `${k}=${typeof v === 'string' ? v : JSON.stringify(v)}`).join(' ') : '';
  return text.length > 200 ? `${text.slice(0, 197)}...` : text;
}

/**
 * Turn the CLI's stream-json lines into the events the chat shows.
 * Events: { kind: 'session', id } | { kind: 'text', delta, parent } | { kind: 'thinking', delta, parent } | { kind: 'tool', id, name, summary, parent }
 *   | { kind: 'tool_result', id, ok, summary } | { kind: 'done', ok, cost, usage, error, outcome, turns, duration_ms }
 * @param {(e: Record<string, any>) => void} emit
 */
export function createEventReader(emit) {
  const state = { sessionId: /** @type {string | null} */ (null), result: /** @type {any} */ (null) };
  /** @param {string} line */
  const onLine = (line) => {
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      return;
    }
    const parent = typeof j.parent_tool_use_id === 'string' ? j.parent_tool_use_id : null;
    if (j.type === 'system' && j.subtype === 'init' && typeof j.session_id === 'string') {
      state.sessionId = j.session_id;
      emit({ kind: 'session', id: j.session_id });
    } else if (j.type === 'stream_event' && j.event?.type === 'content_block_delta') {
      const d = j.event.delta;
      if (d?.type === 'text_delta' && typeof d.text === 'string') emit({ kind: 'text', delta: d.text, parent });
      else if (d?.type === 'thinking_delta' && typeof d.thinking === 'string') emit({ kind: 'thinking', delta: d.thinking, parent });
    } else if (j.type === 'assistant' && Array.isArray(j.message?.content)) {
      for (const c of j.message.content) {
        if (c?.type === 'tool_use' && typeof c.id === 'string' && typeof c.name === 'string') emit({ kind: 'tool', id: c.id, name: c.name, summary: toolSummary(c.name, c.input), parent });
      }
    } else if (j.type === 'user' && Array.isArray(j.message?.content)) {
      for (const c of j.message.content) {
        if (c?.type !== 'tool_result' || typeof c.tool_use_id !== 'string') continue;
        const raw = typeof c.content === 'string' ? c.content : Array.isArray(c.content) ? c.content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('') : '';
        emit({ kind: 'tool_result', id: c.tool_use_id, ok: c.is_error !== true, summary: raw.slice(0, 200) });
      }
    } else if (j.type === 'result') {
      state.result = j;
      if (typeof j.session_id === 'string') state.sessionId = j.session_id;
    }
  };
  return { state, onLine };
}

const MAX_RUN_MS = 60 * 60 * 1000;

/** How a run ended: completed, stopped (the author's Stop), timed_out (the time limit), over_budget (the spend limit) or failed (anything else). */
export const AGENT_OUTCOMES = Object.freeze(['completed', 'stopped', 'timed_out', 'over_budget', 'failed']);

/**
 * Classify the end of a run. `cliOutcome` is what runClaudeAgent resolved with (null for a clean exit, 'stopped' for an abort, the timeout text for the time
 * limit, else a failure text); `result` is the CLI's final stream-json result, if it printed one (its subtype is e.g. error_max_budget_usd).
 * @param {{ cliOutcome: string | null, aborted: boolean, result: any, error: string | null }} p
 * @returns {'completed' | 'stopped' | 'timed_out' | 'over_budget' | 'failed'}
 */
export function classifyOutcome({ cliOutcome, aborted, result, error }) {
  if (cliOutcome === 'stopped' || (aborted && cliOutcome !== null)) return 'stopped';
  if (cliOutcome !== null && /took too long/i.test(cliOutcome)) return 'timed_out';
  const subtype = typeof result?.subtype === 'string' ? result.subtype : '';
  if (/budget/i.test(subtype) || (result?.is_error === true && /budget/i.test(String(result?.result ?? '')))) return 'over_budget';
  return error === null ? 'completed' : 'failed';
}

/**
 * One turn of the agent. Resolves when the CLI exits; never throws for a CLI failure (the 'done' event and the result say what happened).
 * The caller issues the grant and must revoke it after this resolves.
 * @param {{ cli: string, engine: string, prompt: string, model: string, resume?: string | null, book: { slug: string, title: string },
 *   mcpUrl: string, token: string, onEvent: (e: Record<string, any>) => void, signal?: AbortSignal, timeoutMs?: number, budgetUsd?: number | null, env?: NodeJS.ProcessEnv,
 *   spawnFn?: Parameters<typeof runClaudeAgent>[0]['spawnFn'] }} p
 * @returns {Promise<{ ok: boolean, sessionId: string | null, cost: number | null, usage: any, error: string | null, outcome: 'completed' | 'stopped' | 'timed_out' | 'over_budget' | 'failed', turns: number | null, durationMs: number | null }>}
 */
export async function startAgentRun({ cli, engine, prompt, model, resume = null, book, mcpUrl, token, onEvent, signal, timeoutMs = MAX_RUN_MS, budgetUsd = null, env = process.env, spawnFn }) {
  const childEnv = agentEnv(env);
  const secrets = [token, childEnv.CLAUDE_CODE_OAUTH_TOKEN ?? '', childEnv.ANTHROPIC_API_KEY ?? ''].filter((s) => s.length >= 8);
  const redact = (/** @type {string} */ s) => secrets.reduce((acc, x) => acc.split(x).join('[redacted]'), s);
  const reader = createEventReader(onEvent);
  // the MCP config holds the run's token: it exists only in a private temp folder for the length of the run
  const config = JSON.stringify({ mcpServers: { storyforge: { type: 'http', url: mcpUrl, headers: { Authorization: `Bearer ${token}` } } } });
  const outcome = await withPrivateTempFile('mcp.json', config, (mcpConfig) => runClaudeAgent({
    cli, args: agentArgs({ model, mcpConfig, resume, book, budgetUsd }), cwd: engine, env: childEnv, prompt, onLine: reader.onLine, signal, timeoutMs, ...(spawnFn ? { spawnFn } : {}),
  }));
  const r = reader.state.result;
  const reported = r?.is_error ? String(r.result ?? r.subtype ?? 'an error') : null;
  const error = outcome !== null ? redact(reported ? reported.slice(0, 300) : outcome) : reported ? redact(reported.slice(0, 300)) : null;
  const done = {
    ok: error === null, sessionId: reader.state.sessionId, cost: typeof r?.total_cost_usd === 'number' ? r.total_cost_usd : null, usage: r?.usage ?? null, error,
    outcome: classifyOutcome({ cliOutcome: outcome, aborted: signal?.aborted === true, result: r, error }),
    turns: Number.isInteger(r?.num_turns) && r.num_turns >= 0 ? r.num_turns : null,
    durationMs: Number.isInteger(r?.duration_ms) && r.duration_ms >= 0 ? r.duration_ms : null,
  };
  onEvent({ kind: 'done', ok: done.ok, cost: done.cost, usage: done.usage, error: done.error, outcome: done.outcome, turns: done.turns, duration_ms: done.durationMs });
  return done;
}
