// The Review queue's projections (v3 Phase 4). Pure: the page fetches three existing lists and these functions turn them into one list of items, filters and counts.
// Nothing here writes; every item links to the page where it is acted on.
import { makeRef } from '@storyforge/format/story-ref';
import { continuityHref, ruleName } from '../continuity/model.js';
import { tasksPageHref } from '../tasks/model.js';
import { suggestionTargetHref } from '../workspace/model.js';
import { sourceBadge, toProposal } from './proposal.js';

const enc = encodeURIComponent;

export const SOURCES = ['continuity', 'suggestion', 'task'];
export const SEVERITIES = ['error', 'warning', 'info'];
export const SOURCE_LABEL = { continuity: 'Continuity', suggestion: 'Suggestion', task: 'Task' };
export const SEVERITY_LABEL = { error: 'Error', warning: 'Warning', info: 'Info' };
/** Plain-text icons (the page draws them aria-hidden next to the word, so severity never relies on colour alone). */
export const SEVERITY_ICON = { error: '✖', warning: '▲', info: '●' };
/** The words used when a source cannot be loaded. */
export const SOURCE_ERROR = { continuity: 'Continuity could not be loaded', suggestion: 'Suggestions could not be loaded', task: 'Tasks could not be loaded' };
export const SOURCE_PLURAL = { continuity: 'Continuity findings', suggestion: 'Suggestions', task: 'Revision tasks' };
/** Where style and grammar checks run (they are produced on demand, never by the queue). @param {string} bookId */
export const styleHref = (bookId) => `/books/${enc(bookId)}/style`;

const SEVERITY_RANK = { error: 0, warning: 1, info: 2 };
const text = (v) => (typeof v === 'string' ? v : '');

/** A StoryRef for a kind and id, or null when it is not a valid ref (never throws). @param {string} kind @param {string} bookId @param {unknown} id */
function tryRef(kind, bookId, id) {
  if (typeof id !== 'string' || id === '') return null;
  try {
    return makeRef(/** @type {any} */ (kind), bookId, id);
  } catch {
    return null;
  }
}

/** @param {string} bookId @param {{ findings?: any[] } | null | undefined} result GET /continuity */
export function continuityItems(bookId, result) {
  return (result?.findings ?? []).map((f) => {
    const kind = f?.subject?.kind;
    return {
      key: `continuity:${f.fingerprint}`,
      source: /** @type {const} */ ('continuity'),
      severity: SEVERITIES.includes(f.severity) ? f.severity : 'info',
      title: text(f.title) || ruleName(text(f.rule)),
      detail: [ruleName(text(f.rule)), text(f.message)].filter(Boolean).join(': '),
      target: kind === 'entry' || kind === 'thread' || kind === 'event' || kind === 'scene' ? tryRef(kind, bookId, f.subject.id) : null,
      targetLabel: text(f?.subject?.name) || text(f?.subject?.slug) || text(f?.subject?.id),
      href: continuityHref(bookId, { finding: f.fingerprint }),
      status: 'open',
    };
  });
}

/** @param {string} bookId @param {{ suggestions?: any[] } | null | undefined} result GET /suggestions?state=open */
export function suggestionItems(bookId, result) {
  return (result?.suggestions ?? []).map((s) => {
    const what = s.target_title || s.target_path || 'a document';
    const n = Number(s.pending) || 0;
    return {
      key: `suggestion:${s.id}`,
      suggestionId: String(s.id),
      badge: sourceBadge(toProposal(s, bookId)),
      source: /** @type {const} */ ('suggestion'),
      severity: null,
      title: `Suggestion for ${what}`,
      detail: text(s.rationale) || `${n} ${n === 1 ? 'change' : 'changes'} waiting for your decision`,
      target: suggestionTargetHref(bookId, s) ? tryRef(s.target_kind, bookId, s.target) : null,
      targetLabel: what,
      href: continuityHref(bookId, { suggestion: s.id }),
      status: 'open',
    };
  });
}

/** @param {string} bookId @param {...({ tasks?: any[] } | null | undefined)} results GET /tasks?status=open and ?status=doing (a task listed twice is kept once) */
export function taskItems(bookId, ...results) {
  const seen = new Set();
  const out = [];
  for (const t of results.flatMap((r) => r?.tasks ?? [])) {
    if (seen.has(t.id) || (t.status !== 'open' && t.status !== 'doing')) continue;
    seen.add(t.id);
    const from = t.source?.kind === 'continuity' ? 'From a continuity finding' : t.source?.kind === 'check' ? 'From a check' : '';
    out.push({
      key: `task:${t.id}`,
      source: /** @type {const} */ ('task'),
      severity: null,
      title: text(t.title) || 'Untitled task',
      detail: [t.status === 'doing' ? 'In progress' : 'Open', from].filter(Boolean).join('. '),
      target: null,
      targetLabel: '',
      href: tasksPageHref(bookId, t.id),
      status: t.status,
    });
  }
  return out;
}

/** Sort: severity (errors first, no severity last), then source, then title. @param {any[]} items */
export function sortItems(items) {
  const rank = (i) => (i.severity === null ? 3 : (SEVERITY_RANK[i.severity] ?? 3));
  return [...items].sort((a, b) => rank(a) - rank(b) || SOURCES.indexOf(a.source) - SOURCES.indexOf(b.source) || a.title.localeCompare(b.title) || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * All items, sorted. A source that is not given (module off, or not loaded) contributes nothing.
 * @param {string} bookId @param {{ continuity?: any, suggestions?: any, tasks?: any[] }} sources `tasks` is the list of task responses
 */
export function buildQueue(bookId, { continuity, suggestions, tasks } = {}) {
  return sortItems([...(continuity ? continuityItems(bookId, continuity) : []), ...(suggestions ? suggestionItems(bookId, suggestions) : []), ...(tasks ? taskItems(bookId, ...tasks) : [])]);
}

/**
 * Filters: `source` and `severity` are lists of what to keep (empty = all). Items without a severity (suggestions, tasks) are not narrowed by the severity filter.
 * @param {any[]} items @param {{ source?: string[], severity?: string[] }} [filter]
 */
export function filterItems(items, { source = [], severity = [] } = {}) {
  return items.filter((i) => (source.length === 0 || source.includes(i.source)) && (severity.length === 0 || i.severity === null || severity.includes(i.severity)));
}

/** Counts of all items (before filters): per source and per severity. @param {any[]} items */
export function countItems(items) {
  const bySource = { continuity: 0, suggestion: 0, task: 0 };
  const bySeverity = { error: 0, warning: 0, info: 0 };
  for (const i of items) {
    bySource[i.source] += 1;
    if (i.severity) bySeverity[i.severity] += 1;
  }
  return { total: items.length, bySource, bySeverity };
}

/** "5 items: 2 errors, 1 warning, 1 suggestion, 1 task" (only the non-zero parts). @param {any[]} items */
export function summaryText(items) {
  const c = countItems(items);
  const part = (n, one, many) => (n > 0 ? `${n} ${n === 1 ? one : many}` : '');
  const parts = [
    part(c.bySeverity.error, 'error', 'errors'),
    part(c.bySeverity.warning, 'warning', 'warnings'),
    part(c.bySeverity.info, 'note', 'notes'),
    part(c.bySource.suggestion, 'suggestion', 'suggestions'),
    part(c.bySource.task, 'task', 'tasks'),
  ].filter(Boolean);
  return `${c.total} ${c.total === 1 ? 'item' : 'items'}${parts.length ? `: ${parts.join(', ')}` : ''}`;
}

/** @param {string} search the query string @returns {{ source: string[], severity: string[] }} known values only, in a fixed order */
export function parseQueueSearch(search = '') {
  const q = new URLSearchParams(search);
  const pick = (name, known) => known.filter((k) => q.getAll(name).flatMap((v) => v.split(',')).includes(k));
  return { source: pick('source', SOURCES), severity: pick('severity', SEVERITIES) };
}

/** The query string (with "?", or "") for a filter; a list that is empty or holds everything is left out. @param {{ source?: string[], severity?: string[] }} filter */
export function queueSearch({ source = [], severity = [] } = {}) {
  const p = new URLSearchParams();
  if (source.length > 0 && source.length < SOURCES.length) for (const s of SOURCES.filter((k) => source.includes(k))) p.append('source', s);
  if (severity.length > 0 && severity.length < SEVERITIES.length) for (const s of SEVERITIES.filter((k) => severity.includes(k))) p.append('severity', s);
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** The new list of kept values after one checkbox is toggled (an empty list means "all", so it is expanded first; unchecking the last one goes back to all). @param {string[]} current @param {string[]} all @param {string} value @param {boolean} on */
export function toggleValue(current, all, value, on) {
  const base = current.length === 0 ? all : current;
  const next = all.filter((k) => (k === value ? on : base.includes(k)));
  return next.length === all.length || next.length === 0 ? [] : next;
}

/** Plain words for why one suggestion in a batch was not decided, by the server's code (else the server's message). @param {{ code?: string, message?: string }} r */
export function batchReason(r) {
  const words = {
    SUGGESTION_STALE: 'The text changed since this was suggested',
    ALREADY_DECIDED: 'It was already decided',
    TARGET_MISSING: 'The text it was for is no longer in the book',
    NOT_FOUND: 'It could not be found any more',
  };
  return words[/** @type {string} */ (r?.code)] ?? (text(r?.message) || 'It could not be decided');
}

/**
 * What a batch did, for the status line: counts, and one line per suggestion that did not go through.
 * @param {'accept' | 'decline'} decision @param {{ id: string, ok: boolean, code?: string, message?: string }[]} results @param {Record<string, string>} [titles] id -> row title
 * @returns {{ headline: string, failed: { id: string, title: string, reason: string }[] }}
 */
export function batchSummary(decision, results, titles = {}) {
  const done = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).map((r) => ({ id: r.id, title: titles[r.id] ?? r.id, reason: batchReason(r) }));
  const verb = decision === 'accept' ? 'Accepted' : 'Declined';
  const headline = `${verb} ${done} of ${results.length} ${results.length === 1 ? 'suggestion' : 'suggestions'}${failed.length ? `. ${failed.length} could not be ${decision === 'accept' ? 'accepted' : 'declined'}:` : '.'}`;
  return { headline, failed };
}

/** POST: accept or decline several suggestions, each on its own. @param {string} bookId @param {string[]} ids @param {'accept' | 'decline'} decision */
export const batchRequest = (bookId, ids, decision) => ({ method: /** @type {const} */ ('POST'), url: `/api/books/${enc(bookId)}/suggestions/batch`, body: { ids, decision } });
