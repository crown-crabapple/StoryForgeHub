// What the AUTHOR changed in a book since a given time, read from the op journal (entries with no `actor`), and the text block the Story Engine reads from it.
// Plugin / AI writes carry an `actor` and are left out. Reads only; nothing is written.
import { openStore } from '@storyforge/store';
import { parseFrontMatter } from './fm.mjs';

const ID_KINDS = [['scene_', 'scene'], ['entry_', 'entry'], ['thread_', 'thread'], ['event_', 'event'], ['chap_', 'chapter'], ['book_', 'book'], ['sug_', 'suggestion']];
/** Folders whose files are items the engine cares about. */
const TRACKED = ['codex/', 'planning/', 'manuscript/', 'development/', 'suggestions/'];
const PATH_KINDS = [
  ['planning/threads/', 'thread'],
  ['planning/timeline/', 'event'],
  ['planning/canvases/', 'canvas'],
  ['planning/structures/', 'structure'],
  ['planning/arcs/', 'arc'],
  ['planning/clues/', 'clue'],
  ['planning/relationships/', 'relationship'],
  ['planning/synopses/', 'synopsis'],
  ['planning/scene-plans/', 'scene-plan'],
  ['planning/tasks/', 'task'],
  ['development/', 'workspace'],
  ['suggestions/', 'suggestion'],
  ['codex/', 'entry'],
];

/** @param {string} id @param {string} rel */
function kindOf(id, rel) {
  for (const [prefix, kind] of ID_KINDS) if (id.startsWith(prefix)) return kind;
  if (rel === 'planning/story.md') return 'story';
  for (const [prefix, kind] of PATH_KINDS) if (rel.startsWith(prefix)) return kind;
  if (rel.startsWith('manuscript/')) return /(^|\/)chapter\.md$/.test(rel) ? 'chapter' : /(^|\/)act\.md$/.test(rel) ? 'act' : 'scene';
  return 'file';
}

/** Local check for an `ai_made` key in the front matter (the format package's helper did not exist yet). @param {Buffer|null} bytes */
function hadAiMade(bytes) {
  if (!bytes) return false;
  const { fm } = parseFrontMatter(bytes.toString('utf8'));
  return Object.hasOwn(fm, 'ai_made') && fm.ai_made !== null && fm.ai_made !== undefined && fm.ai_made !== false;
}

/** @param {unknown} v @returns {number} ms, NaN when unusable */
function ms(v) {
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'number') return v;
  return typeof v === 'string' ? Date.parse(v) : NaN;
}

const stripArchive = (rel) => (rel.startsWith('archive/') ? rel.slice('archive/'.length) : rel);
const tracked = (rel) => typeof rel === 'string' && TRACKED.some((p) => stripArchive(rel).startsWith(p));
const slugOf = (rel) => (rel.split('/').pop() ?? rel).replace(/\.[^.]*$/, '');

/**
 * What the author changed since a time, oldest first.
 * @param {{ root?: string, store?: any, since: string|number|Date, until?: string|number|Date, external?: { path: string, at: string|number|Date }[] }} args
 *   `external`: files the watcher saw change outside the app (the caller supplies them); each becomes an `edited` line.
 * @returns {Promise<{ at: string, kind: string, id: string, title: string, path: string, what: 'created'|'edited'|'archived'|'restored'|'took over'|'accepted'|'declined'|'undone' }[]>}
 */
export async function changesSince({ root, store, since, until, external = [] }) {
  const st = store ?? (await openStore(root, { recover: false }));
  const from = ms(since);
  const to = until === undefined ? Infinity : ms(until);
  const inRange = (at) => {
    const t = ms(at);
    return Number.isFinite(t) && (Number.isNaN(from) || t > from) && t <= to;
  };
  const all = (await st.journal()).filter((e) => e.state === 'done' && typeof e.at === 'string');
  all.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.opId < b.opId ? -1 : a.opId > b.opId ? 1 : 0));
  const byOp = new Map(all.map((e) => [e.opId, e]));

  /** the item's id, kind and title, from the file as it is now */
  async function describe(rel) {
    const bytes = (await st.read(rel))?.bytes ?? null;
    const fm = bytes ? parseFrontMatter(bytes.toString('utf8')).fm : {};
    const fmId = typeof fm.id === 'string' ? fm.id : '';
    const t = [fm.title, fm.name].find((x) => typeof x === 'string' && x.trim());
    return { id: fmId || stripArchive(rel), kind: kindOf(fmId, stripArchive(rel)), title: t ? t.trim() : slugOf(rel) };
  }

  /** @type {Map<string, any>} one line per item; a later plain edit folds into the item's earlier line */
  const lines = new Map();
  const push = (line) => {
    const key = `${line.kind}\u0000${line.id}`;
    const prev = lines.get(key);
    let what = line.what;
    if (what === 'edited' && prev && (prev.what === 'created' || prev.what === 'edited' || prev.what === 'took over')) what = prev.what;
    if (what === 'took over' && prev && prev.what === 'created') what = 'created';
    lines.delete(key); // re-insert so the map follows time
    lines.set(key, { ...line, what, at: prev && ms(prev.at) > ms(line.at) ? prev.at : line.at });
  };

  for (const e of all) {
    if (e.actor || !inRange(e.at)) continue;
    const files = (Array.isArray(e.files) ? e.files : []).filter((f) => tracked(f?.rel));
    if (e.op === 'decideSuggestion') {
      const d = e.args?.decision;
      const rel = typeof e.args?.path === 'string' ? e.args.path : null;
      if (rel && (d === 'accept' || d === 'decline')) {
        const info = await describe(rel);
        push({ at: e.at, kind: 'suggestion', id: typeof e.args?.suggestionId === 'string' ? e.args.suggestionId : info.id, title: info.title, path: rel, what: d === 'accept' ? 'accepted' : 'declined' });
      }
      continue;
    }
    const removed = new Set(files.filter((f) => f.after_sha256 === null).map((f) => f.rel));
    const undoesPlugin = e.op === 'restoreOp' && Boolean(byOp.get(e.args?.opId)?.actor);
    for (const f of files) {
      const rel = f.rel;
      let what;
      if (undoesPlugin) what = 'undone';
      else if (f.after_sha256 === null) {
        if (files.some((g) => g.before_sha256 === null && (g.rel === `archive/${rel}` || `archive/${g.rel}` === rel))) continue; // the other half of a move
        what = 'archived';
      } else if (f.before_sha256 === null) {
        if (rel.startsWith('archive/') && removed.has(rel.slice('archive/'.length))) what = 'archived';
        else if (removed.has(`archive/${rel}`)) what = 'restored';
        else if (/^create/i.test(e.op)) what = 'created';
        else if (/^(restore|unarchive)/i.test(e.op)) what = 'restored';
        else if (/^archive/i.test(e.op) && rel.startsWith('archive/')) what = 'archived';
        else what = 'created';
      } else {
        const old = await st.readTrash(e.opId, rel);
        what = hadAiMade(old) ? 'took over' : 'edited';
      }
      const info = await describe(rel);
      push({ at: e.at, kind: info.kind, id: info.id, title: info.title, path: rel, what });
    }
  }

  for (const x of external ?? []) {
    if (!x || typeof x.path !== 'string' || !inRange(x.at)) continue;
    const rel = x.path.split('\\').join('/');
    const info = await describe(rel);
    push({ at: new Date(ms(x.at)).toISOString(), kind: info.kind, id: info.id, title: info.title, path: rel, what: 'edited' });
  }

  return [...lines.values()].sort((a, b) => ms(a.at) - ms(b.at));
}

/**
 * The block the engine reads at the start of a run; '' when nothing changed.
 * @param {{ kind: string, id: string, title: string, what: string }[]} changes @param {{ max?: number }} [opts]
 */
export function formatDigest(changes, { max = 60 } = {}) {
  if (!Array.isArray(changes) || changes.length === 0) return '';
  const q = (s) => String(s ?? '').replace(/["\r\n]+/g, ' ').trim();
  const out = [`Author changes since the last run (${changes.length}):`];
  for (const c of changes.slice(0, max)) out.push(`- ${c.what} ${c.kind} ${c.id} "${q(c.title)}"`);
  if (changes.length > max) out.push(`- and ${changes.length - max} more; call codex_get_changes for the full list`);
  return out.join('\n');
}
