// AI run history (V3-P5 contract section 5): one small record per finished send, kept in ai-runs.json beside workspaces.json (shared-data folder in
// shared mode, user config folder in personal mode). A run never holds text: no instruction, reply, file text, selection or prompt text; the shape
// check below refuses unknown keys, so a text field cannot be stored. A damaged file is handled like workspaces.json: AI_RUNS_DAMAGED, left alone.
import { randomBytes } from 'node:crypto';
import { readSharedJson, writeSharedJson } from '@storyforge/store';

const FILE = 'ai-runs.json';
/** The most runs kept for one book (the oldest are dropped). */
export const AI_RUNS_MAX_PER_BOOK = 200;
/** The most books one file holds (it bounds the file). */
const MAX_BOOKS = 1000;
const OWNER_RE = /^(usr_[0-9A-HJKMNP-TV-Z]{26}|local)$/;
const RUN_ID_RE = /^run_[0-9a-f]{12}$/;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const TASKS = ['chat', 'rewrite', 'review'];
const OUTCOMES = ['completed', 'cancelled', 'failed'];
const KEYS = ['id', 'at', 'owner', 'task', 'prompt', 'role', 'refs', 'files', 'profileId', 'model', 'locality', 'tokens', 'contextSha256', 'outcome', 'code', 'findings'];
const REQUIRED = ['id', 'at', 'owner', 'task', 'refs', 'files', 'profileId', 'model', 'locality', 'tokens', 'contextSha256', 'outcome'];

/** @param {unknown} v */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
/** @param {unknown} v */
const count = (v) => Number.isInteger(v) && /** @type {number} */ (v) >= 0;
/** @param {unknown} v */
const isSlug = (v) => typeof v === 'string' && v.length <= 100 && SLUG_RE.test(v);
/** @param {unknown} v @param {number} max */
const shortStr = (v, max) => typeof v === 'string' && v !== '' && v.length <= max && !/[\r\n]/.test(v);

/**
 * What a run must look like; returns the problem, or null. Unknown keys are refused, which is what keeps text out of the file.
 * @param {unknown} run
 */
export function runProblem(run) {
  if (!isObj(run)) return 'run must be an object';
  const r = /** @type {Record<string, any>} */ (run);
  for (const k of Object.keys(r)) if (!KEYS.includes(k)) return `run.${k} is not allowed`;
  for (const k of REQUIRED) if (r[k] === undefined) return `run.${k} is required`;
  if (typeof r.id !== 'string' || !RUN_ID_RE.test(r.id)) return 'run.id must be run_ and 12 hex characters';
  if (typeof r.at !== 'string' || Number.isNaN(Date.parse(r.at)) || new Date(r.at).toISOString() !== r.at) return 'run.at must be an ISO time';
  if (typeof r.owner !== 'string' || !OWNER_RE.test(r.owner)) return 'run.owner is not a valid owner';
  if (!TASKS.includes(r.task)) return 'run.task must be chat, rewrite or review';
  if (r.prompt !== undefined) {
    const p = r.prompt;
    const ok = isObj(p) && ((Object.keys(p).length === 1 && isSlug(p.slug)) || (Object.keys(p).length === 2 && isSlug(p.workflow) && count(p.step)));
    if (!ok) return 'run.prompt must be { slug } or { workflow, step }';
  }
  if (r.role !== undefined && !isSlug(r.role)) return 'run.role must be a slug';
  if (!count(r.refs) || !count(r.files)) return 'run.refs and run.files must be whole numbers';
  if (!shortStr(r.profileId, 200) || !shortStr(r.model, 200)) return 'run.profileId and run.model must be short strings';
  if (r.locality !== 'local' && r.locality !== 'cloud') return 'run.locality must be local or cloud';
  const t = r.tokens;
  if (!isObj(t) || Object.keys(t).length !== 3 || !count(t.prompt) || !count(t.completion) || typeof t.estimated !== 'boolean') return 'run.tokens must be { prompt, completion, estimated }';
  if (typeof r.contextSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(r.contextSha256)) return 'run.contextSha256 must be a sha256 hex string';
  if (!OUTCOMES.includes(r.outcome)) return 'run.outcome must be completed, cancelled or failed';
  if (r.code !== undefined && !(typeof r.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(r.code))) return 'run.code must be an error code';
  if (r.findings !== undefined && !count(r.findings)) return 'run.findings must be a whole number';
  return null;
}

/** @param {unknown} v */
function fileProblem(v) {
  if (!isObj(v) || /** @type {any} */ (v).version !== 1 || !isObj(/** @type {any} */ (v).books)) return 'unexpected top level';
  const entries = Object.entries(/** @type {any} */ (v).books);
  if (entries.length > MAX_BOOKS) return 'too many books';
  for (const [book, runs] of entries) {
    if (!Array.isArray(runs) || runs.length > AI_RUNS_MAX_PER_BOOK) return `unexpected runs for ${book}`;
    for (const run of runs) if (runProblem(run)) return `unexpected run in ${book}`;
  }
  return null;
}

/** A new run id. */
const newRunId = () => `run_${randomBytes(6).toString('hex')}`;

/**
 * Open ai-runs.json in `dir`. Never throws for a damaged file (see the header).
 * @param {string} dir
 */
export async function openAiRuns(dir) {
  const r = await readSharedJson(dir, FILE);
  /** @type {string | null} */
  let damaged = null;
  /** @type {Map<string, any[]>} newest first */
  const byBook = new Map();
  if (r.state === 'corrupt') damaged = r.message;
  else if (r.state === 'ok') {
    damaged = fileProblem(r.value);
    if (!damaged) for (const [book, runs] of Object.entries(r.value.books)) byBook.set(book, /** @type {any[]} */ (runs));
  }

  let queue = Promise.resolve();
  function save() {
    const value = { version: 1, books: Object.fromEntries(byBook) };
    const p = queue.then(() => writeSharedJson(dir, FILE, value));
    queue = p.catch(() => {});
    return p;
  }
  const refused = () => ({ ok: /** @type {const} */ (false), code: 'AI_RUNS_DAMAGED', message: `${FILE} cannot be read (${damaged}); it was left as it is` });

  return {
    /**
     * A book's runs, newest first.
     * @param {string} bookId @param {{ owner?: string, limit?: number }} [opts]
     * @returns {{ ok: true, runs: any[] } | { ok: false, code: string, message: string }}
     */
    list(bookId, { owner, limit } = {}) {
      if (damaged) return refused();
      let runs = byBook.get(bookId) ?? [];
      if (owner !== undefined) runs = runs.filter((x) => x.owner === owner);
      if (limit !== undefined && Number.isInteger(limit) && limit >= 0) runs = runs.slice(0, limit);
      return { ok: true, runs: structuredClone(runs) };
    },

    /**
     * Record one run (it goes first). `run.id` and `run.at` are filled in when missing. A run with an unknown key or any text is refused.
     * @param {string} bookId @param {Record<string, any>} run
     * @returns {Promise<{ ok: true, run: any } | { ok: false, code: string, message: string }>}
     */
    async add(bookId, run) {
      if (damaged) return refused();
      if (typeof bookId !== 'string' || bookId === '') return { ok: false, code: 'BAD_ARGS', message: 'bookId is required' };
      const full = isObj(run) ? { id: newRunId(), at: new Date().toISOString(), ...run } : run;
      const problem = runProblem(full);
      if (problem) return { ok: false, code: 'BAD_ARGS', message: problem };
      if (!byBook.has(bookId) && byBook.size >= MAX_BOOKS) return { ok: false, code: 'FULL', message: 'too many books have runs stored' };
      const before = byBook.get(bookId);
      byBook.set(bookId, [structuredClone(full), ...(before ?? [])].slice(0, AI_RUNS_MAX_PER_BOOK));
      try {
        await save();
      } catch (e) {
        if (before) byBook.set(bookId, before);
        else byBook.delete(bookId);
        throw e;
      }
      return { ok: true, run: structuredClone(full) };
    },

    /**
     * Forget every run a person made (their membership ended). Missing is fine.
     * @param {string} owner @returns {Promise<{ ok: boolean }>}
     */
    async removeOwner(owner) {
      if (damaged) return { ok: false };
      let changed = false;
      for (const [book, runs] of [...byBook]) {
        const kept = runs.filter((x) => x.owner !== owner);
        if (kept.length === runs.length) continue;
        changed = true;
        if (kept.length === 0) byBook.delete(book);
        else byBook.set(book, kept);
      }
      if (changed) await save();
      return { ok: true };
    },
  };
}
