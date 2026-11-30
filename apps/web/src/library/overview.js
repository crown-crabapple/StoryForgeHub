// Counts for the library's side columns: what the navigation, the Overview card and the Series card show. Pure functions.
import { groupBooks } from './filter.js';

/**
 * Totals over the books that are not archived (the default view of the library), plus the archived count.
 * @param {any[]} books /api/books
 * @param {{ slug: string, title: string | null, status: string | null }[]} [series] from /api/library
 * @returns {{ books: number, archived: number, standalone: number, words: number, series: { slug: string, title: string, count: number }[] }}
 */
export function libraryStats(books, series = []) {
  const live = (books ?? []).filter((b) => !b.archived);
  const { sections, standalone } = groupBooks(live, series ?? [], 'title');
  return {
    books: live.length,
    archived: (books ?? []).length - live.length,
    standalone: standalone.length,
    words: live.reduce((n, b) => n + (b.word_count ?? 0), 0),
    series: sections.map((s) => ({ slug: s.slug, title: s.title, count: s.books.length })),
  };
}
