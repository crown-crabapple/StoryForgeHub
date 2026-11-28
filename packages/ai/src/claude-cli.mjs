// The Claude CLI as an AI provider (kind 'claude-cli'): one locked-down `claude -p` run per request, on the server, answering with text only.
// The second file in packages/ai that starts a process (the key store is the first); ESLint allows it here and nowhere else in this package.
//
// Who may use it: only a server whose operator sets STORYFORGE_CLAUDE_CLI to the absolute path of the `claude` executable. The browser never names a
// program, an argument or a directory; a profile of this kind only says which model alias to ask for.
// What the run can do: nothing but answer. No tools (--tools ""), no MCP servers (--strict-mcp-config with none), no settings files (--setting-sources ""),
// no slash commands or skills, no saved session. The book text travels on stdin, never in the arguments (which other local users can see), and the child gets a
// minimal environment: never the database URL or any other server secret, only PATH, HOME, a locale and the CLI's own credentials.
// How it is signed in: the CLI's own login for the server's user, or CLAUDE_CODE_OAUTH_TOKEN (`claude setup-token`) or ANTHROPIC_API_KEY in the server's
// environment. StoryForge never stores or sees a key for this kind. With ANTHROPIC_API_KEY the run also uses --bare (no CLAUDE.md, hooks or keychain).
import { spawn } from 'node:child_process';
import { isAbsolute } from 'node:path';
import { redact } from './redact.mjs';
import { accountUsage, messagesText } from './usage.mjs';

export const CLI_KIND = 'claude-cli';
/** What a claude-cli profile records as its address: the CLI talks to Anthropic, so it is a cloud provider and this is the host the confirmations name. */
export const CLI_BASE_URL = 'https://api.anthropic.com';
/** The model aliases the CLI accepts (a full model id works too). */
export const CLI_MODELS = ['sonnet', 'opus', 'haiku'];
/** At most this many CLI runs at once (each is a whole Node process; small servers have little memory). */
export const MAX_CLI_RUNS = 2;
export const CLI_TIMEOUT_MS = 300_000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const SYSTEM_PROMPT = 'You are the AI workshop of StoryForge, a novel-writing app. Answer the author in plain Markdown. You have no tools; everything you need is in the message.';

let running = 0;

/** The configured CLI path, or null when the operator has not set one (or set something that is not an absolute path). @param {NodeJS.ProcessEnv} [env] */
export function cliPath(env = process.env) {
  const p = env.STORYFORGE_CLAUDE_CLI;
  return typeof p === 'string' && p !== '' && isAbsolute(p) ? p : null;
}
/** Is the Claude CLI offered on this server? @param {NodeJS.ProcessEnv} [env] */
export const cliAvailable = (env = process.env) => cliPath(env) !== null;

/** The child's whole environment: nothing of the server's own beyond what the CLI needs. @param {NodeJS.ProcessEnv} env */
export function cliEnv(env = process.env) {
  /** @type {Record<string, string>} */
  const out = { DISABLE_AUTOUPDATER: '1', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1' };
  for (const k of ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TZ', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR']) {
    if (typeof env[k] === 'string' && env[k] !== '') out[k] = /** @type {string} */ (env[k]);
  }
  return out;
}

/** The fixed arguments of a run. `model` is checked by profile validation (an alias or a model id: letters, digits, dots, dashes). @param {string} model @param {boolean} bare */
export function cliArgs(model, bare) {
  return [
    '-p',
    '--output-format', 'stream-json',
    '--include-partial-messages',
    '--verbose',
    '--tools', '',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--system-prompt', SYSTEM_PROMPT,
    '--model', model,
    ...(bare ? ['--bare'] : []),
  ];
}

/**
 * One prompt from the chat messages: the system messages as instructions, then the turns. A single user message is sent as it is.
 * @param {{ role: string, content: any }[]} messages
 */
export function promptOf(messages) {
  const text = (m) => (typeof m.content === 'string' ? m.content : Array.isArray(m.content) ? m.content.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('') : '');
  const system = messages.filter((m) => m.role === 'system').map(text).filter(Boolean);
  const turns = messages.filter((m) => m.role !== 'system');
  if (system.length === 0 && turns.length === 1) return text(turns[0]);
  const parts = [];
  if (system.length > 0) parts.push(`<instructions>\n${system.join('\n\n')}\n</instructions>`);
  for (const m of turns) parts.push(m.role === 'assistant' ? `<assistant>\n${text(m)}\n</assistant>` : `<user>\n${text(m)}\n</user>`);
  return parts.join('\n\n');
}

/**
 * Read the CLI's stream-json lines. Returns what a chat result needs; `onDelta` sees text as it arrives.
 * @param {(text: string) => void} [onDelta]
 */
export function createStreamReader(onDelta) {
  const s = { reply: '', model: /** @type {string | null} */ (null), usage: /** @type {any} */ (null), result: /** @type {any} */ (null), deltas: 0, costUsd: /** @type {number | null} */ (null) };
  /** @param {string} line */
  const onLine = (line) => {
    let j;
    try {
      j = JSON.parse(line);
    } catch {
      return;
    }
    if (!j || typeof j !== 'object') return;
    if (j.type === 'stream_event' && j.event?.type === 'content_block_delta' && j.event.delta?.type === 'text_delta' && typeof j.event.delta.text === 'string') {
      s.deltas++;
      s.reply += j.event.delta.text;
      onDelta?.(j.event.delta.text);
    } else if (j.type === 'assistant' && typeof j.message?.model === 'string') {
      s.model = j.message.model;
    } else if (j.type === 'result') {
      s.result = j;
      if (j.usage && typeof j.usage === 'object') s.usage = { prompt_tokens: (j.usage.input_tokens ?? 0) + (j.usage.cache_creation_input_tokens ?? 0) + (j.usage.cache_read_input_tokens ?? 0), completion_tokens: j.usage.output_tokens };
      if (typeof j.total_cost_usd === 'number') s.costUsd = j.total_cost_usd;
    }
  };
  return { state: s, onLine };
}

/**
 * One run of the Claude CLI. Same result shape as chatCompletion / streamCompletion; nothing is kept from a run that fails.
 * @param {{ model: string }} profile @param {{ messages: any[] }} body
 * @param {{ timeoutMs?: number, signal?: AbortSignal, onDelta?: (text: string) => void, env?: NodeJS.ProcessEnv, spawnFn?: typeof spawn }} [options]
 * @returns {Promise<import('./chat.mjs').ChatResult>}
 */
export async function cliCompletion(profile, body, { timeoutMs = CLI_TIMEOUT_MS, signal, onDelta, env = process.env, spawnFn = spawn } = {}) {
  const path = cliPath(env);
  if (path === null) return { ok: false, code: 'CLI_NOT_CONFIGURED', message: 'the Claude CLI is not set up on this server (STORYFORGE_CLAUDE_CLI)' };
  if (signal?.aborted) return { ok: false, code: 'ABORTED', message: 'cancelled' };
  if (running >= MAX_CLI_RUNS) return { ok: false, code: 'BUSY', message: 'the Claude CLI is already answering other requests; try again in a moment' };
  const childEnv = cliEnv(env);
  const secrets = [childEnv.CLAUDE_CODE_OAUTH_TOKEN ?? null, childEnv.ANTHROPIC_API_KEY ?? null];
  const prompt = promptOf(body.messages ?? []);
  const reader = createStreamReader(onDelta);
  running++;
  try {
    const outcome = await new Promise((resolve) => {
      let child;
      try {
        // cwd: the CLI reads CLAUDE.md files from its directory; the filesystem root holds none
        child = spawnFn(path, cliArgs(profile.model, Boolean(childEnv.ANTHROPIC_API_KEY)), { cwd: '/', env: childEnv, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
      } catch {
        resolve({ code: 'CLI_FAILED', message: 'the Claude CLI could not be started' });
        return;
      }
      let pending = '';
      let size = 0;
      let stderr = '';
      let settled = false;
      const finish = (v) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(v);
      };
      const stop = (v) => {
        child.kill('SIGTERM');
        setTimeout(() => child.kill('SIGKILL'), 3000).unref();
        finish(v);
      };
      const onAbort = () => stop({ code: 'ABORTED', message: 'cancelled' });
      const timer = setTimeout(() => stop({ code: 'TIMEOUT', message: 'the Claude CLI did not answer in time' }), timeoutMs);
      signal?.addEventListener('abort', onAbort, { once: true });
      child.on('error', () => finish({ code: 'CLI_FAILED', message: 'the Claude CLI could not be started' }));
      child.stdout.on('data', (chunk) => {
        size += chunk.length;
        if (size > MAX_OUTPUT_BYTES) return stop({ code: 'RESPONSE_TOO_LARGE', message: 'the Claude CLI answered with more than 8 MB' });
        pending += chunk.toString('utf8');
        let nl;
        while ((nl = pending.indexOf('\n')) !== -1) {
          const line = pending.slice(0, nl).trim();
          pending = pending.slice(nl + 1);
          if (line !== '') reader.onLine(line);
        }
      });
      child.stderr.on('data', (chunk) => {
        if (stderr.length < 4000) stderr += chunk.toString('utf8');
      });
      child.on('close', (code) => {
        if (pending.trim() !== '') reader.onLine(pending.trim());
        finish(code === 0 ? null : { code: 'PROVIDER_ERROR', message: `the Claude CLI stopped (exit ${code})${stderr.trim() ? `: ${stderr.trim().slice(0, 300)}` : ''}` });
      });
      child.stdin.on('error', () => {}); // a child that exits early closes stdin; the close handler reports it
      child.stdin.end(prompt);
    });
    const s = reader.state;
    if (outcome) {
      // a failed run can still carry the CLI's own reason (signed out, rate limited) in its result line
      const reason = s.result?.is_error && typeof s.result.result === 'string' ? s.result.result : null;
      return { ok: false, code: outcome.code, message: redact(reason ? `the Claude CLI reported: ${reason.slice(0, 300)}` : outcome.message, secrets) };
    }
    if (!s.result) return { ok: false, code: 'STREAM_INCOMPLETE', message: 'the Claude CLI ended before the reply was complete; nothing was kept' };
    if (s.result.is_error) return { ok: false, code: 'PROVIDER_ERROR', message: redact(`the Claude CLI reported: ${String(s.result.result ?? s.result.subtype ?? 'an error').slice(0, 300)}`, secrets) };
    let reply = s.reply;
    if (reply.trim() === '' && typeof s.result.result === 'string') {
      reply = s.result.result;
      if (reply !== '') onDelta?.(reply);
    }
    if (reply.trim() === '') return { ok: false, code: 'BAD_RESPONSE', message: 'the Claude CLI answered without any text' };
    return { ok: true, reply, model: s.model, usage: s.usage, tokens: accountUsage(s.usage, { promptText: messagesText(body.messages ?? []), completionText: reply }), streamed: s.deltas > 0 };
  } finally {
    running--;
  }
}
