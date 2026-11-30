// The Studio view's projections (Develop mode's landing page). Pure: nothing is read or sent here. Everything is made from the notes list (GET /notes), the canvases
// list (GET /canvases) and the ledger (GET /ledger) the app already has.
import { isIdea, isParked, isPromoted, otherTags } from '../notes/ideas-model.js';

const enc = encodeURIComponent;
const text = (v) => (typeof v === 'string' ? v : '');
const newest = (a, b) => text(b.updated_at).localeCompare(text(a.updated_at)) || text(a.title).localeCompare(text(b.title));

/** /books/:id/studio with the optional ?idea= (a note id), ?decision= (a decision slug) and ?tag= (the thread the inbox is filtered to). @param {string} bookId @param {{ idea?: string | null, decision?: string | null, tag?: string | null }} [q] */
export function studioHref(bookId, { idea = null, decision = null, tag = null } = {}) {
  const qs = [['idea', idea], ['decision', decision], ['tag', tag]].filter(([, v]) => v).map(([k, v]) => `${k}=${enc(v)}`).join('&');
  return `/books/${enc(bookId)}/studio${qs ? `?${qs}` : ''}`;
}

/** @param {string} [search] the query string @returns {{ idea: string | null, decision: string | null, tag: string | null }} */
export function parseStudioSearch(search = '') {
  const p = new URLSearchParams(search);
  const get = (k) => {
    const v = p.get(k);
    return v && v.trim() !== '' ? v : null;
  };
  return { idea: get('idea'), decision: get('decision'), tag: get('tag') };
}

/** The open ideas of the inbox (neither parked nor promoted), newest first. @param {any[]} notes the notes list */
export const openIdeas = (notes) => notes.filter((n) => isIdea(n) && !isParked(n) && !isPromoted(n)).sort(newest);

/** The idea the URL selects, among all the live ideas (so a parked idea stays selected while its state changes), or null. @param {any[]} notes @param {string | null} id */
export const selectedIdea = (notes, id) => (id ? (notes.filter(isIdea).find((n) => n.id === id) ?? null) : null);

/** The note the Notebook card reads: the most recently updated live note that is not an idea (those are in the inbox) and not a source. Null when there is none. @param {any[]} notes */
export const latestNote = (notes) => notes.filter((n) => n && !n.archived && n.kind !== 'source' && !isIdea(n)).sort(newest)[0] ?? null;

/** The research notes for the Research card: live research notes that are not ideas, newest first, at most `limit`. @param {any[]} notes @param {number} [limit] */
export const researchNotes = (notes, limit = 6) => notes.filter((n) => n && n.kind === 'research' && !n.archived && !isIdea(n)).sort(newest).slice(0, limit);

/**
 * The tints of the sticky notes: a small fixed set, each a status token mixed into the surface so the text on it keeps 4.5:1 (test/develop-studio.test.mjs checks it).
 * `background` is the CSS value; `token` and `percent` are what it is made of.
 */
export const TINTS = Object.freeze(
  [
    { key: 'accent', token: '--accent', percent: 16 },
    { key: 'info', token: '--info', percent: 16 },
    { key: 'ok', token: '--ok', percent: 16 },
    { key: 'warning', token: '--warning', percent: 16 },
  ].map((t) => Object.freeze({ ...t, background: `color-mix(in srgb, var(${t.token}) ${t.percent}%, var(--surface))` })),
);

/** The tint of an idea: from its id, so a card keeps its colour when the list changes. @param {string} id */
export function tintFor(id) {
  let h = 0;
  for (const ch of String(id ?? '')) h = (h * 31 + ch.codePointAt(0)) >>> 0;
  return TINTS[h % TINTS.length];
}

/** The canvases of the list as rows: title, card count (null when the file cannot be read), slug. Archived ones are not in `canvases`. @param {{ canvases?: any[] } | null | undefined} list */
export const canvasRows = (list) =>
  (Array.isArray(list?.canvases) ? list.canvases : []).filter((c) => c && typeof c.slug === 'string').map((c) => ({ slug: c.slug, title: text(c.title) || c.slug, nodes: c.problem || typeof c.nodes !== 'number' ? null : c.nodes }));

// ---- Decisions -------------------------------------------------------------------------------------------------------------------------------------------------

/** The decision the URL selects, or null. @param {any[]} decisions @param {string | null} slug */
export const selectedDecision = (decisions, slug) => (slug ? ((decisions ?? []).find((d) => d.slug === slug) ?? null) : null);

/** The decisions list in the card's order: open first, then decided, each keeping the server's order. @param {any[] | null | undefined} decisions */
export const orderedDecisions = (decisions) => {
  const list = Array.isArray(decisions) ? decisions : [];
  return [...list.filter((d) => d.status !== 'decided'), ...list.filter((d) => d.status === 'decided')];
};

/** The alternative a decision chose, or null. @param {any} d */
export const chosenAlternative = (d) => (d?.chosen ? ((d.alternatives ?? []).find((a) => a.key === d.chosen) ?? null) : null);

/** The decisions that link this idea (by note id). @param {any[]} decisions @param {string} ideaId */
export const decisionsForIdea = (decisions, ideaId) => (decisions ?? []).filter((d) => (d.links ?? []).includes(ideaId));

/** The edit that chooses an alternative: it is the chosen one and the decision is decided. Null when nothing would change. @param {any} d @param {string} key */
export const chooseEdit = (d, key) => (d.chosen === key && d.status === 'decided' ? null : { chosen: key, status: 'decided' });

/** The edit that reopens a decision. Null when it is already open. @param {any} d */
export const reopenEdit = (d) => (d.status === 'open' ? null : { status: 'open' });

const altOut = (a) => ({ key: a.key, text: a.text, ...(a.note ? { note: a.note } : {}) });

/** The alternatives with one added (no key: the server gives it one). Null when the text is empty. @param {any[]} list @param {string} text @param {string} [note] */
export function addAlternative(list, text, note = '') {
  const t = text.trim();
  if (t === '') return null;
  const n = note.trim();
  return [...list.map(altOut), { text: t, ...(n ? { note: n } : {}) }];
}

/** The alternatives with one changed. Null when nothing changed or the text would be empty. @param {any[]} list @param {string} key @param {{ text: string, note?: string }} v */
export function editAlternative(list, key, v) {
  const t = v.text.trim();
  const n = (v.note ?? '').trim();
  const cur = list.find((a) => a.key === key);
  if (!cur || t === '' || (cur.text === t && (cur.note ?? '') === n)) return null;
  return list.map((a) => (a.key === key ? { key, text: t, ...(n ? { note: n } : {}) } : altOut(a)));
}

/** The alternatives without one (the server reopens the decision when that was the chosen one). @param {any[]} list @param {string} key */
export const removeAlternative = (list, key) => list.filter((a) => a.key !== key).map(altOut);

/** The implications with one added (null when empty or already there). @param {string[]} list @param {string} value */
export function addImplication(list, value) {
  const v = value.trim();
  return v === '' || list.includes(v) ? null : [...list, v];
}

/** @param {string[]} list @param {number} index */
export const removeImplication = (list, index) => list.filter((_, i) => i !== index);

/** The links with one added or removed; null when nothing changes. @param {string[]} list @param {string} ref @param {boolean} present */
export function withLink(list, ref, present) {
  const has = list.includes(ref);
  if (present === has) return null;
  return present ? [...list, ref] : list.filter((l) => l !== ref);
}

/** What a link can point at: the live Codex entries and the live ideas. @param {any[]} entries @param {any[]} ideas @returns {{ id: string, label: string, kind: 'entry' | 'idea' }[]} */
export function linkOptions(entries, ideas) {
  return [
    ...(entries ?? []).filter((e) => e && !e.archived && e.id).map((e) => ({ id: e.id, label: e.name ?? e.slug ?? e.id, kind: /** @type {const} */ ('entry') })),
    ...(ideas ?? []).filter((n) => n && n.id).map((n) => ({ id: n.id, label: n.title ?? n.id, kind: /** @type {const} */ ('idea') })),
  ];
}

/** The text for a link: the option's label, else the reference itself. @param {ReturnType<typeof linkOptions>} options @param {string} ref */
export const linkLabel = (options, ref) => options.find((o) => o.id === ref)?.label ?? ref;

const dBase = (bookId) => `/api/books/${enc(bookId)}/decisions`;

/** The request that makes a decision. @param {string} bookId @param {{ title: string, question?: string, links?: string[] }} v */
export function newDecisionRequest(bookId, v) {
  const q = (v.question ?? '').trim();
  return { url: dBase(bookId), body: { title: v.title.trim(), ...(q ? { question: q } : {}), ...(v.links?.length ? { links: v.links } : {}) } };
}

/** The request that changes a decision: only the changed fields, with the hash it was read at. @param {string} bookId @param {{ slug: string, sha256?: string | null }} d @param {Record<string, unknown>} patch */
export const decisionRequest = (bookId, d, patch) => ({ url: `${dBase(bookId)}/${enc(d.slug)}`, body: { ...patch, ...(d.sha256 ? { base_sha256: d.sha256 } : {}) } });

/** @param {string} bookId @param {{ slug: string, sha256?: string | null }} d */
export const decisionArchiveRequest = (bookId, d) => ({ url: `${dBase(bookId)}/${enc(d.slug)}/archive`, body: d.sha256 ? { base_sha256: d.sha256 } : {} });

/** The title a decision made from an idea starts with. @param {{ title?: string }} idea */
export const decisionTitleFromIdea = (idea) => `Decide: ${String(idea?.title ?? '').trim() || 'this idea'}`;

/** One sentence for a refused decision write. @param {number} status @param {any} json */
export function explainDecisionFailure(status, json) {
  if (status === 0) return 'The server could not be reached. Nothing was changed.';
  if (status === 403) return 'The server refused the change.';
  if (status === 404) return 'That decision is not there any more. The list was reloaded.';
  if (status === 409) return 'This decision was changed somewhere else, so it was reloaded. Make your change again.';
  return typeof json?.message === 'string' ? json.message : `The decision was not saved (${json?.code ?? status}).`;
}

// ---- Tags and development threads ------------------------------------------------------------------------------------------------------------------------------

/** A comma-separated field as a list of tags: trimmed, no empties, no repeats. @param {string} text */
export const parseTags = (text) => [...new Set(String(text ?? '').split(',').map((t) => t.trim()).filter(Boolean))];

/** One tile per tag that two or more ideas use (the idea state tags do not count): `{ tag, ideas, questions }`, most ideas first, then by name. @param {any[]} notes the notes list @param {any[]} [questions] ledger questions (those with `tags` count) */
export function tagThreads(notes, questions = []) {
  const ideas = new Map();
  for (const n of notes.filter(isIdea)) for (const t of otherTags(n)) ideas.set(t, (ideas.get(t) ?? 0) + 1);
  const qs = new Map();
  for (const q of questions) for (const t of Array.isArray(q?.tags) ? q.tags : []) qs.set(t, (qs.get(t) ?? 0) + 1);
  return [...ideas]
    .filter(([, count]) => count >= 2)
    .map(([tag, count]) => ({ tag, ideas: count, questions: qs.get(tag) ?? 0 }))
    .sort((a, b) => b.ideas - a.ideas || a.tag.localeCompare(b.tag));
}

/** The ideas that carry a tag (all of them when there is none). @param {any[]} ideas @param {string | null} tag */
export const ideasWithTag = (ideas, tag) => (tag ? ideas.filter((n) => (n.tags ?? []).includes(tag)) : ideas);

/** "3 ideas · 1 question". @param {{ ideas: number, questions: number }} t */
export const threadLabel = (t) => `${t.ideas} ${t.ideas === 1 ? 'idea' : 'ideas'} · ${t.questions} ${t.questions === 1 ? 'question' : 'questions'}`;

// ---- Inspiration board -----------------------------------------------------------------------------------------------------------------------------------------

/** The tags in use on the board, sorted. @param {any[]} images */
export const boardTags = (images) => [...new Set((images ?? []).flatMap((i) => (Array.isArray(i.tags) ? i.tags : [])))].sort((a, b) => a.localeCompare(b));

/** The images that carry a tag (all when none). @param {any[]} images @param {string | null} tag */
export const filterBoard = (images, tag) => (tag ? (images ?? []).filter((i) => (i.tags ?? []).includes(tag)) : (images ?? []));

/** The whole note of an image. @param {string} bookId @param {{ asset: string, caption?: string, tags?: string[], links?: string[] }} v */
export const inspirationNoteRequest = (bookId, v) => ({ url: `/api/books/${enc(bookId)}/inspiration/note`, body: { asset: v.asset, caption: (v.caption ?? '').trim(), tags: v.tags ?? [], links: v.links ?? [] } });

/** @param {string} bookId @param {string} asset */
export const inspirationArchiveRequest = (bookId, asset) => ({ url: `/api/books/${enc(bookId)}/inspiration/archive`, body: { asset } });

/** One sentence for a refused inspiration write. @param {number} status @param {any} json */
export function explainInspirationFailure(status, json) {
  if (status === 0) return 'The server could not be reached. Nothing was changed.';
  if (status === 403) return 'The server refused the change.';
  return typeof json?.message === 'string' ? json.message : `The image note was not saved (${json?.code ?? status}).`;
}
