// Front matter splitting and strict YAML 1.2 (core schema) parsing.
import { LineCounter, isAlias, isScalar, parseDocument, visit } from 'yaml';

/**
 * @typedef {{
 *   status: 'ok'|'none'|'error',
 *   bom: boolean,
 *   fm: Record<string, any>|null,
 *   body: string,
 *   bodyStartLine: number,
 *   error?: {code: 'E100'|'E101', message: string},
 * }} ParsedText
 */

/**
 * @param {string} rawText file contents as decoded UTF-8
 * @returns {ParsedText}
 */
export function parseText(rawText) {
  const bom = rawText.startsWith('﻿');
  const text = bom ? rawText.slice(1) : rawText;
  const lines = text.split('\n').map((l) => (l.endsWith('\r') ? l.slice(0, -1) : l));
  if (lines[0] !== '---') {
    return { status: 'none', bom, fm: null, body: text, bodyStartLine: 1 };
  }
  let close = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === '---') {
      close = i;
      break;
    }
  }
  if (close === -1) {
    return err(bom, text, 'E100', 'front matter opened with --- on line 1 but never closed');
  }
  const body = lines.slice(close + 1).join('\n');
  const bodyStartLine = close + 2;
  const yamlText = lines.slice(1, close).join('\n');
  const y = parseYamlCached(yamlText);
  if (!y.ok) return { ...err(bom, body, y.code, y.message), bodyStartLine };
  return { status: 'ok', bom, fm: y.data, body, bodyStartLine };
}

// Parsed front matter, by its exact YAML text. validate() reads every file of the library on each run (after any write), and parsing the YAML was most
// of its time, though nearly every file is unchanged between runs. The result depends only on the text, so a hit is exact; each caller gets its own copy
// (the cache never hands out an object someone else may change). Bounded: least recently used entries go first; very long front matter is not kept.
const YAML_CACHE_MAX = 50_000;
const YAML_CACHE_MAX_TEXT = 64 * 1024;
/** @type {Map<string, { ok: true, data: Record<string, any> } | { ok: false, code: 'E100'|'E101', message: string }>} */
const yamlCache = new Map();

/** @param {string} yamlText */
function parseYamlCached(yamlText) {
  const hit = yamlCache.get(yamlText);
  if (hit) {
    yamlCache.delete(yamlText);
    yamlCache.set(yamlText, hit);
    return hit.ok ? { ok: true, data: structuredClone(hit.data) } : hit;
  }
  const r = parseYaml(yamlText);
  if (yamlText.length <= YAML_CACHE_MAX_TEXT) {
    yamlCache.set(yamlText, r.ok ? { ok: true, data: structuredClone(r.data) } : r);
    if (yamlCache.size > YAML_CACHE_MAX) yamlCache.delete(/** @type {string} */ (yamlCache.keys().next().value));
  }
  return r;
}

/**
 * Strict YAML 1.2 (core schema) of one front matter block, without the --- lines.
 * @param {string} yamlText
 * @returns {{ ok: true, data: Record<string, any> } | { ok: false, code: 'E100'|'E101', message: string }}
 */
function parseYaml(yamlText) {
  const lineCounter = new LineCounter();
  let doc;
  try {
    doc = parseDocument(yamlText, { version: '1.2', schema: 'core', lineCounter });
  } catch (e) {
    return { ok: false, code: 'E100', message: `YAML error: ${firstLine(e)}` };
  }
  /** @param {number} offset */
  const at = (offset) => {
    const p = lineCounter.linePos(offset);
    return `line ${p.line + 1}, column ${p.col}`;
  };
  /** @type {string|null} */
  let forbidden = null;
  if (doc.contents) {
    visit(doc, {
      Node(_key, node) {
        if (forbidden) return visit.BREAK;
        const pos = node.range ? at(node.range[0]) : 'front matter';
        if (isAlias(node)) forbidden = `alias at ${pos}`;
        else if (node.anchor) forbidden = `anchor at ${pos}`;
        else if (node.tag) forbidden = `tag ${node.tag} at ${pos}`;
        return undefined;
      },
      Pair(_key, pair) {
        if (!forbidden && isScalar(pair.key) && pair.key.value === '<<' && pair.key.range) {
          forbidden = `merge key at ${at(pair.key.range[0])}`;
        }
        return undefined;
      },
    });
  }
  if (forbidden) {
    return { ok: false, code: 'E101', message: `forbidden YAML feature: ${forbidden}` };
  }
  if (doc.errors.length > 0) {
    const e = doc.errors[0];
    const pos = e.pos ? ` at ${at(e.pos[0])}` : '';
    return { ok: false, code: 'E100', message: `YAML error${pos}: ${firstLine(e)}` };
  }
  /** @type {any} */
  let data;
  try {
    data = doc.toJS();
  } catch (e) {
    return { ok: false, code: 'E100', message: `YAML error: ${firstLine(e)}` };
  }
  if (data === null || data === undefined) data = {};
  if (typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, code: 'E100', message: 'front matter is not a mapping' };
  }
  return { ok: true, data };
}

/** @returns {ParsedText} */
function err(bom, body, code, message) {
  return { status: 'error', bom, fm: null, body, bodyStartLine: 1, error: { code, message } };
}

/** @param {any} e */
function firstLine(e) {
  return String(e && e.message ? e.message : e).split('\n')[0];
}
