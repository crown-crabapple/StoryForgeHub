// v3 Phase 9 M3: story decisions (planning/decisions/<slug>.md, storyforge.decision/v1) and inspiration image notes (assets/inspiration/<stem>-<ext>.md,
// storyforge.asset-note/v1 with caption, tags, links). Both are planning records, written whole through @storyforge/store (atomic, journaled, a trash copy for Undo).
// Prose and Codex entries are never touched: a decision or an image note only holds links (ids or slugs) to them.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { M3_LIMITS, extractDocs, validate } from '@storyforge/format';
import { slugify, ulid } from '@storyforge/manuscript';
import { openStore } from '@storyforge/store';
import { parseFrontMatter } from './fm.mjs';

const DECISION_DIR = 'planning/decisions';
const INSPIRATION_DIR = 'assets/inspiration';
const CONTROL_RE = new RegExp(`[\x00-\x1f\x7f]`); // as continuity-exceptions.mjs (the lint rule reads regex literals and plain strings)
const KEY_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LINK_RE = /^[A-Za-z0-9_:-]{1,120}$/;
const IMAGE_RE = /\.(png|jpe?g|webp|gif)$/i;
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const errKey = (d) => `${d.code}|${d.file}|${d.location ?? ''}`;
/** A one-line text of 1..max characters, trimmed; null when it is not. @param {unknown} v @param {number} max */
const oneLine = (v, max) => (typeof v === 'string' && v.trim() !== '' && v.trim().length <= max && !CONTROL_RE.test(v) ? v.trim() : null);

/** @param {unknown} v @param {number} max @param {string} what */
function normaliseLinks(v, max, what) {
  if (!Array.isArray(v) || v.length > max || v.some((x) => typeof x !== 'string' || !LINK_RE.test(x))) return { ok: false, message: `${what} must be a list of at most ${max} ids or slugs` };
  return { ok: true, value: [...new Set(/** @type {string[]} */ (v))] };
}

/** alternatives [{ key, text, note? }]; a missing key is made from the text. @param {unknown} v */
function normaliseAlternatives(v) {
  if (!Array.isArray(v) || v.length > M3_LIMITS.alternatives) return { ok: false, message: `alternatives must be a list of at most ${M3_LIMITS.alternatives} { key?, text, note? }` };
  const out = [];
  const keys = new Set();
  for (const a of v) {
    const text = a && typeof a === 'object' ? oneLine(a.text, M3_LIMITS.altText) : null;
    if (text === null) return { ok: false, message: `each alternative needs a one-line text of 1 to ${M3_LIMITS.altText} characters` };
    let key = typeof a.key === 'string' && a.key !== '' ? a.key : slugify(text).slice(0, M3_LIMITS.altKey).replace(/-+$/g, '') || 'option';
    if (!KEY_RE.test(key) || key.length > M3_LIMITS.altKey) return { ok: false, message: 'an alternative key must be a slug (a-z, 0-9, hyphens)' };
    if (keys.has(key)) {
      if (typeof a.key === 'string' && a.key !== '') return { ok: false, message: `the key ${key} is used twice` };
      let n = 2;
      while (keys.has(`${key}-${n}`)) n += 1;
      key = `${key}-${n}`;
    }
    keys.add(key);
    if (a.note !== undefined && a.note !== null && !(typeof a.note === 'string' && a.note.length <= M3_LIMITS.altNote)) return { ok: false, message: `a note must be text of at most ${M3_LIMITS.altNote} characters` };
    out.push(typeof a.note === 'string' && a.note.trim() !== '' ? { key, text, note: a.note.trim() } : { key, text });
  }
  return { ok: true, value: out };
}

/** implications: one-line texts. @param {unknown} v */
function normaliseImplications(v) {
  if (!Array.isArray(v) || v.length > M3_LIMITS.implications) return { ok: false, message: `implications must be a list of at most ${M3_LIMITS.implications} lines` };
  const out = [];
  for (const t of v) {
    const line = oneLine(t, M3_LIMITS.implication);
    if (line === null) return { ok: false, message: `each implication must be one line of 1 to ${M3_LIMITS.implication} characters` };
    out.push(line);
  }
  return { ok: true, value: out };
}

/** @param {any} d */
function decisionOf(d) {
  const fm = d.fm;
  return {
    id: String(fm.id),
    slug: String(fm.slug),
    title: typeof fm.title === 'string' ? fm.title : String(fm.slug),
    question: typeof fm.question === 'string' ? fm.question : '',
    status: fm.status === 'decided' ? 'decided' : 'open',
    alternatives: (Array.isArray(fm.alternatives) ? fm.alternatives : []).filter((a) => a && typeof a.key === 'string' && typeof a.text === 'string').map((a) => (typeof a.note === 'string' ? { key: a.key, text: a.text, note: a.note } : { key: a.key, text: a.text })),
    chosen: typeof fm.chosen === 'string' && fm.chosen !== '' ? fm.chosen : null,
    implications: (Array.isArray(fm.implications) ? fm.implications : []).filter((t) => typeof t === 'string'),
    links: (Array.isArray(fm.links) ? fm.links : []).filter((t) => typeof t === 'string'),
    created: fm.created === undefined || fm.created === null ? null : String(fm.created),
    path: d.rel,
  };
}

/** @param {ReturnType<typeof decisionOf> & { created: string }} p @param {string} body */
function decisionText(p, body) {
  return [
    '---',
    'schema: storyforge.decision/v1',
    `id: ${p.id}`,
    `slug: ${p.slug}`,
    `title: ${JSON.stringify(p.title)}`,
    ...(p.question !== '' ? [`question: ${JSON.stringify(p.question)}`] : []),
    `status: ${p.status}`,
    `alternatives: ${JSON.stringify(p.alternatives)}`,
    ...(p.chosen ? [`chosen: ${p.chosen}`] : []),
    `implications: ${JSON.stringify(p.implications)}`,
    `links: ${JSON.stringify(p.links)}`,
    `created: ${JSON.stringify(p.created)}`,
    '---',
    body,
  ].join('\n');
}

/**
 * @param {{ root: string, afterWrite?: (bookPath: string) => void, reconcile?: (bookPath: string) => Promise<any>, now?: () => number }} p
 */
export function createDecisionMethods({ root, afterWrite = () => {}, reconcile, now = () => Date.now() }) {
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

  const liveDecisions = (found) => extractDocs(found.result, found.book.path).filter((d) => d.kind === 'decision' && !d.archived);

  /**
   * Check a decision patch (create or update). Returns the normalised fields or a refusal.
   * @param {Record<string, unknown>} patch @param {boolean} creating
   */
  function checkPatch(patch, creating) {
    /** @type {Record<string, any>} */
    const next = {};
    if (patch.title !== undefined || creating) {
      const t = oneLine(patch.title, 200);
      if (t === null) return fail('BAD_ARGS', { field: 'title', message: 'title must be one line of 1 to 200 characters' });
      next.title = t;
    }
    if (patch.question !== undefined) {
      if (patch.question !== null && !(typeof patch.question === 'string' && patch.question.length <= M3_LIMITS.question)) return fail('BAD_ARGS', { field: 'question', message: `question must be text of at most ${M3_LIMITS.question} characters` });
      next.question = typeof patch.question === 'string' ? patch.question.trim() : '';
    }
    if (patch.status !== undefined) {
      if (patch.status !== 'open' && patch.status !== 'decided') return fail('BAD_ARGS', { field: 'status', message: 'status must be open or decided' });
      next.status = patch.status;
    }
    if (patch.alternatives !== undefined) {
      const a = normaliseAlternatives(patch.alternatives);
      if (!a.ok) return fail('BAD_ARGS', { field: 'alternatives', message: a.message });
      next.alternatives = a.value;
    }
    if (patch.chosen !== undefined) {
      if (patch.chosen !== null && patch.chosen !== '' && !(typeof patch.chosen === 'string' && KEY_RE.test(patch.chosen))) return fail('BAD_ARGS', { field: 'chosen', message: 'chosen must be the key of an alternative, or null' });
      next.chosen = typeof patch.chosen === 'string' && patch.chosen !== '' ? patch.chosen : null;
    }
    if (patch.implications !== undefined) {
      const i = normaliseImplications(patch.implications);
      if (!i.ok) return fail('BAD_ARGS', { field: 'implications', message: i.message });
      next.implications = i.value;
    }
    if (patch.links !== undefined) {
      const l = normaliseLinks(patch.links, M3_LIMITS.links, 'links');
      if (!l.ok) return fail('BAD_ARGS', { field: 'links', message: l.message });
      next.links = l.value;
    }
    return { ok: true, next };
  }

  /** The decision after the patch: chosen must name an alternative; decided needs a choice. @param {any} d */
  function coherent(d) {
    if (d.chosen !== null && !d.alternatives.some((a) => a.key === d.chosen)) return fail('BAD_ARGS', { field: 'chosen', message: 'chosen must be the key of one of the alternatives' });
    if (d.status === 'decided' && d.chosen === null) return fail('BAD_ARGS', { field: 'chosen', message: 'a decided decision needs a chosen alternative' });
    return null;
  }

  /** Every live decision, open ones first, then by title. Null for an unknown book. @param {string} bookId */
  async function listDecisions(bookId) {
    const found = await findBook(bookId);
    if (!found) return null;
    const store = await openStore(bookRootOf(found.book), { recover: false });
    const out = [];
    for (const d of liveDecisions(found)) {
      const cur = await store.read(d.rel);
      const body = cur ? parseFrontMatter(cur.bytes.toString('utf8')).body : '';
      out.push({ ...decisionOf(d), rationale: body.replace(/^\r?\n/, ''), sha256: cur?.sha256 ?? null });
    }
    return out.sort((a, b) => (a.status === b.status ? a.title.localeCompare(b.title) : a.status === 'open' ? -1 : 1));
  }

  /**
   * Create a decision: title (required), question, alternatives, chosen, status, implications, links, rationale (the body). Refusals: BAD_ARGS, NOT_FOUND.
   * @param {string} bookId @param {Record<string, unknown>} args
   */
  async function createDecision(bookId, args = {}) {
    if (args === null || typeof args !== 'object') return fail('BAD_ARGS', { message: 'expected an object' });
    const { rationale, ...patch } = /** @type {Record<string, unknown>} */ (args);
    const c = checkPatch(patch, true);
    if (!c.ok) return c;
    if (rationale !== undefined && rationale !== null && !(typeof rationale === 'string' && rationale.length <= 20000)) return fail('BAD_ARGS', { field: 'rationale', message: 'rationale must be text of at most 20000 characters' });
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const taken = new Set(extractDocs(found.result, found.book.path).filter((d) => d.kind === 'decision').map((d) => String(d.fm.slug ?? '')));
    const base = slugify(c.next.title).slice(0, 56).replace(/-+$/g, '') || 'decision';
    let slug = base;
    for (let n = 2; ; n++) {
      const busy = taken.has(slug) || (await store.exists(`${DECISION_DIR}/${slug}.md`)) || (await store.exists(`archive/${DECISION_DIR}/${slug}.md`));
      if (!busy) break;
      slug = `${base}-${n}`;
    }
    const d = { id: `note_${ulid()}`, slug, title: c.next.title, question: c.next.question ?? '', status: c.next.status ?? 'open', alternatives: c.next.alternatives ?? [], chosen: c.next.chosen ?? null, implications: c.next.implications ?? [], links: c.next.links ?? [], created: new Date(Number(now())).toISOString(), path: '' };
    const bad = coherent(d);
    if (bad) return bad;
    const file = `${DECISION_DIR}/${slug}.md`;
    const bytes = Buffer.from(decisionText(d, typeof rationale === 'string' ? rationale : ''), 'utf8');
    const r = await run(found, store, 'createDecision', { file }, (tx) => tx.create(file, bytes));
    if (!r.ok) return r;
    return { ok: true, code: 'OK', id: d.id, slug, file, opId: r.opId };
  }

  /**
   * Change a decision (each given list replaces the old one; `rationale` replaces the body). `baseSha256` stale: CONFLICT. Refusals: BAD_ARGS, NOT_FOUND, CONFLICT.
   * @param {string} bookId @param {string} slug @param {Record<string, unknown>} patch @param {{ baseSha256?: string }} [opts]
   */
  async function updateDecision(bookId, slug, patch = {}, opts = {}) {
    if (patch === null || typeof patch !== 'object' || Array.isArray(patch)) return fail('BAD_ARGS', { message: 'expected an object' });
    const allowed = ['title', 'question', 'status', 'alternatives', 'chosen', 'implications', 'links', 'rationale'];
    const wrong = Object.keys(patch).find((k) => !allowed.includes(k));
    if (wrong) return fail('BAD_ARGS', { field: wrong, message: `${wrong} cannot be changed here; allowed: ${allowed.join(', ')}` });
    if (Object.keys(patch).length === 0) return fail('BAD_ARGS', { message: 'nothing to change' });
    const { rationale, ...rest } = patch;
    const c = checkPatch(rest, false);
    if (!c.ok) return c;
    if (rationale !== undefined && rationale !== null && !(typeof rationale === 'string' && rationale.length <= 20000)) return fail('BAD_ARGS', { field: 'rationale', message: 'rationale must be text of at most 20000 characters' });
    const found = await findBook(bookId);
    if (!found || typeof slug !== 'string') return fail('NOT_FOUND');
    const doc = liveDecisions(found).find((d) => d.fm.slug === slug);
    if (!doc) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const cur = await store.read(doc.rel);
    if (!cur) return fail('NOT_FOUND');
    if (opts.baseSha256 !== undefined && opts.baseSha256 !== cur.sha256) return fail('CONFLICT', { current: null });
    const { body } = parseFrontMatter(cur.bytes.toString('utf8'));
    const d = { ...decisionOf(doc), ...c.next };
    // a removed alternative that was chosen clears the choice (and reopens a decided decision) rather than leaving a dangling key
    if (c.next.alternatives && d.chosen !== null && !d.alternatives.some((a) => a.key === d.chosen) && c.next.chosen === undefined) {
      d.chosen = null;
      if (c.next.status === undefined) d.status = 'open';
    }
    const bad = coherent(d);
    if (bad) return bad;
    const text = decisionText({ ...d, created: d.created ?? new Date(Number(now())).toISOString() }, rationale !== undefined ? (typeof rationale === 'string' ? rationale : '') : body);
    const bytes = Buffer.from(text, 'utf8');
    if (bytes.equals(cur.bytes)) return { ok: true, code: 'OK', unchanged: true, slug, sha256: cur.sha256 };
    const r = await run(found, store, 'updateDecision', { slug, fields: Object.keys(patch) }, (tx) => tx.write(doc.rel, bytes, { baseSha256: cur.sha256 }));
    if (!r.ok) return r;
    const after = await store.read(doc.rel);
    return { ok: true, code: 'OK', slug, opId: r.opId, sha256: after?.sha256 ?? null };
  }

  /** Archive a decision (never a hard delete). @param {string} bookId @param {string} slug */
  async function archiveDecision(bookId, slug) {
    const found = await findBook(bookId);
    if (!found || typeof slug !== 'string') return fail('NOT_FOUND');
    const doc = liveDecisions(found).find((d) => d.fm.slug === slug);
    if (!doc) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const cur = await store.read(doc.rel);
    if (!cur) return fail('NOT_FOUND');
    const r = await run(found, store, 'archiveDecision', { slug, file: doc.rel }, (tx) => tx.archive(doc.rel, { baseSha256: cur.sha256 }));
    if (!r.ok) return r;
    return { ok: true, code: 'OK', slug, archived: `archive/${doc.rel}`, opId: r.opId };
  }

  // ---------------------------------------------------------------- inspiration

  /**
   * The note file of an image: assets/inspiration/<name with every "." as "--">.md (a.b.png → a--b--png.md). Uploaded names never hold "--" (safeAttachmentName
   * collapses repeated hyphens), so two uploaded images never share a note; a hand-placed name that would is refused by setInspirationNote (the note names its asset).
   * @param {string} asset book-relative image path
   */
  const noteOf = (asset) => `${INSPIRATION_DIR}/${path.posix.basename(asset).replace(/\./g, '--')}.md`;

  /**
   * Every image under assets/inspiration/ (directly in it) with its note: { asset, url, caption, tags, links, created, note_path, sha256 }. Newest first. Null for an unknown book.
   * @param {string} bookId
   */
  async function listInspiration(bookId) {
    const found = await findBook(bookId);
    if (!found) return null;
    const store = await openStore(bookRootOf(found.book), { recover: false });
    const notes = new Map(extractDocs(found.result, found.book.path).filter((d) => d.kind === 'asset-note' && !d.archived && d.rel.startsWith(`${INSPIRATION_DIR}/`)).map((d) => [d.fm.asset, d]));
    const out = [];
    for (const e of await store.list(INSPIRATION_DIR)) {
      if (e.isDirectory || !IMAGE_RE.test(e.name) || e.name.startsWith('.')) continue;
      const asset = `${INSPIRATION_DIR}/${e.name}`;
      const d = notes.get(asset);
      out.push({
        asset,
        url: `/api/books/${encodeURIComponent(bookId)}/attachments?path=${encodeURIComponent(asset)}`,
        caption: d && typeof d.fm.caption === 'string' ? d.fm.caption : '',
        tags: d && Array.isArray(d.fm.tags) ? d.fm.tags.filter((t) => typeof t === 'string') : [],
        links: d && Array.isArray(d.fm.links) ? d.fm.links.filter((t) => typeof t === 'string') : [],
        created: d ? String(d.fm.created ?? '') : null,
        note_path: d ? d.rel : null,
      });
    }
    return out.sort((a, b) => String(b.created ?? '').localeCompare(String(a.created ?? '')) || a.asset.localeCompare(b.asset));
  }

  /**
   * Create or replace the note of one inspiration image: caption (one line), tags (words), links (ids or slugs). The image must exist under assets/inspiration/.
   * Refusals: BAD_ARGS, NOT_FOUND.
   * @param {string} bookId @param {{ asset?: unknown, caption?: unknown, tags?: unknown, links?: unknown }} args
   */
  async function setInspirationNote(bookId, args = {}) {
    const { asset, caption = '', tags = [], links = [] } = args ?? {};
    if (typeof asset !== 'string' || !asset.startsWith(`${INSPIRATION_DIR}/`) || asset.split('/').length !== 3 || !IMAGE_RE.test(asset) || asset.split('/').some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.'))) {
      return fail('BAD_ARGS', { field: 'asset', message: 'asset must be an image directly under assets/inspiration/' });
    }
    if (!(typeof caption === 'string' && caption.length <= M3_LIMITS.caption && !CONTROL_RE.test(caption))) return fail('BAD_ARGS', { field: 'caption', message: `caption must be one line of at most ${M3_LIMITS.caption} characters` });
    if (!Array.isArray(tags) || tags.length > M3_LIMITS.tags || tags.some((t) => oneLine(t, 40) === null)) return fail('BAD_ARGS', { field: 'tags', message: `tags must be a list of at most ${M3_LIMITS.tags} one-line words` });
    const l = normaliseLinks(links, M3_LIMITS.links, 'links');
    if (!l.ok) return fail('BAD_ARGS', { field: 'links', message: l.message });
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const img = await store.read(asset);
    if (!img) return fail('NOT_FOUND', { message: `no image ${asset}` });
    const file = noteOf(asset);
    const cur = await store.read(file);
    const old = cur ? parseFrontMatter(cur.bytes.toString('utf8')).fm : {};
    if (cur && typeof old.asset === 'string' && old.asset !== asset) return fail('REFUSED_PATH_TAKEN', { field: 'asset', message: `the note file ${file} already belongs to ${old.asset}; rename one of the images` });
    const id = typeof old.id === 'string' && /^note_[0-9A-Z]{26}$/.test(old.id) ? old.id : `note_${ulid()}`;
    const created = typeof old.created === 'string' ? old.created : new Date(Number(now())).toISOString();
    const uniqTags = [...new Set(/** @type {string[]} */ (tags).map((t) => t.trim()))];
    const text = [
      '---',
      'schema: storyforge.asset-note/v1',
      `id: ${id}`,
      `asset: ${JSON.stringify(asset)}`,
      `created: ${JSON.stringify(created)}`,
      `sha256: ${createHash('sha256').update(img.bytes).digest('hex')}`,
      `caption: ${JSON.stringify(caption.trim())}`,
      `tags: ${JSON.stringify(uniqTags)}`,
      `links: ${JSON.stringify(l.value)}`,
      '---',
      '',
    ].join('\n');
    const bytes = Buffer.from(text, 'utf8');
    if (cur && bytes.equals(cur.bytes)) return { ok: true, code: 'OK', unchanged: true, asset, note_path: file };
    const r = await run(found, store, 'setInspirationNote', { asset }, (tx) => (cur ? tx.write(file, bytes, { baseSha256: cur.sha256 }) : tx.create(file, bytes)));
    if (!r.ok) return r;
    return { ok: true, code: 'OK', asset, note_path: file, opId: r.opId };
  }

  /** Archive one inspiration image and its note (never a hard delete). @param {string} bookId @param {string} asset */
  async function archiveInspiration(bookId, asset) {
    if (typeof asset !== 'string' || !asset.startsWith(`${INSPIRATION_DIR}/`) || asset.split('/').length !== 3 || !IMAGE_RE.test(asset)) return fail('BAD_ARGS', { field: 'asset', message: 'asset must be an image directly under assets/inspiration/' });
    const found = await findBook(bookId);
    if (!found) return fail('NOT_FOUND');
    const store = await openStore(bookRootOf(found.book));
    const img = await store.read(asset);
    if (!img) return fail('NOT_FOUND');
    const file = noteOf(asset);
    const note = await store.read(file);
    const r = await run(found, store, 'archiveInspiration', { asset }, async (tx) => {
      await tx.archive(asset, { baseSha256: img.sha256 });
      if (note) await tx.archive(file, { baseSha256: note.sha256 });
    });
    if (!r.ok) return r;
    return { ok: true, code: 'OK', asset, archived: `archive/${asset}`, opId: r.opId };
  }

  /**
   * v3 Phase 9 M3: the image of every chapter that has one ({ id, chapter, image, url }), read from the chapter.md files. Null for an unknown book.
   * @param {string} bookId
   */
  async function listChapterImages(bookId) {
    const found = await findBook(bookId);
    if (!found) return null;
    const out = [];
    for (const d of extractDocs(found.result, found.book.path)) {
      if (d.kind !== 'chapter' || d.archived || typeof d.fm.image !== 'string' || !IMAGE_RE.test(d.fm.image) || !d.fm.image.startsWith('assets/')) continue;
      out.push({ id: String(d.fm.id), chapter: d.fm.chapter, image: d.fm.image, url: `/api/books/${encodeURIComponent(bookId)}/attachments?path=${encodeURIComponent(d.fm.image)}` });
    }
    return out;
  }

  return { listDecisions, createDecision, updateDecision, archiveDecision, listInspiration, setInspirationNote, archiveInspiration, listChapterImages };
}
