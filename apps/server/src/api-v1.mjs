// API v1 (contract M08-J02 section 3): the versioned read and proposal API a plugin reaches with `Authorization: Bearer <token>`. Nothing here runs plugin code
// and plugins write nothing EXCEPT canvases (planning/canvases/*.canvas), and only with the `canvas` permission, through the repository's canvas methods (same sha
// check as the app, never a dry run): a proposal becomes a suggestion (source: plugin) that changes nothing until the author accepts a hunk in the normal
// review. Reads are projections with stable field names (within API major 1 fields are only added). Who may call what is decided by plugin-policy.mjs first.
import { checkWebhookUrl } from '@storyforge/integrations';
import { aiLevelReaches, loadPlugins, parseText } from '@storyforge/format';
import { changesSince, countWords } from '@storyforge/core';
import { openStore, runAsActor, runAsActorTracked } from '@storyforge/store';
import pkg from '../package.json' with { type: 'json' };
import { handleExportCheck } from './export-check.mjs';
import { decidePlugin } from './plugin-policy.mjs';
import { aiAutoAcceptOf, aiLevelOf, aiLevelRefused, moduleOff, moduleOn } from './preferences.mjs';
import { continuityOptions, handleWrite, matchWriteRoute, parseContextQuery } from './router.mjs';

export const API_MAJOR = 1;
const NOT_FOUND = { status: 404, body: { error: 'not_found' } };
const badRequest = (/** @type {string} */ message, code = 'BAD_ARGS') => ({ status: 400, body: { error: 'bad_request', code, message } });
const isObject = (/** @type {unknown} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const MAX_HUNKS = 200;
/** M12 W3: the app write routes a workspace write of a plugin may reach (see memberWrite): threads, the chapter cast, ledgers (knowledge, state events), tasks and the AI writing log. Never scene-body or scene-fields. */
const WORKSPACE_ROUTES = ['thread-', 'scene-cast', 'ledger-', 'task-', 'activity-ai-log'];
/** M12 W4: the only app write routes the continuity dismiss and restore calls reach: the exception create and archive routes (never the author's continuity settings). */
const CONTINUITY_ROUTES = ['continuity-exception-'];
/** The two narrow codex repoints (POST /timeline/events/:e and POST /codex/entries/:e/first-appearance): exactly these app routes and no other event or entry edit. */
const EVENT_SCENES_ROUTES = ['event-fields'];
const FIRST_APPEARANCE_ROUTES = ['entry-fields'];
const MAX_TEXT = 4 * 1024 * 1024;
/** Only the named keys of a request body, when present. @param {Record<string, unknown>} b @param {string[]} keys */
const pick = (b, keys) => Object.fromEntries(keys.filter((k) => b[k] !== undefined).map((k) => [k, b[k]]));

/** A scene slug from a title: lowercase letters and digits joined by single hyphens, at most 60 characters (the rule of the app's own slugs). @param {string} title */
const slugFromTitle = (title) => title.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/g, '');

/** @param {string} s @returns {string | null} */
function decode(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

/** The route's name, for the audit log (`plugin.<route>`). @param {string} method @param {string} pathname */
export function v1RouteOf(method, pathname) {
  const parts = pathname.split('/').filter(Boolean);
  if (parts[0] !== 'api' || parts[1] !== 'v1') return 'other';
  const [, , a, , c, d] = parts;
  if (a === undefined) return 'root';
  if (a === 'webhooks') return method === 'GET' ? 'webhooks' : method === 'POST' ? 'webhook-create' : method === 'DELETE' ? 'webhook-revoke' : 'other';
  if (a !== 'books') return 'other';
  if (parts.length === 3) return 'books';
  if (c === undefined) return 'book';
  if (c === 'scenes' && d !== undefined) return parts[6] === 'cast' ? 'scene-cast' : parts[6] === 'draft' ? 'scene-draft' : 'scene';
  if (c === 'scenes') return 'scene-create';
  if (c === 'chapters') return 'chapter-create';
  if (c === 'context') return 'context';
  if (c === 'export-check') return 'export-check';
  if (c === 'entries') return d === undefined ? (method === 'POST' ? 'entry-create' : 'entries') : 'entry';
  if (c === 'ledger') return method === 'GET' ? 'ledger' : d === 'threads' && parts[6] === undefined ? 'ledger-thread-create' : 'ledger-thread-update';
  if (c === 'cast' || c === 'knowledge' || c === 'state-events') return method === 'GET' ? c : c === 'knowledge' ? 'knowledge-record' : 'state-record';
  if (c === 'tasks') return method === 'GET' ? (d === undefined ? 'tasks' : 'task') : d === undefined ? 'task-create' : 'task-status';
  if (c === 'activity') return 'activity-ai-log';
  if (c === 'timeline' && method === 'POST') return parts[6] === undefined ? 'event-create' : 'event-scenes';
  if (c === 'changes') return 'changes';
  if (c === 'codex' && method === 'POST') return 'entry-first-appearance';
  if (c === 'continuity') return method === 'GET' ? 'continuity' : parts[7] === 'archive' ? 'continuity-restore' : 'continuity-dismiss';
  if (['threads', 'events', 'search', 'graph', 'diagnostics'].includes(c)) return c;
  if (c === 'proposals') return d === 'changes' ? 'proposal-change' : 'proposals';
  if (c === 'plan') return d === undefined ? 'plan' : method === 'POST' ? `plan-${d}-write` : `plan-${d}`;
  if (c === 'canvases') {
    if (d === undefined) return method === 'GET' ? 'canvases' : method === 'POST' ? 'canvas-create' : 'other';
    if (parts[6] === undefined) return method === 'GET' ? 'canvas' : method === 'PUT' ? 'canvas-save' : 'other';
    if (method === 'POST' && parts[6] === 'archive') return 'canvas-archive';
    if (method === 'POST' && parts[6] === 'restore') return 'canvas-restore';
  }
  if (c === 'workspace') {
    if (d === 'setup') return method === 'POST' ? 'workspace-setup' : 'other';
    if (d === 'docs') {
      if (parts[6] === undefined) return method === 'GET' ? 'workspace-docs' : method === 'POST' ? 'workspace-doc-save' : 'other';
      if (method === 'POST' && ['append', 'lock', 'archive', 'restore'].includes(parts[6])) return `workspace-doc-${parts[6]}`;
    }
  }
  return 'other';
}

/** ADR 0017: the web route that shows an item, for the `made` run events. @param {string} bookId @param {string} kind @param {string} id @param {string} slug */
export function hrefOf(bookId, kind, id, slug) {
  const b = `/books/${encodeURIComponent(bookId)}`;
  const e = encodeURIComponent;
  switch (kind) {
    case 'scene': return `${b}?scene=${e(id)}`;
    case 'entry': return `${b}/codex?entry=${e(slug || id)}`;
    case 'thread': return `${b}?view=threads&thread=${e(id)}`;
    case 'event': return `${b}/timeline?event=${e(id)}`;
    case 'canvas': return `${b}/plan?canvas=${e(slug)}`;
    case 'structure': return `${b}/plan?view=structure&structure=${e(slug)}`;
    case 'arc': return `${b}/plan?view=arcs&arc=${e(slug)}`;
    case 'relationship': return `${b}/plan?view=arcs&relationship=${e(slug)}`;
    case 'clue': return `${b}/plan?view=clues&clue=${e(slug)}`;
    case 'synopsis': return `${b}/plan?view=synopsis&synopsis=${e(slug)}`;
    default: return `${b}/plan`;
  }
}

/** The Review queue of a book: where a proposed or refused write is looked at. @param {string} bookId */
const reviewHref = (bookId) => `/books/${encodeURIComponent(bookId)}/queue`;

const ITEM_KINDS = [['planning/threads/', 'thread'], ['planning/timeline/', 'event'], ['planning/structures/', 'structure'], ['planning/arcs/', 'arc'], ['planning/clues/', 'clue'], ['planning/relationships/', 'relationship'], ['planning/synopses/', 'synopsis'], ['planning/scene-plans/', 'scene-plan']];

/** The kind, id, title and slug of an item file from its path and text (front matter, or the canvas's own title). @param {string} rel @param {string} text */
function itemInfo(rel, text) {
  const base = (rel.split('/').pop() ?? rel).replace(/\.[^.]*$/, '');
  if (rel.endsWith('.canvas')) {
    let title = base;
    try {
      const t = JSON.parse(text.replace(/^\uFEFF/, ''))?.storyforge?.title;
      if (typeof t === 'string' && t.trim() !== '') title = t;
    } catch {
      // a canvas that does not parse still has a slug
    }
    return { kind: 'canvas', id: base, slug: base, title };
  }
  const parsed = parseText(text);
  const fm = parsed.status === 'ok' && parsed.fm ? parsed.fm : {};
  const id = typeof fm.id === 'string' ? fm.id : base;
  const named = [fm.title, fm.name].find((x) => typeof x === 'string' && x.trim() !== '');
  const slug = typeof fm.slug === 'string' ? fm.slug : base;
  let kind = id.startsWith('scene_') ? 'scene' : id.startsWith('entry_') ? 'entry' : id.startsWith('thread_') ? 'thread' : id.startsWith('event_') ? 'event' : '';
  if (kind === '') kind = rel === 'planning/story.md' ? 'story' : rel.startsWith('codex/') ? 'entry' : ITEM_KINDS.find(([p]) => rel.startsWith(p))?.[1] ?? 'item';
  return { kind, id, slug, title: named ? named.trim() : slug };
}

/** What the author's item looks like to an agent that was refused it: `kind id` for a message. @param {{ kind: string, id: string }} i */
const AUTHOR_OWNED_TEXT = (i) => `${i.kind} ${i.id} belongs to the author (they edited it). Do not retry the write. Propose it instead with codex_propose_edit (scene, entry, thread, event) or codex_propose_change (anything else).`;

/** A proposal's body as the Review task's notes: who proposed, the target, the fields as YAML (JSON flow values are YAML) and the reason. @param {{ kind: string, id: string, title: string }} t @param {Record<string, unknown>} fields @param {string} reason */
function proposalNotes(t, fields, reason) {
  const yaml = Object.entries(fields).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join('\n');
  return `Proposed by the Story Engine. Nothing has been changed.\n\nTarget: ${t.kind} "${t.title}" (${t.id})\n\nProposed fields:\n\n\`\`\`yaml\n${yaml}\n\`\`\`\n\nReason: ${reason}\n`;
}

/** @param {string} id @returns {string} the kind an item id names by its prefix */
const kindOfId = (id) => (id.startsWith('scene_') ? 'scene' : id.startsWith('entry_') ? 'entry' : id.startsWith('thread_') ? 'thread' : id.startsWith('event_') ? 'event' : 'item');

/** @param {any} b a book summary */
const bookOut = (b) => ({ id: b.id, slug: b.slug, title: b.title, status: b.status, series: b.series ?? null, series_number: b.series_number ?? null, language: b.language ?? null, scenes: b.scene_count ?? 0, words: b.word_count ?? 0 });
/** @param {any} s a scene summary */
const sceneRow = (s) => ({ id: s.id, title: s.title, order: s.position, act: s.act, chapter: s.chapter, sequence: s.sequence, status: s.status, pov: s.pov ?? null, words: s.word_count ?? 0, path: s.path });
const lf = (/** @type {string} */ s) => s.replace(/\r\n/g, '\n');
/** Story Planner M8: a planner read as plugins see it: the same data without file paths or other file internals. M11: sha256 is kept, as base_sha256 for a 'plan' write. @param {unknown} v @returns {unknown} */
function planOut(v) {
  if (Array.isArray(v)) return v.map(planOut);
  if (v === null || typeof v !== 'object') return typeof v === 'string' ? lf(v) : v;
  /** @type {Record<string, unknown>} */
  const o = {};
  for (const [k, x] of Object.entries(v)) if (!['path', 'base_sha256', 'file', 'rel'].includes(k)) o[k] = planOut(x);
  return o;
}
/** M11: the v1 plan collection name -> the app's planner route segment (POST /api/v1/books/:b/plan/<name>/... runs the app's own POST /api/books/:b/<segment>/...). */
const PLAN_WRITE_SEGMENT = { story: 'story-plan', 'scene-plans': 'scene-plans', links: 'links', arcs: 'arcs', structures: 'structures', relationships: 'relationships', clues: 'clues', synopses: 'synopses' };
/** The repository read behind each GET /api/v1/books/:b/plan/<what>. */
const PLAN_READS = { links: 'listLinks', arcs: 'listArcs', structures: 'listStructures', relationships: 'listRelationships', synopses: 'listSynopses', clues: 'listClues' };

/**
 * Handle one plugin request.
 * @param {{ method: string, pathname: string, params: URLSearchParams, bearer: string, repository: any, state: any, service: ReturnType<typeof import('./plugin-service.mjs').createPluginService>,
 *   readJson: () => Promise<{ ok: true, value: unknown } | { ok: false, status: number, body: unknown }> }} p
 * @returns {Promise<{ status: number, body: unknown, event: { actor: string, event: string, target?: string }, grant: any, book: any, by?: { name: string } }>}
 *   `event` is what the audit log records (shared mode); `book`, `by` and `proposal` are what the webhook layer needs.
 */
export async function handlePluginRequest({ method, pathname, params, bearer, repository, state, service, readJson }) {
  const route = v1RouteOf(method, pathname);
  /** @param {number} status @param {unknown} body @param {any} [grant] @param {string} [target] @param {Record<string, unknown>} [more] */
  const out = (status, body, grant = null, target = undefined, more = {}) => ({ status, body, grant, book: null, event: { actor: grant ? grant.id : 'plugin:unknown', event: `plugin.${route}`, ...(target ? { target } : {}) }, ...more });

  // a plugin token, or (only for the in-process calls of POST /mcp: server.mjs refuses them on /api/v1) an OAuth access token naming its AI connection
  let grant;
  try {
    grant = await service.resolveBearer(bearer);
  } catch {
    return out(503, { error: 'unavailable', code: 'PLUGINS_UNAVAILABLE', message: 'the plugin tokens cannot be read on this server' });
  }
  const books = /** @type {any[]} */ (grant ? await repository.listBooks() : []); // an unknown or revoked token is refused before anything is read
  const slugOf = (/** @type {string} */ x) => books.find((b) => b.slug === x || b.id === x)?.slug ?? null;
  // M12 AI Activity: every write made through this token records who made it (its grant) in the op journal; reads record nothing
  // ADR 0017: a grant the in-app agent holds carries its run id (`aiMadeRun`); its writes get the ai_made mark, may not change what the author owns, and show up as `made` events of that run
  const asActor = async (/** @type {() => Promise<any>} */ fn) => {
    const actor = { kind: 'plugin', id: grant.id, name: grant.plugin, ...(grant.aiMadeRun ? { aiMadeRun: grant.aiMadeRun } : {}) };
    if (method === 'GET') return fn();
    if (!grant.aiMadeRun) return runAsActor(actor, fn);
    const { value, refused, written } = await runAsActorTracked(actor, fn);
    return engineWrote(value, refused, written);
  };
  const d = decidePlugin(grant, method, pathname, slugOf);
  if (!d.ok) return out(d.status, d.body, grant);
  const book = d.book ? books.find((b) => b.slug === d.book) : null;
  const target = book ? book.slug : undefined;
  if (!(await moduleOn(repository, state, 'integrations', book ? { bookId: book.id } : {}))) {
    const off = moduleOff('integrations');
    return out(off.status, off.body, grant, target);
  }
  // M12: the book's AI level caps what any token may do in it, whatever the token was granted
  if (book && d.level !== 'off') {
    const level = await aiLevelOf(repository, state, { bookId: book.id });
    if (!aiLevelReaches(level, d.level)) {
      const refused = aiLevelRefused(level, d.level);
      return out(refused.status, refused.body, grant, target);
    }
  }
  const parts = pathname.split('/').filter(Boolean).map(decode);
  if (parts.some((x) => x === null)) return out(404, NOT_FOUND.body, grant, target);
  const [, , a, , c, d2] = /** @type {string[]} */ (parts);

  try {
    if (a === undefined) return out(200, { api: API_MAJOR, server: pkg.version }, grant);
    if (a === 'webhooks') return await webhooksRoute();
    if (c === undefined && !book) {
      // GET /books: the granted books whose integrations module is on
      const listed = [];
      for (const b of books) if ((grant.books === 'all' || grant.books.includes(b.slug)) && (await moduleOn(repository, state, 'integrations', { bookId: b.id }))) listed.push({ ...bookOut(b), ai_level: await aiLevelOf(repository, state, { bookId: b.id }) }); // M12: what an AI may do in this book
      return out(200, { books: listed }, grant);
    }
    const bk = /** @type {any} */ (book);
    const done = (/** @type {{ status: number, body: unknown }} */ r, /** @type {string | undefined} */ t = target, more = {}) => out(r.status, r.body, grant, t, { book: bk, ...more });
    if (c === undefined) {
      const full = await repository.getBook(bk.id);
      if (!full) return done(NOT_FOUND);
      return done({
        status: 200,
        body: {
          ...bookOut(full),
          acts: full.acts.map((/** @type {any} */ act) => ({
            act: act.act, label: act.label,
            chapters: act.chapters.map((/** @type {any} */ ch) => ({ chapter: ch.chapter, label: ch.label, title: ch.title, scenes: ch.scenes.map(sceneRow) })),
          })),
        },
      });
    }
    // M12 W6: the co-writer. A new chapter, a new scene (always marked AI and a draft), a replacement of the body of such a draft the author has not accepted, and the context pack.
    // No route here can change a scene the author wrote or accepted, and none deletes anything.
    if (c === 'context') {
      const q = parseContextQuery(params);
      if (q.error) return done(badRequest(q.error));
      const pack = await repository.getContext(bk.id, { chapter: q.chapter, budget: q.budget });
      return done(pack ? { status: 200, body: pack } : NOT_FOUND);
    }
    if (c === 'export-check') return done(await handleExportCheck(repository, bk, params));
    // an AI connection's chapter has no empty placeholder scene: it adds its own scenes (POST /scenes), so a placeholder would be left behind empty
    if (c === 'chapters') return done(await memberWrite(bk, 'POST', ['chapters'], ['chapter-create'], undefined, { shape: (b) => ({ ...b, scene: false }) }), `${target}/chapters`);
    if (c === 'scenes' && method === 'POST' && d2 === undefined) {
      return done(await memberWrite(bk, 'POST', ['scenes'], ['create'], undefined, { shape: (b) => aiSceneBody(bk, b), after: (r, b) => logAiWords(bk, r, b, 'created') }), `${target}/scenes`);
    }
    if (c === 'scenes' && method === 'PUT') {
      return done(await memberWrite(bk, 'PUT', ['scenes', /** @type {string} */ (d2), 'ai-draft'], ['scene-ai-draft'], undefined, { after: (r) => logAiWords(bk, r, {}, 'saved') }), `${target}/${d2}`);
    }
    // M12 W3: ledgers, chapter cast, knowledge, state events, tasks, the AI writing log. Writes map onto the app's own routes by name (see memberWrite); nothing here writes prose.
    if (c === 'scenes' && method === 'POST') return done(await memberWrite(bk, 'POST', ['scenes', /** @type {string} */ (d2), 'cast'], WORKSPACE_ROUTES), `${target}/${d2}`);
    if (c === 'ledger') {
      if (method === 'POST') return done(await memberWrite(bk, 'POST', d2 === 'threads' && parts[6] === undefined ? ['threads'] : ['threads', /** @type {string} */ (parts[6]), 'fields'], WORKSPACE_ROUTES), `${target}/ledger`);
      const ledger = await repository.getLedger(bk.id);
      return done(ledger ? { status: 200, body: planOut(ledger) } : NOT_FOUND);
    }
    // Repoint a timeline event's scenes (POST /timeline/events/:e) or a codex entry's first_appearance (POST /codex/entries/:e/first-appearance): only the named body keys reach the app's own
    // event-fields / entry-fields routes, so no other event or entry field can be edited this way (those stay proposal-only).
    if (c === 'timeline' && method === 'POST') {
      // ADR 0017: POST /timeline/events makes an event (the app's event-create); POST /timeline/events/:e changes one (event-fields: title, order, when, date, characters, locations, scenes)
      if (parts[6] === undefined) return done(await memberWrite(bk, 'POST', ['events'], ['event-create'], undefined, { shape: (b) => pick(b, ['title', 'slug', 'order', 'when', 'date', 'scenes', 'characters', 'locations']) }), `${target}/timeline`);
      return done(await memberWrite(bk, 'POST', ['events', /** @type {string} */ (parts[6]), 'fields'], EVENT_SCENES_ROUTES, undefined, { shape: (b) => pick(b, ['title', 'order', 'when', 'date', 'characters', 'locations', 'scenes', 'add', 'remove', 'two_sided', 'base_sha256']) }), `${target}/timeline`);
    }
    if (c === 'codex' && method === 'POST') {
      return done(await memberWrite(bk, 'POST', ['entries', /** @type {string} */ (parts[6]), 'fields'], FIRST_APPEARANCE_ROUTES, undefined, { shape: (b) => pick(b, ['first_appearance', 'base_sha256']) }), `${target}/codex`);
    }
    // A new Codex entry: the app's own entry-create route, a new file in this book only (never the series' shared codex). Status seed (default) or sketch: only the author makes an
    // entry canon. The type must be one the book already has (the `types` of GET /entries), so an AI cannot invent a new codex folder. Changing an entry afterwards stays proposal-only.
    if (c === 'entries' && method === 'POST' && d2 === undefined) {
      const types = (await repository.getCodexTypes(bk.id)) ?? [];
      return done(await memberWrite(bk, 'POST', ['entries'], ['entry-create'], (b) => entryGuard(b, types), { shape: (b) => ({ ...pick(b, ['type', 'name', 'slug', 'fields', 'body', 'dryRun']), status: b.status ?? 'seed' }) }), `${target}/codex`);
    }
    if (c === 'cast') {
      const chapter = params.get('chapter');
      if (chapter !== null && !/^[0-9]{1,6}$/.test(chapter)) return done(badRequest('chapter must be a chapter number'));
      const cast = await repository.getCast(bk.id, chapter !== null ? { chapter: Number(chapter) } : {});
      return done(cast ? { status: 200, body: { cast } } : NOT_FOUND);
    }
    if (c === 'knowledge') {
      if (method === 'POST') return done(await memberWrite(bk, 'POST', ['knowledge'], WORKSPACE_ROUTES));
      const character = params.get('character');
      const at = params.get('at');
      if (character === null || character === '') return done(badRequest('character is required (an entry id or slug)'));
      if (at !== null && !/^[0-9]{1,6}$/.test(at)) return done(badRequest('at must be a chapter number'));
      const r = await repository.knowledgeAt(bk.id, { character, ...(at !== null ? { at: Number(at) } : {}) });
      if (r.ok) return done({ status: 200, body: { character: r.character, at: r.at, facts: r.facts } });
      return done(r.code === 'NOT_FOUND' ? NOT_FOUND : badRequest(r.message ?? 'bad request'));
    }
    if (c === 'state-events') {
      if (method === 'POST') return done(await memberWrite(bk, 'POST', ['state-events'], WORKSPACE_ROUTES));
      const chapter = params.get('chapter');
      if (chapter !== null && chapter !== 'all' && !/^[0-9]{1,6}$/.test(chapter)) return done(badRequest('chapter must be a chapter number or all'));
      const events = await repository.getStateEvents(bk.id, chapter !== null && chapter !== 'all' ? { chapter: Number(chapter) } : {});
      return done(events ? { status: 200, body: { events } } : NOT_FOUND);
    }
    if (c === 'tasks') {
      if (method === 'POST') return done(await memberWrite(bk, 'POST', d2 === undefined ? ['tasks'] : ['tasks', d2, 'status'], WORKSPACE_ROUTES));
      if (d2 !== undefined) {
        // one task with its notes (the Markdown body of the task file) and where each target is now
        if (parts[6] !== undefined) return done(NOT_FOUND);
        const one = await repository.getTask(bk.id, d2);
        return done(one.ok ? { status: 200, body: planOut({ task: one.task, notes: one.notes, targets: one.targets }) } : NOT_FOUND);
      }
      const status = params.get('status');
      const forWho = params.get('for');
      if (status !== null && !['open', 'doing', 'done', 'dropped'].includes(status)) return done(badRequest('status must be open, doing, done or dropped'));
      if (forWho !== null && !['ai', 'author'].includes(forWho)) return done(badRequest('for must be ai or author'));
      const r = await repository.listTasks(bk.id, { ...(status !== null ? { status } : {}), ...(forWho !== null ? { for: forWho } : {}) });
      return done(r.ok ? { status: 200, body: planOut({ tasks: r.tasks, counts: r.counts }) } : NOT_FOUND);
    }
    if (c === 'activity') return done(await memberWrite(bk, 'POST', ['activity', 'ai-words'], WORKSPACE_ROUTES), `${target}/activity`);
    if (c === 'continuity') {
      // M12 W4: the continuity module must be on. GET: all findings (?chapter=N, &cast=<entry>:<role>,... for a planned chapter), the dismissed ones and the stale exceptions.
      // POST exceptions { fingerprint, reason }: dismiss one finding; POST exceptions/<slug>/archive: restore it. Both need 'workspace' at level planner (plugin-policy.mjs).
      if (!(await moduleOn(repository, state, 'continuity', { bookId: bk.id }))) return done(moduleOff('continuity'));
      if (method === 'POST') return done(await continuityWrite(bk, parts[6] ?? undefined), `${target}/continuity`);
      const q = continuityOptions(params);
      if (q.error) return done(badRequest(q.error));
      const all = await repository.getContinuity(bk.id, q.opts);
      return done(all ? { status: 200, body: { findings: all.findings, suppressed: all.suppressed, stale_exceptions: all.stale_exceptions, settings: all.settings } } : NOT_FOUND);
    }
    if (c === 'scenes') {
      const s = await repository.getScene(bk.id, d2);
      if (!s) return done(NOT_FOUND);
      return done({ status: 200, body: { ...sceneRow(s), sha256: s.sha256, front_matter: s.front_matter, body: lf(s.body ?? '') } }, `${target}/${d2}`);
    }
    if (c === 'entries' && d2 === undefined) {
      const list = await repository.listCodexEntries(bk.id);
      if (!list) return done(NOT_FOUND);
      const types = ((await repository.getCodexTypes(bk.id)) ?? []).map((/** @type {any} */ x) => ({ type: x.type, name: x.name, fields: x.fields ?? [] }));
      return done({ status: 200, body: { types, entries: list.entries.map((/** @type {any} */ e) => ({ id: e.id, slug: e.slug, type: e.type, name: e.name, status: e.status, role: e.role ?? null, aliases: e.aliases ?? [], archived: Boolean(e.archived), path: e.path })) } });
    }
    if (c === 'entries') {
      const e = await repository.getEntry(bk.id, d2);
      if (!e) return done(NOT_FOUND);
      return done({ status: 200, body: { id: e.id, slug: e.slug, type: e.type, name: e.name, status: e.status, path: e.path, sha256: e.sha256, fields: e.fields ?? {}, body: lf(e.body ?? '') } }, `${target}/${d2}`);
    }
    if (c === 'threads') {
      const t = await repository.listThreads(bk.id);
      if (!t) return done(NOT_FOUND);
      return done({ status: 200, body: { threads: t.threads.map((/** @type {any} */ x) => ({ id: x.id, slug: x.slug, title: x.title, kind: x.kind, status: x.status, setup: x.setup ?? [], develop: x.develop ?? [], payoff: x.payoff ?? [], characters: x.characters ?? [], path: x.path })) } });
    }
    if (c === 'events') {
      const t = await repository.getTimeline(bk.id);
      if (!t) return done(NOT_FOUND);
      return done({ status: 200, body: { events: t.events.map((/** @type {any} */ x) => ({ id: x.id, slug: x.slug, title: x.title, order: x.order, when: x.when ?? '', date: x.date ?? '', scenes: (x.scenes ?? []).map((/** @type {any} */ s) => s.id), characters: x.characters ?? [], locations: x.locations ?? [], path: x.path })) } });
    }
    if (c === 'search') {
      const q = params.get('q');
      if (q === null || q.trim() === '' || q.length > 200) return done(badRequest('q is required and must be 1 to 200 characters'));
      const limitParam = params.get('limit');
      if (limitParam !== null && (!/^[0-9]+$/.test(limitParam) || Number(limitParam) < 1 || Number(limitParam) > 100)) return done(badRequest('limit must be an integer from 1 to 100'));
      const hits = await repository.search(q, { bookId: bk.id, limit: limitParam === null ? 20 : Number(limitParam) });
      return done({ status: 200, body: { query: q, hits: hits.map((/** @type {any} */ h) => ({ id: h.id, kind: h.kind, title: h.title, path: h.path, snippet: h.snippet })) } });
    }
    if (c === 'graph') {
      const g = await repository.getGraph(bk.id, {});
      if (!g) return done(NOT_FOUND);
      return done({ status: 200, body: { nodes: g.nodes, edges: g.edges.map((/** @type {any} */ x) => ({ from: x.from, to: x.to, kind: x.kind, rel: x.rel })) } });
    }
    if (c === 'diagnostics') {
      const list = await repository.getDiagnostics(bk.id);
      return done({ status: 200, body: { diagnostics: list.map((/** @type {any} */ x) => ({ code: x.code, severity: x.severity, file: x.file, location: x.location, message: x.message })) } });
    }
    if (c === 'canvases') {
      if (!(await moduleOn(repository, state, 'board', { bookId: bk.id })) && !(await moduleOn(repository, state, 'planner', { bookId: bk.id }))) return done(moduleOff('board')); // M10: on with the board or the planner
      const r = await asActor(() => canvasRoute(bk, d2, parts[6] ?? undefined));
      return done(r.res, r.target ?? target);
    }
    if (c === 'workspace') {
      // M12 W2: workspace docs. Reads need 'read', writes 'workspace' at level planner (plugin-policy.mjs); the workspace module must be on for both.
      if (!(await moduleOn(repository, state, 'workspace', { bookId: bk.id }))) return done(moduleOff('workspace'));
      if (method === 'POST') return done(await workspaceWrite(bk, d2, parts[6] ?? undefined), `${target}/workspace/${[d2, parts[6]].filter(Boolean).join('/')}`);
      return done(await workspaceRead(bk), `${target}/workspace/docs`);
    }
    if (c === 'plan') {
      // Story Planner M8 (ADR 0003): read only; refused with the planner module off
      if (!(await moduleOn(repository, state, 'planner', { bookId: bk.id }))) return done(moduleOff('planner'));
      if (method === 'POST') return done(await planWrite(bk, /** @type {string[]} */ (parts).slice(5)), `${target}/plan/${parts.slice(5).join('/')}`);
      if (d2 === 'scene-plans' && parts[6] !== undefined) {
        const sp = await repository.getScenePlan(bk.id, parts[6]);
        return done(sp ? { status: 200, body: planOut(sp) } : NOT_FOUND, `${target}/plan/scene-plans`);
      }
      if (d2 === 'check') {
        // the plan check (continuity rules PL1-PL6): what the canvas plan-check rail shows
        const all = await repository.getContinuity(bk.id);
        if (!all) return done(NOT_FOUND);
        const findings = (all.findings ?? []).filter((/** @type {any} */ f) => typeof f.rule === 'string' && f.rule.startsWith('PL'))
          .map((/** @type {any} */ f) => ({ rule: f.rule, severity: f.severity, title: f.title, message: f.message, subject: f.subject, related: f.related ?? [] }));
        return done({ status: 200, body: { findings } }, `${target}/plan/check`);
      }
      if (d2 === 'templates') return done({ status: 200, body: { templates: repository.listStructureTemplates() } }, `${target}/plan/templates`);
      if (d2 === undefined) {
        const o = await repository.planOverview(bk.id);
        if (!o) return done(NOT_FOUND);
        return done({ status: 200, body: planOut({ story: { fields: o.story.fields, body: o.story.body, sha256: o.story.sha256 ?? null }, counts: o.counts, primary_structure: o.primary_structure }) });
      }
      const read = PLAN_READS[/** @type {keyof typeof PLAN_READS} */ (d2)];
      if (!read || typeof repository[read] !== 'function') return done(NOT_FOUND);
      const r = await repository[read](bk.id);
      if (!r) return done(NOT_FOUND);
      return done({ status: 200, body: planOut(r) }, `${target}/${d2}`);
    }
    if (c === 'changes') {
      // ADR 0017: what the author changed since a time (the op journal's app writes), for the Story Engine
      const since = params.get('since');
      if (since === null || Number.isNaN(Date.parse(since))) return done(badRequest('since must be an ISO 8601 time, for example 2026-12-01T09:30:00Z'));
      const changes = await changesSince({ root: await repository.bookRoot(bk.id), since });
      return done({ status: 200, body: { since, count: changes.length, changes } }, `${target}/changes`);
    }
    if (c === 'proposals' && d2 === 'changes') return done(await proposeChange(bk), `${target}/proposals`);
    if (c === 'proposals') {
      const r = await asActor(() => propose(bk));
      return done(r.res, r.target ? `${target}/${r.target}` : target, r.res.status === 201 ? { by: r.by, proposal: r.proposal } : {});
    }
    return out(404, NOT_FOUND.body, grant, target);
  } catch {
    return out(500, { error: 'internal' }, grant, target);
  }

  /**
   * M11: a planner write (permission 'plan', checked by plugin-policy.mjs). The v1 path is mapped onto the app's own planner write route and run by the same
   * handleWrite (validation, sha checks, the store, the op journal and its Undo), so a plugin can do exactly what the Plan tab does and nothing else: only routes
   * named planner-* are reachable this way, which write only Story Planner files under planning/.
   * @param {any} bk @param {string[]} rest the path after /plan, e.g. ['arcs', '<slug>', 'milestones']
   */
  async function planWrite(bk, rest) {
    const segment = PLAN_WRITE_SEGMENT[/** @type {keyof typeof PLAN_WRITE_SEGMENT} */ (rest[0])];
    if (!segment) return NOT_FOUND;
    return memberWrite(bk, 'POST', [segment, ...rest.slice(1)], ['planner-']);
  }

  /** GET /api/v1/books/:b/workspace/docs[?path=<address>]: the list, or one doc with its body and sha256 (pass it back as base_sha256 to change it). @param {any} bk */
  async function workspaceRead(bk) {
    const addr = params.get('path');
    if (addr === null) {
      const list = await repository.listWorkspaceDocs(bk.id);
      return list ? { status: 200, body: list } : NOT_FOUND;
    }
    const doc = await repository.getWorkspaceDoc(bk.id, addr);
    return doc ? { status: 200, body: { ...doc, body: lf(doc.body) } } : NOT_FOUND;
  }

  /**
   * M12 W2: a workspace write (permission 'workspace', level planner, both checked before this runs), through the app's own workspace-* route (sha check, locks, store, op journal).
   * A plugin may lock a doc but never unlock one: only the author unlocks (403 AUTHOR_ONLY, nothing runs).
   * @param {any} bk @param {string | undefined} what 'docs' or 'setup' @param {string | undefined} action append | lock | archive | restore
   */
  async function workspaceWrite(bk, what, action) {
    const segments = what === 'setup' ? ['workspace', 'setup'] : ['workspace', 'docs', ...(action === undefined ? [] : [action])];
    const guard = action === 'lock'
      ? (/** @type {Record<string, unknown>} */ b) => (b.locked === false ? { status: 403, body: { error: 'forbidden', code: 'AUTHOR_ONLY', message: 'only the author can unlock a workspace doc; nothing was changed' } } : null)
      : undefined;
    return memberWrite(bk, 'POST', segments, ['workspace-'], guard);
  }

  /**
   * M12 W4: dismiss a finding (POST /continuity/exceptions { fingerprint, reason } -> the app's continuity-exception-create with the reason as its rationale) or restore it
   * (POST /continuity/exceptions/<slug>/archive -> continuity-exception-archive). Both through the app's own routes, so the same checks, store and Undo.
   * @param {any} bk @param {string | undefined} slug the exception's slug, for a restore
   */
  async function continuityWrite(bk, slug) {
    if (slug !== undefined) return memberWrite(bk, 'DELETE', ['continuity', 'exceptions', slug], CONTINUITY_ROUTES);
    const guard = (/** @type {Record<string, unknown>} */ b) => {
      if (typeof b.fingerprint !== 'string' || b.fingerprint === '') return badRequest('fingerprint must be the fingerprint of a current finding');
      if (typeof b.reason !== 'string' || b.reason.trim() === '') return badRequest('reason is required (why this is fine)', 'RATIONALE_REQUIRED');
      b.rationale = b.reason;
      delete b.reason;
      return null;
    };
    return memberWrite(bk, 'POST', ['continuity', 'exceptions'], CONTINUITY_ROUTES, guard);
  }

  /** Push a `made` event onto the run this grant belongs to (ADR 0017). Nothing happens for a grant without a run, or when the run is gone. @param {Record<string, unknown>} ev */
  function pushMade(ev) {
    const run = grant.aiMadeRun ? state?.agent?.runs?.get(grant.aiMadeRun) : null;
    if (run && Array.isArray(run.events)) run.events.push({ type: 'made', ...ev });
  }

  /** The `made` event of an item file of the book (its path relative to the book). @param {string} rel @param {string} op @returns {Promise<{ kind: string, id: string, title: string, slug: string, href: string, op: string }>} */
  async function madeOf(rel, op) {
    let text = '';
    try {
      const store = await openStore(await repository.bookRoot(book.id), { recover: false });
      text = (await store.read(rel))?.bytes.toString('utf8') ?? '';
    } catch {
      // the event still names the path
    }
    const i = itemInfo(rel, text);
    return { kind: i.kind, id: i.id, title: i.title, slug: i.slug, href: op === 'refused' || op === 'proposed' ? reviewHref(book.id) : hrefOf(book.id, i.kind, i.id, i.slug), op };
  }

  /**
   * After a write made under an agent-run grant: emit one `made` event per item the batches wrote and per item the store refused, and turn a refusal into
   * 409 AUTHOR_OWNED whatever the route answered. @param {any} value what the route returned (a { status, body } or a { res, target }) @param {string[]} refused @param {{ path: string, created: boolean }[]} written
   */
  async function engineWrote(value, refused, written) {
    for (const w of written) {
      const m = await madeOf(w.path, w.created ? 'created' : 'updated');
      pushMade({ kind: m.kind, id: m.id, title: m.title, href: m.href, op: m.op });
    }
    if (refused.length === 0) return value;
    const first = await madeOf(refused[0], 'refused');
    for (const p of refused) {
      const m = p === refused[0] ? first : await madeOf(p, 'refused');
      pushMade({ kind: m.kind, id: m.id, title: m.title, href: m.href, op: m.op });
    }
    const res = { status: 409, body: { error: 'conflict', code: 'AUTHOR_OWNED', path: refused[0], kind: first.kind, id: first.id, message: AUTHOR_OWNED_TEXT(first) } };
    return value && typeof value === 'object' && 'res' in value ? { ...value, res } : res;
  }

  /** What an id, slug or path names, for a proposal: { kind, id, title } (a scene, entry, thread or event by its id; any planner item or canvas by id, slug or path); null when nothing matches. @param {string} ref */
  async function describeTarget(ref) {
    const byId = ref.startsWith('scene_') ? await repository.getScene(book.id, ref)
      : ref.startsWith('entry_') ? await repository.getEntry(book.id, ref)
        : ref.startsWith('thread_') ? await repository.getThread(book.id, ref)
          : ref.startsWith('event_') ? await repository.getEvent(book.id, ref) : null;
    if (byId) return { kind: kindOfId(ref), id: ref, title: String(byId.title ?? byId.name ?? ref) };
    /** @type {any[]} */
    const items = [];
    for (const read of ['listCanvases', 'listStructures', 'listArcs', 'listClues', 'listRelationships', 'listSynopses']) {
      try {
        const r = typeof repository[read] === 'function' ? await repository[read](book.id) : null;
        if (r) for (const v of Object.values(r)) if (Array.isArray(v)) items.push(...v.filter((x) => x && typeof x === 'object'));
      } catch {
        // a list that cannot be read cannot match
      }
    }
    const tail = (/** @type {string} */ s) => (s.split('/').pop() ?? s).replace(/\.[^.]*$/, '');
    const hit = items.find((x) => x.id === ref || x.slug === ref || (typeof x.path === 'string' && (x.path === ref || x.path.endsWith(`/${ref}`) || tail(x.path) === ref)));
    if (hit) {
      const kind = typeof hit.path === 'string' ? (hit.path.endsWith('.canvas') ? 'canvas' : itemInfo(hit.path, '').kind) : 'item';
      return { kind, id: String(hit.id ?? hit.slug ?? ref), title: String(hit.title ?? hit.name ?? hit.slug ?? ref) };
    }
    if (ref === 'planning/story.md' || ref === 'story') return { kind: 'story', id: 'planning/story.md', title: 'Story plan' };
    return null;
  }

  /** POST /api/v1/books/:b/proposals/changes { target, fields, reason }: a Review task (the app's own task-create) naming the target, the proposed fields as YAML and the reason. ADR 0017. @param {any} bk */
  async function proposeChange(bk) {
    /** @type {{ kind: string, id: string, title: string } | null} */
    let resolved = null;
    /** @type {Record<string, unknown>} */
    let given = {};
    const guard = (/** @type {Record<string, unknown>} */ b) => {
      if (typeof b.target !== 'string' || b.target.trim() === '' || b.target.length > 300) return badRequest('target must be the id, slug or path of the item');
      if (!isObject(b.fields) || Object.keys(/** @type {object} */ (b.fields)).length === 0) return badRequest('fields must be an object of the fields you propose');
      if (typeof b.reason !== 'string' || b.reason.trim() === '' || b.reason.length > 20_000) return badRequest('reason must be text (1 to 20000 characters)');
      return null;
    };
    const shape = async (/** @type {Record<string, unknown>} */ b) => {
      given = b;
      const ref = /** @type {string} */ (b.target).trim();
      resolved = await describeTarget(ref);
      const t = resolved ?? { kind: 'item', id: ref, title: ref };
      return {
        title: `Story Engine proposes a change to ${t.title}`.slice(0, 300),
        notes: proposalNotes(t, /** @type {Record<string, unknown>} */ (b.fields), /** @type {string} */ (b.reason)),
        labels: ['story-engine', 'proposal'],
        for: 'author',
        ...(resolved && /^(scene|entry|thread|event)_/.test(resolved.id) ? { targets: [{ id: resolved.id }] } : {}),
      };
    };
    const after = async () => {
      const t = resolved ?? { kind: 'item', id: String(given.target), title: String(given.target) };
      pushMade({ kind: t.kind, id: t.id, title: t.title, href: reviewHref(bk.id), op: 'proposed' });
    };
    return memberWrite(bk, 'POST', ['tasks'], WORKSPACE_ROUTES, guard, { shape, after });
  }

  /**
   * M12: run one of the app's own write routes for a plugin request (the route the v1 path maps onto), with the same validation, sha checks, store, module gate and
   * op journal (Undo) as the app. Only a route whose name starts with one of `allowed` is reachable this way; anything else is a 404 and nothing runs.
   * plugin-policy.mjs has already checked the token's permission, book and the book's AI level for the v1 path.
   * @param {any} bk @param {string} verb the member route's method @param {string[]} segments the member path after /api/books/:id @param {string[]} allowed route-name prefixes
   * @param {(body: Record<string, unknown>) => { status: number, body: unknown } | null} [guard] a refusal decided from the request body before the route runs (null: go ahead)
   * @param {{ shape?: (body: Record<string, unknown>) => Promise<Record<string, unknown>> | Record<string, unknown>, after?: (result: { status: number, body: any }, body: Record<string, unknown>) => Promise<void> }} [hooks]
   *   `shape` decides the body the route receives from the one the plugin sent (M12 W6 forces origin and status that way); `after` runs once the route has answered, with its result and that body
   */
  async function memberWrite(bk, verb, segments, allowed, guard, hooks = {}) {
    const memberPath = ['', 'api', 'books', bk.id, ...segments].map((x) => (x === '' ? '' : encodeURIComponent(x))).join('/');
    const match = matchWriteRoute(verb, memberPath);
    if (!match || typeof match.route !== 'string' || !allowed.some((p) => match.route.startsWith(p))) return NOT_FOUND;
    const read = await readJson();
    if (!read.ok) return { status: read.status, body: read.body };
    if (!isObject(read.value)) return badRequest('body must be a JSON object');
    const refused = guard ? guard(/** @type {Record<string, unknown>} */ (read.value)) : null;
    if (refused) return refused;
    const sent = hooks.shape ? await hooks.shape(/** @type {Record<string, unknown>} */ (read.value)) : read.value;
    const result = await asActor(() => handleWrite(repository, match, sent, state, { principal: { kind: 'plugin', id: grant.id, display_name: grant.plugin } }));
    if (hooks.after && result.status >= 200 && result.status < 300) await hooks.after(/** @type {any} */ (result), /** @type {Record<string, unknown>} */ (sent));
    return result;
  }

  /**
   * POST /entries: refuse what an AI may not do before the app route runs. @param {Record<string, unknown>} b @param {any[]} types the book's codex types
   * @returns {{ status: number, body: unknown } | null}
   */
  function entryGuard(b, types) {
    if (b.status !== undefined && b.status !== 'seed' && b.status !== 'sketch') return badRequest('status must be seed or sketch; only the author makes an entry canon', 'REFUSED_STATUS');
    if (b.where !== undefined && b.where !== 'book') return badRequest('a plugin creates entries in the book only, not in the series codex', 'REFUSED_SCOPE');
    if (typeof b.type !== 'string' || !types.some((x) => x.type === b.type)) return badRequest(`type must be one of the book's codex types: ${types.map((x) => x.type).join(', ')}`, 'REFUSED_TYPE');
    if (b.body !== undefined && (typeof b.body !== 'string' || b.body.length > MAX_TEXT)) return badRequest('body must be a string of Markdown');
    return null;
  }

  /**
   * M12 W6: the body POST /scenes sends to the app's create route. Whatever the plugin sent, the scene is an AI draft (origin ai, status drafting); only the fields of a new scene are
   * passed on (no id, no other front matter). Without a slug one is made from the title; without `after` the scene goes at the end of its chapter.
   * @param {any} bk @param {Record<string, unknown>} b
   */
  async function aiSceneBody(bk, b) {
    const out = /** @type {Record<string, unknown>} */ ({});
    for (const k of ['chapter', 'act', 'after', 'title', 'slug', 'body', 'summary', 'dryRun']) if (b[k] !== undefined) out[k] = b[k];
    if (out.slug === undefined && typeof out.title === 'string') out.slug = slugFromTitle(out.title) || 'scene';
    if (out.after === undefined && Number.isInteger(out.chapter)) {
      const full = await repository.getBook(bk.id);
      const inChapter = (full?.acts ?? []).flatMap((/** @type {any} */ a) => a.chapters).filter((/** @type {any} */ c) => c.chapter === out.chapter).flatMap((/** @type {any} */ c) => c.scenes);
      out.after = inChapter.length > 0 ? inChapter[inChapter.length - 1].id : null;
    }
    return { ...out, origin: 'ai', status: 'drafting' };
  }

  /**
   * M12 W6: after a scene was created or its draft replaced, add the words the AI wrote to today's AI words (the writing log). A dry run writes nothing and logs nothing; a failure here never
   * changes the answer. @param {any} bk @param {{ status: number, body: any }} r @param {Record<string, unknown>} sent @param {'created' | 'saved'} what
   */
  async function logAiWords(bk, r, sent, what) {
    if (sent.dryRun === true) return;
    const words = what === 'created' ? countWords(typeof sent.body === 'string' ? sent.body : '') : Number(r.body?.words?.added ?? 0);
    if (!Number.isInteger(words) || words < 1) return;
    try {
      await repository.recordAiWords(bk.id, { words, ...(Number.isInteger(sent.chapter) && /** @type {number} */ (sent.chapter) >= 0 ? { chapter: /** @type {number} */ (sent.chapter) } : {}) });
    } catch {
      // the log is a record, not part of the write; the scene is already saved
    }
  }

  /**
   * Canvases: GET list, GET one, POST create, PUT save, POST archive | restore. Only repository canvas methods write, never with dryRun.
   * @param {any} bk @param {string | undefined} slug @param {string | undefined} action
   */
  async function canvasRoute(/** @type {any} */ bk, /** @type {string | undefined} */ slug, /** @type {string | undefined} */ action) {
    const sub = slug === undefined ? undefined : `${bk.slug}/${slug}`;
    /** @param {{ status: number, body: unknown }} res @param {string | undefined} [t] */
    const reply = (res, t = sub) => ({ res, target: t });
    /** @param {any} r a failed repository result */
    const refused = (r) => {
      if (r.code === 'NOT_FOUND') return reply(NOT_FOUND);
      if (r.code === 'CONFLICT') {
        let current = null;
        if (r.current) {
          let canvas = null;
          if (r.current.canvas !== undefined) canvas = r.current.canvas ?? null;
          else if (typeof r.current.text === 'string') {
            try {
              canvas = JSON.parse(r.current.text);
            } catch {
              canvas = null;
            }
          }
          current = { sha256: r.current.sha256, canvas };
        }
        return reply({ status: 409, body: { error: 'conflict', code: 'CONFLICT', current } });
      }
      if (['REFUSED_PATH_TAKEN', 'EXISTS', 'ROLLED_BACK', 'SLUG_TAKEN'].includes(r.code)) return reply({ status: 409, body: { error: 'conflict', code: r.code, ...(r.message ? { message: r.message } : {}) } });
      return reply(badRequest(r.message ?? 'the canvas was refused', r.code ?? 'BAD_ARGS'));
    };
    if (method === 'GET' && slug === undefined) {
      const list = await repository.listCanvases(bk.id);
      return list ? reply({ status: 200, body: { canvases: list.canvases, archived: list.archived } }) : reply(NOT_FOUND);
    }
    if (method === 'GET') {
      const got = await repository.getCanvas(bk.id, slug);
      if (!got) return reply(NOT_FOUND);
      return reply({ status: 200, body: { slug: got.slug, title: got.title, path: got.path, sha256: got.sha256, canvas: got.canvas, problem: got.problem, refs: got.refs, targets: got.targets } });
    }
    const optional = action !== undefined;
    let b = /** @type {Record<string, any>} */ ({});
    const read = await readJson();
    if (!read.ok) {
      if (!optional) return reply({ status: read.status, body: read.body });
    } else if (isObject(read.value)) b = /** @type {Record<string, any>} */ (read.value);
    else if (!optional || read.value !== undefined) return reply(badRequest('body must be a JSON object'));
    if (method === 'POST' && slug === undefined) {
      if (typeof b.title !== 'string' || b.title.trim() === '' || b.title.length > 200) return reply(badRequest('title must be text of 1 to 200 characters'));
      if (b.slug !== undefined && typeof b.slug !== 'string') return reply(badRequest('slug must be a string'));
      const r = await repository.createCanvas(bk.id, { title: b.title, ...(b.slug !== undefined ? { slug: b.slug } : {}) });
      if (!r.ok) return refused(r);
      const made = await repository.getCanvas(bk.id, r.slug);
      return reply({ status: 201, body: { slug: r.slug, path: r.path, sha256: made ? made.sha256 : null } }, `${bk.slug}/${r.slug}`);
    }
    if (method === 'PUT') {
      if (!isObject(b.canvas) || typeof b.base_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(b.base_sha256)) return reply(badRequest('expected { canvas: object, base_sha256: the 64-character sha256 you read }'));
      const r = await repository.saveCanvas(bk.id, slug, { canvas: b.canvas, baseSha256: b.base_sha256 });
      if (!r.ok) return refused(r);
      return reply({ status: 200, body: { slug, path: r.path, sha256: r.sha256 } });
    }
    if (method === 'POST' && (action === 'archive' || action === 'restore')) {
      if (b.base_sha256 !== undefined && (typeof b.base_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(b.base_sha256))) return reply(badRequest('base_sha256 must be the 64-character sha256 you read'));
      const call = action === 'archive' ? repository.archiveCanvas : repository.restoreCanvas;
      const r = await call.call(repository, bk.id, slug, { ...(b.base_sha256 !== undefined ? { baseSha256: b.base_sha256 } : {}) });
      if (!r.ok) return refused(r);
      return reply({ status: 200, body: { ok: true, slug, path: r.path ?? r.to ?? null } });
    }
    return reply(NOT_FOUND);
  }

  /** POST /api/v1/books/:b/proposals { target, text | hunks, rationale } -> 201 { suggestion } */
  async function propose(/** @type {any} */ bk) {
    const none = { target: undefined, by: undefined, proposal: undefined };
    const read = await readJson();
    if (!read.ok) return { ...none, res: { status: read.status, body: read.body } };
    const body = read.value;
    if (!isObject(body)) return { ...none, res: badRequest('body must be a JSON object') };
    const b = /** @type {Record<string, any>} */ (body);
    if (typeof b.target !== 'string' || b.target === '') return { ...none, res: badRequest('target must be the id of a scene, entry, thread or event') };
    if ((b.text === undefined) === (b.hunks === undefined)) return { ...none, res: badRequest('give exactly one of text (the whole new body) and hunks ([{ from, to, replacement }])') };
    if (b.rationale !== undefined && (typeof b.rationale !== 'string' || b.rationale.length > 20_000)) return { ...none, res: badRequest('rationale must be text (up to 20000 characters)') };
    if (b.base_sha256 !== undefined && (typeof b.base_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(b.base_sha256))) return { ...none, res: badRequest('base_sha256 must be the sha256 the scene had when you read it') };
    if (!(await moduleOn(repository, state, 'suggestions', { bookId: bk.id }))) return { ...none, res: moduleOff('suggestions') };
    const current = await bodyOf(bk.id, b.target);
    if (current === null) return { ...none, res: NOT_FOUND };
    const text = lf(current);
    let next;
    if (b.text !== undefined) {
      if (typeof b.text !== 'string' || b.text.length > MAX_TEXT) return { ...none, res: badRequest('text must be a string') };
      next = lf(b.text);
    } else {
      if (!Array.isArray(b.hunks) || b.hunks.length === 0 || b.hunks.length > MAX_HUNKS) return { ...none, res: badRequest(`hunks must be a list of 1 to ${MAX_HUNKS} { from, to, replacement }`) };
      const hs = [];
      for (const h of b.hunks) {
        if (!isObject(h) || !Number.isInteger(h.from) || !Number.isInteger(h.to) || h.from < 0 || h.to < h.from || h.to > text.length || typeof h.replacement !== 'string') {
          return { ...none, res: badRequest('every hunk is { from, to, replacement }: whole numbers into the body (line breaks count as one character), from <= to, replacement a string') };
        }
        hs.push({ from: h.from, to: h.to, replacement: lf(h.replacement) });
      }
      hs.sort((x, y) => x.from - y.from || x.to - y.to);
      for (let i = 1; i < hs.length; i++) if (hs[i].from < hs[i - 1].to) return { ...none, res: badRequest('hunks must not overlap') };
      next = text;
      for (const h of [...hs].reverse()) next = next.slice(0, h.from) + h.replacement + next.slice(h.to);
    }
    if (text.length === 0) return { ...none, res: badRequest('the target has no body text to change', 'EMPTY_TARGET') };
    const name = await pluginName(grant.plugin);
    const by = { name };
    const r = await repository.createSuggestion(bk.id, {
      target: b.target,
      proposedRange: { from: 0, to: text.length, replacement: next },
      source: 'plugin',
      plugin: grant.plugin,
      mode: 'suggest',
      ...(b.rationale !== undefined ? { rationale: b.rationale } : {}),
      ...(b.base_sha256 !== undefined ? { expectSha256: b.base_sha256 } : {}),
      by,
    });
    if (!r.ok) {
      const status = r.code === 'NOT_FOUND' ? 404 : ['NO_CHANGE', 'SCENE_CHANGED', 'ROLLED_BACK'].includes(r.code) ? 409 : 400;
      return { ...none, res: { status, body: { error: r.code === 'NOT_FOUND' ? 'not_found' : status === 409 ? 'conflict' : 'bad_request', code: r.code, ...(r.message ? { message: r.message } : {}) } } };
    }
    // the book's "accept AI suggestions automatically" setting: accept it now, as the author would in the Revise queue (Undo still works). When the accept
    // is refused (the text moved, or the change would break the book) the suggestion stays pending for the author.
    let autoAccepted = false;
    if (await aiAutoAcceptOf(repository, state, { bookId: bk.id })) {
      const d = await repository.decideSuggestion(bk.id, r.id, { decision: 'accept' });
      autoAccepted = d.ok === true;
    }
    const got = await repository.getSuggestion(bk.id, r.id);
    const suggestion = got.ok ? got.suggestion : { id: r.id, path: r.path, status: r.status, hunks: r.hunks };
    pushMade({ kind: kindOfId(b.target), id: b.target, title: String((await describeTarget(b.target))?.title ?? b.target), href: reviewHref(bk.id), op: autoAccepted ? 'updated' : 'proposed' });
    return { target: r.id, by, proposal: { id: r.id, path: r.path }, res: { status: 201, body: { suggestion: suggestionOut(suggestion), ...(autoAccepted ? { auto_accepted: true } : {}) } } };
  }

  /** The text a proposal is made against, by the kind the id's prefix names; null when there is no such document. @param {string} bookId @param {string} id @returns {Promise<string | null>} */
  async function bodyOf(bookId, id) {
    const doc = id.startsWith('scene_') ? await repository.getScene(bookId, id)
      : id.startsWith('entry_') ? await repository.getEntry(bookId, id)
        : id.startsWith('thread_') ? await repository.getThread(bookId, id)
          : id.startsWith('event_') ? await repository.getEvent(bookId, id) : null;
    return doc && typeof doc.body === 'string' ? doc.body : null;
  }

  /** The display name of a plugin: its manifest's, else its slug. @param {string} slug */
  async function pluginName(slug) {
    try {
      const info = await repository.libraryInfo();
      const found = (await loadPlugins(info.root)).plugins.find((/** @type {any} */ p) => p.plugin === slug && typeof p.name === 'string' && p.name.trim() !== '');
      if (found) return found.name.trim().slice(0, 80);
    } catch {
      // a manifest problem never blocks a proposal
    }
    return slug;
  }

  /** The plugin's own webhook subscriptions (contract section 4): list, subscribe, revoke. The signing secret is shown once, at creation. */
  async function webhooksRoute() {
    let store;
    try {
      store = await service.webhooks();
    } catch {
      return out(503, { error: 'unavailable', code: 'WEBHOOKS_UNAVAILABLE', message: 'the webhook subscriptions cannot be read on this server' }, grant);
    }
    if (method === 'GET') return out(200, { webhooks: store.list({ plugin: grant.plugin }) }, grant);
    if (method === 'DELETE') {
      const r = await store.revoke(/** @type {string} */ (parts[3]), { plugin: grant.plugin });
      return r.ok ? out(200, { ok: true }, grant, parts[3] ?? undefined) : out(404, NOT_FOUND.body, grant, parts[3] ?? undefined);
    }
    const read = await readJson();
    if (!read.ok) return out(read.status, read.body, grant);
    if (!isObject(read.value)) return out(400, badRequest('body must be a JSON object').body, grant);
    const b = /** @type {Record<string, any>} */ (read.value);
    // the author alone decides to send text, and to send to the local network (Settings); a plugin cannot ask for either
    if (b.include_content !== undefined && b.include_content !== false) return out(400, badRequest('only the author can turn on include_content, in Settings', 'CONTENT_NOT_ALLOWED').body, grant);
    if (b.allow_local !== undefined && b.allow_local !== false) return out(400, badRequest('only the author can allow the local network, in Settings', 'LOCAL_NOT_ALLOWED').body, grant);
    const wanted = b.books === undefined ? grant.books : b.books;
    if (grant.books !== 'all') {
      const ok = Array.isArray(wanted) && wanted.every((/** @type {unknown} */ x) => typeof x === 'string' && grant.books.includes(x));
      if (!ok) return out(403, { error: 'forbidden', code: 'PLUGIN_SCOPE', message: 'a plugin can subscribe only to the books its token was granted' }, grant);
    }
    // a plugin may send only to public https addresses: a loopback target would let it make signed blind POSTs to any port on this computer
    const target = checkWebhookUrl(b.url);
    if (target.ok && target.loopback) return out(400, badRequest('a plugin cannot subscribe this computer (localhost); only the author can, in Settings', 'LOCAL_NOT_ALLOWED').body, grant);
    const r = await store.create({ url: b.url, events: b.events, books: wanted, plugin: grant.plugin });
    if (!r.ok) return out(400, { error: 'bad_request', code: r.code, message: r.message }, grant);
    return out(201, { webhook: r.webhook, secret: r.secret }, grant, r.webhook.id);
  }
}

/** The stable shape of a suggestion in API v1. @param {any} s */
function suggestionOut(s) {
  return {
    id: s.id, path: s.path, target: s.target ?? null, status: s.status, source: s.source ?? 'plugin', plugin: s.plugin ?? null, by: s.by ?? null,
    created: s.created ?? null, rationale: s.rationale ?? '', hunks: (s.hunks ?? []).map((/** @type {any} */ h) => ({ id: h.id, line: h.line, lines: h.lines, status: h.status })),
  };
}
