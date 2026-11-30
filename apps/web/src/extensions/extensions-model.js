// Extension contributions on the client (v3 Phase 7). Pure: no React, no DOM, no network.
// The web renders contributions only from GET /api/extensions/active (already namespaced, only what approved extensions add). Everything here is defensive:
// a field that is missing or the wrong shape is skipped, and every label is display text (React draws it as text, never as HTML).
import { BUILTIN_VIEW_KEYS, MODE_ICONS } from '../platform/mode-registry.js';

const HEX = /^#[0-9A-Fa-f]{6}$/;
const isRecord = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v, max) => (typeof v === 'string' && v.trim() !== '' ? v.trim().slice(0, max) : null);

/** What the web uses when nothing is active (no server answer, safe mode, no approved extension). */
export const NO_ACTIVE = Object.freeze({ safeMode: false, modes: Object.freeze([]), themes: Object.freeze({}), layouts: Object.freeze({}) });

/** The colour tokens of a contributed theme: keys with or without the leading "--", valid #RRGGBB values only. @param {unknown} v @returns {Record<string, string>} */
export function themeTokens(v) {
  const src = isRecord(v) && isRecord(v.tokens) ? v.tokens : isRecord(v) ? v : {};
  /** @type {Record<string, string>} */
  const out = {};
  for (const [k, c] of Object.entries(src)) {
    if (k === 'label' || typeof c !== 'string' || !HEX.test(c)) continue;
    out[k.startsWith('--') ? k : `--${k}`] = c;
  }
  return out;
}

/** The shape of a contributed layout (the profile layout shape: rail, inspector, pinned), without any label. @param {unknown} v */
export function layoutShape(v) {
  const src = isRecord(v) && isRecord(v.layout) ? v.layout : isRecord(v) ? v : {};
  const rest = { ...src };
  delete rest.label;
  return rest;
}

/**
 * The answer of GET /api/extensions/active as the web uses it: { safeMode, modes: [{ id, label, icon, views }], themes: { [key]: { label, tokens } }, layouts: { [key]: { label, layout } } }.
 * Entries that are malformed are dropped; a theme or layout may carry a "label" (otherwise its key is the label).
 * @param {unknown} raw
 */
export function normalizeActive(raw) {
  if (!isRecord(raw)) return NO_ACTIVE;
  const safeMode = raw.safeMode === true;
  if (safeMode) return { ...NO_ACTIVE, safeMode };
  const modes = [];
  for (const m of Array.isArray(raw.modes) ? raw.modes : []) {
    const id = isRecord(m) ? text(m.id, 160) : null;
    const label = isRecord(m) ? text(m.label, 40) : null;
    const views = isRecord(m) && Array.isArray(m.views) ? [...new Set(m.views.filter((k) => BUILTIN_VIEW_KEYS.includes(k)))] : [];
    if (!id || !id.startsWith('ext:') || !label || views.length === 0 || modes.some((x) => x.id === id)) continue;
    modes.push({ id, label, icon: MODE_ICONS.includes(m.icon) ? m.icon : 'spark', views });
  }
  /** @type {Record<string, { label: string, tokens: Record<string, string> }>} */
  const themes = {};
  if (isRecord(raw.themes)) {
    for (const [key, v] of Object.entries(raw.themes)) {
      if (key.startsWith('ext:') && Object.keys(themeTokens(v)).length > 0) themes[key] = { label: (isRecord(v) && text(v.label, 80)) || key, tokens: themeTokens(v) };
    }
  }
  /** @type {Record<string, { label: string, layout: Record<string, any> }>} */
  const layouts = {};
  if (isRecord(raw.layouts)) {
    for (const [key, v] of Object.entries(raw.layouts)) if (key.startsWith('ext:') && isRecord(v)) layouts[key] = { label: text(v.label, 80) || key, layout: layoutShape(v) };
  }
  return { safeMode, modes, themes, layouts };
}

/** The active themes as picker entries: { key, label, tokens }. @param {ReturnType<typeof normalizeActive>} active */
export const themeEntries = (active) => Object.entries(active.themes).map(([key, v]) => ({ key, label: v.label, tokens: v.tokens }));
/** The active layouts as picker entries: { key, label, layout }. @param {ReturnType<typeof normalizeActive>} active */
export const layoutEntries = (active) => Object.entries(active.layouts).map(([key, v]) => ({ key, label: v.label, layout: v.layout }));

// ------------------------------------------------------------------ Settings -> Extensions (GET /api/extensions)

/** Each status in plain words. */
export const STATUS_TEXT = Object.freeze({
  invalid: 'Not usable: its file has errors.',
  unapproved: 'Not approved. It adds nothing until you approve it.',
  active: 'Active.',
  changed: 'Changed since you approved it. It adds nothing until you approve it again.',
  'safe-mode': 'Safe mode is on, so it adds nothing.',
});

/** @param {{ status?: string }} item */
export const statusText = (item) => (typeof item?.status === 'string' && Object.hasOwn(STATUS_TEXT, item.status) ? STATUS_TEXT[item.status] : 'Status unknown.');

/** Name and value pairs of a contribution list that may be an object (name to value) or an array of names. @param {unknown} v @returns {{ name: string, value: any }[]} */
export function namedList(v) {
  if (Array.isArray(v)) return v.filter((x) => typeof x === 'string').map((name) => ({ name, value: null }));
  if (isRecord(v)) return Object.entries(v).map(([name, value]) => ({ name, value }));
  return [];
}

/**
 * What an extension contributes, ready to show: modes with their view labels, themes with swatches (valid colours only), layout names.
 * @param {any} contributes @param {(key: string) => string} viewLabel
 * @returns {{ modes: { id: string, label: string, views: string[] }[], themes: { name: string, swatches: { token: string, colour: string }[] }[], layouts: string[] }}
 */
export function describeContributes(contributes, viewLabel) {
  const c = isRecord(contributes) ? contributes : {};
  const modes = (Array.isArray(c.modes) ? c.modes : [])
    .filter((m) => isRecord(m) && typeof m.label === 'string')
    .map((m) => ({ id: String(m.id ?? ''), label: m.label, views: (Array.isArray(m.views) ? m.views : []).filter((k) => typeof k === 'string').map(viewLabel) }));
  const themes = namedList(c.themes).map(({ name, value }) => ({ name, swatches: Object.entries(themeTokens(value)).map(([token, colour]) => ({ token, colour })) }));
  const layouts = namedList(c.layouts).map((l) => l.name);
  return { modes, themes, layouts };
}

/** Names in a list of added/removed items (ids or names, or objects with an id/label/name). @param {unknown} v @returns {string[]} */
function names(v) {
  if (Array.isArray(v)) return v.map((x) => (typeof x === 'string' ? x : isRecord(x) ? String(x.label ?? x.name ?? x.id ?? '') : '')).filter((s) => s !== '');
  if (isRecord(v)) return Object.keys(v);
  return [];
}

/**
 * The added or removed contributions of a changed extension as plain lines: "Modes: a, b", "Themes: c", "Layouts: d".
 * @param {any} diff the added or removed object of a list item @returns {string[]}
 */
export function diffLines(diff) {
  const d = isRecord(diff) ? diff : {};
  return [['Modes', d.modes], ['Themes', d.themes], ['Layouts', d.layouts]].map(([label, v]) => [label, names(v)]).filter(([, n]) => n.length > 0).map(([label, n]) => `${label}: ${n.join(', ')}`);
}

/** What to tell the owner when approving was refused. @param {number} status @param {any} json */
export function approveRefusal(status, json) {
  const code = json?.code ?? json?.error?.code;
  if (status === 409 && code === 'MANIFEST_CHANGED') return 'This extension changed while you were reading. The list has been reloaded: review it again before approving.';
  if (status === 409 && code === 'INVALID') return 'This extension has errors, so it cannot be approved. The list has been reloaded.';
  if (status === 403) return 'Only the owner can approve or revoke extensions.';
  return typeof json?.message === 'string' ? json.message : `Not approved (${status}).`;
}
