// v3 Phase 9 M4 (ADR 0012): a book's editions (publish/editions/<slug>.md, storyforge.edition/v1), or the one virtual primary edition built from book.md when it has none.
// Written whole through @storyforge/store (atomic, journaled, a trash copy for Undo); every write runs the library validator and rolls back on a new error.
// book.md is never changed here: creating editions leaves its isbn/edition/cover as they were.
import path from 'node:path';
import { BISAC_RE, CURRENCY_RE, EDITION_BACK, EDITION_FORMATS, EDITION_FRONT, EDITION_LIMITS, EDITION_STATUSES, extractDocs, editionsOf, isValidIsbn, pickEdition, preferenceProblems, validate, virtualEdition } from '@storyforge/format';
import { slugify, ulid } from '@storyforge/manuscript';
import { openStore } from '@storyforge/store';
import { parseFrontMatter } from './fm.mjs';

const EDITION_DIR = 'publish/editions';
const CONTROL_RE = new RegExp(`[\x00-\x1f\x7f]`);
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;
const RESERVED_SLUGS = ['init'];
const PRIMARY_SLUG = { print: 'paperback', ebook: 'ebook', hardcover: 'hardcover' };
const PRIMARY_NAME = { print: 'Paperback', ebook: 'Ebook', hardcover: 'Hardcover' };
const NOTES_MAX = 20000;
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const bad = (field, message) => fail('REFUSED_BAD_ARGS', { field, message });
const errKey = (d) => `${d.code}|${d.file}|${d.location ?? ''}`;
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
/** A one-line text of 1..max characters, trimmed; null when it is not. @param {unknown} v @param {number} max */
const oneLine = (v, max) => (typeof v === 'string' && v.trim() !== '' && v.trim().length <= max && !CONTROL_RE.test(v) ? v.trim() : null);

/** include: { front?, back?, exclude_statuses? } each a list of distinct allowed values. @param {unknown} v */
function normaliseInclude(v) {
  if (!isMap(v)) return bad('include', 'include must be a map (front, back, exclude_statuses) or null');
  const out = {};
  for (const [k, list] of Object.entries(/** @type {Record<string, unknown>} */ (v))) {
    const allowed = k === 'front' ? EDITION_FRONT : k === 'back' ? EDITION_BACK : k === 'exclude_statuses' ? EDITION_STATUSES : null;
    if (!allowed) return bad('include', `unknown include setting ${k} (front, back, exclude_statuses)`);
    if (!Array.isArray(list) || list.some((x) => !allowed.includes(x)) || new Set(list).size !== list.length) return bad('include', `${k} must be a list of distinct values from ${allowed.join(', ')}`);
    out[k] = [...list];
  }
  return { ok: true, value: out };
}

/** distribution: { bisac?, keywords?, price?, publication_date?, publisher? }. @param {unknown} v */
function normaliseDistribution(v) {
  const L = EDITION_LIMITS;
  if (!isMap(v)) return bad('distribution', 'distribution must be a map or null');
  const d = /** @type {Record<string, any>} */ (v);
  for (const k of Object.keys(d)) if (!['bisac', 'keywords', 'price', 'publication_date', 'publisher'].includes(k)) return bad('distribution', `unknown distribution setting ${k}`);
  const out = {};
  if (d.bisac !== undefined) {
    if (!(Array.isArray(d.bisac) && d.bisac.length <= L.bisac && d.bisac.every((c) => typeof c === 'string' && BISAC_RE.test(c)))) return bad('distribution.bisac', `bisac must be a list of at most ${L.bisac} codes like FIC009000`);
    out.bisac = [...new Set(d.bisac)];
  }
  if (d.keywords !== undefined) {
    if (!(Array.isArray(d.keywords) && d.keywords.length <= L.keywords && d.keywords.every((w) => oneLine(w, L.keyword) !== null))) return bad('distribution.keywords', `keywords must be a list of at most ${L.keywords} one-line keywords of 1 to ${L.keyword} characters`);
    out.keywords = d.keywords.map((w) => w.trim());
  }
  if (d.price !== undefined && d.price !== null) {
    const p = d.price;
    const ok = isMap(p) && Object.keys(p).every((k) => k === 'amount' || k === 'currency') && typeof p.amount === 'number' && Number.isFinite(p.amount) && p.amount >= 0 && p.amount <= L.amountMax && Math.round(p.amount * 100) === p.amount * 100 && typeof p.currency === 'string' && CURRENCY_RE.test(p.currency);
    if (!ok) return bad('distribution.price', 'price must be { amount (0 or more, at most 2 decimals), currency (3 capital letters, e.g. USD) }');
    out.price = { amount: p.amount, currency: p.currency };
  }
  if (d.publication_date !== undefined && d.publication_date !== null) {
    const s = d.publication_date;
    if (!(typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s)) return bad('distribution.publication_date', 'publication_date must be a date YYYY-MM-DD');
    out.publication_date = s;
  }
  if (d.publisher !== undefined && d.publisher !== null) {
    const p = oneLine(d.publisher, L.publisher);
    if (p === null) return bad('distribution.publisher', `publisher must be one line of 1 to ${L.publisher} characters`);
    out.publisher = p;
  }
  return { ok: true, value: out };
}

/**
 * Check the edition fields of a create or update. Returns the normalised values (null = remove the key) or the first refusal. `cover` is only shape-checked here.
 * @param {Record<string, unknown>} patch @param {boolean} creating
 * @returns {{ ok: true, next: Record<string, any> } | ReturnType<typeof fail>}
 */
function checkFields(patch, creating) {
  /** @type {Record<string, any>} */
  const next = {};
  if (patch.name !== undefined || creating) {
    const n = oneLine(patch.name, EDITION_LIMITS.name);
    if (n === null) return bad('name', `name must be one line of 1 to ${EDITION_LIMITS.name} characters`);
    next.name = n;
  }
  if (patch.format !== undefined || creating) {
    if (!EDITION_FORMATS.includes(/** @type {any} */ (patch.format))) return bad('format', `format must be one of ${EDITION_FORMATS.join(', ')}`);
    next.format = patch.format;
  }
  if (patch.isbn !== undefined) {
    if (patch.isbn === null) next.isbn = null;
    else if (typeof patch.isbn === 'string' && isValidIsbn(patch.isbn.trim())) next.isbn = patch.isbn.trim();
    else return bad('isbn', 'isbn must be a valid ISBN-10 or ISBN-13 (the check digit must match; hyphens are fine)');
  }
  if (patch.version !== undefined) {
    if (patch.version === null) next.version = null;
    else {
      const t = oneLine(patch.version, EDITION_LIMITS.version);
      if (t === null) return bad('version', `version must be one line of 1 to ${EDITION_LIMITS.version} characters`);
      next.version = t;
    }
  }
  if (patch.interior !== undefined) {
    if (patch.interior === null) next.interior = null;
    else {
      if (!isMap(patch.interior)) return bad('interior', 'interior must be a map of interior settings, or null');
      const problems = preferenceProblems('interior', patch.interior);
      if (problems.length) return bad('interior', `${problems[0].location}: ${problems[0].message}`);
      next.interior = Object.keys(/** @type {object} */ (patch.interior)).length === 0 ? null : patch.interior;
    }
  }
  if (patch.include !== undefined) {
    if (patch.include === null) next.include = null;
    else {
      const i = normaliseInclude(patch.include);
      if (!i.ok) return i;
      next.include = i.value;
    }
  }
  if (patch.cover !== undefined) {
    if (patch.cover === null || patch.cover === '') next.cover = null;
    else {
      const c = typeof patch.cover === 'string' ? patch.cover.trim() : '';
      if (!(c.startsWith('assets/') && c.length <= 300 && IMAGE_RE.test(c) && c.split('/').every((s) => s !== '' && s !== '.' && s !== '..'))) return bad('cover', 'cover must be a path to a png, jpg, jpeg, webp or gif under assets/, or null to remove it');
      next.cover = c;
    }
  }
  if (patch.distribution !== undefined) {
    if (patch.distribution === null) next.distribution = null;
    else {
      const d = normaliseDistribution(patch.distribution);
      if (!d.ok) return d;
      next.distribution = Object.keys(d.value).length === 0 ? null : d.value;
    }
  }
  if (patch.notes !== undefined && patch.notes !== null && !(typeof patch.notes === 'string' && patch.notes.length <= NOTES_MAX)) return bad('notes', `notes must be text of at most ${NOTES_MAX} characters`);
  return { ok: true, next };
}

/** The bytes of one edition file: known keys in a fixed order, then any x- keys; maps as one JSON line. @param {Record<string, any>} fm @param {string} body */
function editionBytes(fm, body) {
  const lines = ['---', 'schema: storyforge.edition/v1', `id: ${fm.id}`, `slug: ${fm.slug}`, `name: ${JSON.stringify(fm.name)}`, `format: ${fm.format}`, `primary: ${fm.primary === true}`];
  for (const k of ['isbn', 'version']) if (typeof fm[k] === 'string' && fm[k] !== '') lines.push(`${k}: ${JSON.stringify(fm[k])}`);
  for (const k of ['interior', 'include']) if (isMap(fm[k]) && Object.keys(fm[k]).length) lines.push(`${k}: ${JSON.stringify(fm[k])}`);
  if (typeof fm.cover === 'string' && fm.cover !== '') lines.push(`cover: ${JSON.stringify(fm.cover)}`);
  if (isMap(fm.distribution) && Object.keys(fm.distribution).length) lines.push(`distribution: ${JSON.stringify(fm.distribution)}`);
  if (fm.created !== undefined && fm.created !== null) lines.push(`created: ${JSON.stringify(String(fm.created))}`);
  // hand-added x- extension fields survive a rewrite (format v1: x- keys belong to the author)
  for (const [k, v] of Object.entries(fm)) if (k.startsWith('x-') && /^x-[A-Za-z0-9_-]{1,60}$/.test(k) && v !== undefined) lines.push(`${k}: ${JSON.stringify(v)}`);
  lines.push('---', body);
  return Buffer.from(lines.join('\n'), 'utf8');
}

/** @param {string} notes */
const bodyOf = (notes) => (notes.trim() === '' ? '' : `\n${notes.trim()}\n`);

/**
 * @param {{ root: string, afterWrite?: (bookPath: string) => void, reconcile?: (bookPath: string) => Promise<any>, now?: () => number }} p
 */
export function createEditionMethods({ root, afterWrite = () => {}, reconcile, now = () => Date.now() }) {
  const bookRootOf = (book) => (book.path === '' ? root : path.join(root, ...book.path.split('/')));

  async function findBook(bookId) {
    const result = await validate(root);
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

  const liveDocs = (found) => extractDocs(found.result, found.book.path).filter((d) => d.kind === 'edition' && !d.archived);
  const bookFmOf = (found) => extractDocs(found.result, found.book.path).find((d) => d.kind === 'book')?.fm ?? {};
  const fileOf = (slug) => `${EDITION_DIR}/${slug}.md`;

  /** The primary edition file written from the virtual edition (book.md's isbn, edition and cover copied; book.md itself is not touched). @param {any} found */
  function virtualFile(found, primary = true) {
    const v = virtualEdition(bookFmOf(found));
    const slug = PRIMARY_SLUG[v.format];
    const fm = { id: `note_${ulid()}`, slug, name: PRIMARY_NAME[v.format], format: v.format, primary, isbn: v.isbn, version: v.version, cover: v.cover, created: new Date(Number(now())).toISOString() };
    return { slug, file: fileOf(slug), bytes: editionBytes(fm, '') };
  }

  /** Every live edition and the virtual flag; each live one with the sha256 of its file. Null for an unknown book. @param {string} bookId */
  async function listEditions(bookId) {
    const found = await findBook(bookId);
    if (!found) return null;
    const store = await openStore(bookRootOf(found.book), { recover: false });
    const editions = [];
    for (const e of editionsOf(extractDocs(found.result, found.book.path), bookFmOf(found))) {
      const cur = e.file ? await store.read(e.file) : null;
      editions.push({ ...e, sha256: cur?.sha256 ?? null });
    }
    return { editions, virtual: editions.length > 0 && editions[0].virtual };
  }

  /** One edition: the named one, or the primary. Null for an unknown book; { ok: false, code: 'NOT_FOUND' } for an unknown slug. @param {string} bookId @param {string} [slug] */
  async function resolveEdition(bookId, slug) {
    const found = await findBook(bookId);
    if (!found) return null;
    const edition = pickEdition(editionsOf(extractDocs(found.result, found.book.path), bookFmOf(found)), slug);
    return edition ? { ok: true, edition } : { ok: false, code: 'NOT_FOUND' };
  }

  /**
   * Create an edition: name and format (required), slug, isbn, version, interior, include, cover, distribution, notes, primary. A book with no edition files first gets its
   * primary edition file written from the virtual one (same batch). Refusals: REFUSED_BAD_ARGS, REFUSED_PATH_TAKEN, NOT_FOUND.
   * @param {string} bookId @param {Record<string, unknown>} args
   */
  async function createEdition(bookId, args = {}) {
    if (!isMap(args)) return bad(null, 'expected an object');
    const { slug: wantSlug, primary, notes, ...patch } = args;
    const c = checkFields(patch, true);
    if (!c.ok) return c;
    if (primary !== undefined && typeof primary !== 'boolean') return bad('primary', 'primary must be true or false');
    if (notes !== undefined && notes !== null && !(typeof notes === 'string' && notes.length <= NOTES_MAX)) return bad('notes', `notes must be text of at most ${NOTES_MAX} characters`);
    if (wantSlug !== undefined && !(typeof wantSlug === 'string' && SLUG_RE.test(wantSlug) && wantSlug.length <= 60 && !RESERVED_SLUGS.includes(wantSlug))) return bad('slug', 'slug must be lowercase words joined by hyphens (not "init")');
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    if (typeof c.next.cover === 'string' && !(await store.exists(c.next.cover))) return bad('cover', `no file ${c.next.cover} in the book`);
    const docs = liveDocs(found);
    const makePrimary = primary === true;
    const fromVirtual = docs.length === 0 ? virtualFile(found, !makePrimary) : null;
    const taken = new Set(docs.map((d) => String(d.fm.slug ?? '')));
    if (fromVirtual) taken.add(fromVirtual.slug);
    const busy = async (s) => taken.has(s) || RESERVED_SLUGS.includes(s) || (await store.exists(fileOf(s))) || (await store.exists(`archive/${fileOf(s)}`));
    let slug;
    if (typeof wantSlug === 'string') {
      if (await busy(wantSlug)) return fail('REFUSED_PATH_TAKEN', { field: 'slug', message: `an edition with the slug ${wantSlug} already exists` });
      slug = wantSlug;
    } else {
      const base = slugify(c.next.name).slice(0, 56).replace(/-+$/g, '') || 'edition';
      slug = base;
      for (let n = 2; await busy(slug); n++) slug = `${base}-${n}`;
    }
    const fm = { id: `note_${ulid()}`, slug, ...c.next, primary: makePrimary, created: new Date(Number(now())).toISOString() };
    const file = fileOf(slug);
    const newBytes = editionBytes(fm, bodyOf(typeof notes === 'string' ? notes : ''));
    /** @type {{ rel: string, bytes: Buffer, baseSha256: string }[]} */
    const demote = [];
    if (makePrimary && !fromVirtual) {
      for (const d of docs) {
        if (d.fm.primary !== true) continue;
        const cur = await store.read(d.rel);
        if (!cur) return fail('NOT_FOUND');
        demote.push({ rel: d.rel, baseSha256: cur.sha256, bytes: editionBytes({ ...d.fm, primary: false }, parseFrontMatter(cur.bytes.toString('utf8')).body) });
      }
    }
    const created = [];
    if (fromVirtual) created.push(fromVirtual.slug);
    created.push(slug);
    const r = await run(found, store, 'createEdition', { slug, file, created }, async (tx) => {
      if (fromVirtual) await tx.create(fromVirtual.file, fromVirtual.bytes);
      for (const d of demote) await tx.write(d.rel, d.bytes, { baseSha256: d.baseSha256 });
      await tx.create(file, newBytes);
    });
    if (!r.ok) return r;
    return { ok: true, code: 'OK', slug, file, created, opId: r.opId };
  }

  /** Write the primary edition file from the virtual edition (only when the book has no edition files). Refusals: REFUSED_EXISTS, NOT_FOUND. @param {string} bookId */
  async function initEditions(bookId) {
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    if (liveDocs(found).length > 0) return fail('REFUSED_EXISTS', { message: 'this book already has editions' });
    const store = await openStore(bookRootOf(found.book));
    const v = virtualFile(found);
    if (await store.exists(v.file)) return fail('REFUSED_PATH_TAKEN', { message: `${v.file} is already there` });
    const r = await run(found, store, 'initEditions', { file: v.file }, (tx) => tx.create(v.file, v.bytes));
    if (!r.ok) return r;
    return { ok: true, code: 'OK', slug: v.slug, file: v.file, created: [v.slug], opId: r.opId };
  }

  /**
   * Change an edition: name, format, isbn, version, interior, include, cover, distribution (null removes), notes (the body). `baseSha256` stale: CONFLICT.
   * Refusals: REFUSED_BAD_ARGS, NOT_FOUND, CONFLICT.
   * @param {string} bookId @param {string} slug @param {Record<string, unknown>} patch @param {{ baseSha256?: string }} [opts]
   */
  async function updateEdition(bookId, slug, patch = {}, opts = {}) {
    if (!isMap(patch)) return bad(null, 'expected an object');
    const allowed = ['name', 'format', 'isbn', 'version', 'interior', 'include', 'cover', 'distribution', 'notes'];
    const wrong = Object.keys(patch).find((k) => !allowed.includes(k));
    if (wrong) return bad(wrong, `${wrong} cannot be changed here; allowed: ${allowed.join(', ')}`);
    if (Object.keys(patch).length === 0) return bad(null, 'nothing to change');
    const { notes, ...rest } = patch;
    const c = checkFields(rest, false);
    if (!c.ok) return c;
    if (notes !== undefined && notes !== null && !(typeof notes === 'string' && notes.length <= NOTES_MAX)) return bad('notes', `notes must be text of at most ${NOTES_MAX} characters`);
    const found = await findBook(bookId);
    if (!found || typeof slug !== 'string') return fail('NOT_FOUND');
    const doc = liveDocs(found).find((d) => d.fm.slug === slug);
    if (!doc) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const cur = await store.read(doc.rel);
    if (!cur) return fail('NOT_FOUND');
    if (opts.baseSha256 !== undefined && opts.baseSha256 !== cur.sha256) return fail('CONFLICT', { current: null });
    if (typeof c.next.cover === 'string' && !(await store.exists(c.next.cover))) return bad('cover', `no file ${c.next.cover} in the book`);
    const fm = { ...doc.fm };
    for (const [k, v] of Object.entries(c.next)) {
      if (v === null) delete fm[k];
      else fm[k] = v;
    }
    const body = notes !== undefined ? bodyOf(typeof notes === 'string' ? notes : '') : parseFrontMatter(cur.bytes.toString('utf8')).body;
    const bytes = editionBytes(fm, body);
    if (bytes.equals(cur.bytes)) return { ok: true, code: 'OK', unchanged: true, slug, sha256: cur.sha256 };
    const r = await run(found, store, 'updateEdition', { slug, fields: Object.keys(patch) }, (tx) => tx.write(doc.rel, bytes, { baseSha256: cur.sha256 }));
    if (!r.ok) return r;
    const after = await store.read(doc.rel);
    return { ok: true, code: 'OK', slug, opId: r.opId, sha256: after?.sha256 ?? null };
  }

  /** Make one edition primary and every other live edition not primary, in one batch. Refusals: NOT_FOUND. @param {string} bookId @param {string} slug */
  async function setPrimaryEdition(bookId, slug) {
    const found = await findBook(bookId);
    if (!found || typeof slug !== 'string') return fail('NOT_FOUND');
    const docs = liveDocs(found);
    if (!docs.some((d) => d.fm.slug === slug)) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const writes = [];
    for (const d of docs) {
      const want = d.fm.slug === slug;
      const cur = await store.read(d.rel);
      if (!cur) return fail('NOT_FOUND');
      if ((d.fm.primary === true) === want) continue;
      writes.push({ rel: d.rel, baseSha256: cur.sha256, bytes: editionBytes({ ...d.fm, primary: want }, parseFrontMatter(cur.bytes.toString('utf8')).body) });
    }
    if (writes.length === 0) return { ok: true, code: 'OK', unchanged: true, slug };
    const r = await run(found, store, 'setPrimaryEdition', { slug }, async (tx) => {
      for (const w of writes) await tx.write(w.rel, w.bytes, { baseSha256: w.baseSha256 });
    });
    if (!r.ok) return r;
    return { ok: true, code: 'OK', slug, opId: r.opId };
  }

  /**
   * Archive an edition (never a hard delete). The primary cannot be archived while other editions exist (REFUSED_PRIMARY); the last one can (the book goes back to the
   * virtual edition). Refusals: NOT_FOUND, REFUSED_PRIMARY.
   * @param {string} bookId @param {string} slug
   */
  async function archiveEdition(bookId, slug) {
    const found = await findBook(bookId);
    if (!found || typeof slug !== 'string') return fail('NOT_FOUND');
    const docs = liveDocs(found);
    const doc = docs.find((d) => d.fm.slug === slug);
    if (!doc) return fail('NOT_FOUND');
    if (doc.fm.primary === true && docs.length > 1) return fail('REFUSED_PRIMARY', { message: 'this is the primary edition: make another edition primary first' });
    const store = await openStore(bookRootOf(found.book));
    const cur = await store.read(doc.rel);
    if (!cur) return fail('NOT_FOUND');
    const r = await run(found, store, 'archiveEdition', { slug, file: doc.rel }, (tx) => tx.archive(doc.rel, { baseSha256: cur.sha256 }));
    if (!r.ok) return r;
    return { ok: true, code: 'OK', slug, archived: `archive/${doc.rel}`, opId: r.opId };
  }

  return { listEditions, resolveEdition, createEdition, initEditions, updateEdition, setPrimaryEdition, archiveEdition };
}
