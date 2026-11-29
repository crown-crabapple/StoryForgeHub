// What the Write screen's scene header, totals line and Reference panel need, worked out from data the page already has. Pure: no DOM, no React.
import { parseRef } from '@storyforge/format/story-ref';
import { blurbOf, factsOf, roleLabel } from '../../codex/model.js';

export const PANEL_KEY = 'storyforge.reference.shown';
/** The centre column must be at least this wide (px) for the Reference panel to be drawn. */
export const MIN_CENTRE_PX = 900;
export const FACT_LIMIT = 4;

const fmtNumber = (n) => Number(n).toLocaleString('en-US');

/** `1,234` @param {number} n */
export const formatCount = fmtNumber;

/** `1 word` / `N words` @param {number} n */
export const wordsLabel = (n) => `${fmtNumber(n)} ${n === 1 ? 'word' : 'words'}`;

/** Is the panel shown? Yes unless the author hid it; a storage that is missing or broken means shown. @param {{ getItem: (k: string) => string | null } | null | undefined} storage */
export function readPanelShown(storage) {
  try {
    return storage?.getItem(PANEL_KEY) !== 'false';
  } catch {
    return true;
  }
}

/** Remember the choice. Never throws. @param {{ setItem: (k: string, v: string) => void } | null | undefined} storage @param {boolean} shown */
export function writePanelShown(storage, shown) {
  try {
    storage?.setItem(PANEL_KEY, shown ? 'true' : 'false');
  } catch {
    // not remembered; the panel still opens and closes for this visit
  }
}

/** The first pinned Codex entry of the book: { id, label } or null. @param {{ ref: string, label: string }[]} pins @param {string} bookId */
export function firstPinnedEntry(pins, bookId) {
  for (const pin of pins ?? []) {
    const ref = parseRef(pin.ref, bookId);
    if (ref && ref.kind === 'entry') return { id: ref.id, label: pin.label };
  }
  return null;
}

/** A short summary of an entry: its `summary` when it has one, else the first sentence of its first section. @param {any} entry */
export function referenceSummary(entry) {
  if (typeof entry?.summary === 'string' && entry.summary.trim() !== '') return entry.summary.trim();
  return blurbOf(entry?.sections);
}

/** The type line under the name: "Character · Protagonist". @param {any} entry @param {{ type: string, name: string }[]} [types] */
export function typeLine(entry, types = []) {
  const typeName = types.find((t) => t.type === entry?.type)?.name ?? (entry?.type ? entry.type.charAt(0).toUpperCase() + entry.type.slice(1) : '');
  return [typeName, entry?.role].filter(Boolean).join(' · ') || roleLabel(entry ?? {}, types);
}

/** A few typed fields as { label, value }, in file order, without the empty ones. @param {any} entry @param {number} [max] */
export function referenceFacts(entry, max = FACT_LIMIT) {
  return factsOf(entry?.fields)
    .filter((f) => f.value !== '')
    .slice(0, max)
    .map(({ label, value }) => ({ label, value }));
}

/**
 * Where a scene stands in the book tree: its chapter node, its 1-based place in the chapter and the "Chapter N – Scene M" line.
 * @param {any} book @param {string | null} sceneId @param {string | null} [chapterLabel]
 */
export function sceneWhere(book, sceneId, chapterLabel = null) {
  const chapter = (book?.acts ?? []).flatMap((a) => a.chapters ?? []).find((c) => (c.scenes ?? []).some((s) => s.id === sceneId)) ?? null;
  if (!chapter) return { chapter: null, index: null, line: chapterLabel };
  const index = chapter.scenes.findIndex((s) => s.id === sceneId) + 1;
  return { chapter, index, line: `${chapter.label ?? chapterLabel ?? 'Chapter'} – Scene ${index}` };
}

const isCount = (n) => typeof n === 'number' && Number.isFinite(n);

/**
 * The word totals of the status line. `live` is the count of the scene being written (the saved count is used until then). A total that cannot be worked out from the tree is null.
 * @param {any} book @param {string | null} sceneId @param {number | null} [live]
 * @returns {{ scene: number | null, chapter: number | null, manuscript: number | null }}
 */
export function wordTotals(book, sceneId, live = null) {
  const scenes = (book?.acts ?? []).flatMap((a) => (a.chapters ?? []).flatMap((c) => c.scenes ?? []));
  const saved = scenes.find((s) => s.id === sceneId)?.word_count;
  const scene = isCount(live) ? live : isCount(saved) ? saved : null;
  const delta = isCount(live) && isCount(saved) ? live - saved : 0;
  const { chapter } = sceneWhere(book, sceneId);
  const chapterScenes = chapter?.scenes ?? [];
  const chapterTotal = chapterScenes.length > 0 && chapterScenes.every((s) => isCount(s.word_count)) ? chapterScenes.reduce((sum, s) => sum + s.word_count, 0) + delta : null;
  const manuscript = isCount(book?.word_count) ? book.word_count + delta : scenes.length > 0 && scenes.every((s) => isCount(s.word_count)) ? scenes.reduce((sum, s) => sum + s.word_count, 0) + delta : null;
  return { scene, chapter: chapterTotal, manuscript };
}

/**
 * The totals as the status line says them: "Arrival · 40 words · 120 (chapter) · 4,000 (manuscript)". A number that is not available is left out.
 * @param {string} label @param {{ scene: number | null, chapter: number | null, manuscript: number | null }} totals
 */
export function totalsText(label, totals) {
  const parts = [label];
  if (totals.scene !== null) parts.push(wordsLabel(totals.scene));
  if (totals.chapter !== null) parts.push(`${fmtNumber(totals.chapter)} (chapter)`);
  if (totals.manuscript !== null) parts.push(`${fmtNumber(totals.manuscript)} (manuscript)`);
  return parts.filter(Boolean).join(' · ');
}

/** The first location the scene's front matter names, as a name; null when it has none. @param {Record<string, any> | null | undefined} front @param {(ref: string) => string} nameOf */
export function sceneLocation(front, nameOf) {
  const list = Array.isArray(front?.locations) ? front.locations : typeof front?.location === 'string' ? [front.location] : [];
  const first = list.find((x) => typeof x === 'string' && x.trim() !== '');
  return first ? nameOf(first.trim()) : null;
}

/**
 * Hand a chip's change to the page's save path (`onChange(field, value)`, which answers whether it was saved). A refusal or a failure is `false`; nothing is thrown.
 * @param {(field: 'status' | 'pov', value: string) => Promise<boolean>} onChange @param {'status' | 'pov'} field @param {string} value
 */
export async function runFieldChange(onChange, field, value) {
  try {
    return (await onChange(field, value)) === true;
  } catch {
    return false;
  }
}
