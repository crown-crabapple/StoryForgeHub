// v3 Phase 9 M2: editorial passes (planning/passes/<slug>.md, storyforge.pass/v1) and the deferred review list (planning/review/deferred.md, storyforge.review-state/v1).
// Both are our own planning records, written whole through @storyforge/store (atomic, journaled, a trash copy for Undo). Prose, Codex entries, suggestions, tasks and
// continuity records are never touched: a pass and the deferred list only hold refs (REVIEW_REF_RE) to them.
import path from 'node:path';
import { PASS_LIMITS, REVIEW_REF_RE, extractDocs, validate } from '@storyforge/format';
import { slugify, ulid } from '@storyforge/manuscript';
import { openStore } from '@storyforge/store';
import { parseFrontMatter } from './fm.mjs';

const PASS_DIR = 'planning/passes';
const DEFERRED_FILE = 'planning/review/deferred.md';
const CONTROL_RE = new RegExp(`[\x00-\x1f\x7f]`); // as continuity-exceptions.mjs (the lint rule reads regex literals and plain strings)
const CHAPTER_ID_RE = /^chap_[0-9A-HJKMNP-TV-Z]{26}$/;
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const errKey = (d) => `${d.code}|${d.file}|${d.location ?? ''}`;
/** A one-line text of 1..max characters, trimmed; null when it is not. @param {unknown} v @param {number} max */
const oneLine = (v, max) => (typeof v === 'string' && v.trim() !== '' && v.trim().length <= max && !CONTROL_RE.test(v) ? v.trim() : null);

/**
 * The front matter and body of a pass file. Values that are lists or text are written as JSON (valid YAML flow), so any title or goal text round-trips exactly.
 * @param {{ id: string, slug: string, title: string, status: string, created: string, goals: { text: string, done: boolean }[], chapters_reviewed: string[], items: string[] }} p
 * @param {string} body
 */
function passText(p, body) {
  return [
    '---',
    'schema: storyforge.pass/v1',
    `id: ${p.id}`,
    `slug: ${p.slug}`,
    `title: ${JSON.stringify(p.title)}`,
    `status: ${p.status}`,
    `created: ${JSON.stringify(p.created)}`,
    `goals: ${JSON.stringify(p.goals)}`,
    `chapters_reviewed: ${JSON.stringify(p.chapters_reviewed)}`,
    `items: ${JSON.stringify(p.items)}`,
    '---',
    body,
  ].join('\n');
}

/** @param {{ ref: string, at: string, by?: string }[]} deferred */
const deferredText = (deferred) => ['---', 'schema: storyforge.review-state/v1', `id: note_${ulid()}`, `deferred: ${JSON.stringify(deferred)}`, '---', ''].join('\n');

/**
 * Check and normalise a goals list: [{ text, done }]. @param {unknown} v
 * @returns {{ ok: true, value: { text: string, done: boolean }[] } | { ok: false, message: string }}
 */
function normaliseGoals(v) {
  if (!Array.isArray(v) || v.length > PASS_LIMITS.goals) return { ok: false, message: `goals must be a list of at most ${PASS_LIMITS.goals} { text, done }` };
  const out = [];
  for (const g of v) {
    const text = g && typeof g === 'object' ? oneLine(g.text, PASS_LIMITS.goalText) : null;
    if (text === null) return { ok: false, message: `each goal needs a one-line text of 1 to ${PASS_LIMITS.goalText} characters` };
    if (g.done !== undefined && typeof g.done !== 'boolean') return { ok: false, message: 'goal done must be true or false' };
    out.push({ text, done: g.done === true });
  }
  return { ok: true, value: out };
}

/** @param {unknown} v @param {RegExp} re @param {number} max @param {string} what */
function normaliseRefs(v, re, max, what) {
  if (!Array.isArray(v) || v.length > max || v.some((x) => typeof x !== 'string' || !re.test(x))) return { ok: false, message: `${what} must be a list of at most ${max} valid ids` };
  return { ok: true, value: [...new Set(/** @type {string[]} */ (v))] };
}

/** A pass record from a parsed document, with safe defaults for anything malformed (the validator reports it). @param {any} d */
function passOf(d) {
  const fm = d.fm;
  return {
    id: String(fm.id),
    slug: String(fm.slug),
    title: typeof fm.title === 'string' ? fm.title : String(fm.slug),
    status: fm.status === 'done' ? 'done' : 'active',
    created: fm.created === undefined || fm.created === null ? null : String(fm.created),
    goals: (Array.isArray(fm.goals) ? fm.goals : []).filter((g) => g && typeof g.text === 'string').map((g) => ({ text: g.text, done: g.done === true })),
    chapters_reviewed: (Array.isArray(fm.chapters_reviewed) ? fm.chapters_reviewed : []).filter((c) => typeof c === 'string'),
    items: (Array.isArray(fm.items) ? fm.items : []).filter((r) => typeof r === 'string'),
    path: d.rel,
  };
}

/**
 * @param {{ root: string, afterWrite?: (bookPath: string) => void, reconcile?: (bookPath: string) => Promise<any>, now?: () => number, readValidate?: () => Promise<any> }} p
 */
export function createPassMethods({ root, afterWrite = () => {}, reconcile, now = () => Date.now(), readValidate = () => validate(root) }) {
  const bookRootOf = (book) => (book.path === '' ? root : path.join(root, ...book.path.split('/')));

  // reads use the library's shared, always-fresh validate() result (validate-cache.mjs: dropped on every write and watch event); writes scan the disk themselves
  async function findBook(bookId, cached = false) {
    const result = await (cached ? readValidate() : validate(root));
    const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
    return book ? { book, result } : null;
  }

  /** Run one batch; the store undoes it if the library gained a validation error. */
  async function run(found, store, op, args, fn) {
    const { book, result } = found;
    const known = new Set(result.diagnostics.filter((d) => d.severity === 'error').map(errKey));
    const r = await store.batch(op, args, fn, {
      verify: async () => {
        const fresh = (await validate(root)).diagnostics.filter((d) => d.severity === 'error' && !known.has(errKey(d)));
        if (fresh.length) {
          const err = new Error('the change would introduce new errors');
          /** @type {any} */ (err).diagnostics = fresh;
          throw err;
        }
      },
    });
    if (r.ok) {
      if (reconcile) await reconcile(book.path);
      else afterWrite(book.path);
      return r;
    }
    if (r.code === 'ROLLED_BACK') return fail('ROLLED_BACK', { message: r.message, diagnostics: r.diagnostics ?? [] });
    if (r.code === 'EXISTS') return fail('REFUSED_PATH_TAKEN', { message: 'a file with that name is already there' });
    if (r.code === 'CONFLICT') return fail('CONFLICT', { current: null });
    return fail(r.code, r.message ? { message: r.message } : {});
  }

  const livePasses = (found) => extractDocs(found.result, found.book.path).filter((d) => d.kind === 'pass' && !d.archived);

  /** Every live pass of the book, newest first by created then title. Null for an unknown book. @param {string} bookId */
  async function listPasses(bookId) {
    const found = await findBook(bookId, true);
    if (!found) return null;
    const store = await openStore(bookRootOf(found.book), { recover: false });
    const out = [];
    for (const d of livePasses(found)) {
      const cur = await store.read(d.rel);
      out.push({ ...passOf(d), sha256: cur?.sha256 ?? null });
    }
    return out.sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')) || a.title.localeCompare(b.title));
  }

  /**
   * Create a pass. Refusals write nothing: BAD_ARGS, NOT_FOUND.
   * @param {string} bookId @param {{ title?: unknown, goals?: unknown }} args
   */
  async function createPass(bookId, args = {}) {
    const title = oneLine(args?.title, PASS_LIMITS.title);
    if (title === null) return fail('BAD_ARGS', { field: 'title', message: `title must be one line of 1 to ${PASS_LIMITS.title} characters` });
    let goals = [];
    if (args?.goals !== undefined) {
      const g = normaliseGoals(args.goals);
      if (!g.ok) return fail('BAD_ARGS', { field: 'goals', message: g.message });
      goals = g.value;
    }
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const taken = new Set(extractDocs(found.result, found.book.path).filter((d) => d.kind === 'pass').map((d) => String(d.fm.slug ?? '')));
    const base = slugify(title).slice(0, 56).replace(/-+$/g, '') || 'pass';
    let slug = base;
    for (let n = 2; ; n++) {
      const busy = taken.has(slug) || (await store.exists(`${PASS_DIR}/${slug}.md`)) || (await store.exists(`archive/${PASS_DIR}/${slug}.md`));
      if (!busy) break;
      slug = `${base}-${n}`;
    }
    const file = `${PASS_DIR}/${slug}.md`;
    const id = `note_${ulid()}`;
    const created = new Date(Number(now())).toISOString();
    const bytes = Buffer.from(passText({ id, slug, title, status: 'active', created, goals, chapters_reviewed: [], items: [] }, ''), 'utf8');
    const r = await run(found, store, 'createPass', { file }, (tx) => tx.create(file, bytes));
    if (!r.ok) return r;
    return { ok: true, code: 'OK', id, slug, file, opId: r.opId };
  }

  /**
   * Change a pass: any of title, status (active | done), goals, chapters_reviewed (chapter ids), items (review refs). Each given list replaces the old one.
   * `baseSha256` (optional) is the file the author saw: stale is CONFLICT. The body (notes) is kept. Refusals: BAD_ARGS, NOT_FOUND, CONFLICT.
   * @param {string} bookId @param {string} slug @param {Record<string, unknown>} patch @param {{ baseSha256?: string }} [opts]
   */
  async function updatePass(bookId, slug, patch = {}, opts = {}) {
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return fail('BAD_ARGS', { message: 'expected an object' });
    const allowed = ['title', 'status', 'goals', 'chapters_reviewed', 'items'];
    const wrong = Object.keys(patch).find((k) => !allowed.includes(k));
    if (wrong) return fail('BAD_ARGS', { field: wrong, message: `${wrong} cannot be changed here; allowed: ${allowed.join(', ')}` });
    if (Object.keys(patch).length === 0) return fail('BAD_ARGS', { message: 'nothing to change' });
    /** @type {Record<string, any>} */
    const next = {};
    if (patch.title !== undefined) {
      const t = oneLine(patch.title, PASS_LIMITS.title);
      if (t === null) return fail('BAD_ARGS', { field: 'title', message: `title must be one line of 1 to ${PASS_LIMITS.title} characters` });
      next.title = t;
    }
    if (patch.status !== undefined) {
      if (patch.status !== 'active' && patch.status !== 'done') return fail('BAD_ARGS', { field: 'status', message: 'status must be active or done' });
      next.status = patch.status;
    }
    if (patch.goals !== undefined) {
      const g = normaliseGoals(patch.goals);
      if (!g.ok) return fail('BAD_ARGS', { field: 'goals', message: g.message });
      next.goals = g.value;
    }
    if (patch.chapters_reviewed !== undefined) {
      const c = normaliseRefs(patch.chapters_reviewed, CHAPTER_ID_RE, PASS_LIMITS.chapters, 'chapters_reviewed');
      if (!c.ok) return fail('BAD_ARGS', { field: 'chapters_reviewed', message: c.message });
      next.chapters_reviewed = c.value;
    }
    if (patch.items !== undefined) {
      const i = normaliseRefs(patch.items, REVIEW_REF_RE, PASS_LIMITS.items, 'items');
      if (!i.ok) return fail('BAD_ARGS', { field: 'items', message: i.message });
      next.items = i.value;
    }
    const found = await findBook(bookId);
    if (!found || typeof slug !== 'string') return fail('NOT_FOUND');
    const doc = livePasses(found).find((d) => d.fm.slug === slug);
    if (!doc) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const cur = await store.read(doc.rel);
    if (!cur) return fail('NOT_FOUND');
    if (opts.baseSha256 !== undefined && opts.baseSha256 !== cur.sha256) return fail('CONFLICT', { current: null });
    const { body } = parseFrontMatter(cur.bytes.toString('utf8'));
    const pass = { ...passOf(doc), ...next };
    const bytes = Buffer.from(passText({ ...pass, created: pass.created ?? new Date(Number(now())).toISOString() }, body), 'utf8');
    if (bytes.equals(cur.bytes)) return { ok: true, code: 'OK', unchanged: true, slug, sha256: cur.sha256 };
    const r = await run(found, store, 'updatePass', { slug, fields: Object.keys(next) }, (tx) => tx.write(doc.rel, bytes, { baseSha256: cur.sha256 }));
    if (!r.ok) return r;
    const after = await store.read(doc.rel);
    return { ok: true, code: 'OK', slug, opId: r.opId, sha256: after?.sha256 ?? null };
  }

  /** Archive a pass (never a hard delete). @param {string} bookId @param {string} slug */
  async function archivePass(bookId, slug) {
    const found = await findBook(bookId);
    if (!found || typeof slug !== 'string') return fail('NOT_FOUND');
    const doc = livePasses(found).find((d) => d.fm.slug === slug);
    if (!doc) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const cur = await store.read(doc.rel);
    if (!cur) return fail('NOT_FOUND');
    const r = await run(found, store, 'archivePass', { slug, file: doc.rel }, (tx) => tx.archive(doc.rel, { baseSha256: cur.sha256 }));
    if (!r.ok) return r;
    return { ok: true, code: 'OK', slug, archived: `archive/${doc.rel}`, opId: r.opId };
  }

  /** The deferred list as stored ([] when the file is absent). Null for an unknown book. @param {string} bookId */
  async function getDeferred(bookId) {
    const found = await findBook(bookId, true);
    return found ? deferredOf(found) : null;
  }
  /** The deferred list in a validate() result the caller already has. @param {{ book: any, result: any }} found */
  function deferredOf(found) {
    const doc = extractDocs(found.result, found.book.path).find((d) => d.kind === 'review-state' && !d.archived && d.rel === DEFERRED_FILE);
    const list = doc && Array.isArray(doc.fm.deferred) ? doc.fm.deferred : [];
    return list.filter((d) => d && typeof d.ref === 'string' && REVIEW_REF_RE.test(d.ref)).map((d) => ({ ref: d.ref, at: String(d.at ?? ''), ...(typeof d.by === 'string' ? { by: d.by } : {}) }));
  }

  /**
   * Defer (`on: true`) or reopen (`on: false`) one review item. Deferring an item already deferred, or reopening one that is not, changes nothing.
   * `by` is the acting account's id (the server passes it; personal mode: 'local'). Refusals: BAD_ARGS, NOT_FOUND.
   * @param {string} bookId @param {string} ref @param {boolean} on @param {{ by?: string }} [opts]
   */
  async function setDeferred(bookId, ref, on, opts = {}) {
    if (typeof ref !== 'string' || !REVIEW_REF_RE.test(ref)) return fail('BAD_ARGS', { field: 'ref', message: 'ref must look like suggestion:<id>, task:<id> or continuity:<fingerprint>' });
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const list = deferredOf(found); // the fresh validate() above, not the shared result
    const has = list.some((d) => d.ref === ref);
    if (on === has) return { ok: true, code: 'OK', unchanged: true, ref, deferred: on };
    if (on && list.length >= PASS_LIMITS.deferred) return fail('BAD_ARGS', { message: `at most ${PASS_LIMITS.deferred} items can be deferred` });
    const next = on ? [...list, { ref, at: new Date(Number(now())).toISOString(), ...(typeof opts.by === 'string' && opts.by !== '' ? { by: opts.by } : {}) }] : list.filter((d) => d.ref !== ref);
    const store = await openStore(bookRootOf(found.book));
    const cur = await store.read(DEFERRED_FILE);
    const keepId = cur ? /^id: (note_[0-9A-Z]{26})$/m.exec(cur.bytes.toString('utf8'))?.[1] : null;
    const text = deferredText(next);
    const bytes = Buffer.from(keepId ? text.replace(/^id: note_[0-9A-Z]{26}$/m, `id: ${keepId}`) : text, 'utf8');
    const r = await run(found, store, on ? 'deferReviewItem' : 'reopenReviewItem', { ref }, (tx) => (cur ? tx.write(DEFERRED_FILE, bytes, { baseSha256: cur.sha256 }) : tx.create(DEFERRED_FILE, bytes)));
    if (!r.ok) return r;
    return { ok: true, code: 'OK', ref, deferred: on, opId: r.opId };
  }

  return { listPasses, createPass, updatePass, archivePass, getDeferred, setDeferred };
}
