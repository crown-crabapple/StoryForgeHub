// The Review queue's inline manuscript (editorial studio): the scene of the selected item, with every open item of that scene marked where it sits in the prose.
// Pure: the page loads the scene (GET /scenes/:id) and the inline suggestion marks (useInlineSuggestions); these functions place the items as character ranges of the body.
// An item whose text is no longer in the scene is simply not marked (the docked panel still shows it).
import { planSuggestionMarks } from '../editor/suggestion-marks.js';
import { contextSource } from './model.js';

const isScene = (id) => typeof id === 'string' && id.startsWith('scene_');

/** The scene an item is about, or null (Codex entries, threads, items without a scene). @param {any} item */
export function itemSceneId(item) {
  if (!item) return null;
  const raw = item.raw ?? {};
  if (item.source === 'suggestion') return raw.target_kind === 'scene' && !raw.target_missing && isScene(raw.target) ? raw.target : null;
  if (item.source === 'continuity') {
    const s = contextSource(item);
    if (s?.kind === 'scene' && isScene(s.id)) return s.id;
    return (raw.sources ?? []).find((x) => x?.kind === 'scene' && isScene(x.id))?.id ?? null;
  }
  if (item.source === 'task') return (raw.targets ?? []).find((x) => isScene(x?.id))?.id ?? null;
  return null;
}

/** The character offset where each line of `body` starts (LF or CRLF). @param {string} body */
export function lineStarts(body) {
  const starts = [0];
  for (let i = 0; i < body.length; i++) if (body[i] === '\n') starts.push(i + 1);
  return starts;
}

/** The 1-based line of a character offset. @param {number[]} starts @param {number} at */
const lineOf = (starts, at) => {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= at) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
};

/**
 * Where a quote is in the body: every occurrence, then the one nearest the hinted line (a file line counts the front matter too, so the nearest occurrence at or before it wins).
 * @param {string} body @param {number[]} starts @param {string} quote @param {number | null} hint @returns {{ from: number, to: number } | null}
 */
export function locateQuote(body, starts, quote, hint) {
  const q = typeof quote === 'string' ? quote.trim() : '';
  if (q === '') return null;
  const hits = [];
  for (let at = body.indexOf(q); at >= 0; at = body.indexOf(q, at + 1)) hits.push(at);
  if (hits.length === 0) return null;
  let best = hits[0];
  if (Number.isInteger(hint)) {
    const before = hits.filter((h) => lineOf(starts, h) <= /** @type {number} */ (hint));
    best = before.length > 0 ? before[before.length - 1] : hits[0];
  }
  return { from: best, to: best + q.length };
}

/**
 * The marked ranges of a scene: each open item of the scene (and the selected item) where its text is. Suggestions use the inline marks (their hunks, matched line for line
 * against the body); continuity findings their scene excerpts; tasks the quotes of their targets.
 * @param {{ body: string, sceneId: string, items: any[], selectedKey: string | null, suggestionMarks?: any[] }} p
 * @returns {{ from: number, to: number, key: string, label: string, title: string, source: string, severity: string | null, selected: boolean }[]} sorted by position
 */
export function manuscriptRanges({ body, sceneId, items, selectedKey, suggestionMarks = [] }) {
  const text = (typeof body === 'string' ? body : '').replace(/\r\n/g, '\n');
  const starts = lineStarts(text);
  const docLines = text.split('\n');
  const planned = planSuggestionMarks(docLines, suggestionMarks);
  const out = [];
  const seen = new Set();
  for (const item of items ?? []) {
    if (!item || seen.has(item.key) || itemSceneId(item) !== sceneId) continue;
    seen.add(item.key);
    const base = { key: item.key, label: item.label ?? '', title: item.title ?? '', source: item.source, severity: item.severity ?? null, selected: item.key === selectedKey };
    const add = (r) => r && r.to > r.from && out.push({ ...base, ...r });
    if (item.source === 'suggestion') {
      for (const mk of planned.filter((x) => x.suggestionId === item.suggestionId)) {
        if (mk.kind === 'insert') {
          // an insertion has no original text: mark the line it goes before (or the last line)
          const ln = Math.min(mk.line, docLines.length);
          add({ from: starts[ln - 1], to: starts[ln - 1] + docLines[ln - 1].replace(/\r$/, '').length });
        } else {
          const end = mk.line + mk.lines - 1;
          add({ from: starts[mk.line - 1], to: starts[end - 1] + docLines[end - 1].replace(/\r$/, '').length });
        }
      }
    } else if (item.source === 'continuity') {
      for (const s of item.raw?.sources ?? []) {
        if (s?.kind !== 'scene' || s.id !== sceneId) continue;
        add(locateQuote(text, starts, s.excerpt, Number.isInteger(s.line) ? s.line : null));
      }
    } else if (item.source === 'task') {
      for (const t of item.raw?.targets ?? []) if (t?.id === sceneId) add(locateQuote(text, starts, t.quote, Number.isInteger(t.line) ? t.line : null));
    }
  }
  return out.sort((a, b) => a.from - b.from || b.to - a.to);
}

/**
 * The body as paragraphs (blank lines separate them), each cut into segments by the ranges it overlaps. A segment lists the ranges that cover it; `badges` are the items
 * whose first range starts in that paragraph (once each), for the margin.
 * @param {string} body @param {ReturnType<typeof manuscriptRanges>} ranges
 * @returns {{ from: number, segments: { text: string, marks: ReturnType<typeof manuscriptRanges> }[], badges: ReturnType<typeof manuscriptRanges> }[]}
 */
export function manuscriptParagraphs(body, ranges) {
  const text = typeof body === 'string' ? body.replace(/\r\n/g, '\n') : '';
  const paras = [];
  const re = /[^\n]+(?:\n(?!\s*\n)[^\n]*)*/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    if (m[0].trim() === '') continue;
    paras.push({ from: m.index, to: m.index + m[0].length, text: m[0] });
  }
  const badged = new Set();
  return paras.map((p) => {
    const inside = ranges.filter((r) => r.from < p.to && r.to > p.from);
    const cuts = new Set([p.from, p.to]);
    for (const r of inside) {
      cuts.add(Math.max(r.from, p.from));
      cuts.add(Math.min(r.to, p.to));
    }
    const points = [...cuts].sort((a, b) => a - b);
    const segments = [];
    for (let i = 0; i < points.length - 1; i++) {
      const [a, b] = [points[i], points[i + 1]];
      if (b <= a) continue;
      segments.push({ text: text.slice(a, b), marks: inside.filter((r) => r.from <= a && r.to >= b) });
    }
    const badges = [];
    for (const r of inside) {
      if (badged.has(r.key) || r.from < p.from) continue;
      badged.add(r.key);
      badges.push(r);
    }
    return { from: p.from, segments, badges };
  });
}
