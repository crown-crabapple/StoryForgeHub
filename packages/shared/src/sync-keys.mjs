// Device sync keys (ADR 0016): a signed-in member makes one on the host for each computer that syncs with it. The key acts as that member; only its
// sha256 is kept, in sync-keys.json beside the other shared-data stores (shared-data folder; database mode keeps it with the shared documents).
// A damaged file is handled like export-log.json: SYNC_KEYS_DAMAGED, left alone, and no key resolves until it is fixed (fail closed).
import { readSharedJson, writeSharedJson } from '@storyforge/store';
import { hashToken, newId, newToken } from './tokens.mjs';

const FILE = 'sync-keys.json';
/** A key starts with this, so it is never mistaken for a plugin token or an OAuth token. */
export const SYNC_KEY_PREFIX = 'sfs_';
/** The most live (not revoked) keys one member may hold. */
export const SYNC_KEYS_MAX_PER_USER = 20;
/** The most records kept in all (revoked ones included); the oldest revoked are dropped first. */
const MAX_RECORDS = 5000;
/** last_used is written at most this often per key. */
const TOUCH_MS = 60_000;
const KEY_RE = /^sfs_[A-Za-z0-9_-]{43}$/;
const ID_RE = /^syk_[0-9A-HJKMNP-TV-Z]{26}$/;
const OWNER_RE = /^usr_[0-9A-HJKMNP-TV-Z]{26}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const KEYS = ['id', 'owner', 'name', 'key_hash', 'created', 'last_used', 'revoked'];
// eslint-disable-next-line no-control-regex
const CONTROL_RE = new RegExp('[\u0000-\u001f\u007f-\u009f  ]');

/** @param {unknown} v */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
/** @param {unknown} v */
const isIso = (v) => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString() === v;

/** The problem with a key name, or null. @param {unknown} name */
export function syncKeyNameProblem(name) {
  if (typeof name !== 'string') return 'name must be a string';
  const t = name.trim();
  if (t.length < 1 || t.length > 60) return 'name must be 1 to 60 characters';
  if (CONTROL_RE.test(t)) return 'name must be one line';
  return null;
}

/** @param {unknown} r */
function recordProblem(r) {
  if (!isObj(r)) return 'record must be an object';
  const x = /** @type {Record<string, any>} */ (r);
  for (const k of Object.keys(x)) if (!KEYS.includes(k)) return `record.${k} is not allowed`;
  if (typeof x.id !== 'string' || !ID_RE.test(x.id)) return 'bad id';
  if (typeof x.owner !== 'string' || !OWNER_RE.test(x.owner)) return 'bad owner';
  if (syncKeyNameProblem(x.name)) return 'bad name';
  if (typeof x.key_hash !== 'string' || !HASH_RE.test(x.key_hash)) return 'bad key_hash';
  if (!isIso(x.created)) return 'bad created';
  if (x.last_used !== null && !isIso(x.last_used)) return 'bad last_used';
  if (x.revoked !== null && !isIso(x.revoked)) return 'bad revoked';
  return null;
}

/** @param {unknown} v */
function fileProblem(v) {
  if (!isObj(v) || /** @type {any} */ (v).version !== 1 || !Array.isArray(/** @type {any} */ (v).keys)) return 'unexpected top level';
  const keys = /** @type {any[]} */ (/** @type {any} */ (v).keys);
  if (keys.length > MAX_RECORDS) return 'too many keys';
  const ids = new Set();
  for (const k of keys) {
    const p = recordProblem(k);
    if (p) return p;
    if (ids.has(k.id)) return 'duplicate id';
    ids.add(k.id);
  }
  return null;
}

/** What a member may see of a key: never its hash. @param {any} r */
const publicRecord = (r) => ({ id: r.id, name: r.name, created: r.created, last_used: r.last_used, revoked: r.revoked });

/**
 * Open sync-keys.json in `dir`. Never throws for a damaged file (see the header).
 * @param {string} dir @param {{ now?: () => Date }} [opts]
 */
export async function openSyncKeys(dir, { now = () => new Date() } = {}) {
  const r = await readSharedJson(dir, FILE);
  /** @type {string | null} */
  let damaged = null;
  /** @type {any[]} */
  let keys = [];
  if (r.state === 'corrupt') damaged = r.message;
  else if (r.state === 'ok') {
    damaged = fileProblem(r.value);
    if (!damaged) keys = /** @type {any[]} */ (r.value.keys);
  }

  let queue = Promise.resolve();
  /** Write the given list; on success it becomes the list. @param {any[]} next */
  function save(next) {
    const p = queue.then(() => writeSharedJson(dir, FILE, { version: 1, keys: next }));
    queue = p.catch(() => {});
    return p.then(() => {
      keys = next;
    });
  }
  const refused = () => ({ ok: /** @type {const} */ (false), code: 'SYNC_KEYS_DAMAGED', message: `${FILE} cannot be read (${damaged}); it was left as it is` });
  const iso = () => now().toISOString();

  return {
    /**
     * A member's keys, newest first, revoked ones included; never the hashes.
     * @param {string} owner
     */
    list(owner) {
      if (damaged) return refused();
      return { ok: /** @type {const} */ (true), keys: keys.filter((k) => k.owner === owner).reverse().map(publicRecord) };
    },

    /**
     * Make a key for `owner`. The key itself is returned once and never stored.
     * @param {string} owner @param {unknown} name
     */
    async create(owner, name) {
      if (damaged) return refused();
      if (typeof owner !== 'string' || !OWNER_RE.test(owner)) return { ok: /** @type {const} */ (false), code: 'BAD_ARGS', message: 'owner must be a member id' };
      const problem = syncKeyNameProblem(name);
      if (problem) return { ok: /** @type {const} */ (false), code: 'BAD_ARGS', message: problem };
      const live = keys.filter((k) => k.owner === owner && k.revoked === null);
      if (live.length >= SYNC_KEYS_MAX_PER_USER) return { ok: /** @type {const} */ (false), code: 'TOO_MANY', message: `at most ${SYNC_KEYS_MAX_PER_USER} sync keys; revoke one first` };
      const trimmed = /** @type {string} */ (name).trim();
      if (live.some((k) => k.name === trimmed)) return { ok: /** @type {const} */ (false), code: 'NAME_TAKEN', message: 'you already have a live sync key with that name' };
      const key = `${SYNC_KEY_PREFIX}${newToken()}`;
      const record = { id: newId('syk'), owner, name: trimmed, key_hash: hashToken(key), created: iso(), last_used: null, revoked: null };
      let next = [...keys, record];
      // keep the file bounded: drop the oldest revoked records first
      while (next.length > MAX_RECORDS) {
        const i = next.findIndex((k) => k.revoked !== null);
        if (i < 0) return { ok: /** @type {const} */ (false), code: 'FULL', message: 'too many sync keys are stored' };
        next = next.filter((_, j) => j !== i);
      }
      await save(next);
      return { ok: /** @type {const} */ (true), key, record: publicRecord(record) };
    },

    /**
     * Revoke one of `owner`'s keys. Another member's key is NOT_FOUND, as is an unknown id.
     * @param {string} owner @param {string} id
     */
    async revoke(owner, id) {
      if (damaged) return refused();
      const i = keys.findIndex((k) => k.id === id && k.owner === owner);
      if (i < 0) return { ok: /** @type {const} */ (false), code: 'NOT_FOUND', message: 'no such sync key' };
      if (keys[i].revoked !== null) return { ok: /** @type {const} */ (true), record: publicRecord(keys[i]) };
      const next = keys.map((k, j) => (j === i ? { ...k, revoked: iso() } : k));
      await save(next);
      return { ok: /** @type {const} */ (true), record: publicRecord(next[i]) };
    },

    /**
     * The live key record for a presented key, or null (unknown, revoked, wrong shape, or a damaged file). Updates last_used at most once a minute.
     * @param {unknown} key @returns {Promise<{ id: string, owner: string, name: string } | null>}
     */
    async resolve(key) {
      if (damaged || typeof key !== 'string' || !KEY_RE.test(key)) return null;
      const hash = hashToken(key);
      const i = keys.findIndex((k) => k.key_hash === hash);
      if (i < 0 || keys[i].revoked !== null) return null;
      const rec = keys[i];
      const at = now();
      if (rec.last_used === null || at.getTime() - Date.parse(rec.last_used) >= TOUCH_MS) {
        const next = keys.map((k, j) => (j === i ? { ...k, last_used: at.toISOString() } : k));
        await save(next).catch(() => {}); // a failed touch never refuses the key
      }
      return { id: rec.id, owner: rec.owner, name: rec.name };
    },

    /**
     * Remove every key of a member whose membership ended. Missing is fine.
     * @param {string} owner
     */
    async removeOwner(owner) {
      if (damaged) return { ok: false };
      const next = keys.filter((k) => k.owner !== owner);
      if (next.length !== keys.length) await save(next);
      return { ok: true };
    },
  };
}

/** @param {unknown} v @returns {boolean} it looks like a sync key (the prefix decides which bearer route family it belongs to) */
export const isSyncKeyShape = (v) => typeof v === 'string' && v.startsWith(SYNC_KEY_PREFIX);
