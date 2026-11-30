// Per-user workspace state (ADR 0007, owner decision 2026-11-28 "per account"): which mode, tabs and recent places each person had open.
// One file, workspaces.json, in a folder the server chooses: the shared-data folder in shared mode (so database mode stores it in shared_doc
// through the store's sink), the user config folder in personal mode. The document for each person is opaque UI state that the web app
// validates itself; this file only checks that it is a JSON object with a version number and a bounded size.
//
// Unlike users.json, a damaged workspaces.json never stops the server: it holds no author data. The store then refuses reads and writes
// (code WORKSPACE_DAMAGED) and leaves the file alone, so a person can inspect or delete it.
import { readSharedJson, writeSharedJson } from '@storyforge/store';

const FILE = 'workspaces.json';
/** The largest workspace document one person may store, in UTF-8 bytes of its JSON. */
export const WORKSPACE_MAX_BYTES = 64 * 1024;
/** The most people one file holds (far above any shared library's member count; it bounds the file). */
export const WORKSPACE_MAX_USERS = 1000;
/** Who a workspace belongs to: a shared-mode user id, or "local" for the one person in personal mode. */
const OWNER_RE = /^(usr_[0-9A-HJKMNP-TV-Z]{26}|local)$/;

/** @param {unknown} v */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;

/**
 * What a stored or submitted workspace document must look like. Returns the problem, or null.
 * @param {unknown} doc
 */
export function workspaceProblem(doc) {
  if (!isObj(doc)) return 'workspace must be a JSON object';
  const v = /** @type {Record<string, unknown>} */ (doc).v;
  if (!Number.isInteger(v) || /** @type {number} */ (v) < 1) return 'workspace.v must be a positive whole number';
  const text = JSON.stringify(doc);
  if (Buffer.byteLength(text, 'utf8') > WORKSPACE_MAX_BYTES) return `workspace is larger than ${WORKSPACE_MAX_BYTES / 1024} KB`;
  return null;
}

/** @param {unknown} v */
function fileProblem(v) {
  if (!isObj(v) || /** @type {any} */ (v).version !== 1 || !isObj(/** @type {any} */ (v).workspaces)) return 'unexpected top level';
  const entries = Object.entries(/** @type {any} */ (v).workspaces);
  if (entries.length > WORKSPACE_MAX_USERS) return 'too many workspaces';
  for (const [owner, doc] of entries) {
    if (!OWNER_RE.test(owner)) return 'unexpected owner key';
    if (workspaceProblem(doc)) return `unexpected workspace for ${owner}`;
  }
  return null;
}

/**
 * Open workspaces.json in `dir`. Never throws for a damaged file (see the header).
 * @param {string} dir
 */
export async function openWorkspaces(dir) {
  const r = await readSharedJson(dir, FILE);
  /** @type {string | null} why the store is refusing, or null when it works */
  let damaged = null;
  /** @type {Map<string, object>} */
  const byOwner = new Map();
  if (r.state === 'corrupt') damaged = r.message;
  else if (r.state === 'ok') {
    damaged = fileProblem(r.value);
    if (!damaged) for (const [owner, doc] of Object.entries(r.value.workspaces)) byOwner.set(owner, /** @type {object} */ (doc));
  }

  // writes are serialised so two saves never interleave
  let queue = Promise.resolve();
  function save() {
    const value = { version: 1, workspaces: Object.fromEntries(byOwner) };
    const p = queue.then(() => writeSharedJson(dir, FILE, value));
    queue = p.catch(() => {});
    return p;
  }
  const refused = () => ({ ok: /** @type {const} */ (false), code: 'WORKSPACE_DAMAGED', message: `${FILE} cannot be read (${damaged}); it was left as it is` });
  const badOwner = () => ({ ok: /** @type {const} */ (false), code: 'BAD_ARGS', message: 'no such workspace owner' });

  return {
    /**
     * The person's workspace, or null when they have none yet.
     * @param {string} owner @returns {{ ok: true, workspace: object | null } | { ok: false, code: string, message: string }}
     */
    get(owner) {
      if (damaged) return refused();
      if (typeof owner !== 'string' || !OWNER_RE.test(owner)) return badOwner();
      const doc = byOwner.get(owner);
      return { ok: true, workspace: doc ? structuredClone(doc) : null };
    },

    /**
     * Replace the person's workspace.
     * @param {string} owner @param {unknown} doc
     * @returns {Promise<{ ok: true } | { ok: false, code: string, message: string }>}
     */
    async set(owner, doc) {
      if (damaged) return refused();
      if (typeof owner !== 'string' || !OWNER_RE.test(owner)) return badOwner();
      const problem = workspaceProblem(doc);
      if (problem) return { ok: false, code: 'BAD_ARGS', message: problem };
      if (!byOwner.has(owner) && byOwner.size >= WORKSPACE_MAX_USERS) return { ok: false, code: 'FULL', message: 'too many workspaces are stored' };
      const before = byOwner.get(owner);
      byOwner.set(owner, structuredClone(/** @type {object} */ (doc)));
      try {
        await save();
      } catch (e) {
        if (before) byOwner.set(owner, before);
        else byOwner.delete(owner);
        throw e;
      }
      return { ok: true };
    },

    /**
     * Forget a person's workspace (their membership ended). Missing is fine.
     * @param {string} owner @returns {Promise<{ ok: boolean }>}
     */
    async remove(owner) {
      if (damaged || !byOwner.has(owner)) return { ok: !damaged };
      byOwner.delete(owner);
      await save();
      return { ok: true };
    },
  };
}
