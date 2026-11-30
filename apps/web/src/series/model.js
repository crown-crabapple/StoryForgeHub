// v3 Phase 6: the Series studio and the "Used across the series" section of the entry inspector. Pure: the request URLs and the projections of the API answers
// (series-timeline, series-usage, canon, detach preview) into what is drawn, in plain words.

const enc = encodeURIComponent;
const base = (bookId) => `/api/books/${enc(bookId)}`;

export const seriesUrls = (bookId) => ({
  plan: `${base(bookId)}/series-plan`,
  timeline: `${base(bookId)}/series-timeline`,
  canon: `${base(bookId)}/canon`,
});
/** @param {string} bookId @param {string} slug */
export const canonSnapshotUrl = (bookId, slug) => `${base(bookId)}/canon/${enc(slug)}`;
/** @param {string} bookId @param {string} slug @param {string} entryId */
export const canonDiffUrl = (bookId, slug, entryId) => `${base(bookId)}/canon/${enc(slug)}/diff/${enc(entryId)}`;
/** @param {string} bookId @param {string} slug */
export const canonDeleteUrl = (bookId, slug) => `${base(bookId)}/canon/${enc(slug)}/delete`;
/** @param {string} bookId */
export const detachUrl = (bookId) => `${base(bookId)}/detach-from-series`;
/** @param {string} bookId @param {string} entryId */
export const usageUrl = (bookId, entryId) => `${base(bookId)}/entries/${enc(entryId)}/series-usage`;
/** @param {string} bookId @param {string | null} [snapshot] */
export const seriesHref = (bookId, snapshot = null) => `/books/${enc(bookId)}/series${snapshot ? `?snapshot=${enc(snapshot)}` : ''}`;

/** The snapshot the address asks for (?snapshot=), or null. @param {string} [search] */
export const snapshotOfSearch = (search = '') => new URLSearchParams(search).get('snapshot') || null;

/** Only the owner (or a personal-mode library, which has no accounts) takes snapshots, deletes them and leaves the series. @param {{ mode?: string, user?: { role?: string } | null } | null | undefined} session */
export const isOwner = (session) => !session || session.mode !== 'shared' || session.user?.role === 'owner';

/** "3 books are not shown" for the books a limited member has no role on; '' when none. @param {number | undefined} hidden */
export function hiddenText(hidden) {
  const n = typeof hidden === 'number' ? hidden : 0;
  if (n <= 0) return '';
  return n === 1 ? '1 book is not shown' : `${n} books are not shown`;
}

const byNumber = (a, b) => {
  const na = typeof a.series_number === 'number' ? a.series_number : Infinity;
  const nb = typeof b.series_number === 'number' ? b.series_number : Infinity;
  if (na !== nb) return na < nb ? -1 : 1;
  return String(a.title ?? '').localeCompare(String(b.title ?? ''));
};

/**
 * One column per book in series order, each with its events in the order the server gave them (nothing is reconciled across books).
 * @param {any} data GET /series-timeline
 * @returns {{ id: string, title: string, number: number | null, events: { id: string, title: string, when: string | null }[] }[]}
 */
export function timelineColumns(data) {
  return [...(data?.books ?? [])].sort(byNumber).map((b) => ({
    id: b.id,
    title: b.title || b.slug || 'Untitled book',
    number: typeof b.series_number === 'number' ? b.series_number : null,
    events: (b.events ?? []).map((e) => ({ id: e.id, title: e.title || e.slug || 'Untitled event', when: typeof e.when === 'string' && e.when !== '' ? e.when : null })),
  }));
}

/** What a snapshot's drift state means, in plain words. */
export const DRIFT_WORDS = Object.freeze({
  same: 'Unchanged since the snapshot',
  changed: 'Changed since the snapshot',
  archived: 'Archived since the snapshot',
  removed: 'Removed since the snapshot',
  added: 'Added since the snapshot',
});

/** @param {string} state */
export const driftWords = (state) => DRIFT_WORDS[state] ?? 'Unknown';

/** Entries with a state other than "same" come first; each row says its state in words. @param {{ id: string, slug: string, state: string }[] | undefined} drift */
export function driftRows(drift) {
  const rank = (s) => (s === 'same' ? 1 : 0);
  return [...(drift ?? [])]
    .map((d) => ({ id: d.id, slug: d.slug, state: d.state, words: driftWords(d.state), canDiff: d.state === 'changed' }))
    .sort((a, b) => rank(a.state) - rank(b.state) || String(a.slug).localeCompare(String(b.slug)));
}

/** "2 changed, 1 added" or "Nothing has changed since this snapshot." @param {{ state: string }[] | undefined} drift */
export function driftSummary(drift) {
  const counts = {};
  for (const d of drift ?? []) if (d.state !== 'same') counts[d.state] = (counts[d.state] ?? 0) + 1;
  const parts = ['changed', 'archived', 'removed', 'added'].filter((k) => counts[k]).map((k) => `${counts[k]} ${k}`);
  return parts.length === 0 ? 'Nothing has changed since this snapshot.' : parts.join(', ');
}

/** The date of a snapshot ("2026-11-29"). @param {string | undefined} taken */
export const takenDate = (taken) => (typeof taken === 'string' && taken.length >= 10 ? taken.slice(0, 10) : '');

/** The body of POST /canon: the title, and the note only when there is one. @param {string} title @param {string} note */
export function canonBody(title, note) {
  const body = { title: title.trim() };
  if (note.trim() !== '') body.note = note.trim();
  return body;
}

/** The plain-words explanation of a refused or failed series write. @param {number} status @param {any} json @param {string} fallback */
export function explainSeriesFailure(status, json, fallback) {
  if (status === 0) return 'The server could not be reached.';
  switch (json?.code) {
    case 'NOT_IN_SERIES':
      return 'This book is not in a series.';
    case 'SERIES_CHANGED':
      return 'The book is in a different series now. Reload the page and try again; nothing was changed.';
    case 'FOLDER_TAKEN':
      return 'A folder with this book’s name already exists in the library. Nothing was changed.';
    case 'COPY_FAILED': {
      const n = Array.isArray(json?.copied) ? json.copied.length : 0;
      return `A shared entry${json?.failed?.slug ? ` (${json.failed.slug})` : ''} could not be copied, so the book was not moved.${n > 0 ? ` ${n === 1 ? 'One copy was' : `${n} copies were`} already made in the book; each can be undone from its history.` : ''}`;
    }
    case 'ROLLED_BACK':
      return 'A shared entry could not be copied, so nothing was moved.';
    case 'SERIES_ONLY_ALL':
      return 'Only someone with access to every book of the series can do this.';
    default:
      break;
  }
  if (status === 403) return 'Only the owner can do this.';
  return typeof json?.message === 'string' && json.message !== '' ? json.message : fallback;
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * Who a change to a shared entry reaches: the books that do not have their own version (shadowed). `text` is the sentence to confirm; null when the entry
 * is not shared or no book is reached.
 * @param {any} usage GET /entries/:e/series-usage
 * @returns {{ count: number, titles: string[], text: string | null }}
 */
export function impactOf(usage) {
  if (!usage || usage.shared !== true) return { count: 0, titles: [], text: null };
  const reached = [...(usage.books ?? [])].sort(byNumber).filter((b) => b.shadowed !== true);
  const titles = reached.map((b) => b.title || b.slug || 'Untitled book');
  return { count: reached.length, titles, text: reached.length === 0 ? null : `This changes ${plural(reached.length, 'book', 'books')}: ${titles.join(', ')}.` };
}

/** How many scene links a usage row lists. */
export const SCENES_SHOWN = 3;

/**
 * One row per book of the series for the inspector: how it uses the entry, or that it uses its own version.
 * @param {any} usage
 * @returns {{ id: string, title: string, number: number | null, series: string | null, shadowed: boolean, summary: string, scenes: { id: string, title: string }[], moreScenes: number }[]}
 */
export function usageRows(usage) {
  return [...(usage?.books ?? [])].sort(byNumber).map((b) => {
    const scenes = (b.scenes ?? []).map((s) => ({ id: s.id, title: s.title || 'Untitled scene' }));
    const links = typeof b.links === 'number' ? b.links : 0;
    const mentions = typeof b.mentions === 'number' ? b.mentions : 0;
    const use = links === 0 && mentions === 0 ? 'Not used' : [links > 0 ? plural(links, 'link', 'links') : '', mentions > 0 ? plural(mentions, 'mention', 'mentions') : ''].filter(Boolean).join(', ');
    return {
      id: b.id,
      title: b.title || b.slug || 'Untitled book',
      number: typeof b.series_number === 'number' ? b.series_number : null,
      series: typeof b.series === 'string' && b.series !== '' ? b.series : null,
      shadowed: b.shadowed === true,
      summary: b.shadowed === true ? 'Uses its own version' : use,
      scenes: scenes.slice(0, SCENES_SHOWN),
      moreScenes: Math.max(0, scenes.length - SCENES_SHOWN),
    };
  });
}

/** The heading of the usage section: a universe entry is used across the universe, a series entry across the series. @param {any} usage */
export const usageHeading = (usage) => (usage?.scope === 'universe' ? 'Used across the universe' : 'Used across the series');

/**
 * The usage rows of a universe entry grouped under their series (the book's own series first, then the others by title); a series entry gives one
 * group with no title. A series whose title is not known (only the book's own series is named by the answer) is shown by its slug.
 * @param {any} usage
 * @returns {{ key: string, title: string | null, rows: ReturnType<typeof usageRows> }[]}
 */
export function usageGroups(usage) {
  const rows = usageRows(usage);
  if (usage?.scope !== 'universe') return rows.length === 0 ? [] : [{ key: '', title: null, rows }];
  const own = usage?.series?.slug ?? null;
  const titleOf = (slug) => (slug === own && usage.series.title ? usage.series.title : (slug ?? 'No series'));
  /** @type {Map<string, any[]>} */
  const bySeries = new Map();
  for (const r of rows) {
    const key = r.series ?? '';
    if (!bySeries.has(key)) bySeries.set(key, []);
    bySeries.get(key).push(r);
  }
  return [...bySeries.entries()]
    .map(([key, list]) => ({ key, title: titleOf(key === '' ? null : key), rows: list }))
    .sort((a, b) => (a.key === own ? -1 : b.key === own ? 1 : a.title.localeCompare(b.title)));
}

/**
 * The detach preview in plain words.
 * @param {any} preview POST /detach-from-series with dryRun
 * @param {boolean} copyShared
 * @returns {{ moves: string, used: { id: string, label: string }[], usedNote: string, copyConsequence: string, broken: { id: string, label: string }[], conflict: string | null }}
 */
export function detachModel(preview, copyShared) {
  const used = (preview?.used ?? []).map((u) => ({ id: u.id, label: `${u.name || u.slug} (${plural(u.links ?? 0, 'link', 'links')})` }));
  const broken = (preview?.unresolved ?? []).map((u) => {
    const parts = [];
    if ((u.links ?? 0) > 0) parts.push(plural(u.links, 'link', 'links'));
    const files = Array.isArray(u.idRefs) ? u.idRefs.length : 0;
    if (files > 0) parts.push(`named by id in ${plural(files, 'file', 'files')}, such as an arc, clue or relationship`);
    return { id: u.id, label: `${u.slug} (${parts.join('; ') || plural(0, 'link', 'links')})` };
  });
  const series = preview?.series?.title || preview?.series?.slug || 'the series';
  const conflicts = preview?.conflicts ?? [];
  return {
    moves: `The book’s folder moves out of ${series} to the top level of your library${preview?.folder ? `, as “${preview.folder}”` : ''}. Its id and everything inside it stay the same, and the shared files stay in the series. You can move it back into a series later.`,
    used,
    usedNote: used.length === 0 ? 'This book does not use any shared entries.' : `This book uses ${plural(used.length, 'shared entry', 'shared entries')}:`,
    copyConsequence: copyShared
      ? `Each of these is copied into the book first, so its links keep working.${(preview?.unresolved ?? []).length > 0 ? ' A copy gets a new id, so the places below that name an entry by its id will need to be pointed at the copy.' : ''}`
      : 'Nothing is copied. The links listed below will break, and the book will show a warning for each.',
    broken,
    conflict: conflicts.length > 0 ? 'A folder with this book’s name already exists in your library, so the book cannot leave the series right now.' : null,
  };
}
