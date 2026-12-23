// Per-book access for shared-mode members (a member with a book list; see policy.mjs isLimited). policy.mjs already refuses every route about a book the
// member has no role on, and every non-read route about no book. This file covers the rest:
//  1. the reads about no book: only a known list of them is open to a limited member, and each answer is narrowed to the member's books (fail closed: a row
//     without a recognisable book id is dropped);
//  2. a `book` query parameter must name one of the member's books;
//  3. series data: shared series entries, types and labels belong to every book of the series, so only a member with every book may change them.
// Owners, members with every book, share links and personal mode never reach this file's checks.
import { isLimited, roleOnBook } from './policy.mjs';

const FORBIDDEN = { status: 403, body: { error: 'forbidden', code: 'BOOK_ACCESS', message: 'you do not have access to that book' } };
const UNIVERSE_ONLY_ALL = { status: 403, body: { error: 'forbidden', code: 'UNIVERSE_ACCESS', message: 'universe data changes every book of every series in the universe; only a member with access to all books can change it' } };
const SERIES_ONLY_ALL = { status: 403, body: { error: 'forbidden', code: 'SERIES_ACCESS', message: 'shared series data changes every book of the series; only a member with access to all books can change it' } };

/** @param {any} p @param {unknown} id */
const has = (p, id) => typeof id === 'string' && roleOnBook(p, id) !== null;

/**
 * v3 Phase 9 M6 (ADR 0014): a universe row for a limited member: the series slugs they cannot see (no book of that series is theirs) are dropped, and a universe with none left
 * is dropped. `visible` is the set of series slugs the member has a book in (from the same member's /api/library series rows).
 * @param {any} universes @param {Set<string>} visible
 */
export const narrowUniverses = (universes, visible) =>
  (Array.isArray(universes) ? universes : [])
    .map((/** @type {any} */ u) => ({ ...u, series: (u?.series ?? []).filter((/** @type {string} */ s) => visible.has(s)) }))
    .filter((/** @type {any} */ u) => u.series.length > 0);

/**
 * GET /api/universes for one principal: everything for an owner or a member with every book; for a limited member, narrowUniverses over the series they have a book in.
 * @param {any} principal @param {any} repository @param {any[]} rows
 */
export async function universesFor(principal, repository, rows) {
  if (!isLimited(principal)) return rows;
  const info = await repository.libraryInfo();
  const visible = new Set((info.series ?? []).filter((/** @type {any} */ s) => (s?.book_ids ?? []).some((/** @type {unknown} */ id) => has(principal, id))).map((/** @type {any} */ s) => s.slug));
  return narrowUniverses(rows, visible);
}

/** The reads about no book that a limited member may make, and how each answer is narrowed. */
const NARROW = {
  /** GET /api/books: the member's books only */
  '/api/books': (/** @type {any} */ p, /** @type {any} */ body) => (Array.isArray(body) ? body.filter((b) => has(p, b?.id)) : []),
  /** GET /api/search: hits from the member's books only */
  '/api/search': (/** @type {any} */ p, /** @type {any} */ body) => (Array.isArray(body) ? body.filter((h) => has(p, h?.book_id)) : []),
  /** GET /api/status: the member's books; the recovery lists name files of any book, so they are left out */
  '/api/status': (/** @type {any} */ p, /** @type {any} */ body) => ({ ...body, books: (body?.books ?? []).filter((/** @type {any} */ b) => has(p, b?.book_id)), recover: { needsAttention: [], rolledBack: [] } }),
  /** GET /api/index/status */
  '/api/index/status': (/** @type {any} */ p, /** @type {any} */ body) => (Array.isArray(body) ? body.filter((b) => has(p, b?.book_id)) : []),
  /** GET /api/library: the series the member has a book in (with only those books); the library-wide diagnostics name files of any book, so they are left out */
  '/api/library': (/** @type {any} */ p, /** @type {any} */ body) => ({
    ...body,
    diagnostics: [],
    series: (body?.series ?? [])
      .map((/** @type {any} */ s) => ({ ...s, book_ids: (s?.book_ids ?? []).filter((/** @type {unknown} */ id) => has(p, id)) }))
      .filter((/** @type {any} */ s) => s.book_ids.length > 0),
    // the universes that still list a series the member has a book in, with only those series
    universes: narrowUniverses(body?.universes, new Set((body?.series ?? []).filter((/** @type {any} */ s) => (s?.book_ids ?? []).some((/** @type {unknown} */ id) => has(p, id))).map((/** @type {any} */ s) => s.slug))),
  }),
  /** GET /api/universes: narrowed by the router (it needs the library's series rows; see universesFor) */
  '/api/universes': null,
  // library settings, prompt components, templates and the health probe carry no book content
  '/api/preferences': null,
  '/api/prompts': null,
  '/api/templates': null,
  '/api/health': null,
  // V3-P7: extensions and their contributions carry no book content
  '/api/extensions': null,
  '/api/extensions/active': null,
};

/**
 * Before a GET is answered: may this member make it, and how must the answer be narrowed?
 * @param {any} principal @param {string} pathname @param {URLSearchParams} params
 * @returns {{ ok: true, narrow: ((body: any) => any) | null } | { ok: false, status: number, body: unknown }}
 */
export function scopeRead(principal, pathname, params) {
  if (!isLimited(principal)) return { ok: true, narrow: null };
  for (const b of params.getAll('book')) if (!has(principal, b)) return { ok: false, ...FORBIDDEN };
  const m = /^\/api\/books\/([^/]+)\/link-targets$/.exec(pathname);
  if (m) {
    // the link picker lists the other books' entries: only the member's books
    return { ok: true, narrow: (body) => (body && Array.isArray(body.books) ? { ...body, books: body.books.filter((/** @type {any} */ b) => has(principal, b?.id)) } : body) };
  }
  if (/^\/api\/books\/[^/]+\/series-plan$/.test(pathname)) {
    // Story Planner M8: the series view reads every book of the series: only the member's books, and how many were left out
    return {
      ok: true,
      narrow: (body) => {
        if (!body || !Array.isArray(body.books)) return body;
        const books = body.books.filter((/** @type {any} */ b) => has(principal, b?.id));
        const characters = (body.characters ?? [])
          .map((/** @type {any} */ c) => ({ ...c, books: (c?.books ?? []).filter((/** @type {any} */ b) => has(principal, b?.id)) }))
          .filter((/** @type {any} */ c) => c.books.length > 0);
        return { ...body, books, characters, hidden: (body.hidden ?? 0) + (body.books.length - books.length) };
      },
    };
  }
  if (/^\/api\/books\/[^/]+\/graph$/.test(pathname)) {
    // V3-P6: a [[book:slug]] link puts that book's entry in this book's graph as an external node; for a book the member cannot open, keep only its id and kind
    return {
      ok: true,
      narrow: (body) =>
        body && Array.isArray(body.nodes)
          ? { ...body, nodes: body.nodes.map((/** @type {any} */ n) => (n?.external === true && n.book_id !== undefined && !has(principal, n.book_id) ? { ...n, name: null, path: '' } : n)) }
          : body,
    };
  }
  if (/^\/api\/books\/[^/]+\/series-timeline$/.test(pathname) || /^\/api\/books\/[^/]+\/entries\/[^/]+\/series-usage$/.test(pathname)) {
    // V3-P6: the series timeline and the shared-entry usage read every book of the series: only the member's books, and how many were left out
    return {
      ok: true,
      narrow: (body) => {
        if (!body || !Array.isArray(body.books)) return body;
        const books = body.books.filter((/** @type {any} */ b) => has(principal, b?.id));
        return { ...body, books, hidden: (body.hidden ?? 0) + (body.books.length - books.length) };
      },
    };
  }
  if (pathname.startsWith('/api/books/')) return { ok: true, narrow: null }; // about one book: policy.mjs checked the role on it
  if (!Object.hasOwn(NARROW, pathname)) return { ok: false, ...FORBIDDEN }; // an unlisted read about no book: refused for a limited member
  const fn = NARROW[/** @type {keyof typeof NARROW} */ (pathname)];
  return { ok: true, narrow: fn ? (body) => fn(principal, body) : null };
}

/**
 * Before a write runs: a limited member may not change shared series data.
 * @param {any} principal @param {{ route: string, bookId?: string, entryId?: string, suggestionId?: string }} match @param {any} body
 * @param {any} repository
 * @returns {Promise<{ status: number, body: unknown } | null>} a refusal, or null to go ahead
 */
export async function guardSeriesWrite(principal, match, body, repository) {
  if (!isLimited(principal) || !match.bookId) return null;
  const b = body !== null && typeof body === 'object' ? body : {};
  const entryOf = async (/** @type {unknown} */ id) => {
    if (typeof id !== 'string' || id === '') return null;
    const e = await repository.getEntry(match.bookId, id);
    return e && e.shared ? e : null;
  };
  // v3 Phase 9 M6 (ADR 0014): a universe entry reaches every book of every member series, so it needs the same access as a series entry does (every book): a limited member is refused
  const refusalFor = async (/** @type {unknown} */ id) => {
    const e = await entryOf(id);
    return e ? (e.scope === 'universe' ? UNIVERSE_ONLY_ALL : SERIES_ONLY_ALL) : null;
  };
  switch (match.route) {
    case 'entry-move-to-series':
    case 'entries-move-to-series':
    case 'canon-create': // V3-P6: a snapshot is a record of the series' shared codex, kept in the series folder
    case 'canon-delete':
    case 'series-note-create': // series notes are the series' own files, read by every book of it
    case 'series-note-update':
    case 'series-note-delete':
      return SERIES_ONLY_ALL;
    case 'entry-create':
    case 'codex-type-create':
    case 'asset-upload':
      return b.where === 'universe' ? UNIVERSE_ONLY_ALL : b.where !== undefined && b.where !== 'book' ? SERIES_ONLY_ALL : null;
    case 'labels-set':
      return b.scope !== undefined && b.scope !== 'book' ? SERIES_ONLY_ALL : null;
    case 'entry-restore':
      // an archived entry cannot be looked up to tell a book entry from a series one, so restoring one needs access to all books
      return SERIES_ONLY_ALL;
    case 'entry-fields':
    case 'entry-slug':
    case 'entry-archive':
    case 'entry-body':
      return refusalFor(match.entryId);
    case 'suggestion-create':
      return refusalFor(b.target);
    case 'suggestion-decide':
    case 'suggestion-hunk-decide': {
      const got = await repository.getSuggestion(match.bookId, match.suggestionId);
      return got?.ok ? refusalFor(got.suggestion?.target) : null;
    }
    case 'suggestion-batch': {
      for (const id of Array.isArray(b.ids) ? b.ids.slice(0, 50) : []) {
        if (typeof id !== 'string') continue;
        const got = await repository.getSuggestion(match.bookId, id);
        const refusal = got?.ok ? await refusalFor(got.suggestion?.target) : null;
        if (refusal) return refusal;
      }
      return null;
    }
    default:
      return null;
  }
}
