// Pure helpers for the ref preview card: kind labels, the short facts list, and where the card goes. No React, no DOM.

const KIND_LABELS = { scene: 'Scene', entry: 'Codex entry', thread: 'Thread', event: 'Event', note: 'Note', canvas: 'Canvas', task: 'Task', suggestion: 'Suggestion' };

/** "Scene", "Codex entry", ... ; the kind itself for one with no label. @param {unknown} kind */
export const kindLabel = (kind) => (typeof kind === 'string' && Object.hasOwn(KIND_LABELS, kind) ? KIND_LABELS[kind] : String(kind ?? 'Item'));

/** Fact keys shown per kind, in order, with the label each gets. */
const FACTS = {
  scene: [['status', 'Status'], ['pov', 'POV'], ['act', 'Act'], ['chapter', 'Chapter']],
  entry: [['type', 'Type'], ['status', 'Status']],
  thread: [['status', 'Status'], ['type', 'Type']],
  event: [['when', 'When']],
  note: [['type', 'Type']],
  task: [['status', 'Status'], ['for', 'For']],
  suggestion: [['status', 'Status'], ['target_title', 'About'], ['target', 'Target'], ['source', 'From']],
  canvas: [['nodes', 'Cards'], ['edges', 'Connections']],
};

/**
 * The facts of a summary as [label, text] pairs: only plain strings and numbers, at most 120 characters each, never markup.
 * @param {{ kind?: string, facts?: Record<string, unknown> } | null | undefined} summary
 * @returns {[string, string][]}
 */
export function previewFacts(summary) {
  const facts = summary?.facts;
  const keys = Object.hasOwn(FACTS, summary?.kind ?? '') ? FACTS[/** @type {keyof typeof FACTS} */ (summary?.kind)] : null;
  if (!facts || typeof facts !== 'object' || !keys) return [];
  /** @type {[string, string][]} */
  const out = [];
  for (const [key, label] of keys) {
    const v = facts[key];
    if ((typeof v !== 'string' && typeof v !== 'number') || v === '') continue;
    // when a suggestion names its target by title, the raw target id adds nothing
    if (key === 'target' && typeof facts.target_title === 'string' && facts.target_title !== '') continue;
    out.push([label, String(v).slice(0, 120)]);
  }
  return out;
}

/**
 * Where a card of `card` size goes: below the trigger (`anchor`, its client rect) when it fits, else above; clamped inside the viewport.
 * It does not cover the trigger unless neither side has room.
 * @param {{ top: number, bottom: number, left: number, right: number }} anchor @param {{ width: number, height: number }} card @param {{ width: number, height: number }} viewport @param {number} [gap]
 */
export function placeCard(anchor, card, viewport, gap = 6) {
  const margin = 8;
  const below = viewport.height - anchor.bottom - gap - margin;
  const above = anchor.top - gap - margin;
  const top0 = card.height <= below || below >= above ? anchor.bottom + gap : anchor.top - gap - card.height;
  const top = Math.max(margin, Math.min(top0, viewport.height - card.height - margin));
  const left = Math.max(margin, Math.min(anchor.left, viewport.width - card.width - margin));
  return { top: Math.round(top), left: Math.round(left) };
}
