// Palette object search: find the book's scenes, Codex entries, threads, events and notes through GET /api/search, as palette rows.
// The pure parts (url, rows, reducer, scheduler) are exported for tests; the hook is thin glue around them.
import { makeRef } from '@storyforge/format/story-ref';
import { useEffect, useReducer } from 'react';
import { refHref, refKindOf } from './ref-href.js';

export const OBJECT_GROUP = 'In this book';
export const SEARCH_DEBOUNCE_MS = 150;
export const SEARCH_LIMIT = 8;
export const MIN_QUERY_LENGTH = 2;
const KINDS = 'scene,entry,thread,event,doc,research';
const DETAIL_MAX = 120;

const KIND_LABELS = { scene: 'Scene', entry: 'Codex entry', thread: 'Thread', event: 'Event', note: 'Note' };

/** The search url for a book and a query, or null when there is nothing to search yet. @param {string | null | undefined} bookId @param {string} query */
export function searchUrl(bookId, query) {
  const q = typeof query === 'string' ? query.trim().slice(0, 200) : '';
  if (typeof bookId !== 'string' || bookId === '' || q.length < MIN_QUERY_LENGTH) return null;
  return `/api/search?book=${encodeURIComponent(bookId)}&q=${encodeURIComponent(q)}&limit=${SEARCH_LIMIT}&kinds=${KINDS}`;
}

/** Plain text from a search snippet: any <mark>/tag or [highlight] markers removed, whitespace collapsed, at most 120 characters. @param {unknown} s */
export function cleanSnippet(s) {
  const text = String(s ?? '')
    .replace(/<\/?[A-Za-z][^>]*>/g, '')
    // wiki-links read as their label: [[slug|Label]] -> Label, [[slug]] -> slug (a cut-off link at either end is dropped)
    .replace(/\[\[[^\]|]*\|([^\]]*)\]\]/g, '$1')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/\[\[[^\]]*$|^[^[]*\]\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > DETAIL_MAX ? `${text.slice(0, DETAIL_MAX - 1).trimEnd()}…` : text;
}

/**
 * Palette rows for search hits (group "In this book"). Skips archived hits, hits from another book, kinds with no ref and ids that make no ref.
 * @param {Array<{ book_id?: string, id?: string, kind?: string, title?: string, path?: string, snippet?: string }> | null | undefined} hits
 * @param {string} bookId
 */
export function objectRows(hits, bookId) {
  if (!Array.isArray(hits) || typeof bookId !== 'string' || bookId === '') return [];
  const rows = [];
  const seen = new Set();
  for (const hit of hits) {
    if (!hit || typeof hit.id !== 'string' || hit.book_id !== bookId) continue;
    if (typeof hit.path === 'string' && hit.path.startsWith('archive/')) continue;
    const kind = refKindOf(hit.kind);
    if (kind === null || !(kind in KIND_LABELS)) continue;
    let href;
    try {
      href = refHref(makeRef(kind, bookId, hit.id));
    } catch {
      continue;
    }
    if (href === null) continue;
    let optionId = `cmdk-obj-${kind}-${hit.id.replace(/[^A-Za-z0-9_-]/g, '-')}`;
    while (seen.has(optionId)) optionId += '-x';
    seen.add(optionId);
    const snippet = cleanSnippet(hit.snippet);
    const title = typeof hit.title === 'string' ? hit.title.trim() : '';
    rows.push({
      optionId,
      id: `${kind}:${hit.id}`,
      label: title === '' ? 'Untitled' : title,
      group: OBJECT_GROUP,
      enabled: true,
      detail: snippet === '' ? KIND_LABELS[kind] : `${KIND_LABELS[kind]} · ${snippet}`,
      href,
    });
  }
  return rows;
}

/** The status line read out politely: nothing, "Searching…" or "N results". @param {boolean} active @param {boolean} loading @param {number} count */
export function statusText(active, loading, count) {
  if (!active) return '';
  if (loading) return 'Searching…';
  return `${count} ${count === 1 ? 'result' : 'results'}`;
}

/** @typedef {{ key: string | null, hits: any[], error: boolean, settled: boolean }} SearchState */
/** @type {SearchState} */
export const initialSearchState = { key: null, hits: [], error: false, settled: false };

/** Reduce search events. A result or failure for a key other than the one last started is stale and ignored. @param {SearchState} state @param {any} action @returns {SearchState} */
export function searchReducer(state, action) {
  switch (action.type) {
    case 'start':
      return state.key === action.key ? state : { key: action.key, hits: [], error: false, settled: false };
    case 'done':
      return action.key === state.key ? { key: state.key, hits: Array.isArray(action.hits) ? action.hits : [], error: false, settled: true } : state;
    case 'fail':
      return action.key === state.key ? { key: state.key, hits: [], error: true, settled: true } : state;
    default:
      return state;
  }
}

/**
 * Debounce a search: after `delay` run `fetchHits(url, signal)` and dispatch done/fail for `url`. The returned cancel clears the timer and aborts the request.
 * Timers are injectable for tests.
 * @param {{ url: string, delay?: number, fetchHits: (url: string, signal: AbortSignal) => Promise<any[]>, dispatch: (a: any) => void, setTimer?: Function, clearTimer?: Function }} o
 */
export function scheduleSearch({ url, delay = SEARCH_DEBOUNCE_MS, fetchHits, dispatch, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const ctrl = new AbortController();
  const timer = setTimer(() => {
    fetchHits(url, ctrl.signal).then(
      (hits) => {
        if (!ctrl.signal.aborted) dispatch({ type: 'done', key: url, hits });
      },
      (e) => {
        if (!ctrl.signal.aborted && e?.name !== 'AbortError') dispatch({ type: 'fail', key: url });
      },
    );
  }, delay);
  return () => {
    clearTimer(timer);
    ctrl.abort();
  };
}

async function fetchHits(url, signal) {
  const res = await fetch(url, { signal, headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Request failed (${res.status})`);
  const json = await res.json();
  return Array.isArray(json) ? json : [];
}

/**
 * Search the book's objects as the user types. Fewer than two characters or no book: nothing is fetched.
 * @param {string | null | undefined} bookId @param {string} query
 * @returns {{ hits: any[], loading: boolean, error: boolean, active: boolean }}
 */
export function useObjectSearch(bookId, query) {
  return useHits(searchUrl(bookId, query));
}

/** Library-wide content matches share the book search’s cancellation and stale-result guards. */
export function useLibrarySearch(query) {
  const q = query.trim().slice(0, 200);
  return useHits(q.length < MIN_QUERY_LENGTH ? null : `/api/search?q=${encodeURIComponent(q)}&limit=${SEARCH_LIMIT}`);
}

export function libraryRows(hits) {
  const rows = [];
  const seen = new Set();
  for (const hit of hits) {
    if (!hit?.book_id) continue;
    const [row] = objectRows([hit], hit.book_id);
    if (!row || seen.has(row.href)) continue;
    seen.add(row.href);
    rows.push({ ...row, group: 'Library results', optionId: `cmdk-library-${rows.length}` });
  }
  return rows;
}

function useHits(url) {
  const [state, dispatch] = useReducer(searchReducer, initialSearchState);
  useEffect(() => {
    if (url === null) return undefined;
    dispatch({ type: 'start', key: url });
    return scheduleSearch({ url, fetchHits, dispatch });
  }, [url]);
  return {
    hits: url !== null && state.key === url ? state.hits : [],
    loading: url !== null && !(state.key === url && state.settled === true),
    error: url !== null && state.key === url && state.error,
    active: url !== null,
  };
}
