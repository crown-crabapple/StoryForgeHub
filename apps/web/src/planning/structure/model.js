// What the Structure view shows, worked out from reads the app already makes. Pure: no DOM, no fetch, nothing invented.
//
// Inputs (all but `model` may be null when that read is missing, refused or old):
//   model    buildModel(book, planning) of planning/model.js: acts -> chapters -> scenes (words, status, pov, summary, thread tags)
//   badges   GET /plan-badges: { scenes: { [sceneId]: { goal, purpose, beats: [{ beat_name }], milestones: [{ arc_slug, name }] } } }
//   arcs     GET /arcs `arcs`: [{ slug, name?, character: { id, slug, name }, milestones: [{ scene }] }]
//   clues    GET /clues `clues`: [{ slug, fact, planted: [{ id }], revealed: { id } | null }]
//   timeline GET /timeline: { events: [{ id, title, when, order, scenes: [{ id, state }] }] }
//   entries  GET /objects?kinds=entry rows: { id, slug, title, type, image, image_url }
import { badgesFor } from '../badges.js';
import { chapterShort } from '../model.js';

const enc = encodeURIComponent;

/** The Structure page's address; `ch` is a chapter number (the selected chapter, kept in the URL). @param {string} bookId @param {{ ch?: number | string | null }} [q] */
export function structureHref(bookId, { ch = null } = {}) {
  const qs = ch === null || ch === undefined || ch === '' ? '' : `?ch=${enc(String(ch))}`;
  return `/books/${enc(bookId)}/structure${qs}`;
}

/** The selected chapter number from the query string, or null. @param {string} [search] @returns {{ ch: number | null }} */
export function parseStructureSearch(search = '') {
  const raw = new URLSearchParams(search).get('ch');
  const n = raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
  return { ch: n };
}

/** "Ch 1 – 5", "Ch 3" or "Prologue – 5": the chapter numbers a list of chapters spans. @param {{ chapter: number }[]} chapters */
export function chapterRange(chapters) {
  if (chapters.length === 0) return 'No chapters';
  const first = chapters[0].chapter;
  const last = chapters[chapters.length - 1].chapter;
  return first === last ? chapterShort(first) : `${chapterShort(first)} – ${last}`;
}

/**
 * The acts strip: one part per top-level part (act) of the manuscript. A book whose only part is the default untitled one has no parts: one band, "Manuscript".
 * @param {ReturnType<typeof import('../model.js').buildModel>} model
 * @returns {{ key: string, name: string, range: string, chapters: any[], whole: boolean }[]}
 */
export function actsStrip(model) {
  const acts = (model?.acts ?? []).filter((a) => a.chapters.length > 0 || a.title);
  const chapters = model?.chapters ?? [];
  if (chapters.length === 0) return [];
  if (acts.length <= 1 && !acts[0]?.title) return [{ key: 'all', name: 'Manuscript', range: chapterRange(chapters), chapters, whole: true }];
  return acts.map((a) => ({ key: `act-${a.act}`, name: a.name, range: chapterRange(a.chapters), chapters: a.chapters, whole: false }));
}

/** The chapter with this number (or the first chapter when it is missing or unknown), or null for a book with no chapters. @param {any} model @param {number | null} ch */
export const selectedChapter = (model, ch) => (model?.chapters ?? []).find((c) => c.chapter === ch) ?? (model?.chapters ?? [])[0] ?? null;

/** The part (an actsStrip item) that holds a chapter, or the first. @param {ReturnType<typeof actsStrip>} parts @param {any} chapter */
export const partOf = (parts, chapter) => parts.find((p) => p.chapters.some((c) => c.chapter === chapter?.chapter && c.act === chapter?.act)) ?? parts[0] ?? null;

/** Counts of one chapter: scenes, words, and its scene statuses as [{ status, count }] (most common first). @param {{ scenes: any[], words?: number }} chapter */
export function chapterStats(chapter) {
  const counts = new Map();
  for (const s of chapter.scenes) if (s.status) counts.set(s.status, (counts.get(s.status) ?? 0) + 1);
  const statuses = [...counts].map(([status, count]) => ({ status, count })).sort((a, b) => b.count - a.count || a.status.localeCompare(b.status));
  return { scenes: chapter.scenes.length, words: chapter.scenes.reduce((n, s) => n + (s.word_count ?? 0), 0), statuses };
}

/** "3 scenes · 1,200 words" (singular for one). @param {{ scenes: number, words: number }} stats */
export const statsText = (stats) => `${stats.scenes} ${stats.scenes === 1 ? 'scene' : 'scenes'} · ${stats.words.toLocaleString('en-US')} ${stats.words === 1 ? 'word' : 'words'}`;

/** The scene -> chapter lookup (by scene id). @param {any} model @returns {Map<string, any>} */
export const chapterOfScene = (model) => new Map((model?.chapters ?? []).flatMap((c) => c.scenes.map((s) => [s.id, c])));

const unique = (list) => [...new Set(list.filter((x) => typeof x === 'string' && x !== ''))];

/**
 * The badges of a chapter card: beat names (plan badges), arc names (arc milestones from the arcs read and the badges), thread titles (the scenes' thread tags).
 * Each list is empty when that data does not exist for the chapter.
 * @returns {{ beats: string[], arcs: string[], threads: string[] }}
 */
export function chapterBadges(chapter, { badges = null, arcs = null } = {}) {
  const ids = new Set(chapter.scenes.map((s) => s.id));
  const beats = [];
  const arcNames = [];
  for (const s of chapter.scenes) {
    const e = badgesFor(badges, s.id);
    for (const b of e?.beats ?? []) beats.push(b.beat_name);
    for (const m of e?.milestones ?? []) arcNames.push(m.name);
  }
  for (const a of arcs ?? []) if ((a.milestones ?? []).some((m) => ids.has(m.scene))) arcNames.push(arcName(a));
  return { beats: unique(beats), arcs: unique(arcNames), threads: unique(chapter.scenes.flatMap((s) => s.tags.map((t) => t.title))) };
}

/** An arc's display name: its character's name, else its slug. @param {any} arc */
export const arcName = (arc) => arc?.character?.name ?? arc?.name ?? arc?.slug ?? 'Arc';

/**
 * The arc tracks: per arc, its character and the chapters (by book order) where it has milestones, as { chapter, count }. `columns` is every chapter of the book in
 * order; `hasChart` is false when no arc has a milestone in a chapter of this book (then only the list is shown).
 * @param {any[] | null} arcs GET /arcs `arcs` @param {any} model
 */
export function arcTracks(arcs, model) {
  const byScene = chapterOfScene(model);
  const columns = (model?.chapters ?? []).map((c) => ({ chapter: c.chapter, act: c.act, name: c.name }));
  const key = (c) => `${c.act}:${c.chapter}`;
  const rows = (arcs ?? []).map((a) => {
    const counts = new Map();
    for (const m of a.milestones ?? []) {
      const c = byScene.get(m.scene);
      if (c) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
    }
    const points = columns.map((c, i) => ({ index: i, chapter: c.chapter, count: counts.get(key(c)) ?? 0 })).filter((p) => p.count > 0);
    return { slug: a.slug, name: arcName(a), character: a.character ?? null, points };
  });
  return { columns, rows, hasChart: rows.some((r) => r.points.length > 0) };
}

/**
 * The story-time of each chapter from the timeline events: the lowest event `order` among the events with a live scene in the chapter, and that event's `when`.
 * @param {any} timeline GET /timeline @param {any} model @returns {Map<string, { order: number, when: string | null }>} keyed `${act}:${chapter}`
 */
export function chapterStoryTimes(timeline, model) {
  const byScene = chapterOfScene(model);
  const out = new Map();
  for (const e of timeline?.events ?? []) {
    if (e.stale || typeof e.order !== 'number') continue;
    for (const s of e.scenes ?? []) {
      const c = s.state === 'live' ? byScene.get(s.id) : null;
      if (!c) continue;
      const k = `${c.act}:${c.chapter}`;
      const cur = out.get(k);
      if (!cur || e.order < cur.order) out.set(k, { order: e.order, when: typeof e.when === 'string' && e.when.trim() !== '' ? e.when : null });
    }
  }
  return out;
}

/**
 * The timeline card's lanes for the selected part and its neighbours (the last chapter of the part before and the first of the part after).
 * `reading` is the top lane in reading order; `story` the bottom lane, the same chapters that have a story time, ordered by it (null when none has one).
 * `events` are timeline events with a live scene in a shown chapter, as markers over the chapter they are first told in.
 * @param {any} model @param {ReturnType<typeof actsStrip>} parts @param {any} part the selected part @param {any} selected the selected chapter @param {any} timeline
 */
export function timelineLanes(model, parts, part, selected, timeline) {
  const all = model?.chapters ?? [];
  const mine = part?.chapters ?? [];
  const idx = (c) => all.findIndex((x) => x.act === c.act && x.chapter === c.chapter);
  const from = mine.length > 0 ? Math.max(0, idx(mine[0]) - 1) : 0;
  const to = mine.length > 0 ? Math.min(all.length - 1, idx(mine[mine.length - 1]) + 1) : -1;
  const shown = all.slice(from, to + 1);
  const times = chapterStoryTimes(timeline, model);
  const mk = (c, i) => ({ chapter: c.chapter, act: c.act, name: c.name, label: chapterShort(c.chapter), inPart: mine.includes(c), selected: c === selected || (c.act === selected?.act && c.chapter === selected?.chapter), index: i, story: times.get(`${c.act}:${c.chapter}`) ?? null });
  const reading = shown.map(mk);
  const timed = reading.filter((c) => c.story !== null).sort((a, b) => a.story.order - b.story.order || a.index - b.index);
  const byScene = chapterOfScene(model);
  const shownKeys = new Set(reading.map((c) => `${c.act}:${c.chapter}`));
  const events = [];
  for (const e of timeline?.events ?? []) {
    if (e.stale) continue;
    const live = (e.scenes ?? []).filter((s) => s.state === 'live' && byScene.has(s.id));
    const first = live.map((s) => byScene.get(s.id)).sort((a, b) => idx(a) - idx(b))[0];
    if (first && shownKeys.has(`${first.act}:${first.chapter}`)) events.push({ id: e.id, title: e.title ?? e.slug ?? e.id, when: e.when ?? null, chapter: first.chapter, act: first.act });
  }
  return { reading, story: timed.length > 0 ? timed : null, untimed: reading.length - timed.length, events };
}

/**
 * The threads touching a chapter with the share of its scenes each is on: [{ id, title, scenes, total, percent }], largest share first. Empty without thread data.
 * @param {{ scenes: any[] }} chapter
 */
export function threadCoverage(chapter) {
  const total = chapter.scenes.length;
  const by = new Map();
  for (const s of chapter.scenes) {
    for (const t of s.tags) {
      const cur = by.get(t.thread_id) ?? { id: t.thread_id, title: t.title, scenes: 0 };
      cur.scenes += 1;
      by.set(t.thread_id, cur);
    }
  }
  return [...by.values()].map((t) => ({ ...t, total, percent: total === 0 ? 0 : Math.round((t.scenes / total) * 100) })).sort((a, b) => b.scenes - a.scenes || a.title.localeCompare(b.title));
}

/**
 * The "Narrative purpose" of a chapter: the first scene's plan purpose, goal or summary (in that order of preference, first scene that has any). Null when there is none.
 * @returns {{ text: string, kind: 'purpose' | 'goal' | 'summary', scene: string } | null}
 */
export function chapterPurpose(chapter, badges = null) {
  for (const s of chapter.scenes) {
    const e = badgesFor(badges, s.id);
    for (const kind of ['purpose', 'goal']) {
      if (typeof e?.[kind] === 'string' && e[kind].trim() !== '') return { text: e[kind].trim(), kind, scene: s.title };
    }
    if (typeof s.summary === 'string' && s.summary.trim() !== '') return { text: s.summary.trim(), kind: 'summary', scene: s.title };
  }
  return null;
}

/**
 * The setup / payoff links of a chapter from the clues: a clue planted in one of its scenes is S, one revealed in one is P. [{ slug, fact, tags: ('S' | 'P')[] }].
 * @param {{ scenes: any[] }} chapter @param {any[] | null} clues GET /clues `clues`
 */
export function chapterClues(chapter, clues) {
  const ids = new Set(chapter.scenes.map((s) => s.id));
  const out = [];
  for (const c of clues ?? []) {
    if (c.archived) continue;
    const tags = [];
    if ((c.planted ?? []).some((p) => ids.has(p.id))) tags.push('S');
    if (c.revealed && ids.has(c.revealed.id)) tags.push('P');
    if (tags.length > 0) out.push({ slug: c.slug, fact: c.fact ?? c.slug, tags });
  }
  return out;
}

/**
 * The characters related to a chapter: the POV of its scenes and the characters of arcs with a milestone in it, matched to Codex entries (by slug, id or name) so the
 * portrait shows. [{ key, name, entry }] where `entry` is the portrait's input.
 * @param {{ scenes: any[] }} chapter @param {any[] | null} arcs @param {any[] | null} entries GET /objects rows
 */
export function relatedCharacters(chapter, arcs, entries) {
  const list = (entries ?? []).filter((o) => o.kind === 'entry' && o.type === 'character');
  const find = (ref) => list.find((o) => o.slug === ref || o.id === ref || (typeof o.title === 'string' && o.title.toLowerCase() === String(ref).toLowerCase()));
  const out = new Map();
  const add = (ref, fallbackName, role) => {
    if (typeof ref !== 'string' || ref === '') return;
    const o = find(ref);
    const key = o?.id ?? ref;
    const cur = out.get(key);
    if (cur) {
      if (!cur.roles.includes(role)) cur.roles.push(role);
      return;
    }
    const name = o?.title ?? fallbackName ?? ref;
    out.set(key, { key, name, roles: [role], entry: { id: o?.id ?? ref, name, image: o?.image ?? null, image_url: o?.image_url ?? null } });
  };
  for (const s of chapter.scenes) add(s.pov, null, 'POV');
  const ids = new Set(chapter.scenes.map((s) => s.id));
  for (const a of arcs ?? []) if ((a.milestones ?? []).some((m) => ids.has(m.scene))) add(a.character?.id ?? a.character_id, a.character?.name, 'Arc');
  return [...out.values()];
}

// ---------------------------------------------------------------- chapter art and scene dependencies

/** The chapter art by chapter number, from GET /chapters/images. @param {{ images?: { chapter: number, image?: string, url?: string }[] } | null | undefined} data @returns {Map<number, { image: string, url: string }>} */
export function chapterImageMap(data) {
  const out = new Map();
  for (const i of data?.images ?? []) if (typeof i?.chapter === 'number' && typeof i.url === 'string' && i.url !== '') out.set(i.chapter, { image: i.image ?? '', url: i.url });
  return out;
}

/**
 * The dependencies the planner's links hold: "A enables B" means B requires A. Only links of the main plan count (a branch link is a what-if). Each edge is { from, to, fromTitle, toTitle }, `from` the scene (or beat) that is required.
 * @param {{ links?: any[] } | null | undefined} data GET /links
 */
export function dependencyEdges(data) {
  return (data?.links ?? [])
    .filter((l) => l?.relation === 'enables' && !l.branch && typeof l.from === 'string' && typeof l.to === 'string' && l.from !== l.to)
    .map((l) => ({ from: l.from, to: l.to, fromTitle: l.from_title ?? null, toTitle: l.to_title ?? null }));
}

/** Manuscript position of every scene id (0 = first scene of the book), with its chapter. @param {any} model @returns {Map<string, { pos: number, scene: any, chapter: any }>} */
function scenePositions(model) {
  const out = new Map();
  let pos = 0;
  for (const c of model?.chapters ?? []) for (const s of c.scenes) out.set(s.id, { pos: pos++, scene: s, chapter: c });
  return out;
}

const nameOf = (scene) => scene?.title || scene?.id || 'a scene';
const chapterKey = (c) => `${c.act}:${c.chapter}`;

/**
 * Every case where a scene comes before a scene it requires, in manuscript order of the scene that comes too early.
 * @param {any} model @param {ReturnType<typeof dependencyEdges>} edges
 * @returns {{ id: string, scene: any, requires: any, chapters: any[], text: string }[]}
 */
export function orderWarnings(model, edges) {
  const pos = scenePositions(model);
  const out = [];
  for (const e of edges) {
    const needs = pos.get(e.to);
    const needed = pos.get(e.from);
    if (!needs || !needed || needed.pos <= needs.pos) continue;
    const chapters = needs.chapter === needed.chapter ? [needs.chapter] : [needs.chapter, needed.chapter];
    out.push({ id: `${e.from}>${e.to}`, scene: needs.scene, requires: needed.scene, chapters, text: `Scene ${nameOf(needs.scene)} comes before Scene ${nameOf(needed.scene)}, which it requires` });
  }
  return out.sort((a, b) => (pos.get(a.scene.id)?.pos ?? 0) - (pos.get(b.scene.id)?.pos ?? 0));
}

/** The number of order warnings per chapter card, keyed `${act}:${chapter}`; a chapter with none is absent. @param {ReturnType<typeof orderWarnings>} warnings @returns {Map<string, number>} */
export function warningCounts(warnings) {
  const out = new Map();
  for (const w of warnings) for (const c of w.chapters) out.set(chapterKey(c), (out.get(chapterKey(c)) ?? 0) + 1);
  return out;
}

/** The order warnings that touch one chapter. @param {ReturnType<typeof orderWarnings>} warnings @param {any} chapter */
export const chapterWarnings = (warnings, chapter) => warnings.filter((w) => w.chapters.some((c) => chapterKey(c) === chapterKey(chapter)));

/**
 * What the scenes of a chapter require and enable. `requires`: { id, title, inBook, scene (the scene of this chapter), met } for every scene or beat that enables a scene here; `met` is true when that scene comes earlier
 * in the manuscript, false when later, null when it is not a manuscript scene (a beat). `enables`: { id, title, inBook, scene } for what the scenes of this chapter enable.
 * @param {any} chapter @param {any} model @param {ReturnType<typeof dependencyEdges>} edges
 */
export function chapterDependencies(chapter, model, edges) {
  const pos = scenePositions(model);
  const mine = new Set(chapter.scenes.map((s) => s.id));
  const requires = [];
  const enables = [];
  for (const e of edges) {
    if (mine.has(e.to)) {
      const other = pos.get(e.from);
      const own = pos.get(e.to);
      requires.push({ id: e.from, title: other ? nameOf(other.scene) : e.fromTitle || e.from, inBook: Boolean(other), scene: own?.scene, met: other && own ? other.pos < own.pos : null });
    }
    if (mine.has(e.from)) {
      const other = pos.get(e.to);
      enables.push({ id: e.to, title: other ? nameOf(other.scene) : e.toTitle || e.to, inBook: Boolean(other), scene: pos.get(e.from)?.scene });
    }
  }
  return { requires, enables };
}
