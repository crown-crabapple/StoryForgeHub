// Per-kind field tables (spec sections 4-7 and 11.1) and the E102 / I401 / E103 checks.
import path from 'node:path';
import { isValidId, isValidSlug } from './ids.mjs';
import { aiMadeProblem, AI_MADE_WARNING } from './ai-made.mjs';
import { checkPreferences, preferenceProblems, STYLE_RULE_IDS } from './preferences.mjs';

/**
 * Field type codes: str, int (>= 0), int1 (>= 1), num, bool, list, map, any, slug,
 * or an array of allowed enum values.
 * @type {Record<string, {prefix:string, required:string[], fields:Record<string, any>}>}
 */
export const KINDS = {
  library: {
    prefix: 'lib',
    required: ['title'],
    fields: { title: 'str', pen_names: 'list', preferences: 'map' },
  },
  series: {
    prefix: 'series',
    required: ['slug', 'title', 'status'],
    fields: { slug: 'slug', title: 'str', status: ['planned', 'active', 'complete', 'archived'], previous_slugs: 'list' },
  },
  // v3 Phase 9 M6 (ADR 0014, additive within v1): a library-level record above series, at _universes/<slug>/universe.md
  universe: {
    prefix: 'universe',
    required: ['slug', 'title'],
    fields: { slug: 'slug', title: 'str', series: 'list', previous_slugs: 'list' },
  },
  book: {
    prefix: 'book',
    required: ['slug', 'title', 'profile', 'status'],
    fields: {
      slug: 'slug', title: 'str', subtitle: 'str', series_number: 'int', pen_name: 'str',
      isbn: 'str', edition: 'str', // isbn, edition: v3 Phase 4 Preflight, additive within v1
      profile: ['fiction', 'nonfiction', 'memoir', 'selfhelp'],
      status: ['planning', 'drafting', 'revising', 'complete', 'archived'],
      genre: 'list', word_target: 'int', daily_word_goal: 'int1', cover: 'str', cover_color: 'hex', language: 'str', previous_slugs: 'list', preferences: 'map',
      // v3 Phase 9 M1 (additive within v1): planned totals, the author's draft version, and the fixed milestone track.
      planned_chapters: 'int1', planned_scenes: 'int1', draft_version: 'str', milestones: 'map',
    },
  },
  act: {
    prefix: 'act',
    required: ['act'],
    fields: { act: 'int', title: 'str' },
  },
  chapter: {
    prefix: 'chap',
    required: ['chapter'],
    // image: v3 Phase 9 M3 (additive within v1), a book-relative image path (E103 if it escapes the book)
    fields: { chapter: 'int', label: 'str', title: 'str', status: 'str', summary: 'str', image: 'str' },
  },
  scene: {
    prefix: 'scene',
    required: ['title', 'act', 'chapter', 'sequence', 'status'],
    fields: {
      title: 'str', act: 'int', chapter: 'int', sequence: 'int1',
      status: ['outline', 'drafting', 'revised', 'final'],
      pov: 'str', characters: 'list', locations: 'list', plot_threads: 'list', summary: 'str',
      variant_of: 'str', events: 'list', cast: 'list', origin: ['ai', 'author'],
    },
  },
  entry: {
    prefix: 'entry',
    required: ['slug', 'type', 'name', 'status'],
    fields: {
      slug: 'slug', type: 'str', name: 'str', aliases: 'list', status: ['seed', 'sketch', 'canon'],
      role: 'str', first_appearance: 'str', image: 'str', fields: 'map', related: 'list', previous_slugs: 'list',
      // v3 Phase 9 M3 (additive within v1): canon level (separate from status), confirmed facts and named states over chapters
      canon_level: ['primary', 'secondary', 'tentative'], facts: 'list', states: 'list',
      // the entry's gallery (additive within v1): [{ path (a book-relative image under assets/), caption? }]
      images: 'list',
    },
  },
  thread: {
    prefix: 'thread',
    required: ['slug', 'title', 'kind', 'status'],
    fields: {
      slug: 'slug', title: 'str', kind: ['promise', 'question', 'mystery', 'subplot', 'arc'],
      status: ['planned', 'planted', 'developed', 'paid', 'dropped', 'unresolved', 'open', 'abandoned'],
      setup: 'list', develop: 'list', payoff: 'list', characters: 'list', previous_slugs: 'list',
    },
  },
  event: {
    prefix: 'event',
    required: ['slug', 'title', 'order'],
    fields: {
      slug: 'slug', title: 'str', order: 'num', when: 'any', date: 'any', scenes: 'list',
      characters: 'list', locations: 'list', previous_slugs: 'list', state: 'list',
    },
  },
  'codex-type': {
    prefix: 'note',
    required: ['type'],
    fields: { type: 'str', name: 'str', plural: 'str', fields: 'list', values: 'map' },
  },
  'continuity-exception': {
    prefix: 'note',
    required: ['slug', 'fingerprint', 'rule', 'title'],
    fields: { slug: 'slug', fingerprint: 'str', rule: 'str', title: 'str', created: 'any', intentional: 'bool' },
  },
  // Added 2026-11-18, M13-J03 (additive within v1): one dismissed style finding, under planning/style/. `fingerprint` is sty-<16 hex>, `scene` a scene id, `text` the flagged passage. The body is an optional note. Never story text or canon.
  'style-dismissal': {
    prefix: 'note',
    required: ['slug', 'fingerprint', 'rule', 'scene', 'text'],
    fields: { slug: 'slug', fingerprint: 'str', rule: STYLE_RULE_IDS, scene: 'str', text: 'str', created: 'any' },
  },
  // Added 2026-11-07, M12 W4 (additive within v1): the author's continuity settings, one file: planning/continuity/settings.md. `overdue_chapters` is how many chapters a promise or question may stay open (TH2); `severity` maps a rule id to error, warning, info or off.
  'continuity-settings': {
    prefix: 'note',
    required: [],
    fields: { overdue_chapters: 'int1', severity: 'map' },
  },
  // Added 2026-11-02, M05-J04 (additive within v1): one saved AI chat or rewrite, under ai/<YYYY>/.
  'ai-record': {
    prefix: 'note',
    required: ['task', 'provider', 'model'],
    fields: { task: 'str', provider: 'str', model: 'str', locality: ['local', 'cloud'], contextSha256: 'str', files: 'list', applied: 'bool', created: 'any', fullContext: 'bool' },
  },
  // Added 2026-11-03, M08-J03 (additive within v1): the sidecar of an AI-generated draft asset, next to it under assets/drafts/. A record of how the asset was made; never story text or canon.
  'asset-note': {
    prefix: 'note',
    required: ['asset', 'created', 'sha256'],
    // caption, tags, links: v3 Phase 9 M3 (additive within v1), for inspiration images under assets/inspiration/
    fields: { asset: 'str', prompt: 'str', provider: 'str', model: 'str', locality: ['local', 'cloud'], created: 'any', sha256: 'str', caption: 'str', tags: 'list', links: 'list' },
  },
  // Added 2026-11-02, M05-J06 (additive within v1): a proposed change to a canonical file, under suggestions/<YYYY>/. Never story text or canon.
  suggestion: {
    prefix: 'note',
    required: ['target', 'base_sha256', 'source', 'mode', 'hunks'],
    fields: {
      target: 'str', target_path: 'str', base_sha256: 'str', source: ['ai', 'claude-book', 'author', 'reviewer', 'plugin'], mode: ['suggest', 'state', 'canon'],
      created: 'any', status: ['pending', 'accepted', 'declined', 'partial'], ai: 'map', hunks: 'list', by: 'map', plugin: 'slug', // plugin: M08-J02, additive within v1
    },
  },
  // Added 2026-11-02, M05-J07 (additive within v1): a provenance receipt, under provenance/<YYYY>/<MM>/. A record of what happened; never story text or canon.
  // (provenance/objects/** holds raw bytes with no extension and is not read as documents.)
  receipt: {
    prefix: 'rcpt',
    required: ['at', 'actor', 'operation', 'workflow', 'target', 'before_sha256', 'after_sha256', 'parents'],
    fields: {
      at: 'str', actor: ['author', 'ai', 'external', 'system'],
      operation: ['baseline', 'author.edit', 'external.change', 'ai.proposal', 'ai.generation', 'suggestion.accept', 'suggestion.decline', 'undo', 'revision.restore', 'publish', 'check.report', 'ai.chat'],
      workflow: ['editor', 'ai-rewrite', 'ai-chat', 'suggestion', 'claude-book', 'watcher', 'revision', 'undo', 'export', 'check', 'ai-cover'],
      target: 'map', before_sha256: 'str', after_sha256: 'str', ranges: 'list', parents: 'list', ai: 'map', by: 'map', suggestion: 'map', // suggestion: M07-J05, additive within v1
    },
  },
  // Added 2026-11-02, M07-J03 (additive within v1): a comment anchored to lines of a scene, under comments/<YYYY>/. Never story text or canon, never exported to readers.
  comment: {
    prefix: 'note',
    required: ['target', 'anchor', 'status'],
    fields: { target: 'str', anchor: 'map', status: ['open', 'resolved'], by: 'map', created: 'any' },
  },
  // Added 2026-11-02, M07-J02 (additive within v1): the author's goals, at activity/goals.md.
  goals: {
    prefix: 'note',
    required: [],
    fields: { goals: 'list', title: 'str' },
  },
  // Added 2026-11-02, M07-J02 (additive within v1): a revision task made from a finding or by hand, under planning/tasks/. Never story text or canon.
  task: {
    prefix: 'note',
    required: ['slug', 'title', 'status'],
    // priority: v3 Phase 9 M1 (additive within v1).
    fields: { slug: 'slug', title: 'str', status: ['open', 'doing', 'done', 'dropped'], source: 'map', targets: 'list', created: 'any', for: ['ai', 'author'], priority: ['high', 'medium', 'low'] },
  },
  // Added 2026-11-05, Story Planner M1 (ADR 0003, additive within v1): one causal link between two scenes, under planning/links/. Never story text or canon.
  link: {
    prefix: 'note',
    required: ['slug', 'from', 'to', 'relation'],
    fields: {
      slug: 'slug', from: 'str', to: 'str',
      relation: ['therefore', 'but', 'enables', 'reveals', 'motivates', 'prevents', 'foreshadows', 'pays_off', 'parallel', 'other'],
      branch: 'str', created: 'any',
    },
  },
  // Added 2026-11-05, Story Planner M1 (ADR 0003, additive within v1): the planning sidecar of one scene, under planning/scene-plans/. Never story text or canon.
  'scene-plan': {
    prefix: 'note',
    required: ['scene'],
    fields: {
      scene: 'str', goal: 'str', opposition: 'str', conflict: 'str', turn: 'str', outcome: 'str', consequence: 'str', stakes: 'str',
      emotional_start: 'str', emotional_end: 'str', purpose: 'str', characters: 'list',
    },
  },
  // Added 2026-11-05, Story Planner M2 (ADR 0003, additive within v1): the book-level story plan, one file at planning/story.md. Never story text or canon.
  'story-plan': {
    prefix: 'note',
    required: [],
    fields: { premise: 'str', logline: 'str', theme_question: 'str', central_conflict: 'str', protagonist_goal: 'str', stakes: 'str', protagonist: 'str', primary_structure: 'str' },
  },
  // Added 2026-11-06, Story Planner M3 (ADR 0003, additive within v1): the arc of one character in one book, under planning/arcs/. `character` is an entry id. Never story text or canon.
  arc: {
    prefix: 'note',
    required: ['slug', 'character'],
    fields: {
      slug: 'slug', character: 'str', arc_type: ['positive', 'negative', 'flat', 'custom'],
      want: 'str', need: 'str', false_belief: 'str', fear: 'str', wound: 'str', start_state: 'str', end_state: 'str', milestones: 'list',
    },
  },
  // Added 2026-11-06, Story Planner M4 (ADR 0003, additive within v1): a story structure with its beat sheet, under planning/structures/. Never story text or canon.
  structure: {
    prefix: 'note',
    required: ['slug', 'name'],
    fields: { slug: 'slug', name: 'str', template: 'str', template_version: 'int', beats: 'list' },
  },
  // Added 2026-11-06, Story Planner M5 (ADR 0003, additive within v1): how two Codex entries relate, with scene-by-scene developments, under planning/relationships/. `a` and `b` are entry ids. Never story text or canon.
  relationship: {
    prefix: 'note',
    required: ['slug', 'a', 'b'],
    fields: { slug: 'slug', a: 'str', b: 'str', baseline: 'str', end_state: 'str', developments: 'list' },
  },
  // Added 2026-11-06, Story Planner M7 (ADR 0003, additive within v1): one synopsis of the whole book, under planning/synopses/. The body is the author's own text. `basis` is the sha256 of the extracted text last reviewed. Never canon.
  synopsis: {
    prefix: 'note',
    required: ['slug', 'type'],
    fields: {
      slug: 'slug', type: ['premise', 'logline', 'elevator-pitch', 'short', 'one-page', 'long', 'chapter-treatment', 'custom'],
      name: 'str', target_words: 'int1', basis: 'str', created: 'any',
    },
  },
  // Added 2026-11-06, Story Planner M8 (ADR 0003, additive within v1): one fact the reader or a character learns, under planning/clues/. `planted` and `revealed` are scene ids; `knowers` is a list of { who, scene, how?, reliable? }. Never canon.
  clue: {
    prefix: 'note',
    required: ['slug', 'fact'],
    fields: {
      slug: 'slug', fact: 'str', kind: ['clue', 'reveal', 'secret'], planted: 'list', revealed: 'str', red_herring: 'bool', knowers: 'list', created: 'any',
    },
  },
  doc: {
    prefix: 'note',
    required: ['title'],
    // M12 W2 (additive within v1): a workspace doc (planning/workspace/, planning/state/chapter-NN/, planning/development/) says which kind it is; `chapter` is the state doc's chapter.
    fields: { title: 'str', locked: 'bool', workspace: ['book', 'style', 'state', 'other'], chapter: 'int' },
  },
  // Added v3 Phase 9 M4 (ADR 0012, additive within v1): one edition of the book, under publish/editions/. The body is notes. Never story text.
  edition: {
    prefix: 'note',
    required: ['slug', 'name', 'format'],
    fields: { slug: 'slug', name: 'str', format: ['print', 'ebook', 'hardcover'], primary: 'bool', isbn: 'str', version: 'str', interior: 'map', include: 'map', cover: 'str', distribution: 'map', created: 'any' },
  },
  // Added v3 Phase 9 M3 (additive within v1): a story decision with its alternatives, under planning/decisions/. The body is the rationale. Never story text or canon.
  decision: {
    prefix: 'note',
    required: ['slug', 'title', 'status'],
    fields: { slug: 'slug', title: 'str', question: 'str', status: ['open', 'decided'], alternatives: 'list', chosen: 'str', implications: 'list', links: 'list', created: 'any' },
  },
  // Added v3 Phase 9 M2 (additive within v1): a named editorial pass, under planning/passes/. `items` are review refs (REVIEW_REF_RE). Never story text or canon.
  pass: {
    prefix: 'note',
    required: ['slug', 'title', 'status'],
    fields: { slug: 'slug', title: 'str', status: ['active', 'done'], goals: 'list', chapters_reviewed: 'list', items: 'list', created: 'any' },
  },
  // Added v3 Phase 9 M2 (additive within v1): the book's deferred review items, one file at planning/review/deferred.md. Never story text or canon.
  'review-state': {
    prefix: 'note',
    required: [],
    fields: { deferred: 'list' },
  },
  research: {
    prefix: 'note',
    required: ['title'],
    // stage, priority: v3 Phase 9 M1 (additive within v1); they mean something only on a note tagged `idea`.
    fields: { title: 'str', tags: 'list', canon: 'bool', sources: 'list', links: 'list', stage: ['idea', 'explore', 'refine', 'decide'], priority: ['high', 'medium', 'low'] },
  },
  source: {
    prefix: 'note',
    required: ['cite_key', 'title'],
    fields: {
      cite_key: 'str', title: 'str', type: 'any', author: 'any', year: 'any', publisher: 'any',
      url: 'any', accessed: 'any', locator: 'any',
    },
  },
};

// Added 2026-11-02, M07-J01 (additive within v1): `labels` on book/series (definitions) and on documents (names).
for (const k of ['series', 'universe', 'book', 'act', 'chapter', 'scene', 'entry', 'thread', 'event', 'doc', 'task', 'pass', 'decision']) KINDS[k].fields.labels = 'list';

// Added 2026-12-01, engine integration J1 (ADR 0017, additive within v1): the optional `ai_made: { run, at, sha256 }` mark. Typed `any` here: a malformed value is W323 (see checkFields), never E102.
for (const k of ['scene', 'entry', 'thread', 'event', 'structure', 'arc', 'clue', 'relationship', 'synopsis', 'scene-plan', 'story-plan']) KINDS[k].fields.ai_made = 'any';

/** Kinds of a typed field in a codex type file (spec 5.1). */
export const FIELD_KINDS = ['text', 'number', 'date', 'link', 'choice', 'list'];
const LABEL_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

/** List-valued reference fields whose items must be strings. */
const STRING_LIST_FIELDS = new Set([
  'characters', 'locations', 'plot_threads', 'events', 'setup', 'develop', 'payoff', 'scenes', 'sources', 'links', 'fields',
]);

/**
 * Event `state` vocabulary (spec 6.2): what each `event` word needs as `value`.
 * 'none' = value must be absent; 'link' = a slug (holder may also be ""); 'fact' = a slug-shaped fact key.
 */
export const STATE_EVENTS = {
  died: 'none', revived: 'none', destroyed: 'none', lost: 'none', found: 'none',
  holder: 'link', location: 'link', learns: 'fact', knows: 'fact',
};

/** M12 W4: the words a continuity settings file may give a rule's severity. */
export const SETTINGS_SEVERITIES = ['error', 'warning', 'info', 'off'];

/** M12 chapter cast: the roles a scene's `cast` items may give an entry. At most one `pov` per scene. */
export const CAST_ROLES = ['pov', 'appears', 'mentioned'];

/** Exception fingerprint shape (spec 6.4). */
export const FINGERPRINT_RE = /^[a-z0-9]{2,4}-[0-9a-f]{16}$/;

/**
 * Is `value` an ISBN-10 or ISBN-13, with or without hyphens or spaces, and is its check digit right? (v3 Phase 4, additive within v1.)
 * @param {any} value
 */
export function isValidIsbn(value) {
  if (typeof value !== 'string') return false;
  const s = value.trim();
  if (!/^[0-9X -]+$/i.test(s) || s.includes('--')) return false;
  const compact = s.replace(/[ -]/g, '').toUpperCase();
  if (compact.length === 10) {
    if (!/^[0-9]{9}[0-9X]$/.test(compact)) return false;
    let sum = 0;
    for (let i = 0; i < 10; i++) sum += (compact[i] === 'X' ? 10 : Number(compact[i])) * (10 - i);
    return sum % 11 === 0;
  }
  if (compact.length === 13) {
    if (!/^[0-9]{13}$/.test(compact)) return false;
    let sum = 0;
    for (let i = 0; i < 13; i++) sum += Number(compact[i]) * (i % 2 === 0 ? 1 : 3);
    return sum % 10 === 0;
  }
  return false;
}

/** Longest `edition` text, in characters. */
export const EDITION_MAX = 80;
/** v3 Phase 9 M1: the longest `draft_version` (one line). */
export const DRAFT_VERSION_MAX = 32;
/** v3 Phase 9 M1: the fixed milestone stages of a book, in order. */
export const MILESTONE_KEYS = ['outline', 'first_draft', 'revision', 'beta_read', 'final_edit', 'publish'];
/** v3 Phase 9 M2: a review item: a suggestion id, a task id or a continuity fingerprint, with its source. */
export const REVIEW_REF_RE = /^(suggestion|task|continuity):[A-Za-z0-9_-]{1,80}$/;
/** v3 Phase 9 M2: limits of an editorial pass and of the deferred list. */
/** v3 Phase 9 M3: limits of decisions, entry facts and states, and inspiration notes. */
export const M3_LIMITS = Object.freeze({ alternatives: 20, altKey: 40, altText: 300, altNote: 1000, question: 500, implications: 30, implication: 300, links: 100, facts: 100, factText: 500, states: 50, stateName: 80, stateNote: 500, caption: 300, tags: 30 });
/** v3 Phase 9 M4 (ADR 0012): edition formats, include lists and limits. */
export const EDITION_FORMATS = Object.freeze(['print', 'ebook', 'hardcover']);
export const EDITION_FRONT = Object.freeze(['title', 'copyright', 'dedication']);
export const EDITION_BACK = Object.freeze(['about-author']);
export const EDITION_STATUSES = Object.freeze(['outline', 'drafting', 'revised', 'final']);
export const EDITION_LIMITS = Object.freeze({ name: 80, version: 80, bisac: 10, keywords: 50, keyword: 100, publisher: 200, amountMax: 100000 });
export const BISAC_RE = /^[A-Z]{3}[0-9]{6}$/;
export const CURRENCY_RE = /^[A-Z]{3}$/;
export const PASS_LIMITS = Object.freeze({ title: 120, goals: 30, goalText: 200, chapters: 1000, items: 2000, deferred: 2000 });
const MILESTONE_FIELDS = ['done', 'done_at', 'target'];

/**
 * The milestone map of book.md: only the fixed keys, each { done: bool, done_at?: YYYY-MM-DD, target?: YYYY-MM-DD }.
 * @param {Record<string, any>} m @param {string} file @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
function checkMilestones(m, file, add) {
  for (const [key, v] of Object.entries(m)) {
    const loc = `milestones.${key}`;
    if (!MILESTONE_KEYS.includes(key)) {
      add('E102', file, loc, `milestone must be one of ${MILESTONE_KEYS.join(', ')}`);
      continue;
    }
    if (!isPlainMap(v)) {
      add('E102', file, loc, 'milestone must be a mapping with done, and optionally done_at and target');
      continue;
    }
    if (typeof v.done !== 'boolean') add('E102', file, `${loc}.done`, 'done must be true or false');
    for (const k of ['done_at', 'target']) {
      if (isAbsent(v[k])) continue;
      if (!(typeof v[k] === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v[k]) && isIsoDate(v[k]))) add('E102', file, `${loc}.${k}`, `${k} must be a date YYYY-MM-DD`);
    }
    for (const k of Object.keys(v)) {
      if (!MILESTONE_FIELDS.includes(k)) add('E102', file, `${loc}.${k}`, 'unknown milestone key');
    }
  }
}

/** @param {any} v */
const isInt =(v) => typeof v === 'number' && Number.isInteger(v);
/** @param {any} v */
const isPlainMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** @param {any} v */
const isAbsent = (v) => v === undefined || v === null;

/**
 * @param {any} value
 * @param {any} type
 * @returns {string|null} problem description, or null if the value is fine
 */
function typeProblem(value, type) {
  if (Array.isArray(type)) {
    return typeof value === 'string' && type.includes(value) ? null : `must be one of ${type.join(', ')}`;
  }
  switch (type) {
    case 'str': return typeof value === 'string' ? null : 'must be a string';
    case 'slug': return isValidSlug(value) ? null : 'must be a slug (a-z, 0-9, single hyphens, 1-60 chars)';
    case 'int': return isInt(value) && value >= 0 ? null : 'must be an integer >= 0';
    case 'int1': return isInt(value) && value >= 1 ? null : 'must be an integer >= 1';
    case 'num': return typeof value === 'number' && Number.isFinite(value) ? null : 'must be a number';
    case 'bool': return typeof value === 'boolean' ? null : 'must be true or false';
    case 'list': return Array.isArray(value) ? null : 'must be a list';
    case 'map': return isPlainMap(value) ? null : 'must be a mapping';
    case 'hex': return typeof value === 'string' && /^#[0-9A-Fa-f]{6}$/.test(value) ? null : 'must be a colour like "#3A5F7D"';
    default: return null;
  }
}

/** Event `date` (spec 6.2): "" or ISO YYYY, YYYY-MM, YYYY-MM-DD with a real month and day. A bare 4-digit integer is a year. @param {any} v */
export function isIsoDate(v) {
  if (typeof v === 'number') return Number.isInteger(v) && v >= 1000 && v <= 9999;
  if (typeof v !== 'string') return false;
  if (v === '') return true;
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/.exec(v);
  if (!m) return false;
  const month = m[2] === undefined ? 1 : Number(m[2]);
  if (month < 1 || month > 12) return false;
  if (m[3] === undefined) return true;
  const year = Number(m[1]);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  return Number(m[3]) >= 1 && Number(m[3]) <= days;
}

/**
 * True when a front-matter path leaves the book root or is absolute.
 * @param {string} p
 */
export function escapesRoot(p) {
  const s = p.replace(/\\/g, '/');
  if (s.startsWith('/') || /^[A-Za-z]:/.test(s)) return true;
  const n = path.posix.normalize(s);
  return n === '..' || n.startsWith('../');
}

/**
 * Event `state` items (spec 6.2): E102 for shape problems. Whether slugs resolve (E301, E302) is checked with the links.
 * @param {any[]} state
 * @param {string} file
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
function checkState(state, file, add) {
  state.forEach((item, i) => {
    if (!isPlainMap(item)) {
      add('E102', file, `state[${i}]`, 'state item must be a mapping with slug, event and value');
      return;
    }
    if (typeof item.slug !== 'string') add('E102', file, `state[${i}].slug`, 'state item needs a string slug');
    if (typeof item.event !== 'string' || !Object.hasOwn(STATE_EVENTS, item.event)) {
      add('E102', file, `state[${i}].event`, `event must be one of ${Object.keys(STATE_EVENTS).join(', ')}`);
      return;
    }
    const need = STATE_EVENTS[item.event];
    const has = !isAbsent(item.value);
    if (item.fact !== undefined) {
      if (need !== 'fact') add('E102', file, `state[${i}].fact`, `${item.event} takes no fact wording`);
      else if (typeof item.fact !== 'string' || item.fact.trim() === '' || /[\x00-\x1f\x7f]/.test(item.fact)) add('E102', file, `state[${i}].fact`, 'fact must be one line of text');
    }
    if (need === 'none') {
      if (has) add('E102', file, `state[${i}].value`, `${item.event} takes no value`);
    } else if (!has) {
      add('E102', file, `state[${i}].value`, `${item.event} needs a value`);
    } else if (typeof item.value !== 'string') {
      add('E102', file, `state[${i}].value`, 'value must be a string');
    } else if (need === 'fact' && !isValidSlug(item.value)) {
      add('E102', file, `state[${i}].value`, 'fact key must be slug-shaped (a-z, 0-9, single hyphens)');
    } else if (item.event === 'location' && item.value === '') {
      add('E102', file, `state[${i}].value`, 'location needs a location slug');
    }
  });
}

/**
 * Scene `cast` items (M12): E102 for shape problems and for a second pov. Whether `entry` resolves (E301, E302) is checked with the links.
 * @param {any[]} cast
 * @param {string} file
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
function checkCast(cast, file, add) {
  let pov = 0;
  cast.forEach((item, i) => {
    if (!isPlainMap(item)) {
      add('E102', file, `cast[${i}]`, 'cast item must be a mapping with entry and role');
      return;
    }
    if (typeof item.entry !== 'string' || item.entry.trim() === '') add('E102', file, `cast[${i}].entry`, 'cast item needs an entry id or slug');
    if (typeof item.role !== 'string' || !CAST_ROLES.includes(item.role)) add('E102', file, `cast[${i}].role`, `role must be one of ${CAST_ROLES.join(', ')}`);
    else if (item.role === 'pov' && ++pov === 2) add('E102', file, `cast[${i}].role`, 'a scene has at most one pov in its cast');
  });
}

/**
 * Labels (spec 3.4): book.md / series.md define them as a list of { name, color }; documents name them as a list of strings.
 * @param {{kind:string, file:string, fm:any}} doc
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
function checkLabels(doc, add) {
  const { fm, file } = doc;
  if (doc.kind === 'book' || doc.kind === 'series' || doc.kind === 'universe') {
    const seen = new Set();
    fm.labels.forEach((l, i) => {
      if (!isPlainMap(l)) {
        add('E102', file, `labels[${i}]`, 'label must be a mapping with name and color');
        return;
      }
      if (typeof l.name !== 'string' || l.name.trim() === '') add('E102', file, `labels[${i}].name`, 'label name must be a non-empty string');
      else {
        const key = l.name.trim().toLowerCase();
        if (seen.has(key)) add('E102', file, `labels[${i}].name`, `label name ${l.name} is used twice (names compare case-insensitively)`);
        seen.add(key);
      }
      if (typeof l.color !== 'string' || !LABEL_COLOR_RE.test(l.color)) add('E102', file, `labels[${i}].color`, 'label color must be a quoted colour like "#3A5F7D"');
    });
  } else {
    fm.labels.forEach((l, i) => {
      if (typeof l !== 'string') add('E102', file, `labels[${i}]`, 'list item must be a string');
    });
  }
}

/**
 * Type file `fields` items (spec 5.1): a string label, or { label, kind, choices? }. E102 at `fields[i]`.
 * @param {any[]} items @param {string} file
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
function checkTypeFields(items, file, add) {
  const isStrings = (v) => Array.isArray(v) && v.every((c) => typeof c === 'string');
  items.forEach((item, i) => {
    const loc = `fields[${i}]`;
    if (typeof item === 'string') return;
    if (!isPlainMap(item) || typeof item.label !== 'string' || item.label.trim() === '') {
      add('E102', file, loc, 'field must be a string label or a mapping with label, kind and optional choices');
    } else if (typeof item.kind !== 'string' || !FIELD_KINDS.includes(item.kind)) {
      add('E102', file, loc, `field kind must be one of ${FIELD_KINDS.join(', ')}`);
    } else if (item.kind === 'choice' && !(isStrings(item.choices) && item.choices.length > 0)) {
      add('E102', file, loc, 'a choice field needs choices: a non-empty list of strings');
    } else if (item.choices !== undefined && item.choices !== null && !isStrings(item.choices)) {
      add('E102', file, loc, 'choices must be a list of strings');
    }
  });
}

export const GOAL_KINDS = ['words', 'scenes', 'chapters', 'minutes'];
export const GOAL_PERIODS = ['day', 'week', 'month', 'total'];
export const TASK_SOURCE_KINDS = ['continuity', 'check', 'manual'];

/**
 * Goals (M07-J02 section 1): every item is a mapping with id, kind, target (>= 1) and period; `due` only with period total (ISO date); `scope` a string.
 * E102 at `goals[i].<key>`. Whether `scope` resolves (E301) is checked with the book's documents.
 * @param {any[]} items @param {string} file
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
function checkGoals(items, file, add) {
  const seen = new Set();
  items.forEach((g, i) => {
    const at = (k) => `goals[${i}].${k}`;
    if (!isPlainMap(g)) {
      add('E102', file, `goals[${i}]`, 'goal must be a mapping with id, kind, target and period');
      return;
    }
    if (typeof g.id !== 'string' || g.id === '') add('E102', file, at('id'), 'goal id must be a non-empty string');
    else {
      if (seen.has(g.id)) add('E102', file, at('id'), `goal id ${g.id} is used twice`);
      seen.add(g.id);
    }
    if (typeof g.kind !== 'string' || !GOAL_KINDS.includes(g.kind)) add('E102', file, at('kind'), `kind must be one of ${GOAL_KINDS.join(', ')}`);
    if (!isInt(g.target) || g.target < 1) add('E102', file, at('target'), 'target must be an integer >= 1');
    if (typeof g.period !== 'string' || !GOAL_PERIODS.includes(g.period)) add('E102', file, at('period'), `period must be one of ${GOAL_PERIODS.join(', ')}`);
    if (!isAbsent(g.due)) {
      if (g.period !== 'total') add('E102', file, at('due'), 'due is only for a goal with period total');
      else if (!isDueDate(g.due)) add('E102', file, at('due'), 'due must be an ISO date: YYYY-MM-DD');
    }
    if (!isAbsent(g.scope) && (typeof g.scope !== 'string' || g.scope === '')) add('E102', file, at('scope'), 'scope must be a chapter or act ID');
  });
}

/** A goal `due` value: a YYYY-MM-DD string (YAML may have read an unquoted date as a string already; this parser keeps it a string). @param {any} v */
const isDueDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && isIsoDate(v);

/**
 * Task shape (M07-J02 section 4): `source` { kind, code?, fingerprint? }, `targets` a list of { id, line?, quote?, sha256? }.
 * E102 at `source.<key>` / `targets[i].<key>`.
 * @param {{fm:any, file:string}} doc
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
const ONE_LINE_BAD = /[\x00-\x1f\x7f]/;
/** @param {unknown} v @param {number} max a one-line string of 1..max characters */
const isLine = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max && !ONE_LINE_BAD.test(v);

/** v3 Phase 9 M4 (ADR 0012): an edition's name, isbn, version, interior (the preferences.interior rules), include lists, cover and distribution. */
function checkEdition(doc, add) {
  const { fm, file } = doc;
  const L = EDITION_LIMITS;
  if (typeof fm.name === 'string' && !isLine(fm.name, L.name)) add('E102', file, 'name', `name must be one line of 1 to ${L.name} characters`);
  if (!isAbsent(fm.isbn) && !isValidIsbn(fm.isbn)) add('E102', file, 'isbn', 'isbn must be a valid ISBN-10 or ISBN-13 (the check digit must match; hyphens are fine)');
  if (!isAbsent(fm.version) && !isLine(fm.version, L.version)) add('E102', file, 'version', `version must be one line of 1 to ${L.version} characters`);
  if (isPlainMap(fm.interior)) {
    for (const p of preferenceProblems('interior', fm.interior)) add('E102', file, p.location, p.message);
  }
  if (isPlainMap(fm.include)) {
    for (const [k, v] of Object.entries(fm.include)) {
      const allowed = k === 'front' ? EDITION_FRONT : k === 'back' ? EDITION_BACK : k === 'exclude_statuses' ? EDITION_STATUSES : null;
      if (!allowed) {
        add('E102', file, `include.${k}`, `unknown include setting ${k} (front, back, exclude_statuses)`);
        continue;
      }
      if (!Array.isArray(v) || v.some((x) => !allowed.includes(x)) || new Set(v).size !== v.length) add('E102', file, `include.${k}`, `${k} must be a list of distinct values from ${allowed.join(', ')}`);
    }
  }
  if (!isAbsent(fm.cover) && !(typeof fm.cover === 'string' && fm.cover.startsWith('assets/') && fm.cover.length <= 300)) add('E102', file, 'cover', 'cover must be a path under assets/');
  if (isPlainMap(fm.distribution)) {
    const d = fm.distribution;
    for (const k of Object.keys(d)) {
      if (!['bisac', 'keywords', 'price', 'publication_date', 'publisher'].includes(k)) add('E102', file, `distribution.${k}`, `unknown distribution setting ${k}`);
    }
    if (!isAbsent(d.bisac) && !(Array.isArray(d.bisac) && d.bisac.length <= L.bisac && d.bisac.every((c) => typeof c === 'string' && BISAC_RE.test(c)))) add('E102', file, 'distribution.bisac', `bisac must be a list of at most ${L.bisac} codes like FIC009000`);
    if (!isAbsent(d.keywords) && !(Array.isArray(d.keywords) && d.keywords.length <= L.keywords && d.keywords.every((w) => isLine(w, L.keyword)))) add('E102', file, 'distribution.keywords', `keywords must be a list of at most ${L.keywords} one-line keywords of 1 to ${L.keyword} characters`);
    if (!isAbsent(d.price)) {
      const p = d.price;
      const ok = isPlainMap(p) && Object.keys(p).every((k) => k === 'amount' || k === 'currency') && typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount >= 0 && p.amount <= L.amountMax && Math.round(p.amount * 100) === p.amount * 100 && typeof p.currency === 'string' && CURRENCY_RE.test(p.currency);
      if (!ok) add('E102', file, 'distribution.price', 'price must be { amount (0 or more, at most 2 decimals), currency (3 capital letters, e.g. USD) }');
    }
    if (!isAbsent(d.publication_date) && !isDueDate(d.publication_date)) add('E102', file, 'distribution.publication_date', 'publication_date must be a date YYYY-MM-DD');
    if (!isAbsent(d.publisher) && !isLine(d.publisher, L.publisher)) add('E102', file, 'distribution.publisher', `publisher must be one line of 1 to ${L.publisher} characters`);
  }
}

/**
 * v3 Phase 9 M4 (ADR 0012): across one book's live edition files, slugs are unique and exactly one is primary.
 * @param {{file:string, kind:string, archived:boolean, fm:any}[]} docs
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
export function checkEditions(docs, add) {
  const eds = docs.filter((d) => d.kind === 'edition' && !d.archived);
  if (eds.length === 0) return;
  const bySlug = new Map();
  for (const d of eds) if (typeof d.fm.slug === 'string') bySlug.set(d.fm.slug, [...(bySlug.get(d.fm.slug) ?? []), d]);
  for (const [slug, list] of bySlug) if (list.length > 1) for (const d of list) add('E102', d.file, 'slug', `edition slug ${slug} is used twice`);
  const primaries = eds.filter((d) => d.fm.primary === true);
  if (primaries.length === 0) for (const d of eds) add('E102', d.file, 'primary', 'exactly one edition must be primary; none is');
  if (primaries.length > 1) for (const d of primaries) add('E102', d.file, 'primary', 'exactly one edition must be primary; more than one is');
}

/** v3 Phase 9 M3: alternatives [{ key (slug), text, note? }] with unique keys; chosen names one of them; decided needs a choice. */
function checkDecision(doc, add) {
  const { fm, file } = doc;
  if (fm.question !== undefined && fm.question !== null && !(typeof fm.question === 'string' && fm.question.length <= M3_LIMITS.question)) add('E102', file, 'question', `question must be text of at most ${M3_LIMITS.question} characters`);
  const keys = new Set();
  if (Array.isArray(fm.alternatives)) {
    if (fm.alternatives.length > M3_LIMITS.alternatives) add('E102', file, 'alternatives', `at most ${M3_LIMITS.alternatives} alternatives`);
    fm.alternatives.forEach((a, i) => {
      if (!isPlainMap(a)) {
        add('E102', file, `alternatives[${i}]`, 'alternative must be a mapping with key and text');
        return;
      }
      if (typeof a.key !== 'string' || a.key.length > M3_LIMITS.altKey || !isValidSlug(a.key)) add('E102', file, `alternatives[${i}].key`, 'key must be a slug (a-z, 0-9, hyphens)');
      else if (keys.has(a.key)) add('E102', file, `alternatives[${i}].key`, `key ${a.key} is used twice`);
      else keys.add(a.key);
      if (!isLine(a.text, M3_LIMITS.altText)) add('E102', file, `alternatives[${i}].text`, `text must be one line of 1 to ${M3_LIMITS.altText} characters`);
      if (!isAbsent(a.note) && !(typeof a.note === 'string' && a.note.length <= M3_LIMITS.altNote)) add('E102', file, `alternatives[${i}].note`, `note must be text of at most ${M3_LIMITS.altNote} characters`);
    });
  }
  if (typeof fm.chosen === 'string' && fm.chosen !== '' && !keys.has(fm.chosen)) add('E102', file, 'chosen', 'chosen must be the key of one of the alternatives');
  if (fm.status === 'decided' && (typeof fm.chosen !== 'string' || fm.chosen === '')) add('E102', file, 'chosen', 'a decided decision needs a chosen alternative');
  if (Array.isArray(fm.implications)) {
    if (fm.implications.length > M3_LIMITS.implications) add('E102', file, 'implications', `at most ${M3_LIMITS.implications} implications`);
    fm.implications.forEach((t, i) => {
      if (!isLine(t, M3_LIMITS.implication)) add('E102', file, `implications[${i}]`, `implication must be one line of 1 to ${M3_LIMITS.implication} characters`);
    });
  }
  if (Array.isArray(fm.links)) {
    if (fm.links.length > M3_LIMITS.links) add('E102', file, 'links', `at most ${M3_LIMITS.links} links`);
    fm.links.forEach((l, i) => {
      if (typeof l !== 'string' || l === '' || l.length > 120 || ONE_LINE_BAD.test(l)) add('E102', file, `links[${i}]`, 'link must be an id or slug');
    });
  }
}

/** v3 Phase 9 M3: facts [{ text, scene? }], states [{ name, from?, to?, note? }] (from/to: chapter ids). */
function checkEntryM3(doc, add) {
  const { fm, file } = doc;
  if (Array.isArray(fm.facts)) {
    if (fm.facts.length > M3_LIMITS.facts) add('E102', file, 'facts', `at most ${M3_LIMITS.facts} facts`);
    fm.facts.forEach((f, i) => {
      if (!isPlainMap(f) || !isLine(f.text, M3_LIMITS.factText)) add('E102', file, `facts[${i}].text`, `fact text must be one line of 1 to ${M3_LIMITS.factText} characters`);
      else if (!isAbsent(f.scene) && !isValidId(f.scene, 'scene')) add('E102', file, `facts[${i}].scene`, 'scene must be a scene id');
    });
  }
  if (Array.isArray(fm.states)) {
    if (fm.states.length > M3_LIMITS.states) add('E102', file, 'states', `at most ${M3_LIMITS.states} states`);
    fm.states.forEach((st, i) => {
      if (!isPlainMap(st) || !isLine(st.name, M3_LIMITS.stateName)) {
        add('E102', file, `states[${i}].name`, `state name must be one line of 1 to ${M3_LIMITS.stateName} characters`);
        return;
      }
      for (const k of ['from', 'to']) if (!isAbsent(st[k]) && !isValidId(st[k], 'chap')) add('E102', file, `states[${i}].${k}`, `${k} must be a chapter id`);
      if (!isAbsent(st.note) && !(typeof st.note === 'string' && st.note.length <= M3_LIMITS.stateNote)) add('E102', file, `states[${i}].note`, `note must be text of at most ${M3_LIMITS.stateNote} characters`);
    });
  }
  if (Array.isArray(fm.images)) {
    if (fm.images.length > 50) add('E102', file, 'images', 'at most 50 images');
    fm.images.forEach((im, i) => {
      if (!isPlainMap(im) || typeof im.path !== 'string' || im.path === '') {
        add('E102', file, `images[${i}].path`, 'image path must be a book-relative path');
        return;
      }
      if (escapesRoot(im.path)) add('E103', file, `images[${i}].path`, `path escapes the book root: ${im.path}`);
      if (!isAbsent(im.caption) && !(typeof im.caption === 'string' && im.caption.length <= 200 && !ONE_LINE_BAD.test(im.caption))) add('E102', file, `images[${i}].caption`, 'caption must be one line of at most 200 characters');
    });
  }
}

/** v3 Phase 9 M3: an inspiration note's caption (one line), tags (words) and links (ids or slugs). */
function checkAssetNoteM3(doc, add) {
  const { fm, file } = doc;
  if (!isAbsent(fm.caption) && !(typeof fm.caption === 'string' && fm.caption.length <= M3_LIMITS.caption && !ONE_LINE_BAD.test(fm.caption))) add('E102', file, 'caption', `caption must be one line of at most ${M3_LIMITS.caption} characters`);
  if (Array.isArray(fm.tags)) {
    if (fm.tags.length > M3_LIMITS.tags) add('E102', file, 'tags', `at most ${M3_LIMITS.tags} tags`);
    fm.tags.forEach((t, i) => {
      if (!isLine(t, 40)) add('E102', file, `tags[${i}]`, 'tag must be one line of 1 to 40 characters');
    });
  }
  if (Array.isArray(fm.links)) {
    fm.links.forEach((l, i) => {
      if (typeof l !== 'string' || l === '' || l.length > 120 || ONE_LINE_BAD.test(l)) add('E102', file, `links[${i}]`, 'link must be an id or slug');
    });
  }
}

/** v3 Phase 9 M2: goals [{ text, done }], chapters_reviewed [chapter ids], items [review refs], a one-line title within limits. */
function checkPass(doc, add) {
  const { fm, file } = doc;
  if (typeof fm.title === 'string' && (fm.title.length > PASS_LIMITS.title || /[\x00-\x1f\x7f]/.test(fm.title))) add('E102', file, 'title', `title must be one line of at most ${PASS_LIMITS.title} characters`);
  if (Array.isArray(fm.goals)) {
    if (fm.goals.length > PASS_LIMITS.goals) add('E102', file, 'goals', `a pass has at most ${PASS_LIMITS.goals} goals`);
    fm.goals.forEach((g, i) => {
      if (!isPlainMap(g) || typeof g.text !== 'string' || g.text.trim() === '' || g.text.length > PASS_LIMITS.goalText || /[\x00-\x1f\x7f]/.test(g.text)) add('E102', file, `goals[${i}].text`, `goal text must be one line of 1 to ${PASS_LIMITS.goalText} characters`);
      else if (typeof g.done !== 'boolean') add('E102', file, `goals[${i}].done`, 'done must be true or false');
    });
  }
  if (Array.isArray(fm.chapters_reviewed)) {
    if (fm.chapters_reviewed.length > PASS_LIMITS.chapters) add('E102', file, 'chapters_reviewed', `at most ${PASS_LIMITS.chapters} chapters`);
    fm.chapters_reviewed.forEach((c, i) => {
      if (!isValidId(c, 'chap')) add('E102', file, `chapters_reviewed[${i}]`, 'must be a chapter id (chap_ and a 26-character ULID)');
    });
  }
  if (Array.isArray(fm.items)) {
    if (fm.items.length > PASS_LIMITS.items) add('E102', file, 'items', `at most ${PASS_LIMITS.items} items`);
    fm.items.forEach((r, i) => {
      if (typeof r !== 'string' || !REVIEW_REF_RE.test(r)) add('E102', file, `items[${i}]`, 'item must look like suggestion:<id>, task:<id> or continuity:<fingerprint>');
    });
  }
}

/** v3 Phase 9 M2: deferred [{ ref, at, by? }]. */
function checkReviewState(doc, add) {
  const { fm, file } = doc;
  if (!Array.isArray(fm.deferred)) return;
  if (fm.deferred.length > PASS_LIMITS.deferred) add('E102', file, 'deferred', `at most ${PASS_LIMITS.deferred} deferred items`);
  fm.deferred.forEach((d, i) => {
    if (!isPlainMap(d)) {
      add('E102', file, `deferred[${i}]`, 'deferred item must be a mapping with ref and at');
      return;
    }
    if (typeof d.ref !== 'string' || !REVIEW_REF_RE.test(d.ref)) add('E102', file, `deferred[${i}].ref`, 'ref must look like suggestion:<id>, task:<id> or continuity:<fingerprint>');
    if (typeof d.at !== 'string' || Number.isNaN(Date.parse(d.at))) add('E102', file, `deferred[${i}].at`, 'at must be a date and time');
    if (!isAbsent(d.by) && typeof d.by !== 'string') add('E102', file, `deferred[${i}].by`, 'by must be a string');
  });
}

function checkTask(doc, add) {
  const { fm, file } = doc;
  if (isPlainMap(fm.source)) {
    const s = fm.source;
    if (typeof s.kind !== 'string' || !TASK_SOURCE_KINDS.includes(s.kind)) add('E102', file, 'source.kind', `source kind must be one of ${TASK_SOURCE_KINDS.join(', ')}`);
    if (!isAbsent(s.code) && typeof s.code !== 'string') add('E102', file, 'source.code', 'source code must be a string');
    if (!isAbsent(s.fingerprint) && (typeof s.fingerprint !== 'string' || !FINGERPRINT_RE.test(s.fingerprint))) {
      add('E102', file, 'source.fingerprint', 'fingerprint must look like cf1-0123456789abcdef');
    }
  }
  if (Array.isArray(fm.targets)) {
    fm.targets.forEach((t, i) => {
      const at = (k) => `targets[${i}].${k}`;
      if (!isPlainMap(t)) {
        add('E102', file, `targets[${i}]`, 'target must be a mapping with id, and optionally line, quote and sha256');
        return;
      }
      if (typeof t.id !== 'string' || t.id === '') add('E102', file, at('id'), 'target id must be a string');
      if (!isAbsent(t.line) && (!isInt(t.line) || t.line < 1)) add('E102', file, at('line'), 'line must be an integer >= 1');
      if (!isAbsent(t.quote) && typeof t.quote !== 'string') add('E102', file, at('quote'), 'quote must be a string');
      if (!isAbsent(t.sha256) && (typeof t.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(t.sha256))) add('E102', file, at('sha256'), 'sha256 must be 64 hex characters');
    });
  }
}

const HUNK_STATUSES = ['pending', 'accepted', 'declined'];
const DIFF_HEADER_RE = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@ (\S+)$/;

/**
 * Suggestion shape (spec 9.3): every hunk is a mapping with id, line, lines and status, and the diff block has a matching `@@ ... @@ <id>`
 * header (with matching line counts) for each. E102 at `hunks[i]` or `body`.
 * @param {{fm:any, body:string, file:string}} doc
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
function checkSuggestion(doc, add) {
  const { fm, file } = doc;
  if (!Array.isArray(fm.hunks)) return;
  const lines = String(doc.body ?? '').split('\n').map((l) => l.replace(/\r$/, ''));
  let open = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (lines[i] === '```diff') {
      open = i;
      break;
    }
  }
  /** @type {Map<string, {lines:number, count:number, minus:number, plus:number}>} */
  const diff = new Map();
  let bad = open < 0 ? 'the diff block is missing' : null;
  if (open >= 0) {
    let close = lines.indexOf('```', open + 1);
    if (close < 0) close = lines.length;
    let cur = null;
    for (const l of lines.slice(open + 1, close)) {
      const m = DIFF_HEADER_RE.exec(l);
      if (m) {
        cur = { lines: Number(m[2]), count: Number(m[4]), minus: 0, plus: 0 };
        diff.set(m[5], cur);
      } else if (cur && l.startsWith('-')) cur.minus++;
      else if (cur && l.startsWith('+')) cur.plus++;
      else if (l !== '') bad ??= `unexpected line in the diff block: ${l.slice(0, 40)}`;
    }
  }
  if (bad) add('E102', file, 'body', bad);
  const seen = new Set();
  fm.hunks.forEach((h, i) => {
    const loc = `hunks[${i}]`;
    if (!isPlainMap(h) || typeof h.id !== 'string' || !isInt(h.line) || h.line < 1 || !isInt(h.lines) || h.lines < 0 || !HUNK_STATUSES.includes(h.status)) {
      add('E102', file, loc, 'hunk must be a mapping with id, line (>= 1), lines (>= 0) and status (pending, accepted or declined)');
      return;
    }
    if (seen.has(h.id)) add('E102', file, loc, `hunk id ${h.id} is used twice`);
    seen.add(h.id);
    const d = diff.get(h.id);
    if (open >= 0 && !d) add('E102', file, loc, `the diff block has no @@ header ending in ${h.id}`);
    else if (d && (d.lines !== h.lines || d.minus !== h.lines || d.count !== d.plus)) add('E102', file, loc, `hunk ${h.id} disagrees with its diff (line counts)`);
  });
  if (open >= 0) for (const id of diff.keys()) if (!seen.has(id)) add('E102', file, 'body', `the diff block names hunk ${id}, which the front matter does not list`);
}

/** `by` (M07-J03): a mapping with a string `name`; `id` is optional but, when present, a string. E102 at `by`. */
function checkBy(by, file, add) {
  if (typeof by.name !== 'string' || by.name.trim() === '' || (by.id !== undefined && typeof by.id !== 'string')) add('E102', file, 'by', 'by must be a mapping with a name (text) and, optionally, an id (text)');
}

/** Comment shape (spec 9.5): `anchor` is { line >= 1, lines >= 1, quote?: text, sha256?: hex }. E102 at `anchor`. */
function checkComment(doc, add) {
  const { fm, file } = doc;
  const a = fm.anchor;
  if (!isPlainMap(a)) return; // a missing or non-mapping anchor is reported by the field table
  if (!isInt(a.line) || a.line < 1 || !isInt(a.lines) || a.lines < 1) add('E102', file, 'anchor', 'anchor needs line (>= 1) and lines (>= 1)');
  else if ((a.quote !== undefined && (typeof a.quote !== 'string' || a.quote.length > 500)) || (a.sha256 !== undefined && (typeof a.sha256 !== 'string' || !/^(?:[0-9a-f]{64})?$/.test(a.sha256)))) {
    add('E102', file, 'anchor', 'anchor quote must be text (at most 500 characters) and sha256 a 64-character hex string');
  }
}

/**
 * Field-level checks for one parsed document: E102, I401, E103.
 * @param {{kind:string, rel:string, file:string, fm:any}} doc
 * @param {{inSeries?:boolean}} ctx
 * @param {(code:string,file:string,loc:string,msg:string)=>void} add
 */
export function checkFields(doc, ctx, add) {
  const spec = KINDS[doc.kind];
  const { fm, file } = doc;

  if (isAbsent(fm.id)) add('E102', file, 'id', 'required field missing');
  else if (!isValidId(fm.id, spec.prefix)) {
    add('E102', file, 'id', `id must be ${spec.prefix}_ followed by a 26-character ULID`);
  }

  const required = [...spec.required];
  if (doc.kind === 'book' && doc.rel === 'book.md' && ctx.inSeries) required.push('series_number');

  for (const key of required) {
    if (isAbsent(fm[key])) add('E102', file, key, 'required field missing');
  }
  for (const [key, type] of Object.entries(spec.fields)) {
    if (isAbsent(fm[key])) continue;
    if (key === 'ai_made') {
      const why = aiMadeProblem(fm.ai_made);
      if (why) add(AI_MADE_WARNING, file, 'ai_made', `ai_made ${why}; the mark is ignored`);
      continue;
    }
    const problem = typeProblem(fm[key], type);
    if (problem) {
      add('E102', file, key, `${key} ${problem}`);
      continue;
    }
    if (type === 'list' && STRING_LIST_FIELDS.has(key) && key !== 'labels' && !(key === 'fields' && doc.kind === 'codex-type')) {
      fm[key].forEach((item, i) => {
        if (typeof item !== 'string') add('E102', file, `${key}[${i}]`, 'list item must be a string');
      });
    }
  }

  if (doc.kind === 'library' && Array.isArray(fm.pen_names)) {
    fm.pen_names.forEach((p, i) => {
      if (!isPlainMap(p)) add('E102', file, `pen_names[${i}]`, 'pen name must be a mapping with name and slug');
      else if (!isValidSlug(p.slug)) add('E102', file, `pen_names[${i}].slug`, 'pen name slug must be a valid slug');
    });
  }
  if (doc.kind === 'universe' && Array.isArray(fm.series)) {
    fm.series.forEach((s, i) => {
      if (!isValidSlug(s)) add('E102', file, `series[${i}]`, 'list item must be a series slug');
    });
  }
  if (doc.kind === 'entry' && Array.isArray(fm.related)) {
    fm.related.forEach((r, i) => {
      if (!isPlainMap(r) || typeof r.to !== 'string') add('E102', file, `related[${i}].to`, 'related item needs a string `to`');
    });
  }

  if (doc.kind === 'book') {
    if (typeof fm.isbn === 'string' && !isValidIsbn(fm.isbn)) add('E102', file, 'isbn', 'isbn must be a valid ISBN-10 or ISBN-13 (the check digit must match; hyphens are fine)');
    if (typeof fm.edition === 'string' && (fm.edition.length > EDITION_MAX || /[\x00-\x1f\x7f]/.test(fm.edition))) add('E102', file, 'edition', `edition must be one line of at most ${EDITION_MAX} characters`);
    if (typeof fm.draft_version === 'string' && (fm.draft_version.length > DRAFT_VERSION_MAX || /[\x00-\x1f\x7f]/.test(fm.draft_version))) add('E102', file, 'draft_version', `draft_version must be one line of at most ${DRAFT_VERSION_MAX} characters`);
    if (isPlainMap(fm.milestones)) checkMilestones(fm.milestones, file, add);
  }

  if ((doc.kind === 'library' || doc.kind === 'book') && fm.preferences !== undefined) checkPreferences(doc, add); // M07-J04
  if (Array.isArray(fm.labels)) checkLabels(doc, add);
  if (doc.kind === 'codex-type' && Array.isArray(fm.fields)) checkTypeFields(fm.fields, file, add);

  if (doc.kind === 'codex-type' && typeof fm.type === 'string' && !/^[a-z]+$/.test(fm.type)) {
    add('E102', file, 'type', 'type must be a lower-case word (a-z)');
  }

  if (doc.kind === 'event' && !isAbsent(fm.date) && !isIsoDate(fm.date)) {
    add('E102', file, 'date', 'date must be "" or an ISO date: YYYY, YYYY-MM or YYYY-MM-DD');
  }

  if (doc.kind === 'event' && Array.isArray(fm.state)) checkState(fm.state, file, add);
  if (doc.kind === 'scene' && Array.isArray(fm.cast)) checkCast(fm.cast, file, add);

  if (doc.kind === 'codex-type' && isPlainMap(fm.values)) {
    for (const [label, words] of Object.entries(fm.values)) {
      if (!Array.isArray(words) || words.some((w) => typeof w !== 'string')) {
        add('E102', file, 'values', `values.${label} must be a list of words`);
      }
    }
  }

  if (doc.kind === 'continuity-settings' && isPlainMap(fm.severity)) {
    for (const [rule, word] of Object.entries(fm.severity)) {
      if (!/^[A-Z]{2}[0-9]+$/.test(rule)) add('E102', file, `severity.${rule}`, 'severity key must be a rule id such as CS1');
      else if (typeof word !== 'string' || !SETTINGS_SEVERITIES.includes(word)) add('E102', file, `severity.${rule}`, `severity must be one of ${SETTINGS_SEVERITIES.join(', ')}`);
    }
  }

  if (doc.kind === 'continuity-exception') {
    if (typeof fm.fingerprint === 'string' && !FINGERPRINT_RE.test(fm.fingerprint)) {
      add('E102', file, 'fingerprint', 'fingerprint must look like cf1-0123456789abcdef');
    }
    if (typeof doc.body === 'string' && doc.body.trim() === '') add('E102', file, 'body', 'the exception needs a written rationale');
  }

  if (doc.kind === 'style-dismissal') {
    if (typeof fm.fingerprint === 'string' && !(FINGERPRINT_RE.test(fm.fingerprint) && fm.fingerprint.startsWith('sty-'))) {
      add('E102', file, 'fingerprint', 'fingerprint must look like sty-0123456789abcdef');
    }
    if (typeof fm.scene === 'string' && !isValidId(fm.scene, 'scene')) add('E102', file, 'scene', 'scene must be scene_ followed by a 26-character ULID');
  }

  if (doc.kind === 'link' && typeof fm.from === 'string' && fm.from === fm.to) add('E211', file, 'to', 'a link cannot point from a scene or beat to itself');
  if (doc.kind === 'relationship' && typeof fm.a === 'string' && fm.a === fm.b) add('E212', file, 'b', 'a relationship needs two different entries');

  if (doc.kind === 'link' && typeof fm.branch === 'string' && (fm.branch.length > 40 || !isValidSlug(fm.branch))) add('E102', file, 'branch', 'branch must be a slug (a-z, 0-9, single hyphens, at most 40 chars)');
  if (doc.kind === 'clue' && typeof fm.fact === 'string' && /[\x00-\x1f\x7f\x85\u2028\u2029]/.test(fm.fact)) add('E102', file, 'fact', 'fact must be a single line');

  if (doc.kind === 'synopsis') {
    if (typeof fm.name === 'string' && /[\r\n]/.test(fm.name)) add('E102', file, 'name', 'name must be a single line');
    if (typeof fm.basis === 'string' && !/^[0-9a-f]{64}$/.test(fm.basis)) add('E102', file, 'basis', 'basis must be 64 lower-case hex characters');
  }

  if (doc.kind === 'suggestion') checkSuggestion(doc, add);
  if (doc.kind === 'comment') checkComment(doc, add);
  if (Object.hasOwn(fm, 'by') && isPlainMap(fm.by) && (doc.kind === 'suggestion' || doc.kind === 'receipt' || doc.kind === 'comment')) checkBy(fm.by, file, add);
  if (doc.kind === 'goals' && Array.isArray(fm.goals)) checkGoals(fm.goals, file, add);
  if (doc.kind === 'task') checkTask(doc, add);
  if (doc.kind === 'pass') checkPass(doc, add);
  if (doc.kind === 'decision') checkDecision(doc, add);
  if (doc.kind === 'edition') checkEdition(doc, add);
  if (doc.kind === 'entry') checkEntryM3(doc, add);
  if (doc.kind === 'asset-note') checkAssetNoteM3(doc, add);
  if (doc.kind === 'review-state') checkReviewState(doc, add);

  for (const key of ['cover', 'image']) {
    if (Object.hasOwn(spec.fields, key) && typeof fm[key] === 'string' && escapesRoot(fm[key])) {
      add('E103', file, key, `path escapes the book root: ${fm[key]}`);
    }
  }

  for (const key of Object.keys(fm)) {
    if (key === 'schema' || key === 'id' || key.startsWith('x-') || Object.hasOwn(spec.fields, key)) continue;
    add('I401', file, key, 'unknown field');
  }
}
