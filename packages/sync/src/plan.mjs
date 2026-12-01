// The pure three-way planner (ADR 0016): no I/O. Compares the client's files (L), the host's files (R) and the base (B) per path.
import { createHash } from 'node:crypto';

/**
 * @typedef {{ path: string, sha256: string }} FileSha
 * @typedef {{ path: string, action: 'push' | 'pull' | 'delete-local' | 'delete-remote' | 'conflict' | 'blocked', local: string | null, remote: string | null, base: string | null, conflict?: 'delete-vs-edit' | 'both-added' | 'both-changed', wanted?: 'push' | 'delete-remote' }} PlanItem
 */

/** @param {FileSha[]} list @returns {Map<string, string>} */
const toMap = (list) => new Map(list.map((f) => [f.path, f.sha256]));

/**
 * Plan one book. Items exclude paths that already agree (those are in `same`). Sorted by path.
 * @param {{ local: FileSha[], remote: FileSha[], base: Record<string, string>, canPush: boolean }} input
 * @returns {{ items: PlanItem[], same: string[], counts: { push: number, pull: number, delete_local: number, delete_remote: number, conflict: number, blocked: number } }}
 */
export function planBook({ local, remote, base, canPush }) {
  const l = toMap(local);
  const r = toMap(remote);
  const b = base ?? {};
  const paths = [...new Set([...l.keys(), ...r.keys(), ...Object.keys(b)])].sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  /** @type {PlanItem[]} */
  const items = [];
  /** @type {string[]} */
  const same = [];
  const counts = { push: 0, pull: 0, delete_local: 0, delete_remote: 0, conflict: 0, blocked: 0 };
  for (const path of paths) {
    const L = l.get(path) ?? null;
    const R = r.get(path) ?? null;
    const B = Object.hasOwn(b, path) ? b[path] : null;
    if (L === R) {
      if (L !== null) same.push(path); // absent on both sides: nothing to do and nothing to report
      continue;
    }
    /** @type {PlanItem} */
    let item;
    if (L === B) item = { path, action: R === null ? 'delete-local' : 'pull', local: L, remote: R, base: B };
    else if (R === B) item = { path, action: L === null ? 'delete-remote' : 'push', local: L, remote: R, base: B };
    else item = { path, action: 'conflict', local: L, remote: R, base: B, conflict: L === null || R === null ? 'delete-vs-edit' : B === null ? 'both-added' : 'both-changed' };
    if (!canPush && (item.action === 'push' || item.action === 'delete-remote')) {
      item = { ...item, wanted: item.action, action: 'blocked' };
    }
    if (item.action === 'push') counts.push++;
    else if (item.action === 'pull') counts.pull++;
    else if (item.action === 'delete-local') counts.delete_local++;
    else if (item.action === 'delete-remote') counts.delete_remote++;
    else if (item.action === 'conflict') counts.conflict++;
    else counts.blocked++;
    items.push(item);
  }
  return { items, same, counts };
}

/** @param {unknown} v @returns {unknown} */
function canonical(v) {
  if (Array.isArray(v)) return v.map(canonical);
  if (v !== null && typeof v === 'object') {
    /** @type {Record<string, unknown>} */
    const out = {};
    for (const k of Object.keys(v).sort()) out[k] = canonical(/** @type {any} */ (v)[k]);
    return out;
  }
  return v;
}

/** sha256 hex of the canonical JSON (keys sorted recursively) of `value`. @param {unknown} value */
export function planId(value) {
  return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');
}

/**
 * The concrete step for a conflicted item once the author chose.
 * @param {{ path: string, local: string | null, remote: string | null }} item
 * @param {'mine' | 'server'} choice
 * @returns {{ path: string, action: 'push' | 'pull' | 'delete-remote' | 'delete-local' }}
 */
export function resolveItem(item, choice) {
  if (choice === 'mine') return { path: item.path, action: item.local !== null ? 'push' : 'delete-remote', local: item.local, remote: item.remote };
  if (choice === 'server') return { path: item.path, action: item.remote !== null ? 'pull' : 'delete-local', local: item.local, remote: item.remote };
  throw new Error(`unknown choice: ${String(choice)}`);
}
