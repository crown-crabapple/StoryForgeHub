// The Library's Universes tab (ADR 0014): the rows of GET /api/universes joined with the library's series, the options of "Add series", the write
// requests and the plain-words text of a refusal. Pure functions.

/** What the Universes tab says when the library has none. */
export const NO_UNIVERSES = 'A universe holds Codex entries shared by several series. Create one, then add series to it. Each series also has a shared world of its own: open a series to see it.';

const enc = encodeURIComponent;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const UNIVERSES_URL = '/api/universes';
/** @param {string} slug */
export const universeUrl = (slug) => `${UNIVERSES_URL}/${enc(slug)}`;
/** @param {string} slug */
export const universeSeriesUrl = (slug) => `${UNIVERSES_URL}/${enc(slug)}/series`;

/**
 * The rows of the tab, in the order the API gave them (sorted by slug).
 * @param {{ id?: string, slug: string, title?: string | null, sha256?: string, series?: string[], labels?: { name: string, color?: string | null }[], entries?: number }[] | null | undefined} universes
 * @param {{ slug: string, title?: string | null, book_ids?: string[] }[] | null | undefined} series  the library's series (GET /api/library `series`)
 * @returns {{ slug: string, id: string | null, title: string, sha256: string | null, labels: { name: string, color: string | null }[], summary: string,
 *   members: { slug: string, title: string, found: boolean, bookId: string | null }[] }[]}
 */
export function universeRows(universes, series) {
  const known = new Map((Array.isArray(series) ? series : []).map((s) => [s.slug, s]));
  return (Array.isArray(universes) ? universes : []).map((u) => {
    const members = (u.series ?? []).map((slug) => {
      const s = known.get(slug);
      // the first book of the series opens the series' shared world (any book of it shows the same one)
      return { slug, title: s ? (s.title ?? slug) : slug, found: Boolean(s), bookId: Array.isArray(s?.book_ids) && s.book_ids.length > 0 ? s.book_ids[0] : null };
    });
    const entries = typeof u.entries === 'number' ? u.entries : 0;
    return {
      slug: u.slug,
      id: u.id ?? null,
      title: u.title || u.slug,
      sha256: u.sha256 ?? null,
      labels: (u.labels ?? []).map((l) => ({ name: l.name, color: l.color ?? null })),
      summary: `${plural(members.length, 'series', 'series')} · ${plural(entries, 'universe entry', 'universe entries')}`,
      members,
    };
  });
}

/**
 * The series "Add series" offers for one universe: every series not already in it, by title. A series another universe lists says so ("<Series> (moves from <Universe>)"),
 * because adding it takes it out of that universe.
 * @param {string} universeSlug
 * @param {{ slug: string, title?: string | null, series?: string[] }[] | null | undefined} universes
 * @param {{ slug: string, title?: string | null }[] | null | undefined} series
 * @returns {{ slug: string, label: string, movesFrom: string | null }[]}
 */
export function addSeriesOptions(universeSlug, universes, series) {
  const all = Array.isArray(universes) ? universes : [];
  const here = new Set(all.find((u) => u.slug === universeSlug)?.series ?? []);
  const ownerOf = (slug) => all.find((u) => u.slug !== universeSlug && (u.series ?? []).includes(slug)) ?? null;
  return (Array.isArray(series) ? series : [])
    .filter((s) => !here.has(s.slug))
    .map((s) => {
      const title = s.title || s.slug;
      const from = ownerOf(s.slug);
      return { slug: s.slug, title, label: from ? `${title} (moves from ${from.title || from.slug})` : title, movesFrom: from ? from.slug : null };
    })
    .sort((a, b) => a.title.localeCompare(b.title))
    .map(({ slug, label, movesFrom }) => ({ slug, label, movesFrom }));
}

/** The body of POST /api/universes: the title, and the folder name only when one was typed. @param {string} title @param {string} slug */
export function createBody(title, slug) {
  const body = { title };
  if (slug !== '') body.slug = slug;
  return body;
}

/** The body of a rename: the new title, guarded by the file hash the list showed. @param {{ sha256: string | null }} universe @param {string} title */
export function renameBody(universe, title) {
  const body = { title: title.trim() };
  if (universe.sha256) body.base_sha256 = universe.sha256;
  return body;
}

/** The sentence after adding a series that was taken out of another universe; '' when it did not move. @param {{ moved_from?: string | null }} result @param {string} seriesTitle @param {{ slug: string, title?: string | null }[]} universes */
export function movedNote(result, seriesTitle, universes) {
  const from = result?.moved_from;
  if (!from) return '';
  const other = (universes ?? []).find((u) => u.slug === from);
  return `${seriesTitle} moved here from ${other?.title || from}.`;
}

/**
 * The plain-words explanation of a refused or failed universe write.
 * @param {number} status @param {any} json @param {string} fallback
 */
export function explainUniverseFailure(status, json, fallback) {
  if (status === 0) return 'The server could not be reached.';
  switch (json?.code) {
    case 'CONFLICT':
      return 'This universe was changed somewhere else since this page loaded. Reload the page and try again; nothing was changed.';
    case 'SLUG_TAKEN':
      return 'A universe with this folder name already exists. Choose another folder name.';
    case 'FOLDER_EXISTS':
      return 'A folder with this name already exists in the library. Choose another folder name.';
    default:
      break;
  }
  if (status === 403) return 'Only the owner can do this.';
  if (status === 404) return 'That universe or series is not there any more. Reload the page.';
  return typeof json?.message === 'string' && json.message !== '' ? json.message : fallback;
}
