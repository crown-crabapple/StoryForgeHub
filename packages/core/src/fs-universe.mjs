// Universes (v3 Phase 9 M6, ADR 0014): a library-level record above series, `_universes/<slug>/universe.md`, with universe-wide codex entries
// in `_universes/<slug>/codex/`. This module lists universes and writes the record: create, rename / labels, and which series belong to it.
// Entry writes (a universe entry is written in the universe folder) are in fs-world.mjs, next to the series ones.
// No filesystem access here: everything goes through @storyforge/store (writeNewTree for the new folder, which also makes the `_universes` parent;
// a store opened at the library root for reads and edits). Every change to a universe reconciles the index of every book that can see it.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { extractShared, extractUniverses, validate } from '@storyforge/format';
import { editFrontMatterLine, formatYamlString, labelLines, normaliseLabels, replaceFrontMatterBlock, SLUG_RE, slugify, ulid } from '@storyforge/manuscript';
import { escapesRoot, openStore, writeNewTree } from '@storyforge/store';
import { checkTitle } from './create-series.mjs';

const fail = (code, extra = {}) => ({ ok: false, code, ...extra });
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const UNIVERSES = '_universes';

/** The `labels` a universe.md defines: [{ name, color }]. @param {any} fm */
const labelDefs = (fm) => (Array.isArray(fm?.labels) ? fm.labels.filter((l) => l && typeof l === 'object' && typeof l.name === 'string' && l.name.trim() !== '').map((l) => ({ name: l.name, color: typeof l.color === 'string' ? l.color : null })) : []);

/** Lines of the `series:` block. @param {string[]} list */
const seriesLines = (list) => (list.length === 0 ? ['series: []'] : ['series:', ...list.map((s) => `  - ${formatYamlString(s)}`)]);

/**
 * @param {{ root: string, readValidate: () => Promise<any>, reconcile: (bookPath: string) => Promise<any>, afterWrite: (bookPath: string) => void,
 *   libraryKind: () => Promise<string>, seriesSlugs: () => Promise<string[]>, rescan: () => Promise<void> }} deps
 *   `reconcile` brings one book's index up to date; `seriesSlugs` lists the series of the library; `rescan` has the watcher look for the new folder.
 */
export function createUniverseMethods({ root, readValidate, reconcile, afterWrite, libraryKind, seriesSlugs, rescan }) {
  const abs = (rel) => path.join(root, ...rel.split('/').filter(Boolean));

  /** Reconcile every book of the given series (or, without a list, every book that is in a series of a universe). */
  async function reconcileSeries(result, slugs) {
    for (const b of result.books) {
      if (b.series === null || !slugs.has(b.series)) continue;
      if (typeof reconcile === 'function') await reconcile(b.path);
      else afterWrite(b.path);
    }
  }

  /** Universe folders that exist on disk but are not usable (so a slug is still taken). */
  async function takenFolders() {
    const store = await openStore(root, { recover: false });
    return new Set((await store.list(UNIVERSES)).filter((e) => e.isDirectory).map((e) => e.name));
  }

  return {
    /**
     * [{ id, slug, title, path, sha256, series: [slug], labels: [{ name, color }], entries: n }] by slug: every universe of the library. `series` are the series slugs the record lists
     * (a slug that is no series is still shown: the validator warns). `entries` counts the live universe-wide entries. `sha256` is universe.md as read (the `base_sha256` of an update).
     */
    async listUniverses() {
      const result = await readValidate();
      const out = [];
      for (const u of extractUniverses(result)) {
        if (u.slug === null || u.id === null) continue;
        const bytes = await (await openStore(root, { recover: false })).read(u.file);
        out.push({
          id: u.id,
          slug: u.slug,
          title: u.title,
          path: u.path,
          sha256: bytes ? bytes.sha256 : null,
          series: [...u.series],
          labels: labelDefs(u.doc.fm),
          entries: u.docs.filter((d) => d.kind === 'entry' && !d.archived).length,
        });
      }
      return out.sort((a, b) => cmp(a.slug, b.slug));
    },

    /**
     * Create `_universes/<slug>/universe.md`. args { title, slug? } (the slug defaults to a slug of the title). Refused: BAD_TITLE, BAD_SLUG, OUTSIDE_ROOT (not a library folder),
     * SLUG_TAKEN (another universe, a series or a book uses the slug), FOLDER_EXISTS. Resolves with { ok: true, code: 'OK', universeId, slug, path } or { ok: false, code, field, message }.
     * @param {{ title: string, slug?: string }} input
     */
    async createUniverse(input) {
      const args = input !== null && typeof input === 'object' ? input : {};
      const refuse = (code, field, message, extra = {}) => fail(code, { field, message, ...extra });
      const t = checkTitle(args.title, 'universe');
      if (!t.ok) return refuse(t.code, 'title', t.message);
      const slug = args.slug === undefined || args.slug === null || args.slug === '' ? slugify(t.title) : args.slug;
      if (typeof slug !== 'string' || slug.length < 1 || slug.length > 60 || !SLUG_RE.test(slug)) {
        return refuse('BAD_SLUG', 'slug', args.slug === undefined || args.slug === null || args.slug === ''
          ? 'The title has no letters or digits to make a folder name from; type a folder name.'
          : 'The folder name can use only lower-case letters a-z, digits and single hyphens (1 to 60 characters).');
      }
      if ((await libraryKind()) !== 'library') return refuse('OUTSIDE_ROOT', null, 'Universes can only be created in a library folder, not inside a single book or a series folder.');
      const result = await validate(root);
      const bookSlugs = result.books.map((/** @type {any} */ b) => b.slug);
      const taken = new Set([...bookSlugs, ...(await seriesSlugs()), ...extractUniverses(result).map((u) => u.slug), ...(await takenFolders())]);
      if (taken.has(slug)) return refuse('SLUG_TAKEN', 'slug', `Another universe, series or book already uses the name "${slug}".`);
      const rel = `${UNIVERSES}/${slug}`;
      if (await escapesRoot(root, rel)) return refuse('OUTSIDE_ROOT', 'slug', 'That location is outside the library folder.');
      const id = `universe_${ulid()}`;
      const text = `---\nschema: storyforge.universe/v1\nid: ${id}\nslug: ${slug}\ntitle: ${JSON.stringify(t.title)}\nseries: []\n---\n\n`;
      // writeNewTree (not createTree): it makes the `_universes` parent the first time, and in database mode it is one operation, database first
      const made = await writeNewTree(abs(rel), () => [['universe.md', Buffer.from(text, 'utf8')]]);
      if (!made.ok) return refuse('FOLDER_EXISTS', 'slug', `A universe folder named "${slug}" already exists.`);
      await rescan();
      return { ok: true, code: 'OK', universeId: id, slug, path: rel };
    },

    /**
     * Change a universe's title and / or labels (only those lines of universe.md change). `base_sha256` (optional) is universe.md as the author saw it: CONFLICT when it changed.
     * Resolves with { ok: true, code: 'OK', slug, changed: [keys], sha256 } (`unchanged: true` when nothing differs) or { ok: false, code } (NOT_FOUND, BAD_ARGS (field), CONFLICT).
     * @param {string} slug @param {{ title?: string, labels?: { name: string, color: string }[], base_sha256?: string }} patch
     */
    async updateUniverse(slug, patch) {
      const p = patch !== null && typeof patch === 'object' ? patch : {};
      if (p.title === undefined && p.labels === undefined) return fail('BAD_ARGS', { field: null, message: 'nothing to change: send a title or labels' });
      if (p.base_sha256 !== undefined && (typeof p.base_sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(p.base_sha256))) return fail('BAD_ARGS', { field: 'base_sha256', message: 'base_sha256 must be the 64-character hash from the universe list' });
      let title = null;
      if (p.title !== undefined) {
        const t = checkTitle(p.title, 'universe');
        if (!t.ok) return fail('BAD_ARGS', { field: 'title', message: t.message });
        title = t.title;
      }
      let labels = null;
      if (p.labels !== undefined) {
        const n = normaliseLabels(p.labels);
        if (!n.ok) return fail('BAD_ARGS', { field: 'labels', message: n.message });
        labels = n.labels;
      }
      if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return fail('NOT_FOUND');
      const store = await openStore(root);
      const rel = `${UNIVERSES}/${slug}/universe.md`;
      const cur = await store.read(rel);
      if (!cur) return fail('NOT_FOUND');
      if (p.base_sha256 !== undefined && p.base_sha256 !== cur.sha256) return fail('CONFLICT', { current: null });
      let bytes = cur.bytes;
      const changed = [];
      if (title !== null) {
        const e = editFrontMatterLine(bytes, 'title', title);
        if (!e.ok) return fail(e.code, { field: 'title', message: e.message });
        if (e.changed) changed.push('title');
        bytes = e.buf;
      }
      if (labels !== null) {
        const e = replaceFrontMatterBlock(bytes, 'labels', labelLines(labels), { after: ['series', 'title', 'slug', 'id'] });
        if (!e.ok) return fail(e.code, { field: 'labels', message: e.message });
        if (e.changed) changed.push('labels');
        bytes = e.buf;
      }
      if (changed.length === 0) return { ok: true, code: 'OK', slug, changed: [], unchanged: true, sha256: cur.sha256 };
      const r = await store.batch('updateUniverse', { slug, changed }, (tx) => tx.write(rel, bytes, { baseSha256: cur.sha256 }));
      if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
      const result = await validate(root);
      const u = extractUniverses(result).find((x) => x.slug === slug);
      if (u) await reconcileSeries(result, new Set(u.series));
      return { ok: true, code: 'OK', slug, changed, sha256: sha(bytes), opId: r.opId ?? null };
    },

    /**
     * Add and / or remove one series of a universe. args { add?: seriesSlug, remove?: seriesSlug }. A series belongs to at most one universe: adding one that another universe lists removes
     * it there, in the SAME store batch (both universe.md files change together or not at all). Removing a series that is not listed is a no-op. Every book of an affected series is reconciled.
     * Resolves with { ok: true, code: 'OK', slug, series: [slug], moved_from: slug | null, changed } or { ok: false, code } (NOT_FOUND, BAD_ARGS (field)).
     * @param {string} slug @param {{ add?: string, remove?: string }} args
     */
    async setUniverseSeries(slug, args) {
      const a = args !== null && typeof args === 'object' ? args : {};
      if (a.add === undefined && a.remove === undefined) return fail('BAD_ARGS', { field: null, message: 'nothing to change: send add or remove (a series slug)' });
      for (const k of ['add', 'remove']) {
        if (a[k] !== undefined && (typeof a[k] !== 'string' || !SLUG_RE.test(a[k]) || a[k].length > 60)) return fail('BAD_ARGS', { field: k, message: `${k} must be a series slug` });
      }
      if (a.add !== undefined && a.add === a.remove) return fail('BAD_ARGS', { field: 'remove', message: 'add and remove name the same series' });
      if (typeof slug !== 'string' || !SLUG_RE.test(slug)) return fail('NOT_FOUND');
      const result = await validate(root);
      const universes = extractUniverses(result);
      const target = universes.find((u) => u.slug === slug);
      if (!target) return fail('NOT_FOUND');
      if (a.add !== undefined && !(await seriesSlugs()).includes(a.add)) return fail('BAD_ARGS', { field: 'add', message: `no series "${a.add}" in this library` });

      /** @type {Map<string, string[]>} universe slug -> its new series list (only the ones that change) */
      const next = new Map();
      let list = [...target.series];
      if (a.remove !== undefined) list = list.filter((s) => s !== a.remove);
      if (a.add !== undefined && !list.includes(a.add)) list.push(a.add);
      if (list.join('\n') !== target.series.join('\n')) next.set(target.slug, list);
      let movedFrom = null;
      if (a.add !== undefined) {
        for (const u of universes) {
          if (u.slug === target.slug || !u.series.includes(a.add)) continue;
          next.set(u.slug, u.series.filter((s) => s !== a.add));
          movedFrom ??= u.slug;
        }
      }
      if (next.size === 0) return { ok: true, code: 'OK', slug, series: list, moved_from: null, changed: false, unchanged: true };

      const store = await openStore(root);
      const edits = [];
      for (const [uSlug, uList] of next) {
        const rel = `${UNIVERSES}/${uSlug}/universe.md`;
        const cur = await store.read(rel);
        if (!cur) return fail('NOT_FOUND');
        const e = replaceFrontMatterBlock(cur.bytes, 'series', seriesLines(uList), { after: ['title', 'slug', 'id'] });
        if (!e.ok) return fail(e.code, { field: 'series', message: `${rel}: ${e.message}` });
        edits.push({ rel, bytes: e.buf, base: cur.sha256 });
      }
      const touched = new Set([a.add, a.remove].filter((s) => typeof s === 'string'));
      const r = await store.batch('setUniverseSeries', { slug, ...(a.add ? { add: a.add } : {}), ...(a.remove ? { remove: a.remove } : {}) }, async (tx) => {
        for (const e of edits) {
          const w = await tx.write(e.rel, e.bytes, { baseSha256: e.base });
          if (!w.ok) return w;
        }
        return null;
      });
      if (!r.ok) return r.code === 'CONFLICT' ? fail('CONFLICT', { current: null }) : fail(r.code, r.message ? { message: r.message } : {});
      const after = await validate(root);
      await reconcileSeries(after, touched);
      return { ok: true, code: 'OK', slug, series: list, moved_from: movedFrom, changed: true, opId: r.opId ?? null };
    },
  };
}

/** The universe a book's series belongs to, as { id, slug, title, path } (or null). @param {any} result validate() @param {{ path: string }} book */
export function universeOfBook(result, book) {
  const u = extractShared(result, book.path)?.universe;
  return u ? { id: u.id, slug: u.slug, title: u.title, path: u.path } : null;
}
