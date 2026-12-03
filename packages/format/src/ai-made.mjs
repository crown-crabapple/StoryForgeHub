// ADR 0017 (additive within v1): the optional `ai_made: { run, at, sha256 }` mark on items the engine writes.
// `sha256` is the hash of the file with the `ai_made` block removed, so the mark checks itself: an item is AI-owned only while its content still matches.
// Pure: no filesystem access. Markdown files carry the mark as the last front-matter key; canvases as `storyforge.ai_made` (JSON Canvas readers ignore unknown keys).
import { createHash } from 'node:crypto';
import { parseText } from './frontmatter.mjs';
import { serializeCanvas } from './canvas.mjs';

/** The warning code for a malformed `ai_made` value. Never an error: the mark is a hint about ownership, not part of the story. */
export const AI_MADE_WARNING = 'W323';

const SHA_RE = /^[0-9a-f]{64}$/;
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const sha256 = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const chomp = (l) => l.replace(/\r?\n$/, '');

/**
 * Why a value is not a valid `ai_made` mark, or null when it is one: `{ run: non-empty string, at: ISO 8601 time, sha256: 64 lower-case hex }`.
 * @param {unknown} value
 * @returns {string|null}
 */
export function aiMadeProblem(value) {
  if (!isObject(value)) return 'must be a mapping with run, at and sha256';
  const v = /** @type {Record<string, unknown>} */ (value);
  if (typeof v.run !== 'string' || v.run.trim() === '') return 'run must be a non-empty string';
  if (typeof v.at !== 'string' || !ISO_RE.test(v.at) || Number.isNaN(Date.parse(v.at))) return 'at must be an ISO 8601 time such as 2026-12-01T09:30:00Z';
  if (typeof v.sha256 !== 'string' || !SHA_RE.test(v.sha256)) return 'sha256 must be 64 lower-case hex characters';
  return null;
}

/** The canvas document in `text` when it is one (kind 'canvas', or no kind and JSON text), else null. @param {string} text @param {string} [kind] */
function parseCanvasText(text, kind) {
  if (kind !== undefined && kind !== 'canvas') return null;
  if (kind === undefined && !/^\uFEFF?\s*\{/.test(text)) return null;
  try {
    const doc = JSON.parse(text.replace(/^\uFEFF/, ''));
    return isObject(doc) ? /** @type {Record<string, any>} */ (doc) : null;
  } catch {
    return null;
  }
}

/** A copy of the canvas without storyforge.ai_made (and without `storyforge` if that was all it held). @param {Record<string, any>} doc */
function dropCanvasMark(doc) {
  if (!isObject(doc.storyforge) || !Object.hasOwn(doc.storyforge, 'ai_made')) return doc;
  const { ai_made: _gone, ...rest } = doc.storyforge;
  const { storyforge: _sf, ...others } = doc;
  return Object.keys(rest).length === 0 ? others : { ...doc, storyforge: rest };
}

/** Front matter as lines that keep their line endings; lines[close] is the closing `---`. Null when the text has none. @param {string} text */
function frontLines(text) {
  const lines = text.split(/(?<=\n)/);
  if (lines.length === 0 || chomp(lines[0]).replace(/^\uFEFF/, '') !== '---') return null;
  for (let i = 1; i < lines.length; i++) if (chomp(lines[i]) === '---') return { lines, close: i };
  return null;
}

/** [from, to) of the top-level `ai_made` key and its nested lines inside the front matter, or null. @param {string[]} lines @param {number} close */
function markRange(lines, close) {
  for (let i = 1; i < close; i++) {
    if (!/^ai_made[ \t]*:/.test(lines[i])) continue;
    let j = i + 1;
    while (j < close && /^(?:[ \t]|-(?:[ \t]|$))/.test(chomp(lines[j]))) j++;
    return [i, j];
  }
  return null;
}

/**
 * The file text with the `ai_made` mark removed. Markdown: the `ai_made:` key and its nested lines leave the front matter and every other byte stays
 * (a front matter left with nothing in it goes too, so a file stamped without front matter strips back to what it was). Canvas (`kind` 'canvas', or
 * text that parses as a JSON object when `kind` is omitted): `storyforge.ai_made` is removed, and `storyforge` with it when that leaves it empty; the result
 * is written the way serializeCanvas() writes a canvas.
 * @param {string} text
 * @param {'markdown'|'canvas'} [kind]
 */
export function stripAiMade(text, kind) {
  const canvas = parseCanvasText(text, kind);
  if (canvas) return serializeCanvas(dropCanvasMark(canvas));
  const fm = frontLines(text);
  if (!fm) return text;
  const range = markRange(fm.lines, fm.close);
  if (!range) return text;
  const lines = [...fm.lines.slice(0, range[0]), ...fm.lines.slice(range[1])];
  const close = fm.close - (range[1] - range[0]);
  if (close === 1 && !lines[0].startsWith('\uFEFF')) return lines.slice(2).join('');
  return lines.join('');
}

/**
 * The sha256 (hex) of the file with its `ai_made` mark removed: what `ai_made.sha256` holds.
 * @param {string} text
 * @param {'markdown'|'canvas'} [kind]
 */
export const aiMadeHash = (text, kind) => sha256(stripAiMade(text, kind));

/**
 * The file text with `ai_made: { run, at, sha256 }` set (any existing mark is replaced); `sha256` is the hash of the text without the mark.
 * Markdown: the mark is the last front-matter key (a file with no front matter gets one). Canvas: `storyforge.ai_made`, written the way serializeCanvas() writes.
 * @param {string} text
 * @param {{ run: string, at: string }} mark
 * @param {'markdown'|'canvas'} [kind]
 */
export function stampAiMade(text, mark, kind) {
  const build = (sha) => {
    const ai = { run: mark.run, at: mark.at, sha256: sha };
    const canvas = parseCanvasText(text, kind);
    if (canvas) {
      const clean = dropCanvasMark(canvas);
      return serializeCanvas({ ...clean, storyforge: { ...(isObject(clean.storyforge) ? clean.storyforge : {}), ai_made: ai } });
    }
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const block = ['ai_made:', `  run: ${JSON.stringify(ai.run)}`, `  at: ${JSON.stringify(ai.at)}`, `  sha256: ${ai.sha256}`].map((l) => l + eol).join('');
    const fm = frontLines(text);
    if (!fm) return `---${eol}${block}---${eol}${text}`;
    const range = markRange(fm.lines, fm.close);
    const lines = range ? [...fm.lines.slice(0, range[0]), ...fm.lines.slice(range[1])] : [...fm.lines];
    const close = fm.close - (range ? range[1] - range[0] : 0);
    return [...lines.slice(0, close), block, ...lines.slice(close)].join('');
  };
  // the hash value does not change what stripAiMade() returns, so hash the stripped form of a draft: the mark always checks out
  return build(sha256(stripAiMade(build('0'.repeat(64)), kind)));
}

/**
 * The `ai_made` mark of a file as { run, at, sha256 }, or null when there is none or it is malformed.
 * @param {string} text
 * @param {'markdown'|'canvas'} [kind]
 * @returns {{ run: string, at: string, sha256: string }|null}
 */
export function readAiMade(text, kind) {
  const canvas = parseCanvasText(text, kind);
  let value;
  if (canvas) value = isObject(canvas.storyforge) ? canvas.storyforge.ai_made : undefined;
  else {
    const p = parseText(text);
    value = p.status === 'ok' ? p.fm?.ai_made : undefined;
  }
  if (value === undefined || aiMadeProblem(value)) return null;
  const v = /** @type {any} */ (value);
  return { run: v.run, at: v.at, sha256: v.sha256 };
}

/**
 * True only when the file has a valid `ai_made` mark and its sha256 still equals the hash of the file without the mark (ADR 0017: AI-owned until edited).
 * @param {string} text
 * @param {'markdown'|'canvas'} [kind]
 */
export function isAiOwned(text, kind) {
  const mark = readAiMade(text, kind);
  return mark !== null && mark.sha256 === aiMadeHash(text, kind);
}
