// ADR 0017: what the store does for a write made under a grant that carries an agent run id (`currentAiMadeRun()`): stamp the `ai_made` mark on the item files the
// Story Engine writes, and refuse (AUTHOR_OWNED) a write to an existing item that is no longer AI-owned. Writes without such a grant never come here.
import { isAiOwned, parseText, stampAiMade } from '@storyforge/format';

const MD_ITEM = [
  /^codex\/(?!_types\/)(?:[^/]+\/)*[^/]+\.md$/,
  /^planning\/(?:threads|timeline|structures|arcs|clues|relationships|synopses|scene-plans)\/[^/]+\.md$/,
  /^planning\/story\.md$/,
];
const CANVAS_ITEM = /^planning\/canvases\/[^/]+\.canvas$/;
const SCENE_SCHEMA = /^storyforge\.scene\//;

/** True when the text is a manuscript scene file (front matter schema storyforge.scene/v1). @param {string} text */
function isSceneText(text) {
  const p = parseText(text);
  return p.status === 'ok' && typeof p.fm?.schema === 'string' && SCENE_SCHEMA.test(p.fm.schema);
}

/**
 * The kind of item file at `rel` ('markdown' or 'canvas'), or null when it is not an item file (chapter, act, book, archive, types, anything else).
 * A manuscript .md is an item only when one of `texts` is a scene.
 * @param {string} rel @param {(string | null)[]} texts the texts of the file (old, new) to look at for a scene
 * @returns {'markdown' | 'canvas' | null}
 */
export function itemKind(rel, texts = []) {
  if (CANVAS_ITEM.test(rel)) return 'canvas';
  if (MD_ITEM.some((re) => re.test(rel))) return 'markdown';
  if (/^manuscript\/.+\.md$/.test(rel) && texts.some((t) => typeof t === 'string' && isSceneText(t))) return 'markdown';
  return null;
}

/**
 * Judge one write. `old` is the current bytes of the file (null for a new file), `bytes` what is about to be written.
 * @param {string} rel @param {Buffer | null} old @param {Buffer} bytes @param {string} run @returns {{ refuse: boolean, bytes: Buffer }}
 */
export function guardWrite(rel, old, bytes, run) {
  const oldText = old ? old.toString('utf8') : null;
  const newText = bytes.toString('utf8');
  const kind = itemKind(rel, [oldText, newText]);
  if (!kind) return { refuse: false, bytes };
  if (oldText !== null && !isAiOwned(oldText, kind)) return { refuse: true, bytes };
  return { refuse: false, bytes: Buffer.from(stampAiMade(newText, { run, at: new Date().toISOString() }, kind), 'utf8') };
}

/** Would a move or removal of the existing file at `rel` (bytes `old`) touch an item the author owns? @param {string} rel @param {Buffer} old */
export function movesAuthorOwned(rel, old) {
  const text = old.toString('utf8');
  const kind = itemKind(rel, [text]);
  return kind !== null && !isAiOwned(text, kind);
}
