// FsRepository write methods. No filesystem access here: every change goes through
// @storyforge/store (the single writer) or @storyforge/manuscript (which uses the store).
import { createHash } from 'node:crypto';
import path from 'node:path';
import { AI_LEVELS, DRAFT_VERSION_MAX, EDITION_MAX, GRAMMAR_DIALECTS, MILESTONE_KEYS, GRAMMAR_RULE_RE, INTERIOR_DEFAULTS, MAX_GRAMMAR_WORDS, STYLE_RULE_IDS, extractDocs, extractShared, isGrammarWord, isValidIsbn, preferenceProblems, readAiMade, stripAiMade, validate } from '@storyforge/format';
import { isMap, isScalar, parseDocument } from 'yaml';
import {
  archiveArc,
  archiveChapter,
  archiveScenes,
  restoreScenes,
  archiveEntry,
  archiveEvent,
  archiveLink,
  archiveNote,
  archiveRelationship,
  archiveClue,
  archiveSynopsis,
  archiveStructure,
  changeEntrySlug,
  createAct,
  createArc,
  createChapter,
  createCodexType,
  createEntry,
  createEvent,
  createLink,
  createNote,
  createClue,
  createRelationship,
  createSynopsis,
  createStructure,
  createThread,
  editFrontMatterLine,
  insertScene,
  mergeScenes,
  moveChapter,
  moveScene,
  renumberChapters,
  restoreArc,
  restoreEntry,
  restoreEvent,
  restoreLink,
  restoreNote,
  restoreRelationship,
  restoreClue,
  restoreSynopsis,
  restoreStructure,
  restoreOp,
  opUndoable,
  setActFields,
  setArcMilestones,
  setChapterFields,
  setEntryFields,
  setEventFields,
  setNoteFields,
  setRelationshipDevelopments,
  setStructureBeats,
  setSceneFields,
  setSceneCast,
  recordEventState,
  saveScenePlan,
  saveStoryPlan,
  setThreadFields,
  slugify,
  splitScene,
  ulid,
  updateArc,
  updateLink,
  updateRelationship,
  setClueKnowers,
  updateClue,
  updateSynopsis,
  updateStructure,
  uploadAttachment,
  isAssetImagePath,
} from '@storyforge/manuscript';
import { countWords } from '@storyforge/index';
import { openStore } from '@storyforge/store';
import { recordPath, renderAiRecord, selectRange, spliceReplacement } from './ai-rewrite.mjs';
import { createCheckMethods } from './check-scene.mjs';
import { checkTitle } from './create-series.mjs';
import { createContinuityExceptionMethods } from './continuity-exceptions.mjs';
import { createStyleDismissalMethods } from './style-dismissals.mjs';
import { createCommentMethods } from './comments.mjs';
import { createCoverMethods } from './cover-drafts.mjs';
import { createSuggestionMethods } from './suggestions.mjs';
import { createReceiptEngine } from './receipts.mjs';
import { recordProvenance } from './provenance.mjs';
import { createSnapshotTracker, planRetention, splitRevision } from './revisions.mjs';
import { localDate } from './writing-log.mjs';
import { wordDelta } from './word-delta.mjs';
import { parseFrontMatter } from './fm.mjs';

const CONTROL_RE = new RegExp(`[\x00-\x1f\x7f]`);
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });

/** Byte offset just past the closing front-matter `---` line (and its terminator), or -1. */
export function frontMatterEnd(buf) {
  let pos = buf.subarray(0, 3).equals(Buffer.from([0xef, 0xbb, 0xbf])) ? 3 : 0;
  const lineAt = (start) => {
    let nl = buf.indexOf(0x0a, start);
    const next = nl < 0 ? buf.length : nl + 1;
    const end = nl < 0 ? buf.length : nl;
    const text = buf.subarray(start, end).toString('latin1').replace(/\r$/, '');
    return { text, next };
  };
  const first = lineAt(pos);
  if (first.text !== '---' || pos >= buf.length) return -1;
  pos = first.next;
  while (pos < buf.length) {
    const line = lineAt(pos);
    if (line.text === '---') return line.next;
    pos = line.next;
  }
  return -1;
}

/**
 * M12: the bytes of a book.md / library.md with `preferences.ai.level` set to `level` (null removes it, and the `ai` and `preferences` maps with it when that leaves
 * them empty). Only the front matter is touched; comments and the other keys keep their place. `changed: false` when the file already says so.
 * @param {Buffer} bytes @param {string | null} level
 * @returns {{ ok: true, buf: Buffer, changed: boolean } | { ok: false, code: string, message: string }}
 */
export function withAiLevel(bytes, level) {
  return withAiSetting(bytes, 'level', level);
}

/**
 * The bytes of a book.md / library.md with `preferences.ai.<key>` set to `value` (null removes it, and the `ai` and `preferences` maps with it when that leaves
 * them empty). Only the front matter is touched. @param {Buffer} bytes @param {'level' | 'auto_accept'} key @param {string | boolean | null} value
 * @returns {{ ok: true, buf: Buffer, changed: boolean } | { ok: false, code: string, message: string }}
 */
export function withAiSetting(bytes, key, value) {
  const end = frontMatterEnd(bytes);
  if (end < 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'front matter is not terminated' };
  const head = bytes.subarray(0, end).toString('utf8');
  const firstNl = head.indexOf('\n');
  const rest = head.slice(firstNl + 1);
  const close = rest.lastIndexOf('---');
  const inner = rest.slice(0, close);
  const doc = parseDocument(inner, { version: '1.2', schema: 'core' });
  if (doc.errors.length > 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: `the front matter cannot be read: ${doc.errors[0].message}` };
  if (inner.trim() !== '' && !isMap(doc.contents)) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'the front matter is not a mapping' };
  const bad = { ok: false, code: 'BAD_ARGS', message: 'preferences in this file is not a mapping, so the AI settings cannot be set; edit it by hand' };
  if (inner.trim() === '') doc.contents = doc.createNode({});
  const prefs = doc.get('preferences', true);
  const hasPrefs = prefs !== undefined && prefs !== null && !(prefs?.value === null);
  if (hasPrefs && !isMap(prefs)) return /** @type {any} */ (bad);
  const ai = isMap(prefs) ? prefs.get('ai', true) : undefined;
  const hasAi = ai !== undefined && ai !== null && !(ai?.value === null);
  if (hasAi && !isMap(ai)) return /** @type {any} */ (bad);
  if (value === null) {
    if (!isMap(ai)) return { ok: true, buf: bytes, changed: false };
    ai.delete(key);
    if (ai.items.length === 0 && isMap(prefs)) {
      prefs.delete('ai');
      if (prefs.items.length === 0) doc.delete('preferences');
    }
  } else if (isMap(ai)) ai.set(key, value);
  else if (isMap(prefs)) prefs.set('ai', doc.createNode({ [key]: value }));
  else doc.set('preferences', doc.createNode({ ai: { [key]: value } }));
  const text = doc.toString({ lineWidth: 0 });
  const next = Buffer.concat([Buffer.from(head.slice(0, firstNl + 1) + (head.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text) + rest.slice(close), 'utf8'), bytes.subarray(end)]);
  return { ok: true, buf: next, changed: !next.equals(bytes) };
}

/** v3 Phase 4: the book.md keys the Preflight "Book details & edition" form may change, and how long each text may be. */
export const BOOK_METADATA_KEYS = ['subtitle', 'pen_name', 'genre', 'language', 'edition', 'isbn', 'cover', 'draft_version', 'word_target', 'planned_chapters', 'planned_scenes', 'milestones', 'status'];
/** The book statuses book.md may carry (the format schema's list); `status` is required in book.md, so it can be set but not removed. */
const BOOK_STATUSES = ['planning', 'drafting', 'revising', 'complete', 'archived'];
/** v3 Phase 9 M1: whole-number keys; `word_target` may be 0, the planned totals start at 1. */
const BOOK_INT_KEYS = { word_target: 0, planned_chapters: 1, planned_scenes: 1 };
const MAX_BOOK_INT = 10_000_000;
const ISO_DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A real calendar day YYYY-MM-DD. @param {unknown} v */
const isIsoDay = (v) => {
  if (typeof v !== 'string' || !ISO_DAY_RE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/**
 * v3 Phase 9 M1: the milestone map of a patch, normalised (fixed keys, in MILESTONE_KEYS order; each { done, done_at?, target? }). An empty map is null (remove the key).
 * @param {unknown} raw @returns {{ ok: true, value: Record<string, any> | null } | { ok: false, message: string }}
 */
function normaliseMilestones(raw) {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, message: 'milestones must be an object keyed by stage' };
  for (const k of Object.keys(raw)) if (!MILESTONE_KEYS.includes(k)) return { ok: false, message: `milestone must be one of ${MILESTONE_KEYS.join(', ')}` };
  /** @type {Record<string, any>} */
  const out = {};
  for (const key of MILESTONE_KEYS) {
    if (!Object.hasOwn(raw, key)) continue;
    const v = /** @type {any} */ (raw)[key];
    if (v === null || typeof v !== 'object' || Array.isArray(v)) return { ok: false, message: `milestones.${key} must be an object with done` };
    for (const k of Object.keys(v)) if (!['done', 'done_at', 'target'].includes(k)) return { ok: false, message: `milestones.${key}.${k} is not a milestone field` };
    if (typeof v.done !== 'boolean') return { ok: false, message: `milestones.${key}.done must be true or false` };
    /** @type {Record<string, any>} */
    const m = { done: v.done };
    for (const k of ['done_at', 'target']) {
      if (v[k] === undefined || v[k] === null || v[k] === '') continue;
      if (!isIsoDay(v[k])) return { ok: false, message: `milestones.${key}.${k} must be a date YYYY-MM-DD` };
      m[k] = v[k];
    }
    out[key] = m;
  }
  return { ok: true, value: Object.keys(out).length === 0 ? null : out };
}
const BOOK_TEXT_LIMITS = { subtitle: 200, pen_name: 80, edition: EDITION_MAX, draft_version: DRAFT_VERSION_MAX };
const LANGUAGE_TAG_RE = /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/;
const MAX_GENRES = 10;
const MAX_GENRE_LENGTH = 40;

/**
 * v3 Phase 4: check a book-details patch. Each value is a string (trimmed; '' removes the key), null (removes the key), or for `genre` also a list of strings (or a comma-separated
 * string; an empty list removes it). Returns the normalised patch (a string, a list, or null for "remove") or the first problem with the field it is about.
 * @param {unknown} patch
 * @returns {{ ok: true, values: Record<string, string | number | string[] | Record<string, any> | null> } | { ok: false, code: 'BAD_ARGS', field: string | null, message: string }}
 */
export function checkBookMetadata(patch) { // v3 Phase 9 M1: also draft_version, word_target, planned_chapters, planned_scenes, milestones
  const bad = (field, message) => ({ ok: /** @type {const} */ (false), code: /** @type {const} */ ('BAD_ARGS'), field, message });
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return bad(null, `expected an object with any of: ${BOOK_METADATA_KEYS.join(', ')}`);
  /** @type {Record<string, string | number | string[] | Record<string, any> | null>} */
  const values = {};
  for (const [key, raw] of Object.entries(patch)) {
    if (!BOOK_METADATA_KEYS.includes(key)) return bad(key, `${key} cannot be changed here; allowed: ${BOOK_METADATA_KEYS.join(', ')}`);
    if (key === 'status') {
      if (typeof raw !== 'string' || !BOOK_STATUSES.includes(raw.trim())) return bad(key, `status must be one of ${BOOK_STATUSES.join(', ')}; it cannot be removed`);
      values[key] = raw.trim();
      continue;
    }
    if (raw === null || raw === undefined) {
      values[key] = null;
      continue;
    }
    if (key === 'cover') {
      // v3 Phase 9 M1: a book-relative image under assets/ (an upload from POST /assets?for=cover); null or '' removes it. The file must exist (checked on write).
      if (typeof raw !== 'string') return bad(key, 'cover must be a path under assets/, or null to remove it');
      const p = raw.trim();
      if (p === '') {
        values[key] = null;
        continue;
      }
      if (!isAssetImagePath(p)) return bad(key, 'cover must be a path to a png, jpg, jpeg, webp or gif under assets/');
      values[key] = p;
      continue;
    }
    if (key === 'milestones') {
      const m = normaliseMilestones(raw);
      if (!m.ok) return bad(key, m.message);
      values[key] = m.value;
      continue;
    }
    if (Object.hasOwn(BOOK_INT_KEYS, key)) {
      const min = /** @type {Record<string, number>} */ (BOOK_INT_KEYS)[key];
      const n = typeof raw === 'string' && raw.trim() === '' ? null : typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : raw;
      if (n === null) {
        values[key] = null;
        continue;
      }
      if (typeof n !== 'number' || !Number.isInteger(n) || n < min || n > MAX_BOOK_INT) return bad(key, `${key} must be a whole number from ${min} to ${MAX_BOOK_INT}`);
      values[key] = n;
      continue;
    }
    if (key === 'genre') {
      const items = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(',') : null;
      if (items === null || items.some((x) => typeof x !== 'string')) return bad(key, 'genre must be a list of words, or one comma-separated string');
      const list = items.map((x) => x.trim()).filter((x) => x !== '');
      if (list.length > MAX_GENRES) return bad(key, `genre may hold at most ${MAX_GENRES} entries`);
      if (list.some((x) => x.length > MAX_GENRE_LENGTH || CONTROL_RE.test(x))) return bad(key, `each genre must be one line of at most ${MAX_GENRE_LENGTH} characters`);
      values[key] = list.length === 0 ? null : list;
      continue;
    }
    if (typeof raw !== 'string') return bad(key, `${key} must be text`);
    const text = raw.trim();
    if (CONTROL_RE.test(text)) return bad(key, `${key} must be one line of text`);
    if (text === '') {
      values[key] = null;
      continue;
    }
    if (key === 'language' && (text.length > 35 || !LANGUAGE_TAG_RE.test(text))) return bad(key, 'language must be a language tag such as en or en-GB');
    if (key === 'isbn' && !isValidIsbn(text)) return bad(key, 'isbn must be a valid ISBN-10 or ISBN-13 (the check digit must match; hyphens are fine)');
    const limit = /** @type {Record<string, number>} */ (BOOK_TEXT_LIMITS)[key];
    if (limit !== undefined && text.length > limit) return bad(key, `${key} may be at most ${limit} characters`);
    values[key] = text;
  }
  return { ok: true, values };
}

/** One-line YAML for a text value: plain when it reads back as the same string, else double-quoted (JSON strings are valid YAML). @param {string} s */
function yamlScalar(s) {
  if (!/^\s|\s$|#|^[-?:,[\]{}&*!|>'"%@`]/.test(s)) {
    const back = parseDocument(`k: ${s}`, { version: '1.2', schema: 'core' });
    if (back.errors.length === 0 && back.toJS()?.k === s) return s;
  }
  return JSON.stringify(s);
}
/** An item of a flow list ([a, b]): plain only for simple words, so a comma or bracket can never split it. @param {string} s */
const yamlFlowItem = (s) => (/^[A-Za-z0-9][A-Za-z0-9 .'-]*$/.test(s) && yamlScalar(s) === s ? s : JSON.stringify(s));
/** @param {unknown} a @param {unknown} b */
const sameValue = (a, b) => {
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i]);
  if (a !== null && typeof a === 'object') return b !== null && typeof b === 'object' && !Array.isArray(b) && canonicalJson(a) === canonicalJson(b);
  return a === b;
};
/** JSON with object keys sorted, so two maps with the same content compare equal. @param {unknown} v @returns {string} */
const canonicalJson = (v) =>
  v !== null && typeof v === 'object' && !Array.isArray(v)
    ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(/** @type {any} */ (v)[k])}`).join(',')}}`
    : JSON.stringify(v);
/**
 * The one-line YAML of a value: a string as a scalar, a whole number as is, a list as a flow list, a map as JSON (a valid YAML flow mapping: dates stay quoted strings).
 * @param {string | number | string[] | Record<string, any>} value
 */
const yamlValue = (value) =>
  typeof value === 'number' ? String(value) : Array.isArray(value) ? `[${value.map(yamlFlowItem).join(', ')}]` : typeof value === 'object' ? JSON.stringify(value) : yamlScalar(value);

/**
 * v3 Phase 4: the bytes of a book.md with the book-details keys of `values` (from checkBookMetadata) set or, for null, removed. Byte-precise: only the lines of keys whose value
 * really changes are rewritten (a key the file already has with that value is left exactly as written, quoting and spacing included); every other line and the body are copied
 * unchanged, and a new key is added at the end of the front matter. `changed: false` when the file already says so.
 * @param {Buffer} bytes @param {Record<string, string | number | string[] | Record<string, any> | null>} values
 * @returns {{ ok: true, buf: Buffer, changed: boolean } | { ok: false, code: string, message: string }}
 */
export function withBookMetadata(bytes, values) {
  const end = frontMatterEnd(bytes);
  if (end < 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'front matter is not terminated' };
  const head = bytes.subarray(0, end).toString('utf8');
  const firstNl = head.indexOf('\n');
  const rest = head.slice(firstNl + 1);
  const close = rest.lastIndexOf('---');
  const inner = rest.slice(0, close);
  const doc = parseDocument(inner, { version: '1.2', schema: 'core' });
  if (doc.errors.length > 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: `the front matter cannot be read: ${doc.errors[0].message}` };
  if (!isMap(doc.contents)) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'the front matter is not a mapping' };
  const current = /** @type {Record<string, unknown>} */ (doc.toJS() ?? {});
  const eol = inner.includes('\r\n') ? '\r\n' : '\n';
  /** the end of the line holding offset `at`, before its line break */
  const lineEnd = (/** @type {number} */ at) => {
    const nl = inner.indexOf('\n', at);
    if (nl < 0) return inner.length;
    return inner[nl - 1] === '\r' ? nl - 1 : nl;
  };
  /** @type {{ start: number, end: number, text: string }[]} */
  const edits = [];
  let append = '';
  for (const [key, value] of Object.entries(values)) {
    const now = Object.hasOwn(current, key) ? current[key] : undefined;
    if (value === null ? now === undefined : sameValue(value, now)) continue; // already so: the line stays exactly as written
    const pair = /** @type {any[]} */ (doc.contents.items).find((p) => isScalar(p.key) && p.key.value === key);
    const line = value === null ? null : `${key}: ${yamlValue(value)}`;
    if (!pair) {
      if (line !== null) append += line + eol;
      continue;
    }
    const start = inner.lastIndexOf('\n', pair.key.range[0] - 1) + 1;
    // a block value (genre:\n  - a) ends at its last item; an empty value (subtitle:) at the end of the key's line
    let valueEnd = pair.value?.range ? Math.max(pair.value.range[1], start) : lineEnd(start);
    while (valueEnd > start && (inner[valueEnd - 1] === '\n' || inner[valueEnd - 1] === '\r')) valueEnd -= 1; // a block collection's range ends after its last line break
    if (line === null) {
      const nl = inner.indexOf('\n', valueEnd);
      edits.push({ start, end: nl < 0 ? inner.length : nl + 1, text: '' });
    } else edits.push({ start, end: valueEnd, text: line });
  }
  let out = inner;
  for (const e of edits.sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  if (append) out = (out === '' || out.endsWith('\n') ? out : out + eol) + append;
  const next = Buffer.concat([Buffer.from(head.slice(0, firstNl + 1) + out + rest.slice(close), 'utf8'), bytes.subarray(end)]);
  return { ok: true, buf: next, changed: !next.equals(bytes) };
}

const GRAMMAR_PATCH_KEYS = ['enabled', 'dialect', 'addWords', 'removeWords', 'disableRules', 'enableRules'];

/**
 * M13-J02: the bytes of a book.md with `preferences.checks.grammar` changed by `patch` (the Grammar checks settings). Only the front matter is touched, through the YAML
 * Document, so comments and the other keys keep their place; the body bytes are copied unchanged. `addWords` appends the words not already listed, in order;
 * `removeWords` removes exact matches; `disableRules` sets a rule to false; `enableRules` deletes the rule's entry. `changed: false` when the file already says so.
 * `grammar` is the resulting `checks.grammar` map as written in this file.
 * @param {Buffer} bytes
 * @param {{ enabled?: boolean, dialect?: string, addWords?: string[], removeWords?: string[], disableRules?: string[], enableRules?: string[] }} patch
 * @returns {{ ok: true, buf: Buffer, changed: boolean, grammar: Record<string, any> } | { ok: false, code: string, message: string }}
 */
export function withGrammarChecks(bytes, patch) {
  const badArgs = (message) => ({ ok: false, code: 'BAD_ARGS', message });
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return badArgs('the grammar settings change must be an object');
  for (const k of Object.keys(patch)) if (!GRAMMAR_PATCH_KEYS.includes(k)) return badArgs(`unknown grammar setting ${k}`);
  if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') return badArgs('enabled must be true or false');
  if (patch.dialect !== undefined && !GRAMMAR_DIALECTS.includes(patch.dialect)) return badArgs(`dialect must be one of ${GRAMMAR_DIALECTS.join(', ')}`);
  for (const k of ['addWords', 'removeWords']) {
    if (patch[k] === undefined) continue;
    if (!Array.isArray(patch[k])) return badArgs(`${k} must be a list of words`);
    if (!patch[k].every(isGrammarWord)) return badArgs(`${k} holds a word that is not 1 to 64 characters with no space at either end and no line break`);
  }
  for (const k of ['disableRules', 'enableRules']) {
    if (patch[k] === undefined) continue;
    if (!Array.isArray(patch[k])) return badArgs(`${k} must be a list of rule names`);
    if (!patch[k].every((r) => typeof r === 'string' && GRAMMAR_RULE_RE.test(r))) return badArgs(`${k} holds a rule name that is not a letter followed by up to 63 letters or digits`);
  }
  const end = frontMatterEnd(bytes);
  if (end < 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'front matter is not terminated' };
  const head = bytes.subarray(0, end).toString('utf8');
  const firstNl = head.indexOf('\n');
  const rest = head.slice(firstNl + 1);
  const close = rest.lastIndexOf('---');
  const inner = rest.slice(0, close);
  const doc = parseDocument(inner, { version: '1.2', schema: 'core' });
  if (doc.errors.length > 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: `the front matter cannot be read: ${doc.errors[0].message}` };
  if (inner.trim() !== '' && !isMap(doc.contents)) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'the front matter is not a mapping' };
  const refuse = (what) => badArgs(`${what} in this file is not a mapping, so the grammar settings cannot be changed; edit it by hand`);
  if (inner.trim() === '') doc.contents = doc.createNode({});
  const present = (n) => n !== undefined && n !== null && !(n?.value === null);
  let prefs = doc.get('preferences', true);
  if (present(prefs) && !isMap(prefs)) return /** @type {any} */ (refuse('preferences'));
  let checks = isMap(prefs) ? prefs.get('checks', true) : undefined;
  if (present(checks) && !isMap(checks)) return /** @type {any} */ (refuse('checks'));
  let grammar = isMap(checks) ? checks.get('grammar', true) : undefined;
  if (present(grammar) && !isMap(grammar)) return /** @type {any} */ (refuse('grammar'));
  const cur = isMap(grammar) ? /** @type {Record<string, any>} */ (grammar.toJSON() ?? {}) : {};
  if (cur.words !== undefined && !Array.isArray(cur.words)) return badArgs('words in this file is not a list, so the grammar settings cannot be changed; edit it by hand');
  if (cur.rules !== undefined && (cur.rules === null || typeof cur.rules !== 'object' || Array.isArray(cur.rules))) return badArgs('rules in this file is not a mapping, so the grammar settings cannot be changed; edit it by hand');

  const next = { ...cur };
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  if (patch.dialect !== undefined) next.dialect = patch.dialect;
  let words = [...(cur.words ?? [])];
  for (const w of patch.removeWords ?? []) words = words.filter((x) => x !== w);
  for (const w of patch.addWords ?? []) if (!words.includes(w)) words.push(w);
  if (words.length > MAX_GRAMMAR_WORDS) return badArgs(`the book dictionary holds at most ${MAX_GRAMMAR_WORDS} words`);
  if (words.length > 0 || cur.words !== undefined) next.words = words;
  const rules = { ...(cur.rules ?? {}) };
  for (const r of patch.disableRules ?? []) rules[r] = false;
  for (const r of patch.enableRules ?? []) delete rules[r];
  if (Object.keys(rules).length > 0 || cur.rules !== undefined) next.rules = rules;
  // a list or map that the change emptied is removed, not left as `[]` / `{}`
  if (words.length === 0 && (patch.removeWords ?? []).length > 0) delete next.words;
  if (Object.keys(rules).length === 0 && (patch.enableRules ?? []).length > 0) delete next.rules;

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const keys = new Set([...Object.keys(cur), ...Object.keys(next)]);
  const changedKeys = [...keys].filter((k) => !same(cur[k], next[k]));
  if (changedKeys.length === 0) return { ok: true, buf: bytes, changed: false, grammar: cur };

  if (!isMap(prefs)) { prefs = doc.createNode({}); doc.set('preferences', prefs); }
  if (!isMap(checks)) { checks = doc.createNode({}); prefs.set('checks', checks); }
  if (!isMap(grammar)) { grammar = doc.createNode({}); checks.set('grammar', grammar); }
  for (const k of changedKeys) {
    if (next[k] === undefined) grammar.delete(k);
    else grammar.set(k, doc.createNode(next[k]));
  }
  if (grammar.items.length === 0) {
    checks.delete('grammar');
    if (checks.items.length === 0) {
      prefs.delete('checks');
      if (prefs.items.length === 0) doc.delete('preferences');
    }
  }
  const text = doc.toString({ lineWidth: 0 });
  const buf = Buffer.concat([Buffer.from(head.slice(0, firstNl + 1) + (head.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text) + rest.slice(close), 'utf8'), bytes.subarray(end)]);
  return { ok: true, buf, changed: !buf.equals(bytes), grammar: next };
}

/**
 * M13-J03: the bytes of a book.md with `preferences.checks.style` changed by `patch` (the Style checks settings). Same discipline as withGrammarChecks: only the front matter is
 * touched, through the YAML Document (comments and other keys keep their place), the body bytes are copied unchanged. `enabled` sets the switch; `rules` maps a rule id to that
 * rule's whole map, which replaces the rule's map in the file. The resulting `checks.style` map is validated with preferenceProblems before anything is returned (BAD_ARGS
 * with the first problem). `style` is the resulting `checks.style` map as written in this file; `changed: false` when the file already says so.
 * @param {Buffer} bytes
 * @param {{ enabled?: boolean, rules?: Record<string, Record<string, any>> }} patch
 * @returns {{ ok: true, buf: Buffer, changed: boolean, style: Record<string, any> } | { ok: false, code: string, message: string }}
 */
export function withStyleChecks(bytes, patch) {
  const badArgs = (message) => ({ ok: false, code: 'BAD_ARGS', message });
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return badArgs('the style settings change must be an object');
  for (const k of Object.keys(patch)) if (k !== 'enabled' && k !== 'rules') return badArgs(`unknown style setting ${k}`);
  if (patch.enabled !== undefined && typeof patch.enabled !== 'boolean') return badArgs('enabled must be true or false');
  if (patch.rules !== undefined) {
    if (patch.rules === null || typeof patch.rules !== 'object' || Array.isArray(patch.rules)) return badArgs('rules must be a mapping of rule id to that rule’s whole settings');
    for (const [id, map] of Object.entries(patch.rules)) {
      if (!STYLE_RULE_IDS.includes(id)) return badArgs(`unknown style rule ${id} (rules: ${STYLE_RULE_IDS.join(', ')})`);
      if (map === null || typeof map !== 'object' || Array.isArray(map)) return badArgs(`${id} must be a mapping`);
    }
  }
  const end = frontMatterEnd(bytes);
  if (end < 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'front matter is not terminated' };
  const head = bytes.subarray(0, end).toString('utf8');
  const firstNl = head.indexOf('\n');
  const rest = head.slice(firstNl + 1);
  const close = rest.lastIndexOf('---');
  const inner = rest.slice(0, close);
  const doc = parseDocument(inner, { version: '1.2', schema: 'core' });
  if (doc.errors.length > 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: `the front matter cannot be read: ${doc.errors[0].message}` };
  if (inner.trim() !== '' && !isMap(doc.contents)) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'the front matter is not a mapping' };
  const refuse = (what) => badArgs(`${what} in this file is not a mapping, so the style settings cannot be changed; edit it by hand`);
  if (inner.trim() === '') doc.contents = doc.createNode({});
  const present = (n) => n !== undefined && n !== null && !(n?.value === null);
  let prefs = doc.get('preferences', true);
  if (present(prefs) && !isMap(prefs)) return /** @type {any} */ (refuse('preferences'));
  let checks = isMap(prefs) ? prefs.get('checks', true) : undefined;
  if (present(checks) && !isMap(checks)) return /** @type {any} */ (refuse('checks'));
  let style = isMap(checks) ? checks.get('style', true) : undefined;
  if (present(style) && !isMap(style)) return /** @type {any} */ (refuse('style'));
  const cur = isMap(style) ? /** @type {Record<string, any>} */ (style.toJSON() ?? {}) : {};
  if (cur.rules !== undefined && (cur.rules === null || typeof cur.rules !== 'object' || Array.isArray(cur.rules))) return badArgs('rules in this file is not a mapping, so the style settings cannot be changed; edit it by hand');

  const next = { ...cur };
  if (patch.enabled !== undefined) next.enabled = patch.enabled;
  const rules = { ...(cur.rules ?? {}), ...(patch.rules ?? {}) };
  if (Object.keys(rules).length > 0 || cur.rules !== undefined) next.rules = rules;
  const problems = preferenceProblems('checks', { style: next });
  if (problems.length > 0) return badArgs(`${problems[0].location.replace(/^checks\.style\./, '')}: ${problems[0].message}`);

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  if (same(cur, next)) return { ok: true, buf: bytes, changed: false, style: cur };

  if (!isMap(prefs)) { prefs = doc.createNode({}); doc.set('preferences', prefs); }
  if (!isMap(checks)) { checks = doc.createNode({}); prefs.set('checks', checks); }
  if (!isMap(style)) { style = doc.createNode({}); checks.set('style', style); }
  if (!same(cur.enabled, next.enabled)) style.set('enabled', doc.createNode(next.enabled));
  if (next.rules !== undefined) {
    let rulesNode = style.get('rules', true);
    if (!isMap(rulesNode)) { rulesNode = doc.createNode({}); style.set('rules', rulesNode); }
    for (const [id, map] of Object.entries(next.rules)) if (!same(cur.rules?.[id], map)) rulesNode.set(id, doc.createNode(map));
  }
  const text = doc.toString({ lineWidth: 0 });
  const buf = Buffer.concat([Buffer.from(head.slice(0, firstNl + 1) + (head.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text) + rest.slice(close), 'utf8'), bytes.subarray(end)]);
  return { ok: true, buf, changed: !buf.equals(bytes), style: next };
}

/**
 * M13-J04: the bytes of a book.md with `preferences.checks.epub.validate` set (the "Validate with EPUBCheck" choice of the Export dialog). Same discipline as withStyleChecks: only the
 * front matter is touched, through the YAML Document; the body bytes are copied unchanged. `epub` is the resulting `checks.epub` map as written in this file; `changed: false` when
 * the file already says so.
 * @param {Buffer} bytes
 * @param {{ validate: boolean }} patch
 * @returns {{ ok: true, buf: Buffer, changed: boolean, epub: Record<string, any> } | { ok: false, code: string, message: string }}
 */
export function withEpubChecks(bytes, patch) {
  const badArgs = (message) => ({ ok: false, code: 'BAD_ARGS', message });
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return badArgs('the EPUB settings change must be an object');
  for (const k of Object.keys(patch)) if (k !== 'validate') return badArgs(`unknown EPUB setting ${k}`);
  if (typeof patch.validate !== 'boolean') return badArgs('validate must be true or false');
  const end = frontMatterEnd(bytes);
  if (end < 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'front matter is not terminated' };
  const head = bytes.subarray(0, end).toString('utf8');
  const firstNl = head.indexOf('\n');
  const rest = head.slice(firstNl + 1);
  const close = rest.lastIndexOf('---');
  const inner = rest.slice(0, close);
  const doc = parseDocument(inner, { version: '1.2', schema: 'core' });
  if (doc.errors.length > 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: `the front matter cannot be read: ${doc.errors[0].message}` };
  if (inner.trim() !== '' && !isMap(doc.contents)) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'the front matter is not a mapping' };
  const refuse = (what) => badArgs(`${what} in this file is not a mapping, so the EPUB settings cannot be changed; edit it by hand`);
  if (inner.trim() === '') doc.contents = doc.createNode({});
  const present = (n) => n !== undefined && n !== null && !(n?.value === null);
  let prefs = doc.get('preferences', true);
  if (present(prefs) && !isMap(prefs)) return /** @type {any} */ (refuse('preferences'));
  let checks = isMap(prefs) ? prefs.get('checks', true) : undefined;
  if (present(checks) && !isMap(checks)) return /** @type {any} */ (refuse('checks'));
  let epub = isMap(checks) ? checks.get('epub', true) : undefined;
  if (present(epub) && !isMap(epub)) return /** @type {any} */ (refuse('epub'));
  const cur = isMap(epub) ? /** @type {Record<string, any>} */ (epub.toJSON() ?? {}) : {};
  const next = { ...cur, validate: patch.validate };
  if (cur.validate === patch.validate) return { ok: true, buf: bytes, changed: false, epub: cur };

  if (!isMap(prefs)) { prefs = doc.createNode({}); doc.set('preferences', prefs); }
  if (!isMap(checks)) { checks = doc.createNode({}); prefs.set('checks', checks); }
  if (!isMap(epub)) { epub = doc.createNode({}); checks.set('epub', epub); }
  epub.set('validate', doc.createNode(patch.validate));
  const text = doc.toString({ lineWidth: 0 });
  const buf = Buffer.concat([Buffer.from(head.slice(0, firstNl + 1) + (head.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text) + rest.slice(close), 'utf8'), bytes.subarray(end)]);
  return { ok: true, buf, changed: !buf.equals(bytes), epub: next };
}

/**
 * M13-J05: the bytes of a book.md with `preferences.interior` changed by `patch` (the Book interior layout). Same discipline as withEpubChecks: only the front matter is touched,
 * through the YAML Document (comments and other keys keep their place); the body bytes are copied unchanged. The patch is a shallow merge: `margins`, `frontMatter` and `backMatter`
 * replace as wholes. The merged map is validated with preferenceProblems('interior', ...) before anything is returned (BAD_ARGS with the first problem); a file without `version`
 * gets `version: 1`. `interior` is the resulting map as written in this file; `changed: false` when the file already says so.
 * @param {Buffer} bytes
 * @param {Record<string, any>} patch any of the keys of INTERIOR_DEFAULTS
 * @returns {{ ok: true, buf: Buffer, changed: boolean, interior: Record<string, any> } | { ok: false, code: string, message: string }}
 */
export function withInteriorLayout(bytes, patch) {
  const badArgs = (message) => ({ ok: false, code: 'BAD_ARGS', message });
  if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return badArgs('the interior settings change must be an object');
  if (Object.keys(patch).length === 0) return badArgs('the interior settings change must name at least one setting');
  for (const k of Object.keys(patch)) if (!Object.hasOwn(INTERIOR_DEFAULTS, k)) return badArgs(`unknown interior setting ${k}`);
  const end = frontMatterEnd(bytes);
  if (end < 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'front matter is not terminated' };
  const head = bytes.subarray(0, end).toString('utf8');
  const firstNl = head.indexOf('\n');
  const rest = head.slice(firstNl + 1);
  const close = rest.lastIndexOf('---');
  const inner = rest.slice(0, close);
  const doc = parseDocument(inner, { version: '1.2', schema: 'core' });
  if (doc.errors.length > 0) return { ok: false, code: 'NOT_A_DOCUMENT', message: `the front matter cannot be read: ${doc.errors[0].message}` };
  if (inner.trim() !== '' && !isMap(doc.contents)) return { ok: false, code: 'NOT_A_DOCUMENT', message: 'the front matter is not a mapping' };
  const refuse = (what) => badArgs(`${what} in this file is not a mapping, so the interior settings cannot be changed; edit it by hand`);
  if (inner.trim() === '') doc.contents = doc.createNode({});
  const present = (n) => n !== undefined && n !== null && !(n?.value === null);
  let prefs = doc.get('preferences', true);
  if (present(prefs) && !isMap(prefs)) return /** @type {any} */ (refuse('preferences'));
  let interior = isMap(prefs) ? prefs.get('interior', true) : undefined;
  if (present(interior) && !isMap(interior)) return /** @type {any} */ (refuse('interior'));
  const cur = isMap(interior) ? /** @type {Record<string, any>} */ (interior.toJSON() ?? {}) : {};
  const next = { version: 1, ...cur, ...patch };
  const problems = preferenceProblems('interior', next);
  if (problems.length > 0) return badArgs(`${problems[0].location.replace(/^interior\./, '')}: ${problems[0].message}`);

  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const changedKeys = Object.keys(next).filter((k) => !same(cur[k], next[k]));
  if (changedKeys.length === 0) return { ok: true, buf: bytes, changed: false, interior: cur };

  if (!isMap(prefs)) { prefs = doc.createNode({}); doc.set('preferences', prefs); }
  if (!isMap(interior)) { interior = doc.createNode({}); prefs.set('interior', interior); }
  for (const k of changedKeys) interior.set(k, doc.createNode(next[k]));
  const text = doc.toString({ lineWidth: 0 });
  const buf = Buffer.concat([Buffer.from(head.slice(0, firstNl + 1) + (head.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text) + rest.slice(close), 'utf8'), bytes.subarray(end)]);
  return { ok: true, buf, changed: !buf.equals(bytes), interior: next };
}

const OP_WORDS = { write: 'Changed', archive: 'Archived', restore: 'Restored', restoreOp: 'Undid' };
/** One plain line for an AI Activity item: what kind of change and which files. @param {string} op @param {string[]} files */
function aiActivitySummary(op, files) {
  const words = OP_WORDS[op] ?? (typeof op === 'string' && op !== '' ? op.replace(/([A-Z])/g, ' $1').toLowerCase().replace(/^./, (c) => c.toUpperCase()) : 'Changed');
  if (files.length === 0) return words;
  return `${words}: ${files.slice(0, 3).join(', ')}${files.length > 3 ? ` and ${files.length - 3} more` : ''}`;
}

const errKey = (d) => `${d.code}\0${d.file}\0${d.location}`;

/**
 * @param {{ root: string, getScene: (bookId: string, sceneId: string) => Promise<any>,
 *           afterWrite?: (bookPath: string) => void, reconcile?: (bookPath: string) => Promise<any>, reconcileChanged?: (bookPath: string) => Promise<any>,
 *           activity?: ReturnType<typeof import('./activity.mjs').createActivity>, now?: () => number | Date,
 *           receipts?: ReturnType<typeof import('./receipts.mjs').createReceiptEngine> }} deps
 *   `afterWrite` runs after every successful change; `reconcile` (structure commands) brings the book's index up to date before the call returns
 *   (a full rebuild); `reconcileChanged` does the same by re-reading only the files that changed (suggestion decisions use it).
 */
export function createWriteMethods({ root, getScene, afterWrite = () => {}, reconcile, reconcileChanged, activity, now = () => Date.now(), receipts = createReceiptEngine({ root, now }), readValidate }) {
  const bookRootOf = (book) => (book.path === '' ? root : path.join(root, ...book.path.split('/')));
  const toLibRel = (book, p) => (book.path === '' ? p : `${book.path}/${p}`);
  const toBookRel = (book, p) => (book.path === '' ? p : p.startsWith(`${book.path}/`) ? p.slice(book.path.length + 1) : null);

  /** Writes see the disk (a fresh validate()); pure reads pass `{ read: true }` to share the cached result when there is one. */
  async function findBook(bookId, { read = false } = {}) {
    const result = await (read && readValidate ? readValidate() : validate(root));
    const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
    return book ? { book, diagnostics: result.diagnostics } : null;
  }

  /** The conflict result: the scene as it is on disk now (null if it is not a live scene). */
  async function conflict(r, bookId, sceneId) {
    const current = sceneId ? await getScene(bookId, sceneId) : null;
    return { ok: false, code: 'CONFLICT', current, ...(r.current ? { current_sha256: r.current.sha256 } : {}) };
  }

  /**
   * Run one store move (archive or restore), then undo it if the library gained a validation error.
   * @param {string} bookId
   * @param {{ op: string, bookRel: (book: any) => string | null, sceneId?: string,
   *           call: (tx: any, rel: string) => Promise<any> }} p
   */
  async function guardedMove(bookId, { op, bookRel, sceneId, call }) {
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const { book, diagnostics: before } = found;
    const rel = bookRel(book);
    if (rel === null) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(book));
    const known = new Set(before.filter((d) => d.severity === 'error').map(errKey));
    const r = await store.batch(op, { bookId, path: toLibRel(book, rel) }, (tx) => call(tx, rel), {
      verify: async () => {
        const after = (await validate(root)).diagnostics;
        const fresh = after.filter((d) => d.severity === 'error' && !known.has(errKey(d)));
        if (fresh.length) {
          const err = new Error('the change would introduce new errors');
          /** @type {any} */ (err).diagnostics = fresh;
          throw err;
        }
      },
    });
    if (r.ok) {
      await receipts.noteOwnWrites(book, [r.value.path]);
      afterWrite(book.path);
      return { ok: true, code: 'OK', path: toLibRel(book, r.value.path), sha256: r.value.sha256 };
    }
    if (r.code === 'CONFLICT') return conflict(r, bookId, sceneId);
    if (r.code === 'ROLLED_BACK') {
      return fail('ROLLED_BACK', { message: r.message, diagnostics: r.diagnostics ?? [], ...(r.rollbackErrors ? { rollbackErrors: r.rollbackErrors } : {}) });
    }
    return fail(r.code, r.message ? { message: r.message } : {});
  }

  const nowMs = () => Number(now());
  const tracker = createSnapshotTracker();

  /** Prune a scene's snapshots by the retention rules (moved to the trash, never deleted). */
  async function applyRetention(store, sceneId) {
    const files = planRetention((await store.listRevisions(sceneId)) ?? []);
    if (files.length > 0) await store.pruneRevisions(sceneId, files);
  }

  /** Snapshot the scene file as it is, with `reason`. Returns the store result (`stored: false` when identical to the newest). */
  async function snapshot(store, sceneId, bytes, reason, extra = {}) {
    const end = frontMatterEnd(bytes);
    const words = countWords(end < 0 ? bytes.toString('utf8') : bytes.subarray(end).toString('utf8'));
    const r = await store.saveRevision(sceneId, bytes, { reason, at: new Date(nowMs()), words, ...extra });
    if (r.ok && r.stored) await applyRetention(store, sceneId);
    return r;
  }

  /** The book, the scene's file (null when it is not a live scene) and a store on the book. */
  async function sceneContext(bookId, sceneId, { live }) {
    const found = await findBook(bookId);
    if (!found) return null;
    const entry = found.book.order.find((/** @type {any} */ s) => s.id === sceneId) ?? null;
    if (live && !entry) return null;
    const rel = entry ? toBookRel(found.book, entry.path) : null;
    if (live && rel === null) return null;
    return { book: found.book, entry, rel, store: await openStore(bookRootOf(found.book), { recover: false }) };
  }

  async function createSceneImpl(bookId, args = {}) {
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const { chapter, act, after, title, slug, body, status, summary, origin, dryRun } = args ?? {};
    const r = await insertScene(bookRootOf(found.book), { chapter, act, after, title, slug, body, ...(status !== undefined ? { status } : {}), ...(summary !== undefined ? { summary } : {}), ...(origin !== undefined ? { origin } : {}), dryRun: dryRun === true });
    if (!r.ok) return r;
    if (!r.dryRun) afterWrite(found.book.path);
    return { ...r, path: toLibRel(found.book, r.path) };
  }

  /**
   * M12 W6: the live scene or chapter an insertScene / createChapter op created, { kind: 'scene', id } or { kind: 'chapter', id: <chapter number> }; null when it is gone (archived or moved).
   * @param {any} book @param {any} store @param {{ op?: string, files?: { rel: string, before_sha256: string | null }[] }} e a journal entry
   */
  async function createdTarget(book, store, e) {
    const created = (Array.isArray(e.files) ? e.files : []).filter((f) => f && f.before_sha256 === null && typeof f.rel === 'string');
    if (created.length === 0) return null;
    const sceneOf = (/** @type {string} */ rel) => book.order.find((/** @type {any} */ x) => toBookRel(book, x.path) === rel);
    if (e.op === 'insertScene') {
      for (const f of created) {
        const s = sceneOf(f.rel);
        if (s) return { kind: 'scene', id: s.id };
      }
      return null;
    }
    const file = created.find((f) => f.rel.endsWith('/chapter.md'));
    const cur = file ? await store.read(file.rel) : null;
    const n = cur ? parseFrontMatter(cur.bytes.toString('utf8')).fm.chapter : null;
    return Number.isInteger(n) ? { kind: 'chapter', id: n } : null;
  }

  const PLANNER_CODES = ['REFUSED_UNKNOWN_SCENE', 'REFUSED_UNKNOWN_ENTRY'];
  const NOT_FOUND_CODES = ['REFUSED_UNKNOWN_SCENE', 'REFUSED_UNKNOWN_CHAPTER', 'REFUSED_UNKNOWN_ACT', 'REFUSED_UNKNOWN_OP', 'REFUSED_UNKNOWN_ENTRY', 'REFUSED_UNKNOWN_THREAD', 'REFUSED_UNKNOWN_EVENT', 'REFUSED_UNKNOWN_NOTE'];

  /**
   * Run one @storyforge/manuscript structure command on a book. A real change reconciles the index before
   * returning; unknown scene / chapter / act / op is NOT_FOUND (unless the code is in `keepCodes`). Change paths stay relative to the book root.
   * @param {string} bookId @param {(bookRoot: string) => Promise<any>} run @param {string[]} [keepCodes]
   */
  async function structure(bookId, run, keepCodes = []) {
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const r = await run(bookRootOf(found.book));
    if (!r.ok) return NOT_FOUND_CODES.includes(r.code) && !keepCodes.includes(r.code) ? fail('NOT_FOUND') : r;
    if (!r.dryRun && r.changes.length > 0) {
      await receipts.noteOwnWrites(found.book, r.changes.map((c) => c.to).filter((p) => typeof p === 'string'));
      if (reconcile) await reconcile(found.book.path);
      else afterWrite(found.book.path);
    }
    return r;
  }

  /** Body replacement for a live document of one of `kinds`, found by id (or slug when `bySlug`). */
  async function updateDocBody(bookId, kinds, ref, body, { baseSha256 } = {}, bySlug = false) {
    if (typeof body !== 'string') return fail('BAD_ARGS', { message: 'body must be a string' });
    const found = await findBook(bookId);
    if (!found || typeof ref !== 'string') return fail('NOT_FOUND');
    const result = await validate(root);
    const doc = extractDocs(result, found.book.path).find((d) => kinds.includes(d.kind) && !d.archived && (d.fm.id === ref || (bySlug && d.fm.slug === ref)));
    if (!doc) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const cur = await store.read(doc.rel);
    if (!cur) return fail('NOT_FOUND');
    const end = frontMatterEnd(cur.bytes);
    if (end < 0) return fail('NOT_A_DOCUMENT', { message: 'front matter is not terminated' });
    const next = Buffer.concat([cur.bytes.subarray(0, end), Buffer.from(body, 'utf8')]);
    const r = await store.write(doc.rel, next, { baseSha256 });
    if (r.ok) {
      afterWrite(found.book.path);
      return { ok: true, code: 'OK', sha256: r.sha256 };
    }
    if (r.code === 'CONFLICT') {
      const now = r.current?.bytes ?? cur.bytes;
      const e = frontMatterEnd(now);
      return fail('CONFLICT', { current: { sha256: r.current?.sha256 ?? cur.sha256, body: now.subarray(e < 0 ? 0 : e).toString('utf8') } });
    }
    return fail(r.code, r.message ? { message: r.message } : {});
  }

  const methods = {
    async updateSceneBody(bookId, sceneId, body, { baseSha256, count = true } = {}) {
      if (typeof body !== 'string') return fail('BAD_ARGS', { message: 'body must be a string' });
      const found = await findBook(bookId);
      const entry = found?.book.order.find((/** @type {any} */ s) => s.id === sceneId);
      if (!found || !entry) return fail('NOT_FOUND');
      const rel = toBookRel(found.book, entry.path);
      if (rel === null) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read(rel);
      if (!cur) return fail('NOT_FOUND');
      const end = frontMatterEnd(cur.bytes);
      if (end < 0) return fail('NOT_A_SCENE', { message: 'front matter is not terminated' });
      const next = Buffer.concat([cur.bytes.subarray(0, end), Buffer.from(body, 'utf8')]);
      const changing = !next.equals(cur.bytes);
      let revisionSaved = false;
      if (changing && cur.sha256 === baseSha256) {
        // a safety copy of the file as it is, before it is overwritten (never blocks the save)
        const reason = tracker.due(sceneId, nowMs());
        if (reason) {
          revisionSaved = true;
          await snapshot(store, sceneId, cur.bytes, reason).catch(() => {});
        }
      }
      // M05-J07: the save, the first-seen baseline and (when a revision was just saved, or 10 minutes have passed) the author's flush are one batch
      const r = changing ? await receipts.saveWithReceipts(store, { rel, sceneId, next, baseSha256, flushFirst: revisionSaved }) : await store.write(rel, next, { baseSha256 });
      if (r.ok) {
        const words = count && changing ? wordDelta(cur.bytes.subarray(end).toString('utf8'), body) : { added: 0, removed: 0 };
        activity?.record(found.book.path, words);
        afterWrite(found.book.path);
        return { ok: true, code: 'OK', sha256: r.sha256, words };
      }
      if (r.code === 'CONFLICT') return conflict(r, bookId, sceneId);
      return fail(r.code, r.message ? { message: r.message } : {});
    },

    /**
     * M12 W6: replace the body of a scene the AI made and the author has not accepted: front matter `origin: ai` and status `drafting`. Anything else is NOT_AI_DRAFT and nothing
     * is written (an author scene, or an AI scene the author moved on from drafting). `baseSha256` is required. The check reads the file the write is compared with: the write only
     * succeeds when the file still has exactly the bytes that were checked (CONFLICT otherwise), so a scene the author accepts in between is never overwritten.
     * @returns {Promise<any>} like updateSceneBody (`words`: { added, removed })
     */
    async updateAiDraftBody(bookId, sceneId, body, { baseSha256 } = {}) {
      if (typeof body !== 'string') return fail('BAD_ARGS', { message: 'body must be a string' });
      if (typeof baseSha256 !== 'string' || baseSha256 === '') return fail('BAD_ARGS', { message: 'base_sha256 is required' });
      const found = await findBook(bookId);
      const entry = found?.book.order.find((/** @type {any} */ s) => s.id === sceneId);
      if (!found || !entry) return fail('NOT_FOUND');
      const rel = toBookRel(found.book, entry.path);
      if (rel === null) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read(rel);
      if (!cur) return fail('NOT_FOUND');
      const end = frontMatterEnd(cur.bytes);
      if (end < 0) return fail('NOT_A_SCENE', { message: 'front matter is not terminated' });
      const fm = parseFrontMatter(cur.bytes.subarray(0, end).toString('utf8')).fm;
      if (fm.origin !== 'ai' || fm.status !== 'drafting') {
        return fail('NOT_AI_DRAFT', { message: 'the author has accepted or written this scene; propose an edit instead' });
      }
      // count: false keeps these words out of the author's writing log; the delta is returned so the caller can log it as AI words
      const r = await methods.updateSceneBody(bookId, sceneId, body, { baseSha256, count: false });
      return r.ok ? { ...r, words: wordDelta(cur.bytes.subarray(end).toString('utf8'), body) } : r;
    },

    /**
     * Replace a scene's whole file (front matter and body) with `content`, only if the book has no new validation
     * error afterwards (otherwise nothing is kept: ROLLED_BACK with the new diagnostics). Conflicts: CONFLICT.
     */
    async writeSceneRaw(bookId, sceneId, content, { baseSha256 } = {}) {
      if (typeof content !== 'string') return fail('BAD_ARGS', { message: 'content must be a string' });
      const found = await findBook(bookId);
      const entry = found?.book.order.find((/** @type {any} */ s) => s.id === sceneId);
      if (!found || !entry) return fail('NOT_FOUND');
      const rel = toBookRel(found.book, entry.path);
      if (rel === null) return fail('NOT_FOUND');
      const { book, diagnostics: before } = found;
      const store = await openStore(bookRootOf(book));
      const known = new Set(before.filter((d) => d.severity === 'error').map(errKey));
      const bytes = Buffer.from(content, 'utf8');
      const r = await store.batch('writeSceneRaw', { bookId, path: toLibRel(book, rel) }, (tx) => receipts.authorWrite(store, tx, { rel, sceneId, next: bytes, baseSha256 }), {
        verify: async () => {
          const result = await validate(root);
          const fresh = result.diagnostics.filter((d) => d.severity === 'error' && !known.has(errKey(d)));
          if (fresh.length) {
            const err = new Error('the change would introduce new errors');
            /** @type {any} */ (err).diagnostics = fresh;
            throw err;
          }
          // A raw edit must leave the file a readable scene with the same id in the manuscript.
          // Otherwise (front matter removed, schema or id changed, turned into a variant) the
          // scene would silently drop out of the book even though no error is reported.
          const stillHere = result.books
            .find((b) => b.path === book.path)
            ?.order.some((/** @type {any} */ s) => s.id === sceneId && s.path === entry.path);
          if (!stillHere) {
            const err = new Error('the scene would no longer be part of the manuscript (keep its front matter, schema and id)');
            /** @type {any} */ (err).diagnostics = [];
            throw err;
          }
        },
      });
      if (r.ok) {
        if (reconcile) await reconcile(book.path);
        else afterWrite(book.path);
        return { ok: true, code: 'OK', sha256: r.value.sha256 };
      }
      if (r.code === 'CONFLICT') return conflict(r, bookId, sceneId);
      if (r.code === 'ROLLED_BACK') {
        return fail('ROLLED_BACK', { message: r.message, diagnostics: r.diagnostics ?? [], ...(r.rollbackErrors ? { rollbackErrors: r.rollbackErrors } : {}) });
      }
      return fail(r.code, r.message ? { message: r.message } : {});
    },

    createScene: createSceneImpl,

    // ---- M03-J04: writing log, goal, revisions

    /** Today's totals, the last `days` days and the streak for a book. */
    async getActivity(bookId, { days = 30 } = {}) {
      // a read: use the shared, always-fresh validate() result. A full validate(root) here cost ~550 ms on a 3-book library
      // and is fired with every scene open (perf-read.large.mjs).
      const found = await findBook(bookId, { read: true });
      if (!found || !activity) return fail('NOT_FOUND');
      return { ok: true, code: 'OK', ...(await activity.read(found.book.path, { days })) };
    },

    /** The client reports a finished writing session of `minutes` (a whole number >= 1). */
    async recordSession(bookId, minutes) {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440) return fail('BAD_ARGS', { message: 'minutes must be a whole number from 1 to 1440' });
      const found = await findBook(bookId);
      if (!found || !activity) return fail('NOT_FOUND');
      activity.session(found.book.path, minutes);
      return { ok: true, code: 'OK' };
    },

    /** Write everything the activity log holds in memory to activity/writing-log.md now. */
    async flushActivity() {
      await activity?.flush();
    },

    /** Set book.md `daily_word_goal` (a whole number >= 1) with a single-line edit; nothing else in the file changes. */
    async setDailyGoal(bookId, goal) {
      if (goal === null) return fail('NOT_SUPPORTED', { message: 'removing the daily goal is not supported; edit book.md by hand' });
      if (!Number.isInteger(goal) || goal < 1 || goal > 999_999_999) return fail('BAD_ARGS', { message: 'daily_word_goal must be a whole number >= 1' });
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read('book.md');
      if (!cur) return fail('NOT_FOUND');
      const edit = editFrontMatterLine(cur.bytes, 'daily_word_goal', String(goal), { integer: true, anchors: ['word_target', 'status', 'profile', 'title', 'id'] });
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write('book.md', edit.buf, { baseSha256: cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (reconcile) await reconcile(found.book.path);
        else afterWrite(found.book.path);
      }
      return { ok: true, code: 'OK', daily_word_goal: goal };
    },

    /**
     * Rename a book's title: only the `title:` line of book.md changes (the folder and slug stay). Same title rules as createBook.
     * `baseSha256` (optional) is the book.md the author saw; a stale one gives CONFLICT.
     * @param {string} bookId @param {string} title @param {{ baseSha256?: string }} [opts]
     */
    async setBookTitle(bookId, title, { baseSha256 } = {}) {
      const t = checkTitle(title);
      if (!t.ok) return fail(t.code, { field: t.field, message: t.message });
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read('book.md');
      if (!cur) return fail('NOT_FOUND');
      const edit = editFrontMatterLine(cur.bytes, 'title', t.title, { plain: true, anchors: ['slug', 'id'] });
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write('book.md', edit.buf, { baseSha256: baseSha256 ?? cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (reconcile) await reconcile(found.book.path);
        else afterWrite(found.book.path);
      } else if (baseSha256 !== undefined && baseSha256 !== cur.sha256) {
        return fail('CONFLICT', { current: null });
      }
      return { ok: true, code: 'OK', title: t.title, ...(edit.changed ? {} : { unchanged: true }) };
    },

    /**
     * v3 Phase 4 (Preflight): set or remove the book details `subtitle`, `pen_name`, `genre`, `language`, `edition`, `isbn` in book.md (any subset; null or '' removes a key, except `status`, which is one of planning, drafting, revising, complete, archived and cannot be removed).
     * `baseSha256` is the book.md the author saw; a stale one gives CONFLICT (nothing is written). Only those front-matter lines change: title, slug, folder, the other keys and the
     * body stay as they are; one journaled store write. `changed` lists the keys whose value is different now.
     * @param {string} bookId @param {Record<string, any>} patch @param {{ baseSha256?: string }} [opts]
     */
    async setBookMetadata(bookId, patch, { baseSha256 } = {}) {
      const c = checkBookMetadata(patch);
      if (!c.ok) return fail(c.code, { field: c.field, message: c.message });
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read('book.md');
      if (!cur) return fail('NOT_FOUND');
      if (baseSha256 !== undefined && baseSha256 !== cur.sha256) return fail('CONFLICT', { current: null });
      if (typeof c.values.cover === 'string' && !(await store.exists(c.values.cover))) return fail('BAD_ARGS', { field: 'cover', message: `no file ${c.values.cover} in the book` });
      const edit = withBookMetadata(cur.bytes, c.values);
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write('book.md', edit.buf, { baseSha256: cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (reconcile) await reconcile(found.book.path);
        else afterWrite(found.book.path);
      }
      return { ok: true, code: 'OK', changed: edit.changed ? Object.keys(c.values) : [], sha256: edit.changed ? createHash('sha256').update(edit.buf).digest('hex') : cur.sha256, ...(edit.changed ? {} : { unchanged: true }) };
    },

    /**
     * M12: set (or, with null, remove) `preferences.ai.level` in book.md (scope 'book') or in library.md (scope 'library', the default for every book that sets none).
     * Only that key changes (the rest of the front matter, its comments and the body stay as they are); one journaled store write, so it can be undone like any other.
     * @param {string} bookId @param {string | null} level one of AI_LEVELS, or null to remove the setting @param {{ scope?: 'book' | 'library' }} [opts]
     */
    async setAiLevel(bookId, level, { scope = 'book' } = {}) {
      if (level !== null && !AI_LEVELS.includes(level)) return fail('BAD_ARGS', { message: `level must be one of ${AI_LEVELS.join(', ')}` });
      if (scope !== 'book' && scope !== 'library') return fail('BAD_ARGS', { message: "scope must be 'book' or 'library'" });
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(scope === 'library' ? root : bookRootOf(found.book));
      const rel = scope === 'library' ? 'library.md' : 'book.md';
      const cur = await store.read(rel);
      if (!cur) return fail('NOT_FOUND', { message: scope === 'library' ? 'this library has no library.md to hold a default' : 'book.md was not found' });
      const edit = withAiLevel(cur.bytes, level);
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write(rel, edit.buf, { baseSha256: cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (scope === 'book') {
          if (reconcile) await reconcile(found.book.path);
          else afterWrite(found.book.path);
        }
      }
      return { ok: true, code: 'OK', level, scope, ...(edit.changed ? {} : { unchanged: true }) };
    },

    /**
     * Set (or, with null, remove) `preferences.ai.auto_accept` in book.md (scope 'book') or library.md (scope 'library'). When it is true, an edit an AI connection
     * proposes is accepted as soon as it is made (Undo still works). One journaled store write.
     * @param {string} bookId @param {boolean | null} on @param {{ scope?: 'book' | 'library' }} [opts]
     */
    async setAiAutoAccept(bookId, on, { scope = 'book' } = {}) {
      if (on !== null && typeof on !== 'boolean') return fail('BAD_ARGS', { message: 'auto_accept must be true, false or null' });
      if (scope !== 'book' && scope !== 'library') return fail('BAD_ARGS', { message: "scope must be 'book' or 'library'" });
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(scope === 'library' ? root : bookRootOf(found.book));
      const rel = scope === 'library' ? 'library.md' : 'book.md';
      const cur = await store.read(rel);
      if (!cur) return fail('NOT_FOUND', { message: scope === 'library' ? 'this library has no library.md to hold a default' : 'book.md was not found' });
      const edit = withAiSetting(cur.bytes, 'auto_accept', on);
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write(rel, edit.buf, { baseSha256: cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (scope === 'book') {
          if (reconcile) await reconcile(found.book.path);
          else afterWrite(found.book.path);
        }
      }
      return { ok: true, code: 'OK', auto_accept: on, scope, ...(edit.changed ? {} : { unchanged: true }) };
    },

    /**
     * M13-J02: change `preferences.checks.grammar` in book.md (on/off, dialect, the book dictionary, turned-off rules). Only that map changes (the rest of the front matter, its
     * comments and the body stay as they are); one journaled store write, so it can be undone like any other. `grammar` in the result is the book's resulting map.
     * @param {string} bookId @param {Parameters<typeof withGrammarChecks>[1]} patch
     */
    async setGrammarChecks(bookId, patch) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read('book.md');
      if (!cur) return fail('NOT_FOUND', { message: 'book.md was not found' });
      const edit = withGrammarChecks(cur.bytes, patch);
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write('book.md', edit.buf, { baseSha256: cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (reconcile) await reconcile(found.book.path);
        else afterWrite(found.book.path);
      }
      return { ok: true, code: 'OK', grammar: edit.grammar, ...(edit.changed ? {} : { unchanged: true }) };
    },

    /**
     * M13-J03: change `preferences.checks.style` in book.md (on/off, each rule's whole settings map). Same discipline as setGrammarChecks: only that map changes, one journaled store
     * write (undoable). `style` in the result is the book's resulting map. Refusals: BAD_ARGS, NOT_FOUND, NOT_A_DOCUMENT, CONFLICT.
     * @param {string} bookId @param {Parameters<typeof withStyleChecks>[1]} patch
     */
    async setStyleChecks(bookId, patch) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read('book.md');
      if (!cur) return fail('NOT_FOUND', { message: 'book.md was not found' });
      const edit = withStyleChecks(cur.bytes, patch);
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write('book.md', edit.buf, { baseSha256: cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (reconcile) await reconcile(found.book.path);
        else afterWrite(found.book.path);
      }
      return { ok: true, code: 'OK', style: edit.style, ...(edit.changed ? {} : { unchanged: true }) };
    },

    /**
     * M13-J04: change `preferences.checks.epub.validate` in book.md (the remembered "Validate with EPUBCheck" choice). Same discipline as setStyleChecks: one journaled store write.
     * `epub` in the result is the book's resulting map. Refusals: BAD_ARGS, NOT_FOUND, NOT_A_DOCUMENT, CONFLICT.
     * @param {string} bookId @param {Parameters<typeof withEpubChecks>[1]} patch
     */
    async setEpubChecks(bookId, patch) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read('book.md');
      if (!cur) return fail('NOT_FOUND', { message: 'book.md was not found' });
      const edit = withEpubChecks(cur.bytes, patch);
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write('book.md', edit.buf, { baseSha256: cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (reconcile) await reconcile(found.book.path);
        else afterWrite(found.book.path);
      }
      return { ok: true, code: 'OK', epub: edit.epub, ...(edit.changed ? {} : { unchanged: true }) };
    },

    /**
     * M13-J05: change `preferences.interior` in book.md (the Book interior layout; shallow merge, `margins`, `frontMatter` and `backMatter` replace as wholes). Same discipline as
     * setEpubChecks: one journaled store write. `interior` in the result is the book's resulting map. Refusals: BAD_ARGS, NOT_FOUND, NOT_A_DOCUMENT, CONFLICT.
     * @param {string} bookId @param {Parameters<typeof withInteriorLayout>[1]} patch
     */
    async setInteriorLayout(bookId, patch) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read('book.md');
      if (!cur) return fail('NOT_FOUND', { message: 'book.md was not found' });
      const edit = withInteriorLayout(cur.bytes, patch);
      if (!edit.ok) return fail(edit.code, { message: edit.message });
      if (edit.changed) {
        const r = await store.write('book.md', edit.buf, { baseSha256: cur.sha256 });
        if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
        if (reconcile) await reconcile(found.book.path);
        else afterWrite(found.book.path);
      }
      return { ok: true, code: 'OK', interior: edit.interior, ...(edit.changed ? {} : { unchanged: true }) };
    },

    /**
     * M12 AI Activity: what plugin tokens (AI connections) changed in a book, newest first. Read from the op journal: every store batch made through a plugin token
     * records its actor. `undone`: a later undo restored it; `undoable`: Undo (POST /ops/:opId/restore) can work, judging by what the operation recorded.
     * @param {string} bookId @param {{ limit?: number }} [opts]
     */
    async listAiActivity(bookId, { limit = 200 } = {}) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book), { recover: false });
      const entries = (await store.journal()).filter((e) => e.state === 'done');
      const undone = new Set(entries.filter((e) => e.op === 'restoreOp' && typeof e.args?.opId === 'string').map((e) => e.args.opId));
      const items = [];
      for (const e of entries) {
        if (items.length >= limit) break;
        if (!e.actor || typeof e.actor.kind !== 'string') continue;
        const files = (Array.isArray(e.files) ? e.files : []).map((f) => f.rel).filter((p) => typeof p === 'string' && !p.startsWith('provenance/'));
        let undoable = false;
        if (!undone.has(e.opId)) {
          try {
            const raw = await store.readTrash(e.opId, 'op.json');
            undoable = raw ? opUndoable(JSON.parse(raw.toString('utf8'))) : false;
          } catch {
            undoable = false;
          }
        }
        // M12 W6: a scene or chapter the AI created cannot be undone (a created file is not restorable); it is archived instead, through the existing archive routes
        let archivable = false;
        let target = null;
        if ((e.op === 'insertScene' || e.op === 'createChapter') && !undone.has(e.opId)) {
          target = await createdTarget(found.book, store, e);
          archivable = target !== null;
          if (archivable) undoable = false;
        }
        items.push({ opId: e.opId, at: e.at, actor: { kind: e.actor.kind, id: e.actor.id, name: e.actor.name }, op: e.op, summary: aiActivitySummary(e.op, files), files, undone: undone.has(e.opId), undoable, archivable, target });
      }
      return { ok: true, code: 'OK', items };
    },

    /**
     * ADR 0017: undo everything one plugin grant (one agent run) did in a book. `actorId` is the journal actor id (the grant id). The actor's done, not yet undone
     * journal entries are restored newest first through restoreOp; it stops at the first one that is not undoable or whose restore fails and never skips past it.
     * Result: `{ ok: true, code: 'OK', undone, opIds, stopped_at: null | { opId, reason } }`; `reason` is 'not_undoable' or the restore's error code (e.g. REFUSED_FILES_CHANGED).
     * @param {string} bookId @param {string} actorId
     */
    async undoActorOps(bookId, actorId) {
      if (typeof actorId !== 'string' || actorId === '') return fail('BAD_ARGS', { message: 'actorId must be a non-empty string' });
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book), { recover: false });
      const entries = (await store.journal()).filter((e) => e.state === 'done');
      const undone = new Set(entries.filter((e) => e.op === 'restoreOp' && typeof e.args?.opId === 'string').map((e) => e.args.opId));
      const mine = entries.filter((e) => e.actor?.id === actorId && e.op !== 'restoreOp' && !undone.has(e.opId)); // journal() is newest first
      const opIds = [];
      const skipped = []; // ADR 0017: a created chapter or scene is archived by the author, never undone; skip it and go on (an older op that touched the same file then stops on its own)
      for (const e of mine) {
        if (e.op === 'insertScene' || e.op === 'createChapter') {
          skipped.push({ opId: e.opId, reason: 'archive_only' });
          continue;
        }
        let undoable;
        try {
          const raw = await store.readTrash(e.opId, 'op.json');
          undoable = raw ? opUndoable(JSON.parse(raw.toString('utf8'))) : false;
        } catch {
          undoable = false;
        }
        if (!undoable) return { ok: true, code: 'OK', undone: opIds.length, opIds, skipped, stopped_at: { opId: e.opId, reason: 'not_undoable' } };
        const r = await methods.restoreOp(bookId, e.opId, {});
        if (!r.ok) return { ok: true, code: 'OK', undone: opIds.length, opIds, skipped, stopped_at: { opId: e.opId, reason: r.code ?? 'not_undoable' } };
        opIds.push(e.opId);
      }
      return { ok: true, code: 'OK', undone: opIds.length, opIds, skipped, stopped_at: null };
    },

    /**
     * ADR 0017, Mark as mine: drop the `ai_made` mark from one item file (a Markdown file or a canvas) and change nothing else, as an ordinary author write.
     * `itemPath` is the item's path as the lists give it (library-relative). A file without a mark is left alone (`changed: false`).
     * @param {string} bookId @param {string} itemPath
     */
    async markItemMine(bookId, itemPath) {
      if (typeof itemPath !== 'string' || itemPath === '' || !/\.(md|canvas)$/.test(itemPath)) return fail('BAD_ARGS', { message: 'path must be the path of a Markdown file or a canvas' });
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const rel = toBookRel(found.book, itemPath);
      if (rel === null || rel.startsWith('archive/')) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book), { recover: false });
      const cur = await store.read(rel);
      if (!cur) return fail('NOT_FOUND');
      const kind = rel.endsWith('.canvas') ? 'canvas' : 'markdown';
      const text = cur.bytes.toString('utf8');
      if (readAiMade(text, kind) === null) return { ok: true, code: 'OK', changed: false, path: itemPath, sha256: cur.sha256 };
      const r = await store.write(rel, Buffer.from(stripAiMade(text, kind), 'utf8'), { baseSha256: cur.sha256 });
      if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: r.current ?? null }) : fail(r.code, r.message ? { message: r.message } : {});
      afterWrite(found.book.path);
      return { ok: true, code: 'OK', changed: true, path: itemPath, sha256: r.sha256 };
    },

    /** Snapshots of a scene, newest first. */
    async listRevisions(bookId, sceneId) {
      const ctx = await sceneContext(bookId, sceneId, { live: false });
      const list = ctx ? await ctx.store.listRevisions(sceneId) : null;
      // a scene that is not in the book (archived) is known only while it still has snapshots
      return list && (ctx?.entry || list.length > 0) ? { ok: true, code: 'OK', revisions: list } : fail('NOT_FOUND');
    },

    /** One snapshot: its index entry plus `front_matter` (parsed), `front_matter_text` and `body`. */
    async getRevision(bookId, sceneId, file) {
      const ctx = await sceneContext(bookId, sceneId, { live: false });
      if (!ctx) return fail('NOT_FOUND');
      const entry = ((await ctx.store.listRevisions(sceneId)) ?? []).find((e) => e.file === file);
      const bytes = entry ? await ctx.store.readRevision(sceneId, file) : null;
      if (!entry || !bytes) return fail('NOT_FOUND');
      const parts = splitRevision(bytes, frontMatterEnd(bytes));
      return { ok: true, code: 'OK', revision: { ...entry, front_matter: parts.frontMatter, front_matter_text: parts.frontMatterText, body: parts.body } };
    },

    /** Snapshot the scene file as it is now: `manual` ("Save a revision", optional label) or `external` (the editor is about to reload). */
    async saveRevision(bookId, sceneId, { label, reason = 'manual' } = {}) {
      if (reason !== 'manual' && reason !== 'external') return fail('BAD_ARGS', { message: 'reason must be manual or external' });
      if (label !== undefined && (typeof label !== 'string' || label.length > 200 || CONTROL_RE.test(label))) return fail('BAD_ARGS', { message: 'label must be text of up to 200 characters' });
      const ctx = await sceneContext(bookId, sceneId, { live: true });
      if (!ctx || ctx.rel === null) return fail('NOT_FOUND');
      const cur = await ctx.store.read(ctx.rel);
      if (!cur) return fail('NOT_FOUND');
      await receipts.flushDoc(ctx.store, sceneId, ctx.rel).catch(() => {}); // a revision is saved: the author's pending changes become a receipt first
      const r = await snapshot(ctx.store, sceneId, cur.bytes, reason, reason === 'manual' && label ? { label } : {});
      return r.ok ? { ok: true, code: 'OK', stored: r.stored, revision: r.entry } : fail(r.code, r.message ? { message: r.message } : {});
    },

    /**
     * Bring a snapshot back. `into`: the current file is snapshotted first (`restore`), then the snapshot's body replaces the
     * body (the current front matter stays). `new`: a new scene right after this one, titled "<title> (revision <date>)".
     * `baseSha256` must be the file as the author saw it (`into` requires it; `new` checks it when given): otherwise CONFLICT and nothing is written.
     * `dryRun` previews: nothing is written.
     */
    async restoreRevision(bookId, sceneId, file, { mode, baseSha256, dryRun = false } = {}) {
      if (mode !== 'into' && mode !== 'new') return fail('BAD_ARGS', { message: "mode must be 'into' or 'new'" });
      if (mode === 'into' && typeof baseSha256 !== 'string') return fail('BAD_ARGS', { message: 'base_sha256 is required' });
      if (baseSha256 !== undefined && typeof baseSha256 !== 'string') return fail('BAD_ARGS', { message: 'base_sha256 must be a string' });
      const ctx = await sceneContext(bookId, sceneId, { live: true });
      if (!ctx || ctx.rel === null) return fail('NOT_FOUND');
      const { store, rel } = ctx;
      const entry = ((await store.listRevisions(sceneId)) ?? []).find((e) => e.file === file);
      const revBytes = entry ? await store.readRevision(sceneId, file) : null;
      if (!entry || !revBytes) return fail('NOT_FOUND');
      const cur = await store.read(rel);
      if (!cur) return fail('NOT_FOUND');
      if (baseSha256 !== undefined && cur.sha256 !== baseSha256) return conflict({ current: cur }, bookId, sceneId);
      const curEnd = frontMatterEnd(cur.bytes);
      const revEnd = frontMatterEnd(revBytes);
      if (curEnd < 0) return fail('NOT_A_SCENE', { message: 'front matter is not terminated' });
      const revBody = revEnd < 0 ? revBytes : revBytes.subarray(revEnd);
      const norm = (b) => b.toString('utf8').replace(/\r\n/g, '\n');
      const curHead = cur.bytes.subarray(0, curEnd);
      const revHead = revEnd < 0 ? Buffer.alloc(0) : revBytes.subarray(0, revEnd);
      const title = `${ctx.entry?.title ?? 'Scene'} (revision ${localDate(new Date(entry.at))})`;
      if (dryRun) {
        return {
          ok: true,
          code: 'OK',
          dryRun: true,
          mode,
          revision: entry,
          current_sha256: cur.sha256,
          body_differs: !cur.bytes.subarray(curEnd).equals(revBody),
          front_matter_differs: norm(curHead) !== norm(revHead),
          front_matter: { revision: revHead.toString('utf8'), current: curHead.toString('utf8') },
          ...(mode === 'new' ? { title } : {}),
        };
      }
      if (mode === 'new') {
        const scene = await getScene(bookId, sceneId);
        if (!scene) return fail('NOT_FOUND');
        const r = await createSceneImpl(bookId, { chapter: scene.chapter, act: scene.act, after: sceneId, title, slug: slugify(title) || 'revision', body: revBody.toString('utf8') });
        return r.ok ? { ok: true, code: 'OK', mode, id: r.id, path: r.path, title } : r;
      }
      const saved = await snapshot(store, sceneId, cur.bytes, 'restore');
      if (!saved.ok) return fail(saved.code, saved.message ? { message: saved.message } : {});
      const next = Buffer.concat([curHead, revBody]);
      const w = await receipts.writeWithReceipt(store, {
        opName: 'write',
        args: { rel },
        rel,
        targetId: sceneId,
        baseSha256: cur.sha256,
        after: next,
        receipt: { operation: 'revision.restore', actor: 'author', workflow: 'revision', summary: `Author restored the revision saved ${entry.at}.` },
      });
      if (!w.ok) return w.code === 'CONFLICT' ? conflict(w, bookId, sceneId) : fail(w.code, w.message ? { message: w.message } : {});
      afterWrite(ctx.book.path);
      return { ok: true, code: 'OK', mode, sha256: w.sha256, snapshot: saved.entry };
    },

    async archiveScene(bookId, sceneId, { baseSha256 } = {}) {
      const found = await findBook(bookId);
      const entry = found?.book.order.find((/** @type {any} */ s) => s.id === sceneId);
      if (!found || !entry) return fail('NOT_FOUND');
      return guardedMove(bookId, {
        op: 'archiveScene',
        bookRel: (book) => toBookRel(book, entry.path),
        sceneId,
        call: (tx, rel) => tx.archive(rel, { baseSha256 }),
      });
    },

    restoreScene(bookId, archivedPath, { baseSha256 } = {}) {
      return guardedMove(bookId, {
        op: 'restoreScene',
        bookRel: (book) => (typeof archivedPath === 'string' ? toBookRel(book, archivedPath) : null),
        call: (tx, rel) => tx.restore(rel, { baseSha256 }),
      });
    },

    setSceneFields: (bookId, sceneId, args = {}) => structure(bookId, (b) => setSceneFields(b, sceneId, args ?? {})),
    // ---- M12 W3: the chapter cast (only the scene's `cast` key) and the "Chapter N (state)" event's state items (append only). Unknown chapter / entry codes are kept.
    setSceneCast: (bookId, sceneId, args = {}) => structure(bookId, (b) => setSceneCast(b, sceneId, args ?? {}), ['REFUSED_UNKNOWN_ENTRY']),
    recordEventState: (bookId, args = {}) => structure(bookId, (b) => recordEventState(b, args ?? {}), ['REFUSED_UNKNOWN_ENTRY', 'REFUSED_UNKNOWN_CHAPTER']),
    /**
     * Move a scene. `expect: [{ path, sha256 }]` (book-relative paths) is the state the author saw: if any listed file
     * differs now, nothing is written and the result is CONFLICT with `changed: [paths]`.
     */
    moveScene: (bookId, sceneId, args = {}) =>
      structure(bookId, async (b) => {
        const { expect, ...rest } = args ?? {};
        if (expect !== undefined) {
          if (!Array.isArray(expect) || expect.some((e) => !e || typeof e.path !== 'string' || typeof e.sha256 !== 'string')) {
            return fail('REFUSED_BAD_ARGS', { message: 'expect must be a list of { path, sha256 }' });
          }
          const store = await openStore(b);
          const changed = [];
          for (const e of expect) {
            const now = await store.read(e.path);
            if (!now || now.sha256 !== e.sha256) changed.push(e.path);
          }
          if (changed.length) return fail('CONFLICT', { changed, message: `changed on disk since you looked: ${changed.join(', ')}` });
        }
        return moveScene(b, sceneId, rest);
      }),
    splitScene: (bookId, sceneId, args = {}) => structure(bookId, (b) => splitScene(b, sceneId, args ?? {})),
    mergeScenes: (bookId, args = {}) => structure(bookId, (b) => mergeScenes(b, args?.first, args?.second, { dryRun: args?.dryRun })),
    createChapter: (bookId, args = {}) => structure(bookId, (b) => createChapter(b, args ?? {})),
    setChapterFields: (bookId, chapter, args = {}) => structure(bookId, (b) => setChapterFields(b, chapter, args ?? {})),
    archiveChapter: (bookId, chapter, args = {}) => structure(bookId, (b) => archiveChapter(b, chapter, args ?? {})),
    archiveScenes: (bookId, args = {}) => structure(bookId, (b) => archiveScenes(b, args ?? {})),
    /** `paths`: archived scene paths, library-relative (archive/... inside the book, as the book's `excluded` list gives them). */
    async restoreScenes(bookId, args = {}) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const { paths, ...rest } = args ?? {};
      const rels = Array.isArray(paths) ? paths.map((p) => (typeof p === 'string' ? toBookRel(found.book, p) ?? p : p)) : paths;
      return structure(bookId, (b) => restoreScenes(b, { ...rest, paths: rels }));
    },
    renumberChapters: (bookId, args = {}) => structure(bookId, (b) => renumberChapters(b, args ?? {})),
    moveChapter: (bookId, chapter, args = {}) => structure(bookId, (b) => moveChapter(b, chapter, args ?? {})),
    createAct: (bookId, args = {}) => structure(bookId, (b) => createAct(b, args ?? {})),
    setActFields: (bookId, act, args = {}) => structure(bookId, (b) => setActFields(b, act, args ?? {})),
    restoreOp: (bookId, opId, args = {}) => structure(bookId, async (b) => restoreOp(b, opId, args ?? {}, { stage: await receipts.undoStager(b) })),

    // ---- M04-J02: Codex entries and types (canonical files only; dryRun previews with diffs)
    createEntry: (bookId, args = {}) => structure(bookId, (b) => createEntry(b, args ?? {})),
    setEntryFields: (bookId, ref, args = {}) => structure(bookId, (b) => setEntryFields(b, ref, args ?? {}), ['REFUSED_UNKNOWN_SCENE']), // an unknown or archived scene is a refusal (400), not a missing entry
    changeEntrySlug: (bookId, ref, args = {}) => structure(bookId, (b) => changeEntrySlug(b, ref, args ?? {})),
    archiveEntry: (bookId, ref, args = {}) => structure(bookId, (b) => archiveEntry(b, ref, args ?? {})),
    /** `ref`: an archived entry's id or slug, or its archived path (library-relative, archive/codex/...). */
    async restoreEntry(bookId, ref, args = {}) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const rel = typeof ref === 'string' && ref.includes('/') ? toBookRel(found.book, ref) : ref;
      if (rel === null) return fail('NOT_FOUND');
      return structure(bookId, (b) => restoreEntry(b, rel, args ?? {}));
    },
    createCodexType: (bookId, args = {}) => structure(bookId, (b) => createCodexType(b, args ?? {})),

    // ---- M04-J03: plot threads (canonical files only; dryRun previews with diffs)
    createThread: (bookId, args = {}) => structure(bookId, (b) => createThread(b, args ?? {})),
    setThreadFields: (bookId, ref, args = {}) => structure(bookId, (b) => setThreadFields(b, ref, args ?? {})),

    // ---- Story Planner M1: causal links and scene plans (planning/links, planning/scene-plans). REFUSED_UNKNOWN_SCENE / REFUSED_UNKNOWN_ENTRY are kept (not turned into NOT_FOUND).
    createLink: (bookId, args = {}) => structure(bookId, (b) => createLink(b, args ?? {}), PLANNER_CODES),
    updateLink: (bookId, slug, args = {}) => structure(bookId, (b) => updateLink(b, slug, args ?? {}), PLANNER_CODES),
    archiveLink: (bookId, slug, args = {}) => structure(bookId, (b) => archiveLink(b, slug, args ?? {}), PLANNER_CODES),
    restoreLink: (bookId, slug, args = {}) => structure(bookId, (b) => restoreLink(b, slug, args ?? {}), PLANNER_CODES),
    saveScenePlan: (bookId, sceneId, args = {}) => structure(bookId, (b) => saveScenePlan(b, sceneId, args ?? {}), PLANNER_CODES),
    saveStoryPlan: (bookId, args = {}) => structure(bookId, (b) => saveStoryPlan(b, args ?? {}), PLANNER_CODES), // Story Planner M2: planning/story.md
    // ---- Story Planner M3: character arcs (planning/arcs). REFUSED_UNKNOWN_SCENE / REFUSED_UNKNOWN_ENTRY are kept; REFUSED_DUPLICATE_ARC carries `existing: { slug }`.
    createArc: (bookId, args = {}) => structure(bookId, (b) => createArc(b, args ?? {}), PLANNER_CODES),
    updateArc: (bookId, slug, args = {}) => structure(bookId, (b) => updateArc(b, slug, args ?? {}), PLANNER_CODES),
    setArcMilestones: (bookId, slug, args = {}) => structure(bookId, (b) => setArcMilestones(b, slug, args ?? {}), PLANNER_CODES),
    archiveArc: (bookId, slug, args = {}) => structure(bookId, (b) => archiveArc(b, slug, args ?? {}), PLANNER_CODES),
    restoreArc: (bookId, slug, args = {}) => structure(bookId, (b) => restoreArc(b, slug, args ?? {}), PLANNER_CODES),

    // ---- Story Planner M5: relationships (planning/relationships). REFUSED_UNKNOWN_SCENE / REFUSED_UNKNOWN_ENTRY are kept; REFUSED_DUPLICATE_RELATIONSHIP carries `existing: { slug }`.
    createRelationship: (bookId, args = {}) => structure(bookId, (b) => createRelationship(b, args ?? {}), PLANNER_CODES),
    updateRelationship: (bookId, slug, args = {}) => structure(bookId, (b) => updateRelationship(b, slug, args ?? {}), PLANNER_CODES),
    setRelationshipDevelopments: (bookId, slug, args = {}) => structure(bookId, (b) => setRelationshipDevelopments(b, slug, args ?? {}), PLANNER_CODES),
    archiveRelationship: (bookId, slug, args = {}) => structure(bookId, (b) => archiveRelationship(b, slug, args ?? {}), PLANNER_CODES),
    restoreRelationship: (bookId, slug, args = {}) => structure(bookId, (b) => restoreRelationship(b, slug, args ?? {}), PLANNER_CODES),

    // ---- Story Planner M7: synopses (planning/synopses). REFUSED_BAD_ARGS carries `field`; CONFLICT carries `current`; creation is undoable.
    createSynopsis: (bookId, args = {}) => structure(bookId, (b) => createSynopsis(b, args ?? {}), PLANNER_CODES),
    updateSynopsis: (bookId, slug, args = {}) => structure(bookId, (b) => updateSynopsis(b, slug, args ?? {}), PLANNER_CODES),
    archiveSynopsis: (bookId, slug, args = {}) => structure(bookId, (b) => archiveSynopsis(b, slug, args ?? {}), PLANNER_CODES),
    restoreSynopsis: (bookId, slug, args = {}) => structure(bookId, (b) => restoreSynopsis(b, slug, args ?? {}), PLANNER_CODES),

    // ---- Story Planner M8: clues (planning/clues). REFUSED_UNKNOWN_SCENE / REFUSED_UNKNOWN_ENTRY are kept (with `field` and the item `index`); REFUSED_BAD_ARGS carries `field`; CONFLICT carries `current`; creation is undoable.
    createClue: (bookId, args = {}) => structure(bookId, (b) => createClue(b, args ?? {}), PLANNER_CODES),
    updateClue: (bookId, slug, args = {}) => structure(bookId, (b) => updateClue(b, slug, args ?? {}), PLANNER_CODES),
    setClueKnowers: (bookId, slug, args = {}) => structure(bookId, (b) => setClueKnowers(b, slug, args ?? {}), PLANNER_CODES),
    archiveClue: (bookId, slug, args = {}) => structure(bookId, (b) => archiveClue(b, slug, args ?? {}), PLANNER_CODES),
    restoreClue: (bookId, slug, args = {}) => structure(bookId, (b) => restoreClue(b, slug, args ?? {}), PLANNER_CODES),

    // ---- Story Planner M4: structures and beat sheets (planning/structures). REFUSED_UNKNOWN_SCENE is kept (with the beat `index`).
    createStructure: (bookId, args = {}) => structure(bookId, (b) => createStructure(b, args ?? {}), PLANNER_CODES),
    updateStructure: (bookId, slug, args = {}) => structure(bookId, (b) => updateStructure(b, slug, args ?? {}), PLANNER_CODES),
    setStructureBeats: (bookId, slug, args = {}) => structure(bookId, (b) => setStructureBeats(b, slug, args ?? {}), PLANNER_CODES),
    archiveStructure: (bookId, slug, args = {}) => structure(bookId, (b) => archiveStructure(b, slug, args ?? {}), PLANNER_CODES),
    restoreStructure: (bookId, slug, args = {}) => structure(bookId, (b) => restoreStructure(b, slug, args ?? {}), PLANNER_CODES),

    // ---- M04-J04: timeline events, research notes / planning docs / sources, attachments (canonical files only; dryRun previews with diffs)
    createEvent: (bookId, args = {}) => structure(bookId, (b) => createEvent(b, args ?? {})),
    setEventFields: (bookId, ref, args = {}) => structure(bookId, (b) => setEventFields(b, ref, args ?? {}), ['REFUSED_UNKNOWN_SCENE']), // an unknown or archived scene is a refusal (400), not a missing event
    archiveEvent: (bookId, ref, args = {}) => structure(bookId, (b) => archiveEvent(b, ref, args ?? {})),
    /** `ref`: an archived event's id, slug or archived path (library-relative, archive/planning/timeline/...). */
    async restoreEvent(bookId, ref, args = {}) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const rel = typeof ref === 'string' && ref.includes('/') ? toBookRel(found.book, ref) : ref;
      if (rel === null) return fail('NOT_FOUND');
      return structure(bookId, (b) => restoreEvent(b, rel, args ?? {}));
    },
    // ---- M05-J02: continuity exceptions (planning/continuity/<slug>.md, through the store) and the context lines of a finding
    ...createContinuityExceptionMethods({ root, afterWrite, reconcile, now }),
    ...createStyleDismissalMethods({ root, afterWrite, reconcile, now }),
    // ---- M05-J06: suggestions (suggestions/<YYYY>/*.md, through the store; a target changes only on accept) and the read-only scene check
    ...createSuggestionMethods({ root, afterWrite, reconcile, reconcileChanged, now, receipts, readValidate }),
    // ---- M07-J03b: comments (comments/<YYYY>/*.md, through the store; they never change the file they are about)
    ...createCommentMethods({ root, afterWrite, reconcile, now, readValidate }),
    ...createCheckMethods({ root, now, receipts }),
    // ---- M08-J03: AI cover drafts (assets/drafts/, through the store; a draft becomes the cover only by a single-line book.md edit) and activity/ai-usage.md
    ...createCoverMethods({ root, afterWrite, reconcile, now }),
    // ---- M05-J07: receipts (provenance ledger): reads, flush and verification; the writer is shared with the changes above
    getReceipts: receipts.getReceipts,
    blame: receipts.blame,
    flushReceipts: receipts.flushReceipts,
    verifyReceipts: receipts.verifyReceipts,
    /** Write the receipt(s) of a provenance event (the AI routes report through here). */
    recordProvenance: (event) => recordProvenance(event, { engine: receipts }),

    createNote: (bookId, args = {}) => structure(bookId, (b) => createNote(b, args ?? {})),
    setNoteFields: (bookId, id, args = {}) => structure(bookId, (b) => setNoteFields(b, id, args ?? {})),
    archiveNote: (bookId, id, args = {}) => structure(bookId, (b) => archiveNote(b, id, args ?? {})),
    restoreNote: (bookId, id, args = {}) => structure(bookId, (b) => restoreNote(b, id, args ?? {})),
    /**
     * Store an uploaded file as assets/research/<safe-name> (the store is the only writer; a taken name gets -2, -3). `notePath` is the note's book-relative path
     * (or its id): the returned `markdown` is the link to insert relative to that note's folder. Refusals: BAD_NAME / BAD_ARGS (400), UNSUPPORTED_TYPE (415), TOO_LARGE (413).
     */
    async uploadAttachment(bookId, { name, bytes, note, purpose, where } = {}) {
      // an image of a shared entry (`where: 'series' | 'universe'`, with purpose 'entry') is stored in that folder's assets/; every book of the series is reconciled
      if (where === 'series' || where === 'universe') {
        const result = await validate(root);
        const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
        if (!book) return fail('NOT_FOUND');
        const shared = extractShared(result, book.path);
        if (!shared) return fail('REFUSED_NO_SERIES', { message: 'this book is not in a series' });
        if (where === 'universe' && !shared.universe) return fail('REFUSED_NO_UNIVERSE', { message: 'the series of this book is not in a universe' });
        const home = where === 'universe' ? shared.universe.path : shared.series.path;
        const r = await uploadAttachment(home === '' ? root : path.join(root, ...home.split('/')), { name, bytes, purpose: 'entry' });
        if (r.ok && !r.dryRun) {
          for (const b of result.books) {
            const s = extractShared(result, b.path);
            if (where === 'universe' ? s?.universe?.path !== home : s?.series.path !== home) continue;
            if (reconcile) await reconcile(b.path);
            else afterWrite(b.path);
          }
        }
        return r;
      }
      let notePath = note;
      if (typeof note === 'string' && /^note_/.test(note)) {
        const found = await findBook(bookId);
        const doc = found ? extractDocs(await validate(root), found.book.path).find((d) => d.fm.id === note && !d.archived) : null;
        notePath = doc ? doc.rel : undefined;
      }
      return structure(bookId, (b) => uploadAttachment(b, { name, bytes, ...(typeof notePath === 'string' ? { notePath } : {}), ...(purpose !== undefined ? { purpose } : {}) }));
    },

    /** Replace the body of a live event / research note / planning doc / source (the text after its front matter), keeping the front matter bytes. Same conflict rule as an entry body. */
    updateEventBody: (bookId, ref, body, opts) => updateDocBody(bookId, ['event'], ref, body, opts, true),
    updateNoteBody: (bookId, id, body, opts) => updateDocBody(bookId, ['research', 'doc', 'source'], id, body, opts, false),

    /**
     * Replace the body of a live thread (the text after its front matter), keeping the front matter bytes. Same conflict rule as an entry body:
     * baseSha256 must be the file the author saw, else CONFLICT with current: { sha256, body }. ref is the thread id or slug.
     */
    async updateThreadBody(bookId, ref, body, { baseSha256 } = {}) {
      if (typeof body !== 'string') return fail('BAD_ARGS', { message: 'body must be a string' });
      const found = await findBook(bookId);
      if (!found || typeof ref !== 'string') return fail('NOT_FOUND');
      const result = await validate(root);
      const doc = extractDocs(result, found.book.path).find((d) => d.kind === 'thread' && !d.archived && (d.fm.id === ref || d.fm.slug === ref));
      if (!doc) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read(doc.rel);
      if (!cur) return fail('NOT_FOUND');
      const end = frontMatterEnd(cur.bytes);
      if (end < 0) return fail('NOT_A_THREAD', { message: 'front matter is not terminated' });
      const next = Buffer.concat([cur.bytes.subarray(0, end), Buffer.from(body, 'utf8')]);
      const r = await store.write(doc.rel, next, { baseSha256 });
      if (r.ok) {
        afterWrite(found.book.path);
        return { ok: true, code: 'OK', sha256: r.sha256 };
      }
      if (r.code === 'CONFLICT') {
        const now = r.current?.bytes ?? cur.bytes;
        const e = frontMatterEnd(now);
        return fail('CONFLICT', { current: { sha256: r.current?.sha256 ?? cur.sha256, body: now.subarray(e < 0 ? 0 : e).toString('utf8') } });
      }
      return fail(r.code, r.message ? { message: r.message } : {});
    },

    /**
     * Replace the body of a live entry (the text after its front matter), keeping the front matter bytes. Same conflict rule as a scene
     * body: baseSha256 must be the file the author saw, else CONFLICT with current: { sha256, body }. ref is the entry id or slug.
     */
    async updateEntryBody(bookId, ref, body, { baseSha256 } = {}) {
      if (typeof body !== 'string') return fail('BAD_ARGS', { message: 'body must be a string' });
      const found = await findBook(bookId);
      if (!found || typeof ref !== 'string') return fail('NOT_FOUND');
      const result = await validate(root);
      const doc = extractDocs(result, found.book.path).find((d) => d.kind === 'entry' && !d.archived && (d.fm.id === ref || d.fm.slug === ref));
      if (!doc) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      const cur = await store.read(doc.rel);
      if (!cur) return fail('NOT_FOUND');
      const end = frontMatterEnd(cur.bytes);
      if (end < 0) return fail('NOT_AN_ENTRY', { message: 'front matter is not terminated' });
      const next = Buffer.concat([cur.bytes.subarray(0, end), Buffer.from(body, 'utf8')]);
      const r = await store.write(doc.rel, next, { baseSha256 });
      if (r.ok) {
        afterWrite(found.book.path);
        return { ok: true, code: 'OK', sha256: r.sha256 };
      }
      if (r.code === 'CONFLICT') {
        const now = r.current?.bytes ?? cur.bytes;
        const e = frontMatterEnd(now);
        return fail('CONFLICT', { current: { sha256: r.current?.sha256 ?? cur.sha256, body: now.subarray(e < 0 ? 0 : e).toString('utf8') } });
      }
      return fail(r.code, r.message ? { message: r.message } : {});
    },

    // ---- M05-J04: optional AI workshop. Nothing here talks to a provider; it only reads a selection and writes through the store.

    /**
     * The text of a selection in a live scene (`from` / `to` are editor offsets into the body, line breaks counting 1), with the file hash it was read at.
     * Refusals: NOT_FOUND, BAD_SELECTION, NOT_UTF8.
     */
    async readAiSelection(bookId, sceneId, { from, to } = {}) {
      const ctx = await sceneContext(bookId, sceneId, { live: true });
      if (!ctx || ctx.rel === null) return fail('NOT_FOUND');
      const cur = await ctx.store.read(ctx.rel);
      if (!cur) return fail('NOT_FOUND');
      const end = frontMatterEnd(cur.bytes);
      if (end < 0) return fail('NOT_A_SCENE', { message: 'front matter is not terminated' });
      const sel = selectRange(cur.bytes, end, from, to);
      if (!sel.ok) return fail(sel.code, { message: sel.message });
      return { ok: true, code: 'OK', path: ctx.rel, sha256: cur.sha256, text: sel.text };
    },

    /**
     * Replace one selected range of a live scene with `replacement`, only if the scene is still exactly as it was when the context was built
     * (`baseSha256`) and the range still holds `original`: otherwise SCENE_CHANGED and nothing is written. Everything outside the range stays
     * byte-identical. One journaled atomic write; `opId` undoes it (POST /ops/:opId/restore).
     */
    async applyAiRewrite(bookId, sceneId, { baseSha256, from, to, original, replacement } = {}) {
      if (typeof baseSha256 !== 'string' || typeof original !== 'string' || typeof replacement !== 'string') return fail('BAD_ARGS', { message: 'baseSha256, original and replacement must be strings' });
      const ctx = await sceneContext(bookId, sceneId, { live: true });
      if (!ctx || ctx.rel === null) return fail('NOT_FOUND');
      const cur = await ctx.store.read(ctx.rel);
      if (!cur) return fail('NOT_FOUND');
      const changed = fail('SCENE_CHANGED', { message: 'the scene changed after the preview; nothing was written' });
      if (cur.sha256 !== baseSha256) return changed;
      const end = frontMatterEnd(cur.bytes);
      if (end < 0) return fail('NOT_A_SCENE', { message: 'front matter is not terminated' });
      const sel = selectRange(cur.bytes, end, from, to);
      if (!sel.ok || sel.text !== original) return changed;
      const next = spliceReplacement(cur.bytes, sel, replacement);
      const hint = receipts.hintFor(ctx.book, sceneId);
      const r = await receipts.writeWithReceipt(ctx.store, {
        opName: 'write',
        args: { rel: ctx.rel },
        rel: ctx.rel,
        targetId: sceneId,
        baseSha256: cur.sha256,
        after: next,
        receipt: {
          operation: 'suggestion.accept',
          actor: 'ai',
          workflow: 'ai-rewrite',
          ai: { ...hint, acceptance: 'accepted' },
          summary: 'Author applied an AI rewrite of a selected passage.',
        },
      });
      if (!r.ok) return r.code === 'CONFLICT' ? changed : fail(r.code, r.message ? { message: r.message } : {});
      afterWrite(ctx.book.path);
      return { ok: true, code: 'OK', sha256: r.sha256, opId: r.opId ?? null, path: ctx.rel };
    },

    /**
     * M13-J03: apply one style finding to a live scene that is not open in the editor. Like applyAiRewrite: only if the file is still exactly as the scan saw it (`baseSha256`)
     * and the range still holds `original`, else SCENE_CHANGED and nothing is written. `from` / `to` are body offsets (line breaks counting 1). Everything outside the range stays
     * byte-identical. One journaled atomic write with an `author.edit` receipt (workflow `check`); `opId` undoes it (POST /ops/:opId/restore).
     * Refusals: BAD_ARGS (bad strings or numbers, replacement over 2,000 characters), NOT_FOUND, NOT_UTF8, NOT_A_SCENE, SCENE_CHANGED.
     * @param {string} bookId @param {string} sceneId
     * @param {{ baseSha256?: string, from?: number, to?: number, original?: string, replacement?: string, ruleId?: string, engine?: string }} [args]
     */
    async applyFindingEdit(bookId, sceneId, { baseSha256, from, to, original, replacement, ruleId, engine } = {}) {
      if (typeof baseSha256 !== 'string' || !/^[0-9a-f]{64}$/.test(baseSha256)) return fail('BAD_ARGS', { message: 'baseSha256 must be 64 lower-case hex characters' });
      if (typeof original !== 'string' || original === '' || typeof replacement !== 'string') return fail('BAD_ARGS', { message: 'original must be non-empty text and replacement must be text' });
      if (replacement.length > 2000) return fail('BAD_ARGS', { message: 'replacement is at most 2,000 characters' });
      if (typeof ruleId !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(ruleId)) return fail('BAD_ARGS', { message: 'ruleId must be a rule id' });
      if (typeof engine !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(engine)) return fail('BAD_ARGS', { message: 'engine must be an engine name' });
      if (!Number.isInteger(from) || !Number.isInteger(to) || /** @type {number} */ (from) < 0 || /** @type {number} */ (to) <= /** @type {number} */ (from)) return fail('BAD_ARGS', { message: 'from and to must be whole numbers with from < to' });
      const ctx = await sceneContext(bookId, sceneId, { live: true });
      if (!ctx || ctx.rel === null) return fail('NOT_FOUND');
      const cur = await ctx.store.read(ctx.rel);
      if (!cur) return fail('NOT_FOUND');
      const changed = fail('SCENE_CHANGED', { message: 'the scene changed after the check; nothing was written' });
      if (cur.sha256 !== baseSha256) return changed;
      const end = frontMatterEnd(cur.bytes);
      if (end < 0) return fail('NOT_A_SCENE', { message: 'front matter is not terminated' });
      const sel = selectRange(cur.bytes, end, from, to);
      if (!sel.ok) return sel.code === 'NOT_UTF8' ? fail('NOT_UTF8', { message: sel.message }) : changed;
      if (sel.text !== original) return changed;
      const next = spliceReplacement(cur.bytes, sel, replacement);
      const short = (t) => {
        const one = t.replace(/\s*\n\s*/g, ' ');
        return one.length > 60 ? `${one.slice(0, 59)}…` : one;
      };
      const r = await receipts.writeWithReceipt(ctx.store, {
        opName: 'write',
        args: { rel: ctx.rel },
        rel: ctx.rel,
        targetId: sceneId,
        baseSha256: cur.sha256,
        after: next,
        receipt: {
          operation: 'author.edit',
          actor: 'author',
          workflow: 'check',
          summary: `Style check: “${short(original)}” -> “${short(replacement)}” (${ruleId})`,
        },
      });
      if (!r.ok) return r.code === 'CONFLICT' ? changed : fail(r.code, r.message ? { message: r.message } : {});
      afterWrite(ctx.book.path);
      return { ok: true, code: 'OK', sha256: r.sha256, opId: r.opId ?? null, path: ctx.rel };
    },

    /**
     * Save (or, with `existing`, rewrite) one AI record file ai/<YYYY>/<YYYYMMDD-HHMMSS>-<task>.md through the store.
     * `record` is what renderAiRecord() takes without `id` / `created`; `existing` is { path, id, created } from the first save.
     */
    async saveAiRecord(bookId, record, existing = undefined) {
      const found = await findBook(bookId);
      if (!found) return fail('NOT_FOUND');
      const store = await openStore(bookRootOf(found.book));
      let rel;
      let id;
      let created;
      let base = null;
      if (existing) {
        if (typeof existing.path !== 'string' || !/^ai\/\d{4}\/[0-9a-z-]+\.md$/.test(existing.path)) return fail('BAD_ARGS', { message: 'not an AI record path' });
        const cur = await store.read(existing.path);
        if (!cur) return fail('NOT_FOUND');
        ({ path: rel, id, created } = existing);
        base = cur.sha256;
      } else {
        const at = new Date(nowMs());
        const first = recordPath(at, record.task);
        rel = first;
        for (let n = 2; await store.read(rel); n++) rel = first.replace(/\.md$/, `-${n}.md`);
        id = `note_${ulid()}`;
        created = at.toISOString();
      }
      const bytes = Buffer.from(renderAiRecord({ ...record, id, created }), 'utf8');
      const r = await store.write(rel, bytes, { baseSha256: base });
      if (!r.ok) return fail(r.code, r.message ? { message: r.message } : {});
      afterWrite(found.book.path);
      return { ok: true, code: 'OK', path: rel, id, created, sha256: r.sha256 };
    },

    async recover() {
      const result = await validate(root);
      const report = { completed: [], rolledBack: [], needsAttention: [] };
      const seen = new Set();
      // the library folder has a journal of its own (a new book that was being put in place)
      if (!result.books.some((/** @type {any} */ b) => b.path === '')) {
        seen.add('');
        const r = await (await openStore(root, { recover: false })).recover();
        for (const key of /** @type {const} */ (['completed', 'rolledBack', 'needsAttention'])) {
          for (const item of r[key]) report[key].push({ ...item, book: '' });
        }
      }
      for (const book of result.books) {
        if (seen.has(book.path)) continue;
        seen.add(book.path);
        const store = await openStore(bookRootOf(book), { recover: false });
        const r = await store.recover();
        for (const key of /** @type {const} */ (['completed', 'rolledBack', 'needsAttention'])) {
          for (const item of r[key]) report[key].push({ ...item, book: book.path });
        }
      }
      return report;
    },
  };
  return methods;
}
