// The Publishing studio (the 'preflight' view of Publish mode): pure helpers that turn data the app already has (book summary, book.md details, interior settings, the last
// export checks) into what the page shows. Nothing here reads or writes anything.
import { EXPORT_FORMATS } from '../../export/requests.js';
import { CHAPTER_STARTS, FONTS, SCENE_BREAKS, TRIMS, layoutProblems } from '../../interior/requests.js';
import { summaryOf } from '../checks.js';
import { FIELDS } from '../details.js';

/** The anchors of the page's cards. */
export const ANCHORS = Object.freeze({ details: 'studio-details', cover: 'studio-cover', preflight: 'studio-preflight' });

/**
 * The explorer entries. `kind: 'current'` is this page, `anchor` scrolls to a card, `link` goes to another view. `done` puts a check mark on an entry.
 * @param {{ interiorTo: string, checksPassed: boolean }} input
 */
export function explorerLinks({ interiorTo, checksPassed }) {
  return [
    { key: 'edition', label: 'Edition', kind: 'current' },
    { key: 'details', label: 'Book details', kind: 'anchor', anchor: ANCHORS.details },
    { key: 'typography', label: 'Typography & layout', kind: 'link', to: interiorTo },
    { key: 'preview', label: 'Preview', kind: 'link', to: interiorTo },
    { key: 'cover', label: 'Cover', kind: 'anchor', anchor: ANCHORS.cover },
    { key: 'preflight', label: 'Preflight', kind: 'anchor', anchor: ANCHORS.preflight, done: checksPassed },
  ];
}

const labelOf = (/** @type {{ key: string, label: string }[]} */ list, /** @type {string} */ key) => list.find((x) => x.key === key)?.label ?? String(key);

/** The interior settings as label/value rows, or [] without settings. @param {Record<string, any> | null} layout */
export function configurationRows(layout) {
  if (!layout) return [];
  return [
    { key: 'trim', label: 'Trim size', value: labelOf(TRIMS, layout.trim) },
    { key: 'font', label: 'Font', value: labelOf(FONTS, layout.font) },
    { key: 'fontSize', label: 'Size', value: `${layout.fontSize} pt` },
    { key: 'lineHeight', label: 'Line height', value: String(layout.lineHeight) },
    { key: 'chapterStart', label: 'Chapter start', value: labelOf(CHAPTER_STARTS, layout.chapterStart) },
    { key: 'sceneBreak', label: 'Scene break', value: labelOf(SCENE_BREAKS, layout.sceneBreak) },
  ];
}

/** The chapters of a book detail (GET /api/books/:b), or null when the detail has none to count. @param {any} book */
export function chapterCount(book) {
  return Array.isArray(book?.acts) ? book.acts.reduce((n, a) => n + (Array.isArray(a?.chapters) ? a.chapters.length : 0), 0) : null;
}

/**
 * What the book prints besides its scenes: the front matter and back matter items that have text, and the chapter count.
 * @param {{ layout: Record<string, any> | null, book: any }} input
 * @returns {{ front: string[], chapters: number | null, back: string[] }}
 */
export function includedContent({ layout, book }) {
  const set = (/** @type {unknown} */ v) => String(v ?? '').trim() !== '';
  /** @type {string[]} */
  const front = [];
  /** @type {string[]} */
  const back = [];
  if (layout) {
    if (set(layout.frontMatter?.copyright)) front.push('Copyright page');
    if (set(layout.frontMatter?.dedication)) front.push('Dedication');
    if (set(layout.backMatter?.aboutAuthor)) back.push('About the author');
  }
  return { front, chapters: chapterCount(book), back };
}

/** How much of the details list is filled. Null while the details are not loaded. @param {Record<string, string> | null} values */
export function metadataCompleteness(values) {
  if (!values) return null;
  const rows = FIELDS.map((f) => ({ key: f.key, label: f.label, filled: String(values[f.key] ?? '').trim() !== '' }));
  const filled = rows.filter((r) => r.filled).length;
  return { filled, total: rows.length, percent: Math.round((filled / rows.length) * 100), rows };
}

/**
 * The state of the export checks: not run, running, passed, or issues, with the counts. `errors` are the blocking items.
 * @param {import('../checks.js').CheckItem[]} items @param {{ checked: boolean, running: boolean }} run
 * @returns {{ state: 'not-run' | 'running' | 'passed' | 'issues', errors: number, advisories: number, passed: number, text: string }}
 */
export function checkSummary(items, { checked, running }) {
  if (!checked) return { state: 'not-run', errors: 0, advisories: 0, passed: 0, text: 'Not run yet' };
  const n = summaryOf(items);
  if (running) return { state: 'running', errors: n.blocking, advisories: n.advisory, passed: n.pass, text: 'Checking…' };
  const parts = [];
  if (n.blocking > 0) parts.push(n.blocking === 1 ? '1 error' : `${n.blocking} errors`);
  if (n.advisory > 0) parts.push(n.advisory === 1 ? '1 advisory' : `${n.advisory} advisories`);
  const text = n.blocking === 0 && n.advisory === 0 ? 'Passed' : n.blocking === 0 ? `Passed with ${parts.join(', ')}` : parts.join(', ');
  return { state: n.blocking === 0 ? 'passed' : 'issues', errors: n.blocking, advisories: n.advisory, passed: n.pass, text };
}

/** Did the last run in this session finish without an error? @param {import('../checks.js').CheckItem[]} items @param {{ checked: boolean, running: boolean }} run */
export const checksPassed = (items, run) => checkSummary(items, run).state === 'passed';

/** The errors and advisories of the last run, errors first; [] when there was no run or it is still going. @param {import('../checks.js').CheckItem[]} items @param {{ checked: boolean, running: boolean }} run */
export function validationNotes(items, run) {
  if (!run.checked || run.running) return [];
  return [...items.filter((i) => i.level === 'blocking'), ...items.filter((i) => i.level === 'advisory')];
}

/** "14:05" for a time as milliseconds, an ISO text or a Date; '' when it is not one. @param {number | string | Date | null | undefined} at */
export function timeText(at) {
  if (at === null || at === undefined) return '';
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * The export readiness checklist, from real state only; a row appears only when its data is there. `ok` is true, false, or null (not known yet).
 * @param {{ items: import('../checks.js').CheckItem[], run: { checked: boolean, running: boolean }, book: any, details: Record<string, string> | null, layout: Record<string, any> | null }} input
 * @returns {{ id: string, label: string, ok: boolean | null }[]}
 */
export function readinessList({ items, run, book, details, layout }) {
  /** @type {{ id: string, label: string, ok: boolean | null }[]} */
  const out = [];
  const s = checkSummary(items, run);
  out.push({ id: 'checks', label: 'Export checks passed', ok: s.state === 'passed' ? true : s.state === 'issues' ? false : null });
  if (book) out.push({ id: 'cover', label: 'Cover image present', ok: book.cover_state === 'image' });
  if (book || details) {
    const title = String(book?.title ?? '').trim() !== '';
    const author = details ? String(details.pen_name ?? '').trim() !== '' : null;
    out.push({ id: 'metadata', label: 'Title and author set', ok: author === null ? null : title && author });
  }
  if (layout) out.push({ id: 'interior', label: 'Interior settings valid', ok: layoutProblems(layout).length === 0 });
  return out;
}

/** The export buttons: one per format the Export dialog offers. */
export const EXPORT_BUTTONS = EXPORT_FORMATS.map((f) => ({ key: f.key, label: f.label }));
