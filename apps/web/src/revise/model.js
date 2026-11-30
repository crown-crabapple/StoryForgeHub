// The Review queue's projections (v3 Phase 4). Pure: the page fetches existing lists and these functions turn them into one list of items, filters and counts.
// Nothing here writes; every item links to the page where it is acted on.
// Studio layout (editorial studio): items also carry a derived id label (S-3, C-12, T-4), the detail the right-hand panels draw, and whether they are resolved.
import { makeRef } from '@storyforge/format/story-ref';
import { sceneHref } from '../codex/model.js';
import { RULE_INFO, continuityHref, ruleName, sourceHref, sourceLabel } from '../continuity/model.js';
import { refHref } from '../platform/ref-href.js';
import { STATUS_LABEL } from '../suggestions/model.js';
import { tasksPageHref } from '../tasks/model.js';
import { suggestionTargetHref } from '../workspace/model.js';
import { sourceBadge, toProposal } from './proposal.js';

const enc = encodeURIComponent;

export const SOURCES = ['continuity', 'suggestion', 'task'];
export const SEVERITIES = ['error', 'warning', 'info'];
export const SOURCE_LABEL = { continuity: 'Continuity', suggestion: 'Suggestion', task: 'Task' };
export const SEVERITY_LABEL = { error: 'Error', warning: 'Warning', info: 'Info' };
/** The priority words of the studio design for the existing severities. */
export const PRIORITY_LABEL = { error: 'High', warning: 'Medium', info: 'Low' };
/** The short prefix of an item's derived id label. */
export const ID_PREFIX = { continuity: 'C', suggestion: 'S', task: 'T' };
/** The tabs of the list, in order. */
export const TABS = ['open', 'resolved', 'all'];
export const TAB_LABEL = { open: 'Open', resolved: 'Resolved', all: 'All' };
/** Plain-text icons (the page draws them aria-hidden next to the word, so severity never relies on colour alone). */
export const SEVERITY_ICON = { error: '✖', warning: '▲', info: '●' };
/** The words used when a source cannot be loaded. */
export const SOURCE_ERROR = { continuity: 'Continuity could not be loaded', suggestion: 'Suggestions could not be loaded', task: 'Tasks could not be loaded' };
export const SOURCE_PLURAL = { continuity: 'Continuity findings', suggestion: 'Suggestions', task: 'Revision tasks' };
/** Where style and grammar checks run (they are produced on demand, never by the queue). @param {string} bookId */
export const styleHref = (bookId) => `/books/${enc(bookId)}/style`;
/** The Review queue page of a book. @param {string} bookId */
export const queuePath = (bookId) => `/books/${enc(bookId)}/queue`;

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

/** One link per document a finding names (its subject, then its sources), once each. @param {string} bookId @param {any} f */
function findingLinks(bookId, f) {
  const seen = new Set();
  const out = [];
  const add = (kind, id, label, source) => {
    if (typeof id !== 'string' || id === '' || seen.has(`${kind}:${id}`)) return;
    seen.add(`${kind}:${id}`);
    out.push({ label: label || id, href: sourceHref(bookId, { ...source, kind, id }) });
  };
  if (f?.subject) add(f.subject.kind, f.subject.id, text(f.subject.name) || text(f.subject.slug), f.subject);
  for (const s of f?.sources ?? []) add(s.kind, s.id, text(s.heading), s);
  return out;
}

/** @param {string} bookId @param {any} f one finding of GET /continuity @param {{ resolved?: boolean }} [opts] */
function continuityItem(bookId, f, { resolved = false } = {}) {
  const kind = f?.subject?.kind;
  const sources = Array.isArray(f.sources) ? f.sources : [];
  const scene = sources.find((s) => s.kind === 'scene');
  return {
    key: `continuity:${f.fingerprint}`,
    id: String(f.fingerprint),
    source: /** @type {const} */ ('continuity'),
    severity: SEVERITIES.includes(f.severity) ? f.severity : 'info',
    title: text(f.title) || ruleName(text(f.rule)),
    detail: [ruleName(text(f.rule)), text(f.message)].filter(Boolean).join(': '),
    summary: text(f.message),
    hint: text(f.hint),
    explanation: RULE_INFO[f.rule]?.description ?? '',
    evidence: sources.filter((s) => text(s.excerpt) !== '').map((s) => ({ text: s.excerpt, where: sourceLabel(s) })),
    sceneLabel: scene ? text(scene.heading) || text(scene.file) : '',
    sceneHref: scene ? sourceHref(bookId, scene) : null,
    links: findingLinks(bookId, f),
    order: String(f.fingerprint),
    target: kind === 'entry' || kind === 'thread' || kind === 'event' || kind === 'scene' ? tryRef(kind, bookId, f.subject.id) : null,
    targetLabel: text(f?.subject?.name) || text(f?.subject?.slug) || text(f?.subject?.id),
    href: continuityHref(bookId, { finding: f.fingerprint }),
    status: resolved ? 'dismissed' : 'open',
    resolved,
    outcome: resolved ? 'Dismissed' : '',
    raw: f,
  };
}

/** @param {string} bookId @param {{ findings?: any[] } | null | undefined} result GET /continuity */
export function continuityItems(bookId, result) {
  return (result?.findings ?? []).map((f) => continuityItem(bookId, f));
}

/** The dismissed (acknowledged) findings of GET /continuity: its `suppressed` list. @param {string} bookId @param {{ suppressed?: { finding: any }[] } | null | undefined} result */
export function dismissedItems(bookId, result) {
  return (result?.suppressed ?? []).filter((s) => s?.finding).map((s) => continuityItem(bookId, s.finding, { resolved: true }));
}

/** @param {string} bookId @param {any} s one suggestion of GET /suggestions @param {{ resolved?: boolean }} [opts] */
function suggestionItem(bookId, s, { resolved = false } = {}) {
  const what = s.target_title || s.target_path || 'a document';
  const n = Number(s.pending) || 0;
  const target = suggestionTargetHref(bookId, s) ? tryRef(s.target_kind, bookId, s.target) : null;
  const targetHref = target ? refHref(target) : null;
  return {
    key: `suggestion:${s.id}`,
    id: String(s.id),
    suggestionId: String(s.id),
    badge: sourceBadge(toProposal(s, bookId)),
    source: /** @type {const} */ ('suggestion'),
    severity: null,
    title: `Suggestion for ${what}`,
    detail: text(s.rationale) || `${n} ${n === 1 ? 'change' : 'changes'} waiting for your decision`,
    summary: text(s.rationale),
    hint: '',
    explanation: '',
    evidence: [],
    sceneLabel: s.target_title || '',
    sceneHref: s.target_kind === 'scene' && s.target && !s.target_missing ? sceneHref(bookId, s.target) : null,
    links: targetHref ? [{ label: what, href: targetHref }] : [],
    order: `${text(s.created)}|${s.id}`,
    target,
    targetLabel: what,
    href: continuityHref(bookId, { suggestion: s.id }),
    status: resolved ? text(s.status) || 'declined' : 'open',
    resolved,
    outcome: resolved ? (STATUS_LABEL[s.status] ?? text(s.status)) : '',
    raw: s,
  };
}

/** @param {string} bookId @param {{ suggestions?: any[] } | null | undefined} result GET /suggestions?state=open */
export function suggestionItems(bookId, result) {
  return (result?.suggestions ?? []).map((s) => suggestionItem(bookId, s));
}

/** @param {string} bookId @param {{ suggestions?: any[] } | null | undefined} result GET /suggestions?state=decided (accepted, declined or partly decided) */
export function decidedSuggestionItems(bookId, result) {
  return (result?.suggestions ?? []).map((s) => suggestionItem(bookId, s, { resolved: true }));
}

/** @param {string} bookId @param {any} t one task of GET /tasks @param {boolean} resolved */
function taskItem(bookId, t, resolved) {
  const from = t.source?.kind === 'continuity' ? 'From a continuity finding' : t.source?.kind === 'check' ? 'From a check' : '';
  const targets = Array.isArray(t.targets) ? t.targets : [];
  const links = targets.filter((x) => typeof x?.id === 'string' && x.id.startsWith('scene_')).map((x) => ({ label: 'Scene', href: sceneHref(bookId, x.id) }));
  return {
    key: `task:${t.id}`,
    id: String(t.id),
    source: /** @type {const} */ ('task'),
    severity: null,
    title: text(t.title) || 'Untitled task',
    detail: resolved ? ['Done', from].filter(Boolean).join('. ') : [t.status === 'doing' ? 'In progress' : 'Open', from].filter(Boolean).join('. '),
    summary: [from, Array.isArray(t.labels) ? t.labels.join(', ') : ''].filter(Boolean).join('. '),
    hint: '',
    explanation: '',
    evidence: targets.filter((x) => text(x?.quote) !== '').map((x) => ({ text: x.quote, where: x.line ? `Line ${x.line}` : 'Target' })),
    sceneLabel: '',
    sceneHref: links[0]?.href ?? null,
    links,
    order: `${text(t.created)}|${t.id}`,
    target: null,
    targetLabel: '',
    href: tasksPageHref(bookId, t.id),
    status: t.status,
    resolved,
    outcome: resolved ? 'Done' : '',
    raw: t,
  };
}

/** @param {string} bookId @param {...({ tasks?: any[] } | null | undefined)} results GET /tasks?status=open and ?status=doing (a task listed twice is kept once) */
export function taskItems(bookId, ...results) {
  const seen = new Set();
  const out = [];
  for (const t of results.flatMap((r) => r?.tasks ?? [])) {
    if (seen.has(t.id) || (t.status !== 'open' && t.status !== 'doing')) continue;
    seen.add(t.id);
    out.push(taskItem(bookId, t, false));
  }
  return out;
}

/** @param {string} bookId @param {{ tasks?: any[] } | null | undefined} result GET /tasks?status=done */
export function doneTaskItems(bookId, result) {
  return (result?.tasks ?? []).filter((t) => t.status === 'done').map((t) => taskItem(bookId, t, true));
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
 * Open and resolved items together, each with its derived id label (C-1, S-3, T-4: the prefix of its source and its place among all items of that source, oldest first,
 * open and resolved alike, so a label does not change when the item is resolved). A source that is not given adds nothing; a source that cannot list its resolved items
 * simply has none there (suggestions: ?state=decided, findings: the `suppressed` list of GET /continuity, tasks: ?status=done).
 * @param {string} bookId
 * @param {{ continuity?: any, suggestions?: any, tasks?: any[], decided?: any, done?: any }} sources
 * @returns {{ open: any[], resolved: any[], all: any[] }}
 */
export function buildQueueModel(bookId, { continuity, suggestions, tasks, decided, done } = {}) {
  const open = buildQueue(bookId, { continuity, suggestions, tasks });
  const resolved = sortItems([...(continuity ? dismissedItems(bookId, continuity) : []), ...(decided ? decidedSuggestionItems(bookId, decided) : []), ...(done ? doneTaskItems(bookId, done) : [])]);
  const labels = new Map();
  for (const source of SOURCES) {
    const mine = [...open, ...resolved].filter((i) => i.source === source).sort((a, b) => (a.order < b.order ? -1 : a.order > b.order ? 1 : 0));
    mine.forEach((i, n) => labels.set(i.key, `${ID_PREFIX[source]}-${n + 1}`));
  }
  const label = (i) => ({ ...i, label: labels.get(i.key) });
  const o = open.map(label);
  const r = resolved.map(label);
  return { open: o, resolved: r, all: [...o, ...r] };
}

/** The items of one tab. @param {{ open: any[], resolved: any[] }} model @param {string} tab 'open' | 'resolved' | 'all' */
export function tabItems(model, tab) {
  return tab === 'resolved' ? model.resolved : tab === 'all' ? [...model.open, ...model.resolved] : model.open;
}

/** The tab named by the URL's ?tab= (open when absent or unknown). @param {string | null | undefined} v */
export const normalizeTab = (v) => (TABS.includes(/** @type {string} */ (v)) ? /** @type {string} */ (v) : 'open');

/** The tab counts of the list ("Open (N)", "Resolved (N)", "All (N)") for the items a filter keeps. @param {{ open: any[], resolved: any[] }} model @param {{ source?: string[], severity?: string[] }} [filter] */
export function tabCounts(model, filter = {}) {
  const open = filterItems(model.open, filter).length;
  const resolved = filterItems(model.resolved, filter).length;
  return { open, resolved, all: open + resolved };
}

/**
 * The stat tiles of the page header, from real counts: open overall, suggestions, findings (with the errors / warnings split), tasks, resolved.
 * Only sources that are on get a tile. @param {{ open: any[], resolved: any[] }} model @param {string[]} [active] the sources that are on
 */
export function statTiles(model, active = SOURCES) {
  const c = countItems(model.open);
  const resolvedBy = { continuity: 0, suggestion: 0, task: 0 };
  for (const i of model.resolved) resolvedBy[i.source] += 1;
  const doing = model.open.filter((i) => i.source === 'task' && i.status === 'doing').length;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const tiles = [{ key: 'open', label: 'Open', value: c.total, meta: `across ${plural(active.length, 'source', 'sources')}` }];
  if (active.includes('suggestion')) tiles.push({ key: 'suggestion', label: 'Suggestions open', value: c.bySource.suggestion, meta: 'waiting for a decision' });
  if (active.includes('continuity')) tiles.push({ key: 'continuity', label: 'Findings open', value: c.bySource.continuity, meta: `${plural(c.bySeverity.error, 'error', 'errors')}, ${plural(c.bySeverity.warning, 'warning', 'warnings')}` });
  if (active.includes('task')) tiles.push({ key: 'task', label: 'Tasks open', value: c.bySource.task, meta: `${doing} in progress` });
  tiles.push({ key: 'resolved', label: 'Resolved', value: model.resolved.length, meta: `${plural(resolvedBy.suggestion, 'suggestion', 'suggestions')}, ${plural(resolvedBy.continuity, 'finding', 'findings')}, ${plural(resolvedBy.task, 'task', 'tasks')}` });
  return tiles;
}

/** The item with this key (`<source>:<id>`), or null. @param {any[]} items @param {string | null | undefined} key */
export const findItem = (items, key) => (key ? (items.find((i) => i.key === key) ?? null) : null);

/**
 * The item to select after `key` was dealt with: the next open item in list order, else the nearest one before it, else null.
 * @param {any[]} list the open items as shown @param {string} key the item that was just dealt with
 */
export function nextItemKey(list, key) {
  const at = list.findIndex((i) => i.key === key);
  const rest = at < 0 ? list : [...list.slice(at + 1), ...list.slice(0, at).reverse()];
  return rest.find((i) => !i.resolved)?.key ?? null;
}

/** Words in a text (runs of non-space characters). @param {string} s */
export function wordCount(s) {
  const t = text(s).trim();
  return t === '' ? 0 : t.split(/\s+/).length;
}

/** "1 word" / "12 words". @param {number} n */
export const wordsLabel = (n) => `${n} ${n === 1 ? 'word' : 'words'}`;

/**
 * The two sides of the "Proposed revision" panel for one suggestion (GET /suggestions/:id): the original and the suggested text of its hunks (the pending ones; all of them
 * when none is pending), joined by a blank line, with their word counts.
 * @param {{ hunks?: { status: string, originalLines?: string[], newLines?: string[] }[] } | null | undefined} suggestion
 * @returns {{ original: string, suggested: string, originalWords: number, suggestedWords: number, hunks: number }}
 */
export function proposalSides(suggestion) {
  const all = suggestion?.hunks ?? [];
  const pending = all.filter((h) => h.status === 'pending');
  const used = pending.length > 0 ? pending : all;
  const original = used.map((h) => (h.originalLines ?? []).join('\n')).join('\n\n');
  const suggested = used.map((h) => (h.newLines ?? []).join('\n')).join('\n\n');
  return { original, suggested, originalWords: wordCount(original), suggestedWords: wordCount(suggested), hunks: used.length };
}

/**
 * Previous / next among the open suggestions as listed: the position (1-based) of `key` and the keys either side (null at the ends).
 * @param {any[]} list the items as shown @param {string} key @returns {{ n: number, total: number, prev: string | null, next: string | null }}
 */
export function suggestionPager(list, key) {
  const ones = list.filter((i) => i.source === 'suggestion' && !i.resolved);
  const at = ones.findIndex((i) => i.key === key);
  return { n: at + 1, total: ones.length, prev: at > 0 ? ones[at - 1].key : null, next: at >= 0 && at < ones.length - 1 ? ones[at + 1].key : null };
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

/** @param {string} search the query string @returns {{ source: string[], severity: string[], item: string | null, tab: string }} known values only, in a fixed order; `item` is `<source>:<id>` */
export function parseQueueSearch(search = '') {
  const q = new URLSearchParams(search);
  const pick = (name, known) => known.filter((k) => q.getAll(name).flatMap((v) => v.split(',')).includes(k));
  const item = q.get('item') ?? '';
  return { source: pick('source', SOURCES), severity: pick('severity', SEVERITIES), item: SOURCES.some((s) => item.startsWith(`${s}:`) && item.length > s.length + 1) ? item : null, tab: normalizeTab(q.get('tab')) };
}

/** The query string (with "?", or "") for a filter, the selected item and the tab; a list that is empty or holds everything is left out, and so is the open tab. @param {{ source?: string[], severity?: string[], item?: string | null, tab?: string }} filter */
export function queueSearch({ source = [], severity = [], item = null, tab = 'open' } = {}) {
  const p = new URLSearchParams();
  if (source.length > 0 && source.length < SOURCES.length) for (const s of SOURCES.filter((k) => source.includes(k))) p.append('source', s);
  if (severity.length > 0 && severity.length < SEVERITIES.length) for (const s of SEVERITIES.filter((k) => severity.includes(k))) p.append('severity', s);
  if (item) p.set('item', item);
  if (normalizeTab(tab) !== 'open') p.set('tab', normalizeTab(tab));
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

/** The source of a finding that has a line of text to show around (a scene's first, else any with a line), or null. @param {any} item */
export function contextSource(item) {
  if (item?.source !== 'continuity') return null;
  const withLine = (item.raw?.sources ?? []).filter((s) => typeof s.line === 'number' && typeof s.file === 'string');
  return withLine.find((s) => s.kind === 'scene') ?? withLine[0] ?? null;
}

/** POST: accept or decline several suggestions, each on its own. @param {string} bookId @param {string[]} ids @param {'accept' | 'decline'} decision */
export const batchRequest = (bookId, ids, decision) => ({ method: /** @type {const} */ ('POST'), url: `/api/books/${enc(bookId)}/suggestions/batch`, body: { ids, decision } });
