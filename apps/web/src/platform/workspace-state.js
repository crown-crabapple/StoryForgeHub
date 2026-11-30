// The per-user workspace document (shell, density, per-book mode/tabs, recent locations) the server stores opaquely.
// Pure: no React, no DOM. Every updater returns a NEW state and never mutates its input.
import { formatRef, parseRef } from '@storyforge/format/story-ref';
import { BUILTIN_VIEW_KEYS, MODE_ICONS, modeById } from './mode-registry.js';

/**
 * @typedef {{ url: string, label: string }} WorkspaceTab
 * @typedef {{ mode: string | null, lastByMode: Record<string, string>, tabs: WorkspaceTab[], active: string | null, [k: string]: any }} BookWorkspace
 * @typedef {{ url: string, label: string, bookId: string, at: number }} RecentEntry
 * @typedef {{ v: number, shell: 'studio' | 'classic', density: 'standard' | 'advanced', explorer: { shown: boolean, width: number }, inspector: { shown: boolean, width: number }, books: Record<string, BookWorkspace>, recent: RecentEntry[], [k: string]: any }} Workspace
 */

export const WORKSPACE_VERSION = 1;
export const LIMITS = Object.freeze({ tabsPerBook: 12, recent: 50, books: 200, url: 2000, label: 120, pins: 20, basket: 50 });
/** The limits of the custom modes (Phase 7): how many, the label length, the views in one. */
export const MODE_LIMITS = Object.freeze({ modes: 6, label: 40, views: 8 });
export const MAX_BYTES = 64 * 1024;
/** The limits of the library (Phase 9): pinned books, collections, books in one collection, a name, saved interior presets. */
export const LIBRARY_LIMITS = Object.freeze({ pins: 50, collections: 50, booksPerCollection: 500, name: 60, presets: 30 });

/** Widths (px) of the studio's explorer and inspector: the resize range, the key step and the default. */
export const PANEL_RANGES = Object.freeze({
  explorer: Object.freeze({ min: 200, max: 480, step: 16, def: 280 }),
  inspector: Object.freeze({ min: 260, max: 560, step: 16, def: 340 }),
});

/** A width as a whole number inside the range; anything that is not a finite number gives the default. @param {'explorer' | 'inspector'} which @param {unknown} w */
export function clampWidth(which, w) {
  const r = PANEL_RANGES[which];
  if (typeof w !== 'number' || !Number.isFinite(w)) return r.def;
  return Math.min(r.max, Math.max(r.min, Math.round(w)));
}

/** A custom mode's id, and the id of an extension's mode (checked by shape only: whether it is loaded is the shell's business). */
export const CUSTOM_MODE_ID = /^my-[a-z0-9-]{1,30}$/;
const EXT_MODE_ID = /^ext:[A-Za-z0-9_.:-]{1,120}$/;
/** @param {unknown} id */
export const isExtraModeId = (id) => typeof id === 'string' && (CUSTOM_MODE_ID.test(id) || EXT_MODE_ID.test(id));
/** A mode id a book may remember: a built-in mode, or a custom or extension id (kept even when that mode is not loaded). @param {unknown} id */
const isRememberable = (id) => typeof id === 'string' && (modeById(id) !== null || isExtraModeId(id));

const SHELLS = ['studio', 'classic'];
const DENSITIES = ['standard', 'advanced'];
const FORBIDDEN_KEYS = ['__proto__', 'constructor', 'prototype'];
const MAX_DEPTH = 20;

/** @returns {Workspace} */
export const emptyWorkspace = () => ({
  v: WORKSPACE_VERSION,
  shell: 'studio',
  density: 'standard',
  explorer: { shown: true, width: PANEL_RANGES.explorer.def },
  inspector: { shown: true, width: PANEL_RANGES.inspector.def },
  books: {},
  recent: [],
});

/** @param {unknown} u */
export function isSafeUrl(u) {
  if (typeof u !== 'string' || u.length === 0 || u.length > LIMITS.url) return false;
  if (u[0] !== '/' || u[1] === '/') return false;
  if (u.includes('\\')) return false;
  // eslint-disable-next-line no-control-regex
  return !/[\u0000-\u001f\u007f-\u009f]/.test(u);
}

/** @param {unknown} k */
export const isBookKey = (k) => typeof k === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(k) && !FORBIDDEN_KEYS.includes(k);

const isRecord = (v) => {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/** Deep copy of a JSON-plain value without forbidden keys; undefined when the value is not JSON-plain. */
function plainCopy(v, depth = 0) {
  if (depth > MAX_DEPTH) return undefined;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (Array.isArray(v)) {
    const out = [];
    for (const item of v) {
      const c = plainCopy(item, depth + 1);
      if (c === undefined) return undefined;
      out.push(c);
    }
    return out;
  }
  if (isRecord(v)) {
    const out = {};
    for (const k of Object.keys(v)) {
      if (FORBIDDEN_KEYS.includes(k)) continue;
      const c = plainCopy(v[k], depth + 1);
      if (c === undefined) return undefined;
      out[k] = c;
    }
    return out;
  }
  return undefined;
}

const truncate = (s) => (s.length > LIMITS.label ? s.slice(0, LIMITS.label) : s);

/**
 * Make any stored value into a valid workspace. Never throws.
 * @param {unknown} raw @returns {{ value: Workspace, problems: string[] }}
 */
export function normalizeWorkspace(raw) {
  /** @type {string[]} */
  const problems = [];
  try {
    if (!isRecord(raw)) {
      problems.push('workspace is not an object; using defaults');
      return { value: emptyWorkspace(), problems };
    }
    if (raw.v !== WORKSPACE_VERSION) {
      problems.push(`unsupported workspace version ${String(raw.v)}; using defaults`);
      return { value: emptyWorkspace(), problems };
    }
    const value = emptyWorkspace();
    const known = ['v', 'shell', 'density', 'explorer', 'inspector', 'books', 'recent', 'customModes', 'library', 'interiorPresets'];
    for (const k of Object.keys(raw)) {
      if (known.includes(k) || FORBIDDEN_KEYS.includes(k)) continue;
      const c = plainCopy(raw[k]);
      if (c === undefined) problems.push(`dropped unknown field ${k}: not plain JSON`);
      else value[k] = c;
    }

    if (raw.shell !== undefined) {
      if (SHELLS.includes(raw.shell)) value.shell = raw.shell;
      else problems.push('invalid shell');
    }
    if (raw.density !== undefined) {
      if (DENSITIES.includes(raw.density)) value.density = raw.density;
      else problems.push('invalid density');
    }
    if (raw.explorer !== undefined) {
      if (isRecord(raw.explorer) && typeof raw.explorer.shown === 'boolean') {
        value.explorer = { shown: raw.explorer.shown, width: clampWidth('explorer', raw.explorer.width) };
      } else problems.push('invalid explorer');
    }
    if (raw.inspector !== undefined) {
      if (isRecord(raw.inspector) && typeof raw.inspector.shown === 'boolean') {
        value.inspector = { shown: raw.inspector.shown, width: clampWidth('inspector', raw.inspector.width) };
      } else problems.push('invalid inspector');
    }

    if (raw.customModes !== undefined) {
      if (!Array.isArray(raw.customModes)) problems.push('customModes is not an array');
      else value.customModes = normalizeCustomModes(raw.customModes, problems);
    }

    if (raw.library !== undefined) {
      if (!isRecord(raw.library)) problems.push('library is not an object');
      else value.library = normalizeLibrary(raw.library, problems);
    }
    if (raw.interiorPresets !== undefined) {
      if (!Array.isArray(raw.interiorPresets)) problems.push('interiorPresets is not an array');
      else value.interiorPresets = normalizePresets(raw.interiorPresets, problems);
    }

    if (raw.books !== undefined) {
      if (!isRecord(raw.books)) problems.push('books is not an object');
      else {
        let count = 0;
        for (const key of Object.keys(raw.books)) {
          if (!isBookKey(key)) {
            problems.push(`dropped book with invalid key`);
            continue;
          }
          if (count >= LIMITS.books) {
            problems.push('too many books; extra dropped');
            break;
          }
          const book = normalizeBook(raw.books[key], key, problems);
          if (book) {
            value.books[key] = book;
            count += 1;
          }
        }
      }
    }

    if (raw.recent !== undefined) {
      if (!Array.isArray(raw.recent)) problems.push('recent is not an array');
      else {
        for (const r of raw.recent) {
          if (value.recent.length >= LIMITS.recent) {
            problems.push('too many recent entries; oldest dropped');
            break;
          }
          if (isRecord(r) && isSafeUrl(r.url) && typeof r.label === 'string' && isBookKey(r.bookId) && typeof r.at === 'number' && Number.isFinite(r.at)) {
            value.recent.push({ url: r.url, label: truncate(r.label), bookId: r.bookId, at: r.at });
          } else problems.push('dropped invalid recent entry');
        }
      }
    }
    return { value, problems };
  } catch {
    problems.push('could not read workspace; using defaults');
    return { value: emptyWorkspace(), problems };
  }
}

/**
 * The valid custom modes of a stored list: at most MODE_LIMITS.modes, unique ids (my-...), a label of 1 to 40 characters, an icon from MODE_ICONS, and 1 to 8 unique built-in view keys.
 * An entry with a bad id, label or icon is dropped; unknown view keys are dropped, and an entry left with no view is dropped.
 * @param {unknown[]} list @param {string[]} [problems] @returns {{ id: string, label: string, icon: string, views: string[] }[]}
 */
export function normalizeCustomModes(list, problems = []) {
  const out = [];
  for (const e of list) {
    if (out.length >= MODE_LIMITS.modes) {
      problems.push('too many custom modes; extra dropped');
      break;
    }
    if (!isRecord(e) || typeof e.id !== 'string' || !CUSTOM_MODE_ID.test(e.id) || out.some((x) => x.id === e.id)) {
      problems.push('dropped invalid custom mode');
      continue;
    }
    const label = typeof e.label === 'string' ? e.label.trim() : '';
    // eslint-disable-next-line no-control-regex
    if (label.length < 1 || label.length > MODE_LIMITS.label || /[ --]/.test(label) || typeof e.icon !== 'string' || !MODE_ICONS.includes(e.icon)) {
      problems.push(`dropped custom mode ${e.id}: bad label or icon`);
      continue;
    }
    const views = Array.isArray(e.views) ? [...new Set(e.views.filter((k) => typeof k === 'string' && BUILTIN_VIEW_KEYS.includes(k)))].slice(0, MODE_LIMITS.views) : [];
    if (views.length === 0) {
      problems.push(`dropped custom mode ${e.id}: no known views`);
      continue;
    }
    out.push({ id: e.id, label, icon: e.icon, views });
  }
  return out;
}

/** @returns {BookWorkspace | null} */
function normalizeBook(raw, key, problems) {
  if (!isRecord(raw)) {
    problems.push(`dropped book ${key}: not an object`);
    return null;
  }
  /** @type {BookWorkspace} */
  const book = { mode: null, lastByMode: {}, tabs: [], active: null };
  for (const k of Object.keys(raw)) {
    if (['mode', 'lastByMode', 'tabs', 'active', 'pins', 'basket'].includes(k) || FORBIDDEN_KEYS.includes(k)) continue;
    const c = plainCopy(raw[k]);
    if (c !== undefined) book[k] = c;
  }
  if (raw.mode !== null && raw.mode !== undefined) {
    if (isRememberable(raw.mode)) book.mode = raw.mode;
    else problems.push(`book ${key}: unknown mode dropped`);
  }
  if (raw.lastByMode !== undefined) {
    if (!isRecord(raw.lastByMode)) problems.push(`book ${key}: lastByMode is not an object`);
    else {
      for (const m of Object.keys(raw.lastByMode)) {
        if (isRememberable(m) && isSafeUrl(raw.lastByMode[m])) book.lastByMode[m] = raw.lastByMode[m];
        else problems.push(`book ${key}: dropped lastByMode entry`);
      }
    }
  }
  if (raw.tabs !== undefined) {
    if (!Array.isArray(raw.tabs)) problems.push(`book ${key}: tabs is not an array`);
    else {
      for (const t of raw.tabs) {
        if (!isRecord(t) || !isSafeUrl(t.url) || typeof t.label !== 'string') {
          problems.push(`book ${key}: dropped invalid tab`);
          continue;
        }
        if (book.tabs.some((x) => x.url === t.url)) continue;
        if (book.tabs.length >= LIMITS.tabsPerBook) {
          problems.push(`book ${key}: too many tabs; extra dropped`);
          break;
        }
        book.tabs.push({ url: t.url, label: truncate(t.label) });
      }
    }
  }
  for (const [field, max] of [['pins', LIMITS.pins], ['basket', LIMITS.basket]]) {
    if (raw[field] === undefined) continue;
    if (!Array.isArray(raw[field])) {
      problems.push(`book ${key}: ${field} is not an array`);
      continue;
    }
    const list = [];
    for (const item of raw[field]) {
      const ref = isRecord(item) && typeof item.label === 'string' ? parseRef(item.ref, key) : null;
      if (!ref) {
        problems.push(`book ${key}: dropped invalid ${field} entry`);
        continue;
      }
      const text = formatRef(ref);
      if (list.some((x) => x.ref === text)) continue;
      if (list.length >= max) {
        problems.push(`book ${key}: too many ${field}; extra dropped`);
        break;
      }
      list.push({ ref: text, label: truncate(item.label) });
    }
    if (list.length > 0) book[field] = list;
  }
  if (typeof raw.active === 'string' && book.tabs.some((t) => t.url === raw.active)) book.active = raw.active;
  else if (raw.active !== null && raw.active !== undefined) problems.push(`book ${key}: active tab not open`);
  return book;
}

// ------------------------------------------------------------------ updaters

const clone = (s) => structuredClone(s);

/** A copy of the state with the book's entry present (creating it, and dropping the first other book when over the limit). */
function withBook(s, bookId) {
  const next = clone(s);
  if (!Object.hasOwn(next.books, bookId)) {
    const keys = Object.keys(next.books);
    if (keys.length >= LIMITS.books) {
      const drop = keys.find((k) => k !== bookId);
      if (drop !== undefined) delete next.books[drop];
    }
    next.books[bookId] = { mode: null, lastByMode: {}, tabs: [], active: null };
  }
  return { next, book: next.books[bookId] };
}

const validTab = (t) => isRecord(t) && isSafeUrl(t.url) && typeof t.label === 'string';

/**
 * @param {Workspace} s @param {string} bookId @param {string} modeId @param {string} url
 * @param {{ keepMode?: boolean }} [opts] `keepMode`: remember the place but leave the book's saved mode as it is (a saved mode that is not loaded must not be lost)
 * @returns {Workspace}
 */
export function rememberLocation(s, bookId, modeId, url, opts = {}) {
  if (!isBookKey(bookId) || !isRememberable(modeId) || !isSafeUrl(url)) return s;
  const { next, book } = withBook(s, bookId);
  if (opts.keepMode !== true) book.mode = modeId;
  book.lastByMode[modeId] = url;
  return next;
}

/** Make `modeId` the book's mode (the author chose it from the mode bar or the palette). Unchanged when it already is or the id is not a mode id. @param {Workspace} s @param {string} bookId @param {string} modeId @returns {Workspace} */
export function setBookMode(s, bookId, modeId) {
  if (!isBookKey(bookId) || !isRememberable(modeId)) return s;
  if (Object.hasOwn(s.books, bookId) && s.books[bookId].mode === modeId) return s;
  const { next, book } = withBook(s, bookId);
  book.mode = modeId;
  return next;
}

/** The author's saved custom modes (none when the document has none). @param {Workspace} s @returns {{ id: string, label: string, icon: string, views: string[] }[]} */
export const customModesOf = (s) => (Array.isArray(s?.customModes) ? s.customModes : []);

/** Replace the custom modes with the valid part of `list` (see normalizeCustomModes). @param {Workspace} s @param {unknown[]} list @returns {Workspace} */
export function setCustomModes(s, list) {
  if (!Array.isArray(list)) return s;
  const next = clone(s);
  next.customModes = normalizeCustomModes(list);
  return next;
}

/** Activate the tab when its url is open, else append and activate it; over the limit the oldest non-active tab goes. */
export function openTab(s, bookId, tab) {
  if (!isBookKey(bookId) || !validTab(tab)) return s;
  const { next, book } = withBook(s, bookId);
  if (book.tabs.some((t) => t.url === tab.url)) {
    book.active = tab.url;
    return next;
  }
  book.tabs.push({ url: tab.url, label: truncate(tab.label) });
  book.active = tab.url;
  while (book.tabs.length > LIMITS.tabsPerBook) {
    const i = book.tabs.findIndex((t) => t.url !== book.active);
    if (i === -1) break;
    book.tabs.splice(i, 1);
  }
  return next;
}

/** Close a tab; when it was active, the right neighbour becomes active, else the left, else none. */
export function closeTab(s, bookId, url) {
  if (!isBookKey(bookId) || typeof url !== 'string') return s;
  const cur = Object.hasOwn(s.books, bookId) ? s.books[bookId] : null;
  if (!cur || !cur.tabs.some((t) => t.url === url)) return s;
  const { next, book } = withBook(s, bookId);
  const i = book.tabs.findIndex((t) => t.url === url);
  book.tabs.splice(i, 1);
  if (book.active === url) book.active = (book.tabs[i] ?? book.tabs[i - 1])?.url ?? null;
  return next;
}

export function activateTab(s, bookId, url) {
  if (!isBookKey(bookId) || typeof url !== 'string') return s;
  const cur = Object.hasOwn(s.books, bookId) ? s.books[bookId] : null;
  if (!cur || !cur.tabs.some((t) => t.url === url) || cur.active === url) return s;
  const { next, book } = withBook(s, bookId);
  book.active = url;
  return next;
}

/** Replace the active tab's url and label; with no active tab, open one. Another tab already on the new url is merged into it. */
export function updateActiveTab(s, bookId, tab) {
  if (!isBookKey(bookId) || !validTab(tab)) return s;
  const cur = Object.hasOwn(s.books, bookId) ? s.books[bookId] : null;
  if (!cur || cur.active === null || !cur.tabs.some((t) => t.url === cur.active)) return openTab(s, bookId, tab);
  const { next, book } = withBook(s, bookId);
  const i = book.tabs.findIndex((t) => t.url === book.active);
  book.tabs = book.tabs.filter((t, j) => j === i || t.url !== tab.url);
  const at = book.tabs.findIndex((t) => t.url === book.active);
  book.tabs[at] = { url: tab.url, label: truncate(tab.label) };
  book.active = tab.url;
  return next;
}

/** Newest first, one entry per url, capped at LIMITS.recent. @param {Workspace} s @param {{ url: string, label: string, bookId: string }} entry @param {number} at */
export function pushRecent(s, entry, at) {
  if (!isRecord(entry) || !isSafeUrl(entry.url) || typeof entry.label !== 'string' || !isBookKey(entry.bookId) || typeof at !== 'number' || !Number.isFinite(at)) return s;
  const next = clone(s);
  next.recent = [{ url: entry.url, label: truncate(entry.label), bookId: entry.bookId, at }, ...next.recent.filter((r) => r.url !== entry.url)].slice(0, LIMITS.recent);
  return next;
}

// ------------------------------------------------------------------ pins and basket (per book, per user)

/** @param {Workspace} s @param {string} bookId @returns {{ ref: string, label: string }[]} */
export const pinsOf = (s, bookId) => (Object.hasOwn(s?.books ?? {}, bookId) && Array.isArray(s.books[bookId].pins) ? s.books[bookId].pins : []);
/** @param {Workspace} s @param {string} bookId @returns {{ ref: string, label: string }[]} */
export const basketOf = (s, bookId) => (Object.hasOwn(s?.books ?? {}, bookId) && Array.isArray(s.books[bookId].basket) ? s.books[bookId].basket : []);

/** The stored text of a StoryRef for this book, or null when it is not a valid ref of the book. */
function refText(bookId, ref) {
  if (!isBookKey(bookId) || !isRecord(ref) || (ref.bookId !== undefined && ref.bookId !== bookId)) return null;
  try {
    return formatRef(ref);
  } catch {
    return null;
  }
}

/** Add { ref, label } to the end of a per-book list; unchanged when invalid, already there, or the list is full. */
function addToList(s, bookId, field, max, ref, label) {
  const text = refText(bookId, ref);
  if (text === null || typeof label !== 'string') return s;
  const cur = Object.hasOwn(s.books, bookId) ? (s.books[bookId][field] ?? []) : [];
  if (cur.some((x) => x.ref === text) || cur.length >= max) return s;
  const { next, book } = withBook(s, bookId);
  book[field] = [...cur, { ref: text, label: truncate(label.trim() === '' ? text : label.trim()) }];
  return next;
}

function removeFromList(s, bookId, field, ref) {
  const text = refText(bookId, ref);
  const cur = Object.hasOwn(s.books ?? {}, bookId) ? (s.books[bookId][field] ?? []) : [];
  if (text === null || !cur.some((x) => x.ref === text)) return s;
  const { next, book } = withBook(s, bookId);
  book[field] = book[field].filter((x) => x.ref !== text);
  return next;
}

/** Pin an object for this book (at most LIMITS.pins; a duplicate or an invalid ref changes nothing). @param {Workspace} s @param {string} bookId @param {{ kind: string, id: string, bookId?: string }} ref @param {string} label */
export const pinRef = (s, bookId, ref, label) => addToList(s, bookId, 'pins', LIMITS.pins, ref, label);
export const unpinRef = (s, bookId, ref) => removeFromList(s, bookId, 'pins', ref);
/** Add an object to this book's context basket (at most LIMITS.basket). */
export const addToBasket = (s, bookId, ref, label) => addToList(s, bookId, 'basket', LIMITS.basket, ref, label);
export const removeFromBasket = (s, bookId, ref) => removeFromList(s, bookId, 'basket', ref);

/** Empty the basket of this book. */
export function clearBasket(s, bookId) {
  if (basketOf(s, bookId).length === 0) return s;
  const { next, book } = withBook(s, bookId);
  book.basket = [];
  return next;
}

// ------------------------------------------------------------------ library: pinned books, collections, interior presets (per user)

/** A collection's or preset's id. */
const ITEM_ID = /^[A-Za-z0-9_-]{1,40}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
/** A name as stored: trimmed, 1 to 60 characters, no control characters; null when it is not one. @param {unknown} v */
const cleanName = (v) => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t.length >= 1 && t.length <= LIBRARY_LIMITS.name && !CONTROL.test(t) ? t : null;
};
/** The unique valid book ids of a list, at most `max`. @param {unknown} list @param {number} max */
const bookIdList = (list, max) => (Array.isArray(list) ? [...new Set(list.filter(isBookKey))].slice(0, max) : []);

/**
 * @param {Record<string, any>} raw @param {string[]} problems
 * @returns {{ pins: string[], collections: { id: string, name: string, books: string[] }[] }}
 */
function normalizeLibrary(raw, problems) {
  if (raw.pins !== undefined && !Array.isArray(raw.pins)) problems.push('library pins is not an array');
  const pins = bookIdList(raw.pins, LIBRARY_LIMITS.pins);
  if (Array.isArray(raw.pins) && raw.pins.length > pins.length) problems.push('library pins: invalid, duplicate or extra entries dropped');
  const collections = [];
  if (raw.collections !== undefined && !Array.isArray(raw.collections)) problems.push('library collections is not an array');
  for (const c of Array.isArray(raw.collections) ? raw.collections : []) {
    if (collections.length >= LIBRARY_LIMITS.collections) {
      problems.push('too many collections; extra dropped');
      break;
    }
    const name = isRecord(c) ? cleanName(c.name) : null;
    if (!isRecord(c) || typeof c.id !== 'string' || !ITEM_ID.test(c.id) || name === null || collections.some((x) => x.id === c.id)) {
      problems.push('dropped invalid collection');
      continue;
    }
    collections.push({ id: c.id, name, books: bookIdList(c.books, LIBRARY_LIMITS.booksPerCollection) });
  }
  return { pins, collections };
}

/** The interior settings a preset holds: the look of the pages. The texts (copyright, dedication, about the author) belong to one book and are not part of it. */
export const PRESET_KEYS = Object.freeze(['trim', 'font', 'fontSize', 'lineHeight', 'margins', 'chapterStart', 'sceneBreak', 'runningHeads', 'pageNumbers']);
const MARGIN_KEYS = ['inside', 'outside', 'top', 'bottom'];
const inRange = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** A valid preset interior (every PRESET_KEYS key, in range), copied; null when anything is missing or out of range. @param {unknown} raw */
export function normalizePresetInterior(raw) {
  if (!isRecord(raw)) return null;
  const m = raw.margins;
  if (!isRecord(m) || !MARGIN_KEYS.every((k) => inRange(m[k], 0.25, 1.5))) return null;
  if (!['6x9', '5.5x8.5'].includes(raw.trim) || !['literata', 'inter'].includes(raw.font)) return null;
  if (!inRange(raw.fontSize, 9, 14) || !Number.isInteger(raw.fontSize * 2) || !inRange(raw.lineHeight, 1.1, 1.8)) return null;
  if (!['right', 'any'].includes(raw.chapterStart) || !['asterisks', 'ornament', 'blank'].includes(raw.sceneBreak)) return null;
  if (typeof raw.runningHeads !== 'boolean' || typeof raw.pageNumbers !== 'boolean') return null;
  return {
    trim: raw.trim,
    font: raw.font,
    fontSize: raw.fontSize,
    lineHeight: raw.lineHeight,
    margins: Object.fromEntries(MARGIN_KEYS.map((k) => [k, m[k]])),
    chapterStart: raw.chapterStart,
    sceneBreak: raw.sceneBreak,
    runningHeads: raw.runningHeads,
    pageNumbers: raw.pageNumbers,
  };
}

/** @param {unknown[]} list @param {string[]} [problems] @returns {{ id: string, name: string, interior: Record<string, any> }[]} */
export function normalizePresets(list, problems = []) {
  const out = [];
  for (const p of list) {
    if (out.length >= LIBRARY_LIMITS.presets) {
      problems.push('too many interior presets; extra dropped');
      break;
    }
    const name = isRecord(p) ? cleanName(p.name) : null;
    const interior = isRecord(p) ? normalizePresetInterior(p.interior) : null;
    if (!isRecord(p) || typeof p.id !== 'string' || !ITEM_ID.test(p.id) || name === null || interior === null || out.some((x) => x.id === p.id)) {
      problems.push('dropped invalid interior preset');
      continue;
    }
    out.push({ id: p.id, name, interior });
  }
  return out;
}

/** @param {Workspace} s @returns {string[]} the pinned book ids */
export const pinnedBooks = (s) => (Array.isArray(s?.library?.pins) ? s.library.pins : []);
/** @param {Workspace} s @returns {{ id: string, name: string, books: string[] }[]} */
export const collectionsOf = (s) => (Array.isArray(s?.library?.collections) ? s.library.collections : []);
/** @param {Workspace} s @returns {{ id: string, name: string, interior: Record<string, any> }[]} */
export const presetsOf = (s) => (Array.isArray(s?.interiorPresets) ? s.interiorPresets : []);
/** @param {Workspace} s @param {string} bookId */
export const isPinned = (s, bookId) => pinnedBooks(s).includes(bookId);

/** A copy of the state with a library object to change. */
function withLibrary(s) {
  const next = clone(s);
  next.library = { pins: pinnedBooks(s).slice(), collections: collectionsOf(s).map((c) => ({ ...c, books: c.books.slice() })) };
  return next;
}

/** An id not used by `list`. */
function freshId(prefix, list) {
  let id;
  do id = `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
  while (list.some((x) => x.id === id));
  return id;
}

/** The next state when it still fits the size limit, else the old one. */
const ifFits = (s, next) => (fitsSize(next) ? next : s);

/** Pin a book (at the end; at most LIBRARY_LIMITS.pins; a duplicate or an invalid id changes nothing). @param {Workspace} s @param {string} bookId @returns {Workspace} */
export function pinBook(s, bookId) {
  if (!isBookKey(bookId) || isPinned(s, bookId) || pinnedBooks(s).length >= LIBRARY_LIMITS.pins) return s;
  const next = withLibrary(s);
  next.library.pins.push(bookId);
  return ifFits(s, next);
}

/** @param {Workspace} s @param {string} bookId @returns {Workspace} */
export function unpinBook(s, bookId) {
  if (!isPinned(s, bookId)) return s;
  const next = withLibrary(s);
  next.library.pins = next.library.pins.filter((b) => b !== bookId);
  return next;
}

/** @param {Workspace} s @param {string} bookId @returns {Workspace} */
export const togglePin = (s, bookId) => (isPinned(s, bookId) ? unpinBook(s, bookId) : pinBook(s, bookId));

/** Make a collection with this name (at most LIBRARY_LIMITS.collections). @param {Workspace} s @param {string} name @param {string} [id] a given id (tests); default a new one @returns {Workspace} */
export function createCollection(s, name, id) {
  const clean = cleanName(name);
  const list = collectionsOf(s);
  if (clean === null || list.length >= LIBRARY_LIMITS.collections) return s;
  const newId = id ?? freshId('c', list);
  if (!ITEM_ID.test(newId) || list.some((c) => c.id === newId)) return s;
  const next = withLibrary(s);
  next.library.collections.push({ id: newId, name: clean, books: [] });
  return ifFits(s, next);
}

/** @param {Workspace} s @param {string} id @param {string} name @returns {Workspace} */
export function renameCollection(s, id, name) {
  const clean = cleanName(name);
  const cur = collectionsOf(s).find((c) => c.id === id);
  if (clean === null || !cur || cur.name === clean) return s;
  const next = withLibrary(s);
  next.library.collections.find((c) => c.id === id).name = clean;
  return ifFits(s, next);
}

/** @param {Workspace} s @param {string} id @returns {Workspace} */
export function deleteCollection(s, id) {
  if (!collectionsOf(s).some((c) => c.id === id)) return s;
  const next = withLibrary(s);
  next.library.collections = next.library.collections.filter((c) => c.id !== id);
  return next;
}

/** @param {Workspace} s @param {string} id @param {string} bookId @returns {Workspace} */
export function addToCollection(s, id, bookId) {
  const cur = collectionsOf(s).find((c) => c.id === id);
  if (!cur || !isBookKey(bookId) || cur.books.includes(bookId) || cur.books.length >= LIBRARY_LIMITS.booksPerCollection) return s;
  const next = withLibrary(s);
  next.library.collections.find((c) => c.id === id).books.push(bookId);
  return ifFits(s, next);
}

/** @param {Workspace} s @param {string} id @param {string} bookId @returns {Workspace} */
export function removeFromCollection(s, id, bookId) {
  const cur = collectionsOf(s).find((c) => c.id === id);
  if (!cur || !cur.books.includes(bookId)) return s;
  const next = withLibrary(s);
  const c = next.library.collections.find((x) => x.id === id);
  c.books = c.books.filter((b) => b !== bookId);
  return next;
}

/**
 * Save the interior settings of a book as a named preset (the PRESET_KEYS of `interior`; at most LIBRARY_LIMITS.presets). A name already used replaces that preset.
 * @param {Workspace} s @param {string} name @param {Record<string, any>} interior @param {string} [id] @returns {Workspace}
 */
export function savePreset(s, name, interior, id) {
  const clean = cleanName(name);
  const settings = normalizePresetInterior(interior);
  const list = presetsOf(s);
  if (clean === null || settings === null) return s;
  const same = list.find((p) => p.name.toLowerCase() === clean.toLowerCase());
  if (!same && list.length >= LIBRARY_LIMITS.presets) return s;
  const newId = same?.id ?? id ?? freshId('p', list);
  if (!ITEM_ID.test(newId)) return s;
  const next = clone(s);
  next.interiorPresets = same ? list.map((p) => (p.id === same.id ? { id: p.id, name: clean, interior: settings } : clone(p))) : [...list.map((p) => clone(p)), { id: newId, name: clean, interior: settings }];
  return ifFits(s, next);
}

/** @param {Workspace} s @param {string} id @returns {Workspace} */
export function deletePreset(s, id) {
  if (!presetsOf(s).some((p) => p.id === id)) return s;
  const next = clone(s);
  next.interiorPresets = presetsOf(s).filter((p) => p.id !== id);
  return next;
}

export function setShell(s, shell) {
  if (!SHELLS.includes(shell)) return s;
  const next = clone(s);
  next.shell = shell;
  return next;
}

export function setDensity(s, density) {
  if (!DENSITIES.includes(density)) return s;
  const next = clone(s);
  next.density = density;
  return next;
}

export function setExplorerShown(s, shown) {
  if (typeof shown !== 'boolean') return s;
  const next = clone(s);
  next.explorer = { ...next.explorer, shown };
  return next;
}

export function setExplorerWidth(s, width) {
  if (typeof width !== 'number' || !Number.isFinite(width)) return s;
  const next = clone(s);
  next.explorer = { ...next.explorer, width: clampWidth('explorer', width) };
  return next;
}

export function setInspectorShown(s, shown) {
  if (typeof shown !== 'boolean') return s;
  const next = clone(s);
  next.inspector = { ...next.inspector, shown };
  return next;
}

export function setInspectorWidth(s, width) {
  if (typeof width !== 'number' || !Number.isFinite(width)) return s;
  const next = clone(s);
  next.inspector = { ...next.inspector, width: clampWidth('inspector', width) };
  return next;
}

/** @param {Workspace} s @returns {string} */
export const serialize = (s) => JSON.stringify(s);

/** Is the serialized state within MAX_BYTES (UTF-8)? @param {Workspace} s */
export const fitsSize = (s) => new TextEncoder().encode(serialize(s)).length <= MAX_BYTES;
