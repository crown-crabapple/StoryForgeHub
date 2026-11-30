// Interior presets (Phase 9): named sets of interior settings the author keeps for every book. Pure: what a preset holds and what applying it would change.
import { normalizePresetInterior } from '../platform/workspace-state.js';
import { CHAPTER_STARTS, MARGINS, SCENE_BREAKS, TRIMS, FONTS, normalised } from './requests.js';

/** The preset interior of the settings on the page (typed numbers made numbers), or null when a setting is not valid yet. @param {Record<string, any>} layout */
export const presetFromLayout = (layout) => normalizePresetInterior(normalised(layout));

const optionLabel = (/** @type {{ key: string, label: string }[]} */ list, /** @type {string} */ key) => list.find((o) => o.key === key)?.label ?? String(key);
const onOff = (/** @type {unknown} */ v) => (v === true ? 'on' : 'off');

/** The settings, each with its name and the words for a value. */
const ROWS = [
  { key: 'trim', label: 'Trim size', text: (v) => optionLabel(TRIMS, v) },
  { key: 'font', label: 'Font', text: (v) => optionLabel(FONTS, v) },
  { key: 'fontSize', label: 'Font size', text: (v) => `${v} points` },
  { key: 'lineHeight', label: 'Line spacing', text: (v) => String(v) },
  ...MARGINS.map((m) => ({ key: `margins.${m.key}`, label: m.label.replace(/ \(.*\)/, ''), text: (v) => `${v} inches` })),
  { key: 'chapterStart', label: 'Chapters start', text: (v) => optionLabel(CHAPTER_STARTS, v) },
  { key: 'sceneBreak', label: 'Scene break', text: (v) => optionLabel(SCENE_BREAKS, v) },
  { key: 'runningHeads', label: 'Running heads', text: onOff },
  { key: 'pageNumbers', label: 'Page numbers', text: onOff },
];

const read = (/** @type {Record<string, any>} */ o, /** @type {string} */ path) => path.split('.').reduce((v, k) => (v === null || v === undefined ? v : v[k]), o);

/**
 * What applying `preset` would change in the book: one row per setting whose value differs, as { label, from, to } in words. Empty when the book already has them.
 * @param {Record<string, any>} layout the settings on the page @param {Record<string, any>} preset a preset's interior
 * @returns {{ key: string, label: string, from: string, to: string }[]}
 */
export function presetChanges(layout, preset) {
  const now = normalised(layout);
  return ROWS.filter((r) => read(now, r.key) !== read(preset, r.key)).map((r) => ({ key: r.key, label: r.label, from: r.text(read(now, r.key)), to: r.text(read(preset, r.key)) }));
}
