// Pure logic for the Connections panel, the pinned list and the basket: link rows, de-duplication, the 20-row cap, the slug -> id step,
// the progress line and the "copy as list" text. No React, no DOM.
import { makeRef, parseRef, validRefId } from '@storyforge/format/story-ref';
import { refHref, refKindOf } from './ref-href.js';

export const LIST_CAP = 20;
const ID_FORM = /^[a-z]+_[0-9A-Z]{26}$/;

/** A StoryRef for an index kind and id, or null (no ref for the kind, or an invalid id). @param {unknown} indexKind @param {string} bookId @param {unknown} id */
export function rowRef(indexKind, bookId, id) {
  const kind = refKindOf(indexKind);
  if (!kind || typeof id !== 'string' || !validRefId(kind, id)) return null;
  try {
    return makeRef(kind, bookId, id);
  } catch {
    return null;
  }
}

/**
 * The id to ask the link reads about. Backlinks match by id only, so a selection that came from a slug (?entry=<slug>) is resolved through its
 * ref summary first: the real id, or null while that is still loading (or when the object does not exist).
 * @param {{ kind: string, id: string }} selection @param {{ state?: string, id?: string } | 'loading' | undefined} summary @returns {string | null}
 */
export function linkTargetId(selection, summary) {
  if (ID_FORM.test(selection.id)) return selection.id;
  if (summary && summary !== 'loading' && summary.state !== 'missing' && typeof summary.id === 'string') return summary.id;
  return null;
}

/**
 * @typedef {{ key: string, kind: 'link' | 'text' | 'archived' | 'broken', title: string, raw: string, ref: any, sourceRef: any, note: string | null }} LinkRow
 * Turn the rows of one direction into display rows, one per target (outlinks) or per source (backlinks).
 * `kind`: 'link' (a ref with a page), 'text' (no ref or no page, or another book), 'archived' (no link), 'broken' (the raw text, and a way to open the SOURCE).
 * @param {any[]} rows @param {'out' | 'back'} direction @param {string} bookId
 * @returns {LinkRow[]}
 */
export function linkRows(rows, direction, bookId) {
  const seen = new Set();
  /** @type {LinkRow[]} */
  const out = [];
  const outgoing = direction === 'out';
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r !== 'object') continue;
    const id = outgoing ? r.target_id : r.src_id;
    const raw = typeof r.raw === 'string' ? r.raw : '';
    const key = typeof id === 'string' && id !== '' ? `id:${id}` : `raw:${raw}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const titleOf = outgoing ? r.target_title : r.src_title;
    const title = typeof titleOf === 'string' && titleOf !== '' ? titleOf : raw !== '' ? raw : typeof id === 'string' ? id : 'Untitled';
    const ref = rowRef(outgoing ? r.target_kind : r.src_kind, bookId, id);
    const sourceRef = rowRef(r.src_kind, bookId, r.src_id);
    /** @type {LinkRow['kind']} */
    let kind;
    let note = null;
    switch (r.resolution) {
      case 'broken':
      case 'wrong_kind':
        kind = 'broken';
        note = 'broken link';
        break;
      case 'archived':
        kind = 'archived';
        note = 'archived';
        break;
      case 'cross_book':
        kind = 'text';
        note = 'another book';
        break;
      default:
        kind = ref && refHref(ref) ? 'link' : 'text';
    }
    out.push({ key, kind, title: kind === 'broken' ? raw || title : title, raw, ref: kind === 'link' ? ref : null, sourceRef, note });
  }
  return out;
}

/** The first `cap` rows, or all when expanded. @template T @param {T[]} items @param {boolean} expanded */
export const capRows = (items, expanded, cap = LIST_CAP) => (expanded || items.length <= cap ? items : items.slice(0, cap));

/**
 * What a link read gave: 'ready' with rows, 'not_ready' (503), or 'error'. A 403 or 404 is an empty list.
 * @param {string} bookId @param {'outlinks' | 'backlinks'} which @param {string} id @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ status: 'ready' | 'not_ready' | 'error', rows: any[] }>}
 */
export async function loadLinks(bookId, which, id, fetchImpl = fetch) {
  try {
    const res = await fetchImpl(`/api/books/${encodeURIComponent(bookId)}/${which}/${encodeURIComponent(id)}`, { headers: { accept: 'application/json' } });
    if (res.status === 503) return { status: 'not_ready', rows: [] };
    if (res.status === 403 || res.status === 404) return { status: 'ready', rows: [] };
    if (!res.ok) return { status: 'error', rows: [] };
    const json = await res.json();
    return { status: 'ready', rows: Array.isArray(json) ? json : [] };
  } catch {
    return { status: 'error', rows: [] };
  }
}

/** "Today: 412 words" or "Today: 412 words · goal 500"; null when there is nothing to show. @param {any} activity */
export function progressLine(activity) {
  const net = activity?.today?.net;
  if (typeof net !== 'number' || !Number.isFinite(net)) return null;
  const goal = typeof activity.goal === 'number' && activity.goal > 0 ? activity.goal : null;
  return `Today: ${net} ${net === 1 ? 'word' : 'words'}${goal ? ` · goal ${goal}` : ''}`;
}

const escapeTitle = (/** @type {string} */ t) => t.replace(/\s+/g, ' ').trim().replace(/[\\[\]]/g, (c) => `\\${c}`);
const escapeUrl = (/** @type {string} */ u) => u.replace(/</g, '%3C').replace(/>/g, '%3E').replace(/\s/g, '%20');

/**
 * The basket as a Markdown list, one `- [Title](<absolute app URL>)` line per item that has a page. `titles` maps ref text to a title (the stored label is the fallback).
 * @param {{ ref: string, label: string }[]} items @param {string} bookId @param {string} origin @param {Map<string, string>} [titles]
 */
export function basketMarkdown(items, bookId, origin, titles = new Map()) {
  const lines = [];
  for (const item of items) {
    const ref = parseRef(item.ref, bookId);
    const href = ref ? refHref(ref) : null;
    if (!href) continue;
    const title = titles.get(item.ref) || item.label || item.ref;
    lines.push(`- [${escapeTitle(title)}](<${escapeUrl(`${origin.replace(/\/+$/, '')}${href}`)}>)`);
  }
  return lines.join('\n');
}

/**
 * Copy text through the clipboard API; says what happened in words for a status line.
 * @param {string} text @param {number} count @param {{ clipboard?: { writeText: (t: string) => Promise<void> } } | undefined} nav
 * @returns {Promise<{ ok: boolean, message: string }>}
 */
export async function copyText(text, count, nav) {
  try {
    if (!nav?.clipboard?.writeText) return { ok: false, message: 'Could not copy: the clipboard is not available here.' };
    await nav.clipboard.writeText(text);
    return { ok: true, message: `Copied ${count} ${count === 1 ? 'item' : 'items'}` };
  } catch (e) {
    return { ok: false, message: `Could not copy: ${e instanceof Error && e.message ? e.message : 'the clipboard refused'}.` };
  }
}
