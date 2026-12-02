// The in-app agent's run record (ADR 0015, amendment 2026-11-30): one small row per run of the Story Engine agent, kept in agent-runs.json beside
// export-log.json (user config folder in personal mode; the agent never runs in shared mode). A row never holds book text or a prompt: the shape
// check below refuses unknown keys and keeps `error` to a short one-liner. A damaged file is handled like export-log.json: AGENT_RUNS_DAMAGED, left alone.
import { randomBytes } from 'node:crypto';
import { readSharedJson, writeSharedJson } from '@storyforge/store';

const FILE = 'agent-runs.json';
/** The most rows kept for one book (the oldest are dropped). */
export const AGENT_RUNS_MAX_PER_BOOK = 100;
/** The most books one file holds (it bounds the file). */
const MAX_BOOKS = 1000;
/** Every status a row may carry. */
export const AGENT_RUN_STATUSES = ['running', 'completed', 'stopped', 'timed_out', 'over_budget', 'failed', 'interrupted'];
const ERROR_MAX = 200;
const ID_RE = /^(run_[0-9a-f]{12}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const BOOK_RE = /^[A-Za-z0-9_-]{1,100}$/;
const KEYS = ['id', 'book', 'session_id', 'model', 'started_at', 'ended_at', 'status', 'stage', 'turns', 'duration_ms', 'cost_usd', 'input_tokens', 'output_tokens', 'limits', 'error'];
/** Keys a row may also carry (ADR 0017): `grant_id` is the id of the run's short-lived grant, which is the actor id its writes have in the op journal (so the run can be undone). Rows from before it have none. */
const OPTIONAL_KEYS = ['grant_id'];
/** What `finish` may change. */
const PATCH_KEYS = ['ended_at', 'status', 'stage', 'turns', 'duration_ms', 'cost_usd', 'input_tokens', 'output_tokens', 'error'];
const LIMIT_KEYS = ['minutes', 'budget_usd'];

/** @param {unknown} v */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
/** @param {unknown} v */
const isIso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;
/** @param {unknown} v */
const wholeOrNull = (v) => v === null || (Number.isInteger(v) && /** @type {number} */ (v) >= 0);
// eslint-disable-next-line no-control-regex
const CONTROL_RE = new RegExp('[\u0000-\u001f\u007f-\u009f  ]');

/**
 * What a row must look like; returns the problem, or null. Unknown keys are refused, which is what keeps book text out of the record.
 * @param {unknown} row
 */
export function agentRunRowProblem(row) {
  if (!isObj(row)) return 'row must be an object';
  const r = /** @type {Record<string, any>} */ (row);
  for (const k of Object.keys(r)) if (!KEYS.includes(k) && !OPTIONAL_KEYS.includes(k)) return `row.${k} is not allowed`;
  for (const k of KEYS) if (r[k] === undefined) return `row.${k} is required`;
  if (typeof r.id !== 'string' || !ID_RE.test(r.id)) return 'row.id must be run_ and 12 hex characters, or a UUID';
  if (typeof r.book !== 'string' || !BOOK_RE.test(r.book)) return 'row.book must be a book id';
  if (typeof r.session_id !== 'string' || !ID_RE.test(r.session_id)) return 'row.session_id must be a UUID';
  if (typeof r.model !== 'string' || !/^[a-z0-9._-]{1,60}$/i.test(r.model)) return 'row.model must be a short model name';
  if (r.grant_id !== undefined && !(typeof r.grant_id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(r.grant_id))) return 'row.grant_id must be a grant id';
  if (!isIso(r.started_at)) return 'row.started_at must be an ISO time';
  if (r.ended_at !== null && !isIso(r.ended_at)) return 'row.ended_at must be an ISO time or null';
  if (!AGENT_RUN_STATUSES.includes(r.status)) return `row.status must be one of ${AGENT_RUN_STATUSES.join(', ')}`;
  if (r.stage !== null && !(typeof r.stage === 'string' && /^[A-Za-z0-9]{1,10}$/.test(r.stage))) return 'row.stage must be a stage id or null';
  if (!wholeOrNull(r.turns)) return 'row.turns must be a whole number or null';
  if (!wholeOrNull(r.duration_ms)) return 'row.duration_ms must be a whole number or null';
  if (r.cost_usd !== null && !(typeof r.cost_usd === 'number' && Number.isFinite(r.cost_usd) && r.cost_usd >= 0)) return 'row.cost_usd must be a number or null';
  if (!wholeOrNull(r.input_tokens)) return 'row.input_tokens must be a whole number or null';
  if (!wholeOrNull(r.output_tokens)) return 'row.output_tokens must be a whole number or null';
  if (!isObj(r.limits)) return 'row.limits must be an object';
  const l = /** @type {Record<string, any>} */ (r.limits);
  for (const k of Object.keys(l)) if (!LIMIT_KEYS.includes(k)) return `row.limits.${k} is not allowed`;
  if (!Number.isInteger(l.minutes) || l.minutes < 1 || l.minutes > 60) return 'row.limits.minutes must be a whole number from 1 to 60';
  if (l.budget_usd === undefined || (l.budget_usd !== null && !(typeof l.budget_usd === 'number' && Number.isFinite(l.budget_usd) && l.budget_usd > 0 && l.budget_usd <= 1000))) {
    return 'row.limits.budget_usd must be a positive number or null';
  }
  if (r.error !== null && !(typeof r.error === 'string' && r.error.length <= ERROR_MAX && !CONTROL_RE.test(r.error))) return `row.error must be a one-line text of at most ${ERROR_MAX} characters, or null`;
  return null;
}

/** @param {unknown} v */
function fileProblem(v) {
  if (!isObj(v) || /** @type {any} */ (v).version !== 1 || !isObj(/** @type {any} */ (v).books)) return 'unexpected top level';
  const entries = Object.entries(/** @type {any} */ (v).books);
  if (entries.length > MAX_BOOKS) return 'too many books';
  for (const [book, rows] of entries) {
    if (!Array.isArray(rows) || rows.length > AGENT_RUNS_MAX_PER_BOOK) return `unexpected rows for ${book}`;
    for (const row of rows) if (agentRunRowProblem(row)) return `unexpected row in ${book}`;
  }
  return null;
}

/** A new row id. */
const newRowId = () => `run_${randomBytes(6).toString('hex')}`;

/**
 * Open agent-runs.json in `dir`. Never throws for a damaged file (see the header).
 * @param {string} dir
 */
export async function openAgentRuns(dir) {
  const r = await readSharedJson(dir, FILE);
  /** @type {string | null} */
  let damaged = null;
  /** @type {Map<string, any[]>} newest first */
  const byBook = new Map();
  if (r.state === 'corrupt') damaged = r.message;
  else if (r.state === 'ok') {
    damaged = fileProblem(r.value);
    if (!damaged) for (const [book, rows] of Object.entries(r.value.books)) byBook.set(book, /** @type {any[]} */ (rows));
  }

  let queue = Promise.resolve();
  function save() {
    const value = { version: 1, books: Object.fromEntries(byBook) };
    const p = queue.then(() => writeSharedJson(dir, FILE, value));
    queue = p.catch(() => {});
    return p;
  }
  const refused = () => ({ ok: /** @type {const} */ (false), code: 'AGENT_RUNS_DAMAGED', message: `${FILE} cannot be read (${damaged}); it was left as it is` });

  return {
    /**
     * A book's run rows, newest first.
     * @param {string} bookId @param {{ limit?: number }} [opts]
     * @returns {{ ok: true, rows: any[] } | { ok: false, code: string, message: string }}
     */
    list(bookId, { limit } = {}) {
      if (damaged) return refused();
      let rows = byBook.get(bookId) ?? [];
      if (limit !== undefined && Number.isInteger(limit) && limit >= 0) rows = rows.slice(0, limit);
      return { ok: true, rows: structuredClone(rows) };
    },

    /**
     * Record the start of a run (it goes first). `row.id` is filled in when missing. A row with an unknown key is refused.
     * @param {Record<string, any>} row `row.book` is the book the row belongs to
     * @returns {Promise<{ ok: true, row: any } | { ok: false, code: string, message: string }>}
     */
    async start(row) {
      if (damaged) return refused();
      const full = isObj(row) ? { id: newRowId(), ...row } : row;
      const problem = agentRunRowProblem(full);
      if (problem) return { ok: false, code: 'BAD_ARGS', message: problem };
      const bookId = full.book;
      if (byBook.get(bookId)?.some((x) => x.id === full.id)) return { ok: false, code: 'BAD_ARGS', message: 'row.id already exists' };
      if (!byBook.has(bookId) && byBook.size >= MAX_BOOKS) return { ok: false, code: 'FULL', message: 'too many books have runs stored' };
      const before = byBook.get(bookId);
      byBook.set(bookId, [structuredClone(full), ...(before ?? [])].slice(0, AGENT_RUNS_MAX_PER_BOOK));
      try {
        await save();
      } catch (e) {
        if (before) byBook.set(bookId, before);
        else byBook.delete(bookId);
        throw e;
      }
      return { ok: true, row: structuredClone(full) };
    },

    /**
     * Change a row's outcome fields (only ended_at, status, stage, turns, duration_ms, cost_usd, input_tokens, output_tokens, error).
     * @param {string} bookId @param {string} id @param {Record<string, any>} patch
     * @returns {Promise<{ ok: true, row: any } | { ok: false, code: string, message: string }>}
     */
    async finish(bookId, id, patch) {
      if (damaged) return refused();
      if (!isObj(patch)) return { ok: false, code: 'BAD_ARGS', message: 'patch must be an object' };
      for (const k of Object.keys(patch)) if (!PATCH_KEYS.includes(k)) return { ok: false, code: 'BAD_ARGS', message: `patch.${k} is not allowed` };
      const rows = byBook.get(bookId);
      const at = rows?.findIndex((x) => x.id === id) ?? -1;
      if (!rows || at < 0) return { ok: false, code: 'NOT_FOUND', message: 'no such run' };
      const next = { ...rows[at], ...patch };
      const problem = agentRunRowProblem(next);
      if (problem) return { ok: false, code: 'BAD_ARGS', message: problem };
      const before = rows[at];
      rows[at] = next;
      try {
        await save();
      } catch (e) {
        rows[at] = before;
        throw e;
      }
      return { ok: true, row: structuredClone(next) };
    },

    /**
     * The server stopped while these runs were going: every row still `running` becomes `interrupted`.
     * @returns {Promise<{ ok: true, rows: any[] } | { ok: false, code: string, message: string }>} `rows` are the rows that changed (as they are now)
     */
    async markInterrupted() {
      if (damaged) return refused();
      const at = new Date().toISOString();
      /** @type {[string, number, any][]} */
      const undo = [];
      /** @type {any[]} */
      const changed = [];
      for (const [book, rows] of byBook) {
        rows.forEach((row, i) => {
          if (row.status !== 'running') return;
          const next = { ...row, status: 'interrupted', ended_at: at };
          undo.push([book, i, row]);
          rows[i] = next;
          changed.push(next);
        });
      }
      if (changed.length === 0) return { ok: true, rows: [] };
      try {
        await save();
      } catch (e) {
        for (const [book, i, row] of undo) /** @type {any[]} */ (byBook.get(book))[i] = row;
        throw e;
      }
      return { ok: true, rows: structuredClone(changed) };
    },
  };
}
