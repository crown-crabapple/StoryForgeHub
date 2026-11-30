// A small client cache for GET /api/books/:b/refs (ref summaries for previews, pins and the basket). The store is plain JS (injected fetch,
// clock and scheduler, so it is tested without a browser); useRefSummaries is the React hook over the shared store.
import { formatRef, refKey } from '@storyforge/format/story-ref';
import { useEffect, useState } from 'react';

export const REFS_BATCH = 50;
export const REFS_TTL_MS = 60_000;
const ERROR_TTL_MS = 5_000;

/** @typedef {{ ref: string, state: 'ok' | 'archived' | 'missing', kind: string, id: string, title: string | null, summary: string, facts?: Record<string, any> }} RefSummary */

/** Split a list into runs of at most `size`. @template T @param {T[]} list @param {number} size @returns {T[][]} */
export function chunk(list, size = REFS_BATCH) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Group refs by book (one request names one book), drop repeats, and cut each group into batches of at most `size`. @param {{ kind: string, bookId: string, id: string }[]} refs @returns {{ bookId: string, refs: { kind: string, bookId: string, id: string }[] }[]} */
export function planBatches(refs, size = REFS_BATCH) {
  /** @type {Map<string, Map<string, any>>} */
  const byBook = new Map();
  for (const r of refs) {
    if (!byBook.has(r.bookId)) byBook.set(r.bookId, new Map());
    byBook.get(r.bookId)?.set(refKey(r), r);
  }
  const out = [];
  for (const [bookId, m] of byBook) for (const part of chunk([...m.values()], size)) out.push({ bookId, refs: part });
  return out;
}

/** The summary standing in for an object the server could not give (gone, or the member has no access). @param {{ kind: string, id: string }} ref @returns {RefSummary} */
export const missingSummary = (ref) => ({ ref: `${ref.kind}:${ref.id}`, state: 'missing', kind: ref.kind, id: ref.id, title: null, summary: '' });

/**
 * The default network call: GET /api/books/:b/refs?ids=... A 403 or 404 is "missing" (returns null); any other failure throws.
 * @param {string} bookId @param {string[]} texts "<kind>:<id>" @returns {Promise<RefSummary[] | null>}
 */
export async function fetchRefs(bookId, texts) {
  const res = await fetch(`/api/books/${encodeURIComponent(bookId)}/refs?ids=${texts.join(',')}`, { headers: { accept: 'application/json' } });
  if (res.status === 403 || res.status === 404) return null;
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const json = await res.json();
  return Array.isArray(json?.refs) ? json.refs : [];
}

/**
 * @param {{ fetchRefs?: typeof fetchRefs, now?: () => number, ttl?: number, schedule?: (run: () => void) => void, batch?: number }} [options]
 */
export function createRefStore({ fetchRefs: load = fetchRefs, now = Date.now, ttl = REFS_TTL_MS, schedule = (run) => void setTimeout(run, 0), batch = REFS_BATCH } = {}) {
  /** @type {Map<string, { value: RefSummary, expires: number }>} */
  const cache = new Map();
  /** @type {Set<string>} */
  const inflight = new Set();
  /** @type {Map<string, any>} */
  let pending = new Map();
  let scheduled = false;
  /** @type {Set<() => void>} */
  const listeners = new Set();
  const notify = () => listeners.forEach((fn) => fn());

  /** The cached summary of a ref, and whether it is still fresh; undefined when never loaded. @param {{ kind: string, bookId: string, id: string }} ref */
  function get(ref) {
    const e = cache.get(refKey(ref));
    return e ? { value: e.value, fresh: e.expires > now() } : undefined;
  }

  async function flush() {
    scheduled = false;
    const refs = [...pending.values()];
    pending = new Map();
    await Promise.all(
      planBatches(refs, batch).map(async ({ bookId, refs: part }) => {
        const keys = part.map(refKey);
        let results = null;
        let failed = false;
        try {
          results = await load(bookId, part.map(formatRef));
        } catch {
          failed = true;
        }
        const at = now();
        part.forEach((ref, i) => {
          let value = missingSummary(ref);
          if (results) {
            const hit = results.length === part.length ? results[i] : results.find((r) => r?.kind === ref.kind && r?.id === ref.id);
            if (hit && typeof hit === 'object') value = hit;
          }
          cache.set(keys[i], { value, expires: at + (failed ? Math.min(ERROR_TTL_MS, ttl) : ttl) });
          inflight.delete(keys[i]);
        });
      }),
    );
    notify();
  }

  /** Ask for refs: those fresh or already on their way are skipped; the rest go out together at the next tick. @param {{ kind: string, bookId: string, id: string }[]} refs */
  function request(refs) {
    let added = false;
    for (const ref of refs) {
      const key = refKey(ref);
      if (inflight.has(key) || get(ref)?.fresh) continue;
      inflight.add(key);
      pending.set(key, ref);
      added = true;
    }
    if (added && !scheduled) {
      scheduled = true;
      schedule(() => void flush());
    }
  }

  /** @param {() => void} fn @returns {() => void} */
  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  return { get, request, subscribe, flush, clear: () => cache.clear(), pendingCount: () => pending.size, inflightCount: () => inflight.size };
}

export const sharedRefStore = createRefStore();

/**
 * Summaries for refs: a Map refKey -> the summary, or 'loading' until it arrives (a missing object is a summary with state 'missing').
 * @param {string | null} bookId (kept for call-site clarity; each ref carries its own book) @param {({ kind: string, bookId: string, id: string } | null | undefined)[]} refs
 * @returns {Map<string, RefSummary | 'loading'>}
 */
export function useRefSummaries(bookId, refs, store = sharedRefStore) {
  const [, setTick] = useState(0);
  const list = refs.filter((r) => r && (bookId === null || r.bookId === bookId));
  const signature = list.map(refKey).join('\n');
  useEffect(() => {
    const off = store.subscribe(() => setTick((t) => t + 1));
    store.request(list);
    return off;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `list` is covered by `signature`
  }, [signature, store]);
  /** @type {Map<string, RefSummary | 'loading'>} */
  const out = new Map();
  for (const r of list) out.set(refKey(r), store.get(r)?.value ?? 'loading');
  return out;
}
