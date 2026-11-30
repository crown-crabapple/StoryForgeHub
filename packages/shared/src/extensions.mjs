// Extension approvals (V3-P7): which extensions the owner approved, and exactly what each approval covered (version, the sha256 of the manifest bytes, the
// contributions). One file, extensions.json, in a folder the server chooses: the shared-data folder in shared mode (so database mode stores it in shared_doc
// through the store's sink), the user config folder in personal mode. Same pattern as workspaces.mjs.
//
// A damaged extensions.json never stops the server: the store then refuses reads and writes (code EXTENSIONS_DAMAGED) and leaves the file alone. The server
// treats an unreadable store as "nothing is approved", so a damaged file can never widen what an extension contributes.
import { readSharedJson, writeSharedJson } from '@storyforge/store';

const FILE = 'extensions.json';
/** The most approvals one file holds (it bounds the file; far above any library's extension count). */
export const EXTENSION_APPROVALS_MAX = 500;
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SHA_RE = /^[0-9a-f]{64}$/;

/** @param {unknown} v */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
/** @param {unknown} v */
const stringList = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string');

/**
 * What one approval record must look like: `{ version, manifest_sha256, contributes: { modes: [ids], themes: [names], layouts: [names] }, at, by }`.
 * Returns the problem, or null.
 * @param {unknown} r
 */
export function approvalProblem(r) {
  if (!isObj(r)) return 'an approval is a JSON object';
  const o = /** @type {Record<string, any>} */ (r);
  if (typeof o.version !== 'string' || o.version === '' || o.version.length > 100) return 'version must be a string';
  if (typeof o.manifest_sha256 !== 'string' || !SHA_RE.test(o.manifest_sha256)) return 'manifest_sha256 must be 64 lowercase hex characters';
  if (!isObj(o.contributes) || !stringList(o.contributes.modes) || !stringList(o.contributes.themes) || !stringList(o.contributes.layouts)) return 'contributes must list modes, themes and layouts as lists of text';
  if (typeof o.at !== 'string' || o.at === '') return 'at must be a time';
  if (typeof o.by !== 'string') return 'by must be text';
  if (JSON.stringify(o).length > 16 * 1024) return 'an approval is larger than 16 KB';
  return null;
}

/** @param {unknown} v */
function fileProblem(v) {
  if (!isObj(v) || /** @type {any} */ (v).version !== 1 || !isObj(/** @type {any} */ (v).approved)) return 'unexpected top level';
  const entries = Object.entries(/** @type {any} */ (v).approved);
  if (entries.length > EXTENSION_APPROVALS_MAX) return 'too many approvals';
  for (const [slug, rec] of entries) {
    if (!SLUG_RE.test(slug)) return 'unexpected extension key';
    if (approvalProblem(rec)) return `unexpected approval for ${slug}`;
  }
  return null;
}

/**
 * Open extensions.json in `dir`. Never throws for a damaged file (see the header).
 * @param {string} dir
 */
export async function openExtensionApprovals(dir) {
  const r = await readSharedJson(dir, FILE);
  /** @type {string | null} why the store is refusing, or null when it works */
  let damaged = null;
  /** @type {Map<string, object>} */
  const approved = new Map();
  if (r.state === 'corrupt') damaged = r.message;
  else if (r.state === 'ok') {
    damaged = fileProblem(r.value);
    if (!damaged) for (const [slug, rec] of Object.entries(r.value.approved)) approved.set(slug, /** @type {object} */ (rec));
  }

  // writes are serialised so two saves never interleave
  let queue = Promise.resolve();
  function save() {
    const value = { version: 1, approved: Object.fromEntries(approved) };
    const p = queue.then(() => writeSharedJson(dir, FILE, value));
    queue = p.catch(() => {});
    return p;
  }
  const refused = () => ({ ok: /** @type {const} */ (false), code: 'EXTENSIONS_DAMAGED', message: `${FILE} cannot be read (${damaged}); it was left as it is` });
  const badSlug = () => ({ ok: /** @type {const} */ (false), code: 'BAD_ARGS', message: 'not a valid extension slug' });

  return {
    /** Every approval, keyed by extension slug (copies). @returns {{ ok: true, approved: Record<string, any> } | { ok: false, code: string, message: string }} */
    list() {
      if (damaged) return refused();
      return { ok: true, approved: structuredClone(Object.fromEntries(approved)) };
    },

    /** One approval, or null when the extension was never approved. @param {string} slug @returns {{ ok: true, approval: any | null } | { ok: false, code: string, message: string }} */
    get(slug) {
      if (damaged) return refused();
      if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return badSlug();
      const rec = approved.get(slug);
      return { ok: true, approval: rec ? structuredClone(rec) : null };
    },

    /**
     * Record (or replace) the approval of one extension.
     * @param {string} slug @param {unknown} record @returns {Promise<{ ok: true } | { ok: false, code: string, message: string }>}
     */
    async approve(slug, record) {
      if (damaged) return refused();
      if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return badSlug();
      const problem = approvalProblem(record);
      if (problem) return { ok: false, code: 'BAD_ARGS', message: problem };
      if (!approved.has(slug) && approved.size >= EXTENSION_APPROVALS_MAX) return { ok: false, code: 'FULL', message: 'too many approvals are stored' };
      const before = approved.get(slug);
      approved.set(slug, structuredClone(/** @type {object} */ (record)));
      try {
        await save();
      } catch (e) {
        if (before) approved.set(slug, before);
        else approved.delete(slug);
        throw e;
      }
      return { ok: true };
    },

    /**
     * Remove the approval of one extension. Missing is fine.
     * @param {string} slug @returns {Promise<{ ok: true } | { ok: false, code: string, message: string }>}
     */
    async revoke(slug) {
      if (damaged) return refused();
      if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return badSlug();
      const before = approved.get(slug);
      if (!before) return { ok: true };
      approved.delete(slug);
      try {
        await save();
      } catch (e) {
        approved.set(slug, before);
        throw e;
      }
      return { ok: true };
    },
  };
}
