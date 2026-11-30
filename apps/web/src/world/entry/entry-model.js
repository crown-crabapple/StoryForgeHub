// Pure helpers of the World entry page (studio layout): the header's facts strip, the explorer groups, the relationship card's nodes, and what the narrative
// inspector lists. Everything is worked out from data the Codex already loads (entries, chapters, graph, outlinks, continuity findings). No React, no fetch.
import { chapterOfScene, chapterShort, factsOf, filterEntries, sceneRows, sidebarRows, sortEntries } from '../../codex/model.js';
import { GRAPH_LEGEND, lineOf, neighbourhood } from '../graph-model.js';

export const FACTS_MAX = 5;
export const EXPLORER_NAMES_SHOWN = 8;
export const APPEARS_SHOWN = 4;

const ROLE_LABEL = /^role$/i;

/** The role of an entry: its `role`, else a typed field called "role" that has a value; '' when none. @param {any} entry */
export function roleOf(entry) {
  if (entry?.role) return String(entry.role);
  const hit = factsOf(entry?.fields).find((f) => ROLE_LABEL.test(f.label) && f.value !== '');
  return hit ? hit.value : '';
}

/** "Character · Detective" (the type name, then the role when there is one). @param {any} entry @param {{ type: string, name: string }[]} [types] */
export function typeLine(entry, types = []) {
  const name = types.find((t) => t.type === entry.type)?.name ?? (entry.type ? entry.type.charAt(0).toUpperCase() + entry.type.slice(1) : '');
  return [name, roleOf(entry)].filter(Boolean).join(' · ');
}

/** The facts strip: up to `max` typed fields that have a value (the role is in the type line, so it is not repeated). @param {any} entry @returns {{ label: string, value: string }[]} */
export function factsStrip(entry, max = FACTS_MAX) {
  return factsOf(entry?.fields)
    .filter((f) => f.value !== '' && !ROLE_LABEL.test(f.label))
    .slice(0, max)
    .map(({ label, value }) => ({ label, value }));
}

/**
 * The first `cap` items, or all when expanded; `more` is how many are hidden. `keep` (optional): an item that must stay visible (the open entry) even beyond the cap; it is added after the first `cap`.
 * @template T @param {T[]} items @param {boolean} expanded @param {number} cap @param {(item: T) => boolean} [keep]
 */
export function capItems(items, expanded, cap, keep = undefined) {
  if (expanded || items.length <= cap) return { shown: items, more: 0 };
  const shown = items.slice(0, cap);
  const kept = keep ? items.slice(cap).find(keep) : undefined;
  if (kept !== undefined) shown.push(kept);
  return { shown, more: items.length - shown.length };
}

/**
 * The explorer's groups: one per entry type (Archived too when something is archived), with its count, whether it is the active one, and its entry names (by name).
 * @param {{ type: string, name: string, plural: string }[]} types @param {any[]} entries @param {string} typeKey @param {string | null} selectedId
 */
export function explorerGroups(types, entries, typeKey, selectedId) {
  return sidebarRows(types, entries)
    .filter((r) => r.kind === 'type' || (r.kind === 'archived' && r.count > 0))
    .map((r) => ({
      key: r.key,
      label: r.label,
      count: r.count,
      active: r.key === typeKey,
      entries: sortEntries(filterEntries(entries, { type: r.key }), 'name').map((e) => ({ id: e.id, name: e.name ?? e.slug ?? e.id, selected: e.id === selectedId })),
    }));
}

/**
 * The entries joined to `entry`, for the relationship card: the entry neighbours of its graph neighbourhood when the graph is loaded (explicit links and mentions),
 * else the entry's own `related` list. Each: { id, name, label, kind: 'explicit' | 'inferred', dash, entry } where `entry` is the loaded entry (for its portrait) or a stub.
 * @param {any} entry @param {{ nodes: any[], edges: any[] } | null | undefined} graph @param {any[]} entries @param {number} [cap]
 */
export function relationsOfEntry(entry, graph, entries = [], cap = 8) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const stub = (id, name) => byId.get(id) ?? { id, name };
  const hood = graph ? neighbourhood(graph, entry.id, 40) : null;
  if (hood) {
    return hood.neighbours
      .filter((nb) => nb.node.kind === 'entry')
      .slice(0, cap)
      .map((nb) => {
        const line = lineOf(nb);
        const name = nb.node.name ?? byId.get(nb.node.id)?.name ?? nb.node.id;
        return { id: nb.node.id, name, label: line.label, kind: line.kind, dash: line.dash, entry: stub(nb.node.id, name) };
      });
  }
  const seen = new Map();
  for (const r of entry.related ?? []) {
    const label = r.direction === 'in' ? (r.as ? `← ${r.as}` : '←') : (r.as ?? 'related');
    const have = seen.get(r.id);
    if (have) {
      if (!have.label.split(', ').includes(label)) have.label = `${have.label}, ${label}`;
    } else {
      seen.set(r.id, { id: r.id, name: r.name ?? byId.get(r.id)?.name ?? r.id, label, kind: 'explicit', dash: '', entry: stub(r.id, r.name ?? r.id) });
    }
  }
  return [...seen.values()].slice(0, cap);
}

/** The legend of the relation kinds that occur in `relations` (written link, mentioned). @param {{ kind: string }[]} relations */
export const legendOf = (relations) => GRAPH_LEGEND.filter((l) => relations.some((r) => r.kind === l.kind));

/**
 * Where the entry appears, one row per scene (explicit first, then mentions), each with its chapter label. `explicit` is false for a mention.
 * @param {any} entry @param {{ chapter: number, scene_ids?: string[] }[]} chapters
 * @returns {{ scene_id: string, title: string, chapter: number | null, chapterLabel: string, explicit: boolean }[]}
 */
export function appearsIn(entry, chapters = []) {
  return sceneRows(entry?.appears_in).map((r) => {
    const chapter = chapterOfScene(chapters, r.scene_id);
    return { scene_id: r.scene_id, title: r.title ?? r.scene_id, chapter, chapterLabel: chapter === null ? '' : chapterShort(chapter), explicit: r.kind === 'explicit' };
  });
}

/** The scenes that link the entry explicitly, with the open scene (if any) marked. @param {ReturnType<typeof appearsIn>} rows @param {string | null} [currentSceneId] */
export const relatedScenes = (rows, currentSceneId = null) => rows.filter((r) => r.explicit).map((r) => ({ ...r, current: r.scene_id === currentSceneId }));

/** The open findings that name the entry: its subject, or one of its sources. @param {{ findings?: any[] } | null | undefined} result @param {string} entryId */
export function findingsForEntry(result, entryId) {
  return (result?.findings ?? []).filter((f) => (f.subject?.kind === 'entry' && f.subject.id === entryId) || (f.sources ?? []).some((s) => s.kind === 'entry' && s.id === entryId));
}

const KIND_LABELS = { entry: 'Entries', scene: 'Scenes', thread: 'Plot threads', event: 'Events', note: 'Notes', task: 'Tasks', canvas: 'Canvases' };

/**
 * The entry's outlinks (GET /outlinks/:id rows) as groups: entries by their type, other objects by kind. Broken, archived and cross-book rows are left out; one row per target.
 * @param {any[] | null | undefined} rows @param {any[]} entries @param {{ type: string, name: string, plural: string }[]} types
 * @returns {{ key: string, label: string, items: { id: string, kind: string, title: string }[] }[]}
 */
export function outlinkGroups(rows, entries = [], types = []) {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const seen = new Set();
  /** @type {Map<string, { key: string, label: string, items: any[] }>} */
  const groups = new Map();
  for (const r of Array.isArray(rows) ? rows : []) {
    if (!r || typeof r.target_id !== 'string' || r.resolution === 'broken' || r.resolution === 'wrong_kind' || r.resolution === 'archived' || r.resolution === 'cross_book') continue;
    if (seen.has(r.target_id)) continue;
    seen.add(r.target_id);
    const target = byId.get(r.target_id);
    if (r.target_kind === 'entry' && !target) continue;
    const title = target?.name ?? (typeof r.target_title === 'string' && r.target_title !== '' ? r.target_title : r.target_id);
    const key = target ? `type:${target.type}` : `kind:${r.target_kind}`;
    const label = target ? (types.find((t) => t.type === target.type)?.plural ?? target.type) : (KIND_LABELS[r.target_kind] ?? String(r.target_kind));
    if (!groups.has(key)) groups.set(key, { key, label, items: [] });
    groups.get(key).items.push({ id: r.target_id, kind: target ? 'entry' : r.target_kind, title });
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** Positions (percent of a square) for `n` nodes on a ring around the centre (50, 50): the first at the top, then clockwise. Deterministic. @param {number} n @param {number} [radius] */
export function ringLayout(n, radius = 36) {
  const r2 = (/** @type {number} */ v) => Math.round(v * 100) / 100;
  return Array.from({ length: n }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return { x: r2(50 + radius * Math.cos(a)), y: r2(50 + radius * Math.sin(a)) };
  });
}
