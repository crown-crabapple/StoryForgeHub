// V3-P6 connected series studio (docs/contracts/V3-P6-series-studio.md sections 2 to 4): the series timeline, where a shared entry is used, and canon snapshots.
// Reads come from the validated documents (and the book indexes through the repository's own backlinks and mentions); the writes are one journaled batch of the
// series store (objects first, then the snapshot file; a delete moves the file into the trash). No filesystem access here except through @storyforge/store:
// file bytes and folder listings come from the functions fs-repository.mjs passes in. Access filtering is the caller's job (apps/server book-scope.mjs).
import { createHash } from 'node:crypto';
import path from 'node:path';
import { CANON_DIR, SERIES_NOTES_DIR, SERIES_NOTE_LIMITS, canonObjectPath, extractDocs, extractShared, isCanonSlug, isSeriesNoteSlug, parseCanonSnapshot, parseSeriesNote, serializeCanonSnapshot, serializeSeriesNote, seriesNoteLineProblem, validate } from '@storyforge/format';
import { slugify, ulid } from '@storyforge/manuscript';
import { openStore } from '@storyforge/store';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const str = (v) => (typeof v === 'string' ? v : null);
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const MAX_SCENES = 20;
const MAX_TITLE = 200;
const MAX_NOTE = 20000;
const NOT_IN_SERIES = fail('NOT_IN_SERIES', { message: 'this book is not in a series' });

/** The series of a book as the API tells it (without the path). @param {{ id: any, slug: any, title: any }} s */
const seriesOut = (s) => ({ id: s.id, slug: s.slug, title: s.title });

/**
 * @param {{ root: string, readValidate: () => Promise<any>, repository: any,
 *   listDir: (libRel: string) => Promise<string[]>, readFileAt: (libRel: string) => Promise<{ bytes: Buffer, mtimeMs: number } | null>, now?: () => number | Date }} deps
 *   `repository` is the repository being built (getTimeline, getBacklinks and getMentions are read from it when a call runs); `listDir` lists the files of a library folder (names, [] when there is none).
 */
export function createSeriesMethods({ root, readValidate, repository, listDir, readFileAt, now }) {
  const abs = (rel) => (rel === '' ? root : path.join(root, ...rel.split('/')));
  const nowIso = () => {
    const t = typeof now === 'function' ? now() : Date.now();
    return new Date(t instanceof Date ? t.getTime() : t).toISOString().replace(/\.\d{3}Z$/, 'Z');
  };

  /** The book and its series (or null series) from a validation result. */
  function contextOf(result, bookId) {
    const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
    if (!book) return null;
    return { result, book, shared: extractShared(result, book.path) };
  }

  /** Every book of the series in series_number order (then title): [{ id, slug, title, series_number, path }]. */
  function seriesBooks(result, series) {
    const rows = result.books
      .filter((/** @type {any} */ b) => b.series === series.slug && typeof b.id === 'string')
      .map((/** @type {any} */ b) => {
        const doc = extractDocs(result, b.path).find((d) => d.kind === 'book');
        return { id: b.id, slug: b.slug ?? null, title: b.title ?? null, series_number: Number.isInteger(doc?.fm.series_number) ? doc.fm.series_number : null, path: b.path, order: b.order };
      });
    const key = (r) => (r.title ?? '').toLowerCase();
    return rows.sort((x, y) => {
      const nx = x.series_number ?? Infinity;
      const ny = y.series_number ?? Infinity;
      return nx !== ny ? (nx < ny ? -1 : 1) : cmp(key(x), key(y)) || cmp(x.id, y.id);
    });
  }

  /** One book's row of a usage answer: link rows, mention count and the scenes that use the entry; `shadowedBy` is true when a nearer shared entry (the series') has the slug. */
  async function usageRow(result, b, entryId, slug, shadowedBy = false) {
    const backlinks = (await repository.getBacklinks(b.id, entryId)) ?? [];
    const mentionRows = (await repository.getMentions(b.id, { entryId })) ?? [];
    const live = new Map(b.order.map((/** @type {any} */ s) => [s.id, s]));
    const linking = backlinks.filter((r) => r.src_id !== entryId);
    const sceneIds = new Set([...linking.filter((r) => r.src_kind === 'scene').map((r) => r.src_id), ...mentionRows.map((r) => r.scene_id)].filter((id) => live.has(id)));
    const scenes = [...sceneIds]
      .map((id) => live.get(id))
      .sort((x, y) => (x.position ?? Infinity) - (y.position ?? Infinity) || cmp(x.id, y.id))
      .slice(0, MAX_SCENES)
      .map((s) => ({ id: s.id, title: s.title ?? null }));
    const shadowed = shadowedBy || (slug !== null && extractDocs(result, b.path).some((d) => !d.archived && ['entry', 'thread', 'event'].includes(d.kind) && d.fm.slug === slug));
    return { id: b.id, slug: b.slug, title: b.title, series_number: b.series_number, links: linking.length, mentions: mentionRows.reduce((n, r) => n + (Number.isFinite(r.count) ? r.count : 0), 0), scenes, shadowed };
  }

  const libOf = (series, rel) => (series.path === '' ? rel : `${series.path}/${rel}`);
  const liveEntries = (shared) => shared.docs.filter((d) => d.kind === 'entry' && !d.archived && typeof d.fm.id === 'string' && typeof d.fm.slug === 'string' && d.fm.slug !== '');

  /** Every snapshot file of the series: { snapshots: [{ ...snapshot, file }], problems: [{ path, message }] }, newest first. */
  async function readSnapshots(series) {
    const dir = libOf(series, CANON_DIR);
    const snapshots = [];
    const problems = [];
    for (const name of (await listDir(dir)).filter((n) => n.endsWith('.md') && !n.startsWith('.')).sort()) {
      const file = `${dir}/${name}`;
      const f = await readFileAt(file);
      if (!f) {
        problems.push({ path: file, message: 'the file cannot be read' });
        continue;
      }
      const r = parseCanonSnapshot(f.bytes.toString('utf8'), name.slice(0, -3));
      if (r.ok) snapshots.push({ ...r.snapshot, file });
      else problems.push({ path: file, message: r.message });
    }
    snapshots.sort((a, b) => cmp(b.taken, a.taken) || cmp(a.slug, b.slug));
    return { snapshots, problems };
  }

  const summaryOf = (s) => ({ id: s.id, slug: s.slug, title: s.title, taken: s.taken, book: s.book, entries: s.entries.length });

  /** The snapshot with this slug (a valid one), or null. */
  async function findSnapshot(series, slug) {
    if (!isCanonSlug(slug)) return null;
    const f = await readFileAt(libOf(series, `${CANON_DIR}/${slug}.md`));
    if (!f) return null;
    const r = parseCanonSnapshot(f.bytes.toString('utf8'), slug);
    return r.ok ? r.snapshot : null;
  }

  /**
   * The usage of a universe entry (v3 Phase 9 M6): every book of every series of the universe, series by slug then series_number. `scope: 'universe'` and `universe` tell the
   * caller which layer the entry is in; each row also names its `series` (slug). `shadowed` is also true when the book's series has an entry with the slug (the nearer one wins).
   */
  async function universeUsage(ctx, doc, series) {
    const universe = ctx.shared.universe;
    const entryId = doc.fm.id;
    const slug = str(doc.fm.slug);
    const memberSeries = [...new Set(ctx.result.books.filter((/** @type {any} */ b) => b.series !== null && extractShared(ctx.result, b.path)?.universe?.path === universe.path).map((/** @type {any} */ b) => b.series))].sort(cmp);
    const books = [];
    for (const seriesSlug of memberSeries) {
      const sharedHere = extractShared(ctx.result, ctx.result.books.find((/** @type {any} */ b) => b.series === seriesSlug).path);
      const seriesHasSlug = slug !== null && (sharedHere?.docs ?? []).some((d) => d.kind === 'entry' && !d.archived && d.fm.slug === slug);
      for (const b of seriesBooks(ctx.result, { slug: seriesSlug })) books.push({ ...(await usageRow(ctx.result, b, entryId, slug, seriesHasSlug)), series: seriesSlug });
    }
    return { shared: true, scope: 'universe', universe: { id: universe.id, slug: universe.slug, title: universe.title }, series, books, hidden: 0 };
  }

  const methods = {
    /**
     * GET /api/books/:b/series-timeline: { series: { id, slug, title } | null, books: [{ id, slug, title, series_number, events }], hidden: 0 }. `events` is each book's own getTimeline().events
     * unchanged, in the book's own order; books are in series_number order (then title). Nothing is reconciled across books. A book outside a series: { series: null, books: [], hidden: 0 }.
     * Null for an unknown book. Access filtering is the caller's job.
     */
    async seriesTimeline(bookId) {
      const ctx = contextOf(await readValidate(), bookId);
      if (!ctx) return null;
      if (!ctx.shared) return { series: null, books: [], hidden: 0 };
      const books = [];
      for (const b of seriesBooks(ctx.result, ctx.shared.series)) {
        const t = await repository.getTimeline(b.id);
        books.push({ id: b.id, slug: b.slug, title: b.title, series_number: b.series_number, events: t?.events ?? [] });
      }
      return { series: seriesOut(ctx.shared.series), books, hidden: 0 };
    },

    /**
     * GET /api/books/:b/entries/:e/series-usage: { shared, series, books: [{ id, slug, title, series_number, links, mentions, scenes: [{ id, title }], shadowed }], hidden: 0 }.
     * `ref` is an entry id or slug. shared: false (books: []) when the entry is the book's own or the book is in no series. Otherwise every book of the series is listed, in series_number
     * order, including books with no use: links = link rows that reach the entry in that book's index, mentions = the entry's mention count there, scenes = up to 20 live scenes that link or
     * mention it (book order), shadowed = the book has its own entry, thread or event with the entry's slug (W309: the shared entry does not reach that book). Null for an unknown book, or
     * an entry that is neither the book's own nor a shared one. Index-backed: INDEX_NOT_READY is thrown like for getBacklinks.
     */
    async seriesUsage(bookId, ref) {
      if (typeof ref !== 'string' || ref === '') return null;
      const ctx = contextOf(await readValidate(), bookId);
      if (!ctx) return null;
      if (!ctx.shared) return { shared: false, series: null, books: [], hidden: 0 };
      const series = seriesOut(ctx.shared.series);
      const matches = (d) => d.kind === 'entry' && !d.archived && (d.fm.id === ref || d.fm.slug === ref);
      if (extractDocs(ctx.result, ctx.book.path).some(matches)) return { shared: false, series, books: [], hidden: 0 };
      const doc = ctx.shared.docs.find(matches);
      if (!doc) {
        const up = ctx.shared.universe?.docs.find(matches);
        if (up && typeof up.fm.id === 'string') return universeUsage(ctx, up, series);
      }
      if (!doc || typeof doc.fm.id !== 'string') return null;
      const entryId = doc.fm.id;
      const slug = str(doc.fm.slug);
      const books = [];
      for (const b of seriesBooks(ctx.result, ctx.shared.series)) books.push(await usageRow(ctx.result, b, entryId, slug));
      return { shared: true, series, books, hidden: 0 };
    },

    /**
     * GET /api/books/:b/canon: { series: { id, slug, title } | null, snapshots: [{ id, slug, title, taken, book, entries: n }], problems: [{ path, message }] }, newest first. A file that cannot be read
     * as a snapshot is a problem (never an exception). A book outside a series: { series: null, snapshots: [], problems: [] }. Null for an unknown book.
     */
    async listCanon(bookId) {
      const ctx = contextOf(await readValidate(), bookId);
      if (!ctx) return null;
      if (!ctx.shared) return { series: null, snapshots: [], problems: [] };
      const { snapshots, problems } = await readSnapshots(ctx.shared.series);
      return { series: seriesOut(ctx.shared.series), snapshots: snapshots.map(summaryOf), problems };
    },

    /**
     * GET /api/books/:b/canon/:slug: { series, id, slug, title, taken, book, note, entries: [{ id, slug, sha256 }], drift: [{ id, slug, state: 'same' | 'changed' | 'archived' | 'removed' | 'added' }] }.
     * drift compares the snapshot with the live shared codex: one row per snapshot entry (in snapshot order; same = the file bytes hash as then, changed = they differ, archived = the entry is in the
     * series archive now, removed = no such entry any more), then one `added` row per live shared entry the snapshot does not list (by slug). slug = the entry's slug now (its slug then when it is gone).
     * Null for an unknown book, a book outside a series, or no such (valid) snapshot.
     */
    async getCanon(bookId, slug) {
      const ctx = contextOf(await readValidate(), bookId);
      if (!ctx?.shared) return null;
      const snap = await findSnapshot(ctx.shared.series, slug);
      if (!snap) return null;
      const docs = ctx.shared.docs.filter((d) => d.kind === 'entry' && typeof d.fm.id === 'string');
      const liveById = new Map(docs.filter((d) => !d.archived).map((d) => [d.fm.id, d]));
      const archivedById = new Map(docs.filter((d) => d.archived).map((d) => [d.fm.id, d]));
      const listed = new Set(snap.entries.map((e) => e.id));
      const drift = [];
      for (const e of snap.entries) {
        const d = liveById.get(e.id);
        if (d) {
          const f = await readFileAt(d.file);
          drift.push({ id: e.id, slug: str(d.fm.slug) ?? e.slug, state: f && sha(f.bytes) === e.sha256 ? 'same' : 'changed' });
        } else if (archivedById.has(e.id)) drift.push({ id: e.id, slug: str(archivedById.get(e.id).fm.slug) ?? e.slug, state: 'archived' });
        else drift.push({ id: e.id, slug: e.slug, state: 'removed' });
      }
      for (const d of liveEntries(ctx.shared).sort((a, b) => cmp(a.fm.slug, b.fm.slug) || cmp(a.fm.id, b.fm.id))) {
        if (!listed.has(d.fm.id)) drift.push({ id: d.fm.id, slug: d.fm.slug, state: 'added' });
      }
      return { series: seriesOut(ctx.shared.series), id: snap.id, slug: snap.slug, title: snap.title, taken: snap.taken, book: snap.book, note: snap.note, entries: snap.entries, drift };
    },

    /**
     * GET /api/books/:b/canon/:slug/diff/:entryId: { before: string | null, after: string | null }: the entry file's text when the snapshot was taken (from the kept object; null when the
     * snapshot does not list the entry or the object is missing) and now (null when the entry is gone; an archived entry gives its archived text). Null for an unknown book, snapshot, or an
     * entry that is in neither.
     */
    async canonDiff(bookId, slug, entryId) {
      if (typeof entryId !== 'string' || entryId === '') return null;
      const ctx = contextOf(await readValidate(), bookId);
      if (!ctx?.shared) return null;
      const snap = await findSnapshot(ctx.shared.series, slug);
      if (!snap) return null;
      const listed = snap.entries.find((e) => e.id === entryId);
      const doc = ctx.shared.docs.find((d) => d.kind === 'entry' && d.fm.id === entryId && !d.archived) ?? ctx.shared.docs.find((d) => d.kind === 'entry' && d.fm.id === entryId);
      if (!listed && !doc) return null;
      let before = null;
      if (listed) {
        const o = await readFileAt(libOf(ctx.shared.series, canonObjectPath(listed.sha256)));
        if (o && sha(o.bytes) === listed.sha256) before = o.bytes.toString('utf8');
      }
      const now = doc ? await readFileAt(doc.file) : null;
      return { before, after: now ? now.bytes.toString('utf8') : null };
    },

    /**
     * POST /api/books/:b/canon: take a snapshot of the series' live shared entries. args { title, slug?, book?, note? }: slug defaults to a slug of the title; book (optional) must be a book id of the series.
     * One batch of the series store (journaled): the content-addressed objects `canon/objects/<2hex>/<sha256>` that are not there yet, then `canon/<slug>.md`. Resolves with
     * { ok: true, code: 'OK', snapshot: { id, slug, title, taken, book, note, entries: n }, opId } or { ok: false, code }: NOT_FOUND (unknown book), NOT_IN_SERIES, BAD_ARGS (field), SLUG_TAKEN.
     */
    async createCanon(bookId, args = {}) {
      const a = args !== null && typeof args === 'object' ? args : {};
      if (typeof a.title !== 'string' || a.title.trim() === '' || a.title.length > MAX_TITLE) return fail('BAD_ARGS', { field: 'title', message: `title must be text of 1 to ${MAX_TITLE} characters` });
      if (a.slug !== undefined && !isCanonSlug(a.slug)) return fail('BAD_ARGS', { field: 'slug', message: 'slug must be lowercase words joined by hyphens' });
      if (a.note !== undefined && (typeof a.note !== 'string' || a.note.length > MAX_NOTE)) return fail('BAD_ARGS', { field: 'note', message: `note must be text of at most ${MAX_NOTE} characters` });
      if (a.book !== undefined && typeof a.book !== 'string') return fail('BAD_ARGS', { field: 'book', message: 'book must be a book id' });
      const ctx = contextOf(await validate(root), bookId);
      if (!ctx) return fail('NOT_FOUND');
      if (!ctx.shared) return NOT_IN_SERIES;
      const series = ctx.shared.series;
      if (a.book !== undefined && !seriesBooks(ctx.result, series).some((b) => b.id === a.book)) return fail('BAD_ARGS', { field: 'book', message: 'book must be a book of this series' });
      const slug = a.slug ?? slugify(a.title);
      if (!isCanonSlug(slug)) return fail('BAD_ARGS', { field: 'slug', message: 'the title gives no usable slug; send a slug' });
      const store = await openStore(abs(series.path));
      const rel = `${CANON_DIR}/${slug}.md`;
      if (await store.exists(rel)) return fail('SLUG_TAKEN', { slug, message: `a snapshot named ${slug} already exists` });
      const entries = [];
      /** @type {Map<string, Buffer>} */
      const objects = new Map();
      for (const d of liveEntries(ctx.shared).sort((x, y) => cmp(x.fm.slug, y.fm.slug) || cmp(x.fm.id, y.fm.id))) {
        const cur = await store.read(d.rel);
        if (!cur) return fail('ERROR', { message: `${d.rel} cannot be read` });
        entries.push({ id: d.fm.id, slug: d.fm.slug, sha256: cur.sha256 });
        objects.set(cur.sha256, cur.bytes);
      }
      const snapshot = { id: `note_${ulid()}`, slug, title: a.title.trim(), taken: nowIso(), book: a.book ?? null, entries, note: a.note ?? '' };
      let text;
      try {
        text = serializeCanonSnapshot(snapshot);
      } catch (e) {
        return fail('BAD_ARGS', { message: String(/** @type {any} */ (e)?.message ?? e) });
      }
      const r = await store.batch(
        'createCanon',
        { id: snapshot.id, slug },
        async (tx) => {
          for (const [hash, bytes] of objects) {
            if (!(await store.exists(canonObjectPath(hash)))) await tx.create(canonObjectPath(hash), bytes);
          }
          await tx.create(rel, Buffer.from(text, 'utf8'));
        },
      );
      if (!r.ok) return r.code === 'EXISTS' ? fail('SLUG_TAKEN', { slug, message: `a snapshot named ${slug} already exists` }) : fail(r.code, r.message ? { message: r.message } : {});
      return { ok: true, code: 'OK', snapshot: { ...summaryOf(snapshot), note: snapshot.note }, opId: r.opId ?? null };
    },

    /**
     * POST /api/books/:b/canon/:slug/delete: move the snapshot file into the trash (one journaled batch of the series store; `.storyforge/trash/<opId>/canon/<slug>.md` keeps the bytes). The kept
     * objects stay (other snapshots may share them). Resolves with { ok: true, code: 'OK', slug, opId } or { ok: false, code }: NOT_FOUND (unknown book or snapshot file), NOT_IN_SERIES.
     */
    async deleteCanon(bookId, slug) {
      const ctx = contextOf(await validate(root), bookId);
      if (!ctx) return fail('NOT_FOUND');
      if (!ctx.shared) return NOT_IN_SERIES;
      if (!isCanonSlug(slug)) return fail('NOT_FOUND');
      const store = await openStore(abs(ctx.shared.series.path));
      const rel = `${CANON_DIR}/${slug}.md`;
      const cur = await store.read(rel);
      if (!cur) return fail('NOT_FOUND');
      const r = await store.batch('deleteCanon', { slug }, (tx) => tx.remove(rel, { baseSha256: cur.sha256 }));
      if (!r.ok) return r.code === 'NOT_FOUND' ? fail('NOT_FOUND') : r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
      return { ok: true, code: 'OK', slug, opId: r.opId ?? null };
    },
  };
  return Object.assign(methods, createSeriesNoteMethods({ abs, contextOf, readValidate, listDir, readFileAt, libOf, nowIso }));
}

/**
 * Series notes (`<series>/notes/<slug>.md`, @storyforge/format series-notes.mjs): notes about the whole series that belong to no one book. Every book of the series
 * reads the same notes. Writes are journaled batches of the series store (a delete moves the file into the trash). `base_sha256` guards an edit.
 */
function createSeriesNoteMethods({ abs, contextOf, readValidate, listDir, readFileAt, libOf, nowIso }) {
  /** Every note file of the series: { notes: [{ ...note, sha256 }], problems }, newest change first. */
  async function readNotes(series) {
    const dir = libOf(series, SERIES_NOTES_DIR);
    const notes = [];
    const problems = [];
    for (const name of (await listDir(dir)).filter((n) => n.endsWith('.md') && !n.startsWith('.') && n !== 'book.md').sort()) {
      const file = `${dir}/${name}`;
      const f = await readFileAt(file);
      if (!f) {
        problems.push({ path: file, message: 'the file cannot be read' });
        continue;
      }
      const r = parseSeriesNote(f.bytes.toString('utf8'), name.slice(0, -3));
      if (r.ok) notes.push({ ...r.note, sha256: sha(f.bytes), path: file });
      else problems.push({ path: file, message: r.message });
    }
    notes.sort((a, b) => cmp(b.updated, a.updated) || cmp(a.slug, b.slug));
    return { notes, problems };
  }

  /** The checked fields of a create or an edit: { title?, category?, body? } or a BAD_ARGS failure. */
  function fieldsOf(a, creating) {
    const t = a.title === undefined && !creating ? null : seriesNoteLineProblem(a.title, SERIES_NOTE_LIMITS.title, 'title', true);
    if (t) return fail('BAD_ARGS', { field: 'title', message: t });
    const c = a.category === undefined ? null : seriesNoteLineProblem(a.category, SERIES_NOTE_LIMITS.category, 'category', false);
    if (c) return fail('BAD_ARGS', { field: 'category', message: c });
    if (a.body !== undefined && (typeof a.body !== 'string' || a.body.length > SERIES_NOTE_LIMITS.body)) return fail('BAD_ARGS', { field: 'body', message: `body must be text of at most ${SERIES_NOTE_LIMITS.body} characters` });
    return { ok: true };
  }

  /** The series of the book with an open store, or a failure. */
  async function seriesOf(bookId) {
    const ctx = contextOf(await validate(abs('')), bookId);
    if (!ctx) return { failure: fail('NOT_FOUND') };
    if (!ctx.shared) return { failure: NOT_IN_SERIES };
    return { series: ctx.shared.series, store: await openStore(abs(ctx.shared.series.path)) };
  }

  const out = (n) => ({ id: n.id, slug: n.slug, title: n.title, category: n.category, created: n.created, updated: n.updated, body: n.body, sha256: n.sha256 });

  return {
    /** GET /api/books/:b/series-notes: { series, notes: [{ id, slug, title, category, created, updated, body, sha256 }], problems }; series null (and no notes) for a standalone book; null for an unknown book. */
    async listSeriesNotes(bookId) {
      const ctx = contextOf(await readValidate(), bookId);
      if (!ctx) return null;
      if (!ctx.shared) return { series: null, notes: [], problems: [] };
      const { notes, problems } = await readNotes(ctx.shared.series);
      return { series: seriesOut(ctx.shared.series), notes: notes.map(out), problems };
    },

    /** POST /api/books/:b/series-notes { title, category?, body? }: a new note; its slug comes from the title (-2, -3 when taken). { ok, note, opId } or BAD_ARGS / NOT_IN_SERIES / NOT_FOUND. */
    async createSeriesNote(bookId, args = {}) {
      const a = args !== null && typeof args === 'object' ? args : {};
      const checked = fieldsOf(a, true);
      if (!checked.ok) return checked;
      const s = await seriesOf(bookId);
      if (s.failure) return s.failure;
      const stem = slugify(a.title).slice(0, 70).replace(/-+$/, '') || 'note';
      let slug = null;
      for (let n = 1; n < 1000 && slug === null; n++) {
        const candidate = n === 1 ? stem : `${stem}-${n}`;
        if (isSeriesNoteSlug(candidate) && !(await s.store.exists(`${SERIES_NOTES_DIR}/${candidate}.md`))) slug = candidate;
      }
      if (slug === null) return fail('SLUG_TAKEN', { message: 'too many notes with that title' });
      const at = nowIso();
      const note = { id: `note_${ulid()}`, slug, title: a.title.trim(), category: typeof a.category === 'string' && a.category.trim() !== '' ? a.category.trim() : null, created: at, updated: at, body: typeof a.body === 'string' ? a.body : '' };
      const bytes = Buffer.from(serializeSeriesNote(note), 'utf8');
      const r = await s.store.batch('createSeriesNote', { id: note.id, slug }, (tx) => tx.create(`${SERIES_NOTES_DIR}/${slug}.md`, bytes));
      if (!r.ok) return r.code === 'EXISTS' ? fail('SLUG_TAKEN', { slug, message: `a note named ${slug} already exists` }) : fail(r.code, r.message ? { message: r.message } : {});
      return { ok: true, code: 'OK', note: out({ ...note, body: note.body.replace(/\r\n/g, '\n').trim(), sha256: sha(bytes) }), opId: r.opId ?? null };
    },

    /** POST /api/books/:b/series-notes/:slug { title?, category?, body?, base_sha256? }: change a note (null or '' category removes it). CONFLICT (with the current note) when the file is not the one the author saw. */
    async updateSeriesNote(bookId, slug, args = {}) {
      const a = args !== null && typeof args === 'object' ? args : {};
      const checked = fieldsOf(a, false);
      if (!checked.ok) return checked;
      if (a.base_sha256 !== undefined && typeof a.base_sha256 !== 'string') return fail('BAD_ARGS', { field: 'base_sha256', message: 'base_sha256 must be a string' });
      const s = await seriesOf(bookId);
      if (s.failure) return s.failure;
      if (!isSeriesNoteSlug(slug)) return fail('NOT_FOUND');
      const rel = `${SERIES_NOTES_DIR}/${slug}.md`;
      const cur = await s.store.read(rel);
      if (!cur) return fail('NOT_FOUND');
      const parsed = parseSeriesNote(cur.bytes.toString('utf8'), slug);
      if (!parsed.ok) return fail('BAD_ARGS', { message: `the note file cannot be read: ${parsed.message}` });
      if (typeof a.base_sha256 === 'string' && a.base_sha256 !== cur.sha256) return fail('CONFLICT', { current: out({ ...parsed.note, sha256: cur.sha256 }) });
      const note = {
        ...parsed.note,
        ...(a.title !== undefined ? { title: a.title.trim() } : {}),
        ...(a.category !== undefined ? { category: typeof a.category === 'string' && a.category.trim() !== '' ? a.category.trim() : null } : {}),
        ...(a.body !== undefined ? { body: a.body } : {}),
        updated: nowIso(),
      };
      const bytes = Buffer.from(serializeSeriesNote(note), 'utf8');
      const r = await s.store.batch('updateSeriesNote', { id: note.id, slug }, (tx) => tx.write(rel, bytes, { baseSha256: cur.sha256 }));
      if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
      return { ok: true, code: 'OK', note: out({ ...note, body: note.body.replace(/\r\n/g, '\n').trim(), sha256: sha(bytes) }), opId: r.opId ?? null };
    },

    /** POST /api/books/:b/series-notes/:slug/delete: the file goes into the trash (journaled; Undo brings it back). */
    async deleteSeriesNote(bookId, slug) {
      const s = await seriesOf(bookId);
      if (s.failure) return s.failure;
      if (!isSeriesNoteSlug(slug)) return fail('NOT_FOUND');
      const rel = `${SERIES_NOTES_DIR}/${slug}.md`;
      const cur = await s.store.read(rel);
      if (!cur) return fail('NOT_FOUND');
      const r = await s.store.batch('deleteSeriesNote', { slug }, (tx) => tx.remove(rel, { baseSha256: cur.sha256 }));
      if (!r.ok) return r.code === 'NOT_FOUND' ? fail('NOT_FOUND') : r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
      return { ok: true, code: 'OK', slug, opId: r.opId ?? null };
    },
  };
}
