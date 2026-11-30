// StoryRef (ADR 0008): one way to point at a story object. Pure: no Node imports, no I/O, so the web app may import it
// (@storyforge/format/story-ref) as well as the server. A StoryRef is navigation and selection only, never a stored object.
//
//   { kind, bookId, id, section?, anchor? }      text form: "<kind>:<id>" (id URL-encoded), book id from the path
//
// The kind is always explicit. Tasks, suggestions and notes all use the `note_` id prefix, so a kind is never inferred from an id.
import { isValidId, isValidSlug } from './ids.mjs';

/** The kinds a StoryRef may name in Phase 3. (`chapter` and `receipt` are deferred: no single read exists for them yet.) */
export const REF_KINDS = Object.freeze(['scene', 'entry', 'thread', 'event', 'note', 'canvas', 'task', 'suggestion']);

/** Kind -> the id prefix its ids carry. */
const PREFIX = { scene: 'scene', entry: 'entry', thread: 'thread', event: 'event', note: 'note', task: 'note', suggestion: 'note' };
/** Kinds whose reads also accept the object's slug. */
const SLUG_OK = new Set(['entry', 'thread', 'event']);
const MAX_TEXT = 200;
const isKind = (/** @type {unknown} */ k) => typeof k === 'string' && REF_KINDS.includes(k);
const isPlain = (/** @type {unknown} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Is `id` a valid id for `kind`? scene `scene_<ULID>`; entry, thread, event `<prefix>_<ULID>` or a slug; note, task, suggestion `note_<ULID>`;
 * canvas its file slug.
 * @param {string} kind @param {unknown} id
 */
export function validRefId(kind, id) {
  if (!isKind(kind) || typeof id !== 'string') return false;
  if (kind === 'canvas') return isValidSlug(id);
  if (isValidId(id, PREFIX[kind])) return true;
  return SLUG_OK.has(kind) && isValidSlug(id);
}

/** The optional anchor of a ref: { anchorId?, from?, to? } (ADR 0005 range model). @param {unknown} a */
function validAnchor(a) {
  if (!isPlain(a)) return false;
  const o = /** @type {Record<string, unknown>} */ (a);
  if (Object.keys(o).some((k) => k !== 'anchorId' && k !== 'from' && k !== 'to')) return false;
  if (o.anchorId !== undefined && (typeof o.anchorId !== 'string' || o.anchorId === '')) return false;
  for (const k of ['from', 'to']) if (o[k] !== undefined && !(Number.isInteger(o[k]) && /** @type {number} */ (o[k]) >= 0)) return false;
  return true;
}

/** Is `v` a well-formed StoryRef? @param {unknown} v */
export function isRef(v) {
  if (!isPlain(v)) return false;
  const r = /** @type {Record<string, any>} */ (v);
  if (!isKind(r.kind) || typeof r.bookId !== 'string' || r.bookId === '' || !validRefId(r.kind, r.id)) return false;
  if (r.section !== undefined && typeof r.section !== 'string') return false;
  if (r.anchor !== undefined && !validAnchor(r.anchor)) return false;
  return true;
}

/**
 * Make a StoryRef. `extra` may carry `section` and `anchor`. Throws a TypeError when the parts do not make a valid ref.
 * @param {string} kind @param {string} bookId @param {string} id @param {{ section?: string, anchor?: { anchorId?: string, from?: number, to?: number } }} [extra]
 * @returns {{ kind: string, bookId: string, id: string, section?: string, anchor?: { anchorId?: string, from?: number, to?: number } }}
 */
export function makeRef(kind, bookId, id, extra) {
  const ref = { kind, bookId, id, ...(extra?.section !== undefined ? { section: extra.section } : {}), ...(extra?.anchor !== undefined ? { anchor: extra.anchor } : {}) };
  if (!isRef(ref)) throw new TypeError(`not a valid StoryRef: ${String(kind)}:${String(id)}`);
  return ref.anchor ? { ...ref, anchor: { ...ref.anchor } } : ref;
}

/** The text form "<kind>:<id>", the id URL-encoded. Throws a TypeError for something that is not a ref. @param {{ kind: string, id: string }} ref */
export function formatRef(ref) {
  if (!isPlain(ref) || !isKind(ref.kind) || !validRefId(ref.kind, ref.id)) throw new TypeError('not a valid StoryRef');
  return `${ref.kind}:${encodeURIComponent(ref.id)}`;
}

/**
 * Parse "<kind>:<id>" (the id URL-encoded) for a book. Null for anything that is not a ref: an unknown kind, an id that is wrong for its kind, a missing
 * book id, a malformed escape, or text over 200 characters.
 * @param {unknown} text @param {string} bookId
 */
export function parseRef(text, bookId) {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_TEXT || typeof bookId !== 'string' || bookId === '') return null;
  const at = text.indexOf(':');
  if (at < 1) return null;
  const kind = text.slice(0, at);
  if (!isKind(kind)) return null;
  let id;
  try {
    id = decodeURIComponent(text.slice(at + 1));
  } catch {
    return null;
  }
  if (!validRefId(kind, id)) return null;
  return { kind, bookId, id };
}

/** A cache key: "<bookId>/<kind>:<id>". @param {{ kind: string, bookId: string, id: string }} ref */
export const refKey = (ref) => `${ref.bookId}/${ref.kind}:${ref.id}`;

/** Do two refs name the same object (book, kind and id; section and anchor do not count)? @param {any} a @param {any} b */
export function sameRef(a, b) {
  return isPlain(a) && isPlain(b) && isKind(a.kind) && a.kind === b.kind && a.bookId === b.bookId && a.id === b.id;
}
