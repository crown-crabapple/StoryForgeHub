// What the AI Workspace's agent chat shows and sends, worked out from the API answers. Pure: no DOM, no fetch.
//   GET  /api/books/:b/agent                          -> { available, code, reason, models, default_model, running: { run_id, session_id } | null, sessions: [{ id, title, updated_at }] }
//   POST /api/books/:b/agent/sessions                 { title? } -> 201 { id, title }
//   GET  /api/books/:b/agent/sessions/:id             -> { id, title, created_at, updated_at, running_run, messages: [{ id, role, text, at, model?, thinking?, tools?, cost?, error? }] }
//   POST /api/books/:b/agent/sessions/:id/messages    { text, model?, limits?: { minutes, budget_usd | null } } -> 202 { run_id } | 409 { code: 'BUSY' | 'AI_OFF' } | 503 { code, reason }
//   GET  /api/books/:b/agent/runs/:run/events?from=N  -> { events, next, done }
//   POST /api/books/:b/agent/runs/:run/cancel         {} -> { ok }
// Writes go through sendRequest (continuity/requests.js), which adds the x-storyforge header.

const enc = encodeURIComponent;
const api = (/** @type {string} */ bookId) => `/api/books/${enc(bookId)}/agent`;

// ---- the stages: the Story Engine's ids in groups, each with the agent that works it

/** The groups of the pipeline column, in order; `ids` are Story Engine stage ids. */
export const ENGINE_GROUPS = [
  { key: 'setup', label: 'Set up', ids: ['S0'] },
  { key: 'conceive', label: 'Conceive', ids: ['S1', 'S2', 'S3'] },
  { key: 'draft', label: 'Draft', ids: ['S4', 'S5a'] },
  { key: 'revise', label: 'Revise', ids: ['S5', 'S6', 'S7', 'S8', 'S9'] },
  { key: 'finish', label: 'Finish', ids: ['S10', 'S11', 'S12'] },
];

/** @type {Record<string, string>} the agent of each stage, as the pipeline column shows it */
export const STAGE_AGENT = {
  S0: 'Voice Setup',
  S1: 'Spark',
  S2: 'Loremaster',
  S3: 'Architect',
  S4: 'Verity (Writer)',
  S5a: 'Beta Reader',
  S5: 'Beta Reader',
  S6: 'Lumen',
  S7: 'Forge',
  S8: 'Verity (Writer)',
  S9: 'Verifier',
  S10: 'Sable',
  S11: 'Builder',
  S12: 'Quill',
};
/** The label of the agent when no stage is known. */
export const DEFAULT_AGENT = 'Story Engine';

/** The agent of a stage in full ("Verity (Writer)"); the Story Engine when the stage is unknown. @param {string | null | undefined} id */
export const agentOf = (id) => (id && STAGE_AGENT[id]) || DEFAULT_AGENT;
/** The agent's name without its role ("Verity"), for the chat label and the composer placeholder. @param {string | null | undefined} id */
export const agentName = (id) => agentOf(id).replace(/\s*\(.*\)\s*$/, '');
/** A stable number 0-4 per agent name: the dot colour in the column is picked from it. @param {string} name */
export function agentHue(name) {
  let n = 0;
  for (const ch of name.replace(/\s*\(.*\)\s*$/, '')) n = (n * 31 + ch.charCodeAt(0)) % 997;
  return n % 5;
}

/**
 * The board (engineBoard) in the groups of the column; a stage the groups do not name goes in a trailing "Other" group so none is lost.
 * @param {{ id: string, label: string, gate: boolean, status: string, canConfirm: boolean, canRevert: boolean }[]} board
 * @returns {{ key: string, label: string, rows: (typeof board[number] & { agent: string })[] }[]}
 */
export function groupStages(board) {
  const used = new Set();
  const groups = ENGINE_GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    rows: g.ids.flatMap((id) => {
      const row = board.find((r) => r.id === id);
      if (!row) return [];
      used.add(id);
      return [{ ...row, agent: agentOf(id) }];
    }),
  })).filter((g) => g.rows.length > 0);
  const rest = board.filter((r) => !used.has(r.id));
  if (rest.length > 0) groups.push({ key: 'other', label: 'Other', rows: rest.map((r) => ({ ...r, agent: agentOf(r.id) })) });
  return groups;
}

/** "Stage 4 of 14" (or "Not started" while no stage is current). @param {{ id: string, status: string }[]} board */
export function stageProgress(board) {
  const i = board.findIndex((r) => r.status === 'current');
  return { index: i === -1 ? null : i + 1, total: board.length, text: i === -1 ? 'Not started' : `Stage ${i + 1} of ${board.length}` };
}

/** The chips of the chat header: the pipeline state doc, and the newest engine report when there is one. @param {any} engine the GET /engine answer */
export function contextChips(engine) {
  /** @type {{ key: string, label: string, path: string }[]} */
  const chips = [];
  if (engine?.set_up) chips.push({ key: 'state', label: 'workspace/pipeline-state', path: 'workspace/pipeline-state' });
  const reports = [...(engine?.reports ?? [])].sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')));
  if (reports[0]) chips.push({ key: 'report', label: reports[0].path, path: reports[0].path });
  return chips;
}

// ---- what is sent

/** @param {string} stageLabel */
export const continuePrompt = (stageLabel) => `Continue with ${stageLabel || 'the current stage'}.`;

/** The Quick actions menu. @param {string} stageLabel the current stage's label */
export function quickActions(stageLabel) {
  return [
    { id: 'continue', label: 'Continue current stage', prompt: continuePrompt(stageLabel) },
    { id: 'next-chapter', label: 'Write the next chapter', prompt: 'Write the next chapter.' },
    { id: 'alpha-read', label: 'Run an alpha read', prompt: 'Run an alpha read.' },
    { id: 'status', label: 'Show pipeline status', prompt: 'Show pipeline status.' },
  ];
}

export const agentUrl = (/** @type {string} */ bookId) => api(bookId);
export const sessionUrl = (/** @type {string} */ bookId, /** @type {string} */ id) => `${api(bookId)}/sessions/${enc(id)}`;
export const eventsUrl = (/** @type {string} */ bookId, /** @type {string} */ runId, /** @type {number} */ from = 0) => `${api(bookId)}/runs/${enc(runId)}/events?from=${from}`;
/** @param {string} bookId @param {string} [title] */
export const newSessionRequest = (bookId, title) => ({ method: /** @type {const} */ ('POST'), url: `${api(bookId)}/sessions`, body: title ? { title } : {} });
/** @param {string} bookId @param {string} sessionId @param {{ text: string, model?: string | null, limits?: { minutes: number, budget_usd: number | null } | null }} m */
export const messageRequest = (bookId, sessionId, { text, model, limits }) => ({
  method: /** @type {const} */ ('POST'),
  url: `${sessionUrl(bookId, sessionId)}/messages`,
  body: { text, ...(model ? { model } : {}), ...(limits ? { limits: { minutes: limits.minutes, budget_usd: limits.budget_usd } } : {}) },
});
/** @param {string} bookId @param {string} runId */
export const cancelRequest = (bookId, runId) => ({ method: /** @type {const} */ ('POST'), url: `${api(bookId)}/runs/${enc(runId)}/cancel`, body: {} });

/** A title for a new conversation from its first message: the first line, at most 60 characters. @param {string} text */
export function titleFrom(text) {
  const line = text.trim().split(/\r?\n/)[0] ?? '';
  return line.length <= 60 ? line : `${line.slice(0, 59).trimEnd()}…`;
}

/** The refusal of a message, in words the author can act on. @param {number} status @param {any} json */
export function explainAgentFailure(status, json) {
  if (status === 409 && json?.code === 'BUSY') return 'The agent is already working on this book. Wait for it to finish, or stop it.';
  if (status === 409 && json?.code === 'AI_OFF') return 'AI is turned off for this book, so the agent cannot work on it.';
  if (status === 503) return json?.reason ?? 'The agent is not available right now.';
  if (status === 0) return 'The server could not be reached.';
  return json?.message ?? `The message was not sent (${json?.code ?? status}).`;
}

// ---- what comes back: events become one live agent message

/** An agent message with nothing in it yet; `live` marks it as still being written. */
export const emptyLive = () => ({ id: 'live', role: /** @type {const} */ ('agent'), text: '', thinking: '', tools: /** @type {any[]} */ ([]), cost: /** @type {number | null} */ (null), error: /** @type {string | null} */ (null), done: false, ok: /** @type {boolean | null} */ (null), live: true, made: /** @type {any[]} */ ([]) });

/**
 * One event applied to the live message (a new object; the old one is not changed). Text and thinking inside a sub-agent (parent set) stay out of the reply:
 * only its tools show, nested under their Task card.
 * @param {ReturnType<typeof emptyLive>} live @param {any} ev
 */
export function applyEvent(live, ev) {
  // ADR 0017: what the engine made, updated, proposed or was refused (`type: 'made'`; its `kind` is the kind of item)
  if (ev?.type === 'made') {
    if (typeof ev.id !== 'string') return live;
    return { ...live, made: [...(live.made ?? []), { kind: String(ev.kind ?? ''), id: ev.id, title: String(ev.title ?? ''), href: String(ev.href ?? ''), op: String(ev.op ?? '') }] };
  }
  switch (ev?.kind) {
    case 'text':
      return ev.parent ? live : { ...live, text: live.text + String(ev.delta ?? '') };
    case 'thinking':
      return ev.parent ? live : { ...live, thinking: live.thinking + String(ev.delta ?? '') };
    case 'tool':
      if (live.tools.some((t) => t.id === ev.id)) return live;
      return { ...live, tools: [...live.tools, { id: ev.id, name: String(ev.name ?? ''), summary: String(ev.summary ?? ''), ok: null, parent: ev.parent ?? null }] };
    case 'tool_result':
      return { ...live, tools: live.tools.map((t) => (t.id === ev.id ? { ...t, ok: ev.ok !== false, summary: ev.summary ? String(ev.summary) : t.summary } : t)) };
    case 'done':
      return { ...live, done: true, ok: ev.ok === true, cost: typeof ev.cost === 'number' ? ev.cost : null, error: ev.error ? String(ev.error) : null };
    default:
      return live;
  }
}
/** @param {ReturnType<typeof emptyLive>} live @param {any[]} events */
export const applyEvents = (live, events) => events.reduce(applyEvent, live);

/**
 * The tools as a tree: a tool whose parent is another tool of the message goes under it (a sub-agent's work under its Task card); the rest are roots.
 * @param {{ id: string, parent?: string | null }[]} tools @returns {any[]}
 */
export function toolTree(tools) {
  const ids = new Set(tools.map((t) => t.id));
  const build = (/** @type {string | null} */ parent) => tools.filter((t) => (parent === null ? !t.parent || !ids.has(t.parent) : t.parent === parent)).map((t) => ({ ...t, children: build(t.id) }));
  return build(null);
}

/** The tool's name in words: mcp__storyforge__codex_save_doc is "save doc"; Read, Write, Edit and the rest keep their name. @param {string} name */
export function toolLabel(name) {
  const bare = name.replace(/^mcp__[^_]+(?:_[^_]+)*?__/, '').replace(/^codex_/, '');
  return /^[A-Z]/.test(bare) ? bare : bare.replace(/_/g, ' ');
}
/** Tools whose summary is the path they work on. */
export const PATH_TOOLS = new Set(['Read', 'Write', 'Edit', 'MultiEdit']);

/** "$0.42", "<$0.01", or "" when there is no cost. @param {number | null | undefined} n */
export function formatCost(n) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return '';
  return n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`;
}
/** The cost of a conversation so far. @param {{ cost?: number | null }[]} messages */
export const sessionCost = (messages) => messages.reduce((n, m) => n + (typeof m.cost === 'number' ? m.cost : 0), 0);

/** Rough size of a thinking text for its row: "~534 tokens". @param {string} text */
export const thinkingTokens = (text) => `~${Math.max(1, Math.round(text.length / 4))} tokens`;

/**
 * The words of the status line: idle, thinking, or running the tool that is open.
 * @param {{ running: boolean, live: ReturnType<typeof emptyLive> | null }} s
 */
export function statusText({ running, live }) {
  if (!running) return 'idle';
  const open = [...(live?.tools ?? [])].reverse().find((t) => t.ok === null);
  if (open) return `running ${toolLabel(open.name)}${open.summary ? ` ${open.summary}` : ''}`;
  if (live && live.text !== '') return 'writing';
  return 'thinking';
}

/**
 * The messages on screen: the conversation, the message just sent while the server has not listed it yet, and the live reply.
 * The run log of the run that just ended (`lastMade`; the stored messages do not keep it) goes under the last agent message while no run is live.
 * @param {{ session: any, pendingUser: any, live: any, lastMade?: any[] }} s
 */
export function visibleMessages({ session, pendingUser, live, lastMade = [] }) {
  const stored = [...(session?.messages ?? [])];
  if (!live && lastMade.length > 0) {
    const at = stored.map((m) => m.role).lastIndexOf('agent');
    if (at >= 0) stored[at] = { ...stored[at], made: lastMade };
  }
  return [...stored, ...(pendingUser ? [pendingUser] : []), ...(live ? [live] : [])];
}

/** @type {Record<string, { verb: string, icon: string }>} */
const RUN_LOG_OPS = { created: { verb: 'Made', icon: '+' }, updated: { verb: 'Updated', icon: '~' }, proposed: { verb: 'Suggested', icon: '?' }, refused: { verb: 'Kept yours', icon: '=' } };

/**
 * The run log of a run: one row per `made` event, in order. A refused write reads "Kept yours: <title> — sent a suggestion instead" only when a later `proposed` row names the same id.
 * @param {{ kind: string, id: string, title: string, href: string, op: string }[] | null | undefined} made
 * @returns {{ key: string, op: string, verb: string, icon: string, kind: string, title: string, href: string, note: string }[]}
 */
export function runLogRows(made) {
  const list = made ?? [];
  return list.flatMap((m, i) => {
    const o = RUN_LOG_OPS[m.op];
    if (!o) return [];
    const sent = m.op === 'refused' && list.slice(i + 1).some((x) => x.op === 'proposed' && x.id === m.id);
    return [{ key: `${i}:${m.op}:${m.id}`, op: m.op, verb: o.verb, icon: o.icon, kind: m.kind, title: m.title || m.id, href: m.href, note: sent ? ' — sent a suggestion instead' : '' }];
  });
}

/**
 * Is a scrolled box at (or within `slack` px of) its bottom? The chat follows new text only then, so a reader who scrolled up is left where they are.
 * @param {{ scrollTop: number, scrollHeight: number, clientHeight: number }} el @param {number} [slack]
 */
export function isNearBottom(el, slack = 48) {
  return el.scrollHeight - el.scrollTop - el.clientHeight <= slack;
}
