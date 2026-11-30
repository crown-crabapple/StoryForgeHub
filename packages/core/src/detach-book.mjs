// detachBookFromSeries (v3 Phase 6, contract V3-P6 §5): the reverse of moveBookToSeries. A book that sits in a series folder moves back to the
// library root with the same folder name, and its `series_number` line leaves book.md. Every id inside the book stays as it is; the series'
// shared files stay in the series.
//
// Before the move the author may copy into the book each shared entry it uses (copyEntryIntoBook: a NEW id, the same slug), so its wiki-links,
// which resolve by slug, keep working once the series is out of reach. References that name a shared entry by id (an arc's character, a clue's
// knower, a relationship, a front-matter reference) cannot follow a copy (ids are unique across the library, E201), so the preview lists them
// as unresolved either way. Nothing is moved until every check has passed; a failed copy stops before the move and lists the copies already
// made (each is its own journaled operation and can be undone).
import path from 'node:path';
import { extractDocs, extractLinks, extractShared } from '@storyforge/format';
import { moveTree, openStore } from '@storyforge/store';

/** @param {string} code @param {string} message @param {Record<string, unknown>} [extra] */
const refuse = (code, message, extra = {}) => ({ ok: false, code, message, ...extra });

/**
 * Which shared entries a book reaches, and how. Pure: reads a validate() result.
 * `links`: wiki-links and references in the book (or in shared entries it reaches, which a copy would bring along) whose target is the shared
 * entry. `idRefs`: the book's files that name the entry's id anywhere in their front matter or body (these break after a detach, copy or not).
 * An entry the book shadows with its own (same slug) is not reached: the book's links already land on its own entry.
 * @param {any} result what validate() returned @param {{ path: string }} book
 * @returns {{ series: { id: string, slug: string, title: string, path: string }, used: { id: string, slug: string, name: string | null, links: number, idRefs: string[] }[] } | null}
 *   null when the book is not in a series
 */
export function detachUsage(result, book) {
  const shared = extractShared(result, book.path);
  if (!shared) return null;
  const docs = extractDocs(result, book.path);
  const links = extractLinks(result, book.path);
  const sharedEntries = new Map(shared.docs.filter((/** @type {any} */ d) => d.kind === 'entry' && typeof d.fm.id === 'string').map((/** @type {any} */ d) => [d.fm.id, d]));
  const ownSlugs = new Set(docs.filter((/** @type {any} */ d) => ['entry', 'thread', 'event'].includes(d.kind) && !d.archived).map((/** @type {any} */ d) => d.fm?.slug));
  const ownIds = new Set(docs.map((/** @type {any} */ d) => d.fm?.id).filter((/** @type {unknown} */ x) => typeof x === 'string'));

  /** @type {Map<string, number>} */
  const linkCount = new Map();
  for (const l of links) if (sharedEntries.has(l.target_id) && !ownIds.has(l.target_id)) linkCount.set(l.target_id, (linkCount.get(l.target_id) ?? 0) + 1);

  /** @type {Map<string, string[]>} */
  const idRefs = new Map();
  for (const d of docs) {
    const text = `${JSON.stringify(d.fm ?? {})}\n${typeof d.body === 'string' ? d.body : ''}`;
    for (const id of sharedEntries.keys()) {
      if (!text.includes(id)) continue;
      if (!idRefs.has(id)) idRefs.set(id, []);
      idRefs.get(id)?.push(d.rel);
    }
  }

  // shared entries the reached ones link to: a copy carries those links into the book, so they must resolve there too
  const reached = new Set([...linkCount.keys(), ...idRefs.keys()]);
  const queue = [...reached];
  while (queue.length > 0) {
    const from = /** @type {string} */ (queue.shift());
    for (const l of shared.links ?? []) {
      if (l.src_id !== from || !sharedEntries.has(l.target_id) || ownIds.has(l.target_id)) continue;
      linkCount.set(l.target_id, (linkCount.get(l.target_id) ?? 0) + 1);
      if (!reached.has(l.target_id)) {
        reached.add(l.target_id);
        queue.push(l.target_id);
      }
    }
  }

  const used = [...reached]
    .map((id) => {
      const d = sharedEntries.get(id);
      return { id, slug: String(d.fm.slug ?? ''), name: typeof d.fm.name === 'string' ? d.fm.name : null, archived: d.archived === true, shadowed: ownSlugs.has(d.fm.slug), links: linkCount.get(id) ?? 0, idRefs: idRefs.get(id) ?? [] };
    })
    .sort((a, b) => (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  return { series: shared.series, used: used.map(({ archived, shadowed, ...u }) => ({ ...u, ...(archived ? { archived } : {}), ...(shadowed ? { shadowed } : {}) })) };
}

/** The bytes of book.md without its top-level `series_number` line (front matter only), or null when there is none. @param {Buffer} bytes */
export function withoutSeriesNumber(bytes) {
  const text = bytes.toString('utf8');
  const nl = text.indexOf('\n');
  const first = text.slice(0, nl).replace(/\r$/, '');
  if (nl < 0 || (first.charCodeAt(0) === 0xfeff ? first.slice(1) : first) !== '---') return null;
  const lines = text.split('\n');
  for (let i = 1; i < lines.length; i++) {
    const line = lines[i].replace(/\r$/, '');
    if (line === '---' || line === '...') return null; // end of the front matter: no such line
    if (/^series_number\s*:/.test(line)) {
      lines.splice(i, 1);
      return Buffer.from(lines.join('\n'), 'utf8');
    }
  }
  return null;
}

/**
 * @param {{
 *   root: string,
 *   probe: { libraryKind(): Promise<string>, exists(relDir: string): Promise<boolean> },
 *   readValidate: () => Promise<any>,
 *   bookById: (bookId: string) => Promise<{ id: string, path: string } | null>,
 *   copyEntry: (bookId: string, entryId: string) => Promise<any>,
 *   beforeMove: (bookPath: string) => Promise<void>,
 *   afterMove: (oldPath: string, newPath: string, bookId: string, moved: boolean) => Promise<void>,
 * }} deps  `copyEntry` is copyEntryIntoBook; `beforeMove`/`afterMove` as for moveBookToSeries.
 * @returns {(bookId: string, input: any) => Promise<any>}
 */
export function detachBookFromSeriesMethod({ root, probe, readValidate, bookById, copyEntry, beforeMove, afterMove }) {
  return async function detachBookFromSeries(bookId, input) {
    const args = input !== null && typeof input === 'object' ? input : {};
    if (args.dryRun !== undefined && typeof args.dryRun !== 'boolean') return refuse('BAD_ARGS', 'dryRun must be true or false');
    if (args.copyShared !== undefined && typeof args.copyShared !== 'boolean') return refuse('BAD_ARGS', 'copyShared must be true or false');
    if (typeof args.expectSeries !== 'string' || args.expectSeries === '') return refuse('BAD_ARGS', 'expectSeries must name the series the book is leaving');
    const copyShared = args.copyShared !== false;
    if (typeof bookId !== 'string' || bookId === '') return refuse('NOT_FOUND', 'That book does not exist in this library.');
    if ((await probe.libraryKind()) !== 'library') return refuse('OUTSIDE_ROOT', 'Books can only leave a series inside a library folder.');

    const book = await bookById(bookId);
    if (!book) return refuse('NOT_FOUND', 'That book does not exist in this library.');
    const parts = book.path.split('/');
    if (book.path === '' || parts.length !== 2) return refuse('NOT_IN_SERIES', 'This book is not in a series.');
    const usage = detachUsage(await readValidate(), book);
    if (!usage) return refuse('NOT_IN_SERIES', 'This book is not in a series.');
    if (usage.series.slug !== args.expectSeries) return refuse('SERIES_CHANGED', `This book is in the series "${usage.series.slug}" now, not "${args.expectSeries}".`);

    const oldPath = book.path;
    const newPath = parts[1];
    const folderTaken = await probe.exists(newPath);
    // with a copy, only id references stay unresolved; without one, every link to a shared entry does
    const unresolved = usage.used
      .filter((u) => u.idRefs.length > 0 || (!copyShared && u.links > 0))
      .map((u) => ({ id: u.id, slug: u.slug, links: copyShared ? 0 : u.links, idRefs: u.idRefs }));
    const used = usage.used.map((u) => ({ id: u.id, slug: u.slug, name: u.name, links: u.links, idRefs: u.idRefs.length }));

    if (args.dryRun === true) {
      return {
        ok: true,
        dryRun: true,
        series: { slug: usage.series.slug, title: usage.series.title },
        folder: newPath,
        used,
        unresolved,
        conflicts: folderTaken ? [{ code: 'FOLDER_TAKEN', message: `The library already has a folder named "${newPath}".` }] : [],
      };
    }
    if (folderTaken) return refuse('FOLDER_TAKEN', `The library already has a folder named "${newPath}".`);

    // ---- copies (not copied: archived shared entries, which copyEntryIntoBook refuses and whose links already warn W303, and entries whose slug the book already uses for its own)
    /** @type {{ from: string, id: string, slug: string, opId: string | null }[]} */
    const copied = [];
    if (copyShared) {
      for (const u of usage.used) {
        if (u.archived === true || u.shadowed === true) continue; // a book entry with the slug already takes the links
        const r = await copyEntry(bookId, u.id);
        if (!r?.ok) {
          return refuse('COPY_FAILED', `The shared entry "${u.slug}" could not be copied into the book (${r?.message ?? r?.code ?? 'unknown error'}). Nothing was moved.`, { failed: { id: u.id, slug: u.slug, code: r?.code ?? null }, copied });
        }
        copied.push({ from: u.id, id: r.id, slug: r.slug, opId: r.opId ?? null });
      }
    }

    // ---- move
    let released = false;
    const moved = await moveTree(root, oldPath, newPath, {
      async before() {
        released = true;
        await beforeMove(oldPath);
      },
    });
    if (!moved.ok) {
      if (released) await afterMove(oldPath, oldPath, bookId, false);
      if (moved.code === 'FOLDER_EXISTS') return refuse('FOLDER_TAKEN', `The library already has a folder named "${newPath}".`, { copied });
      return refuse(moved.code ?? 'MOVE_FAILED', moved.message ?? 'The book could not be moved; it is still in the series.', { copied });
    }

    // ---- series_number leaves book.md (the move already happened; a failure here is reported, not undone)
    let warning;
    try {
      const store = await openStore(path.join(root, newPath), { recover: false });
      const cur = await store.read('book.md');
      const next = cur ? withoutSeriesNumber(cur.bytes) : null;
      if (cur && next) {
        const w = await store.write('book.md', next, { baseSha256: cur.sha256 });
        if (!w.ok) warning = `The book left the series, but its series_number line could not be removed (${w.message ?? w.code}). Remove it from book.md.`;
      }
    } catch (e) {
      warning = `The book left the series, but its series_number line could not be removed (${String(/** @type {any} */ (e)?.message ?? e)}). Remove it from book.md.`;
    }

    await afterMove(oldPath, newPath, bookId, true);
    return { ok: true, bookId, path: newPath, from: oldPath, series: { slug: usage.series.slug, title: usage.series.title }, copied, unresolved, ...(warning ? { warning } : {}) };
  };
}
