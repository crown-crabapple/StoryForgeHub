// Archive and restore a whole book from its card. A book is archived when its book.md says `status: archived`; both actions are one metadata save (PUT /api/books/:b/metadata)
// quoting the sha256 of the book.md just read. Nothing is deleted. Pure, or taking `fetchImpl`, so tests run it without a server or a browser.
import { detailsUrls, saveDetails } from '../publish/details.js';

/** The status a restored book gets: drafting if it has words, planning if it has none. @param {{ word_count?: number | null }} book */
export const restoreStatus = (book) => (Number(book?.word_count) > 0 ? 'drafting' : 'planning');

/** The question asked before archiving. @param {string} title */
export const archiveQuestion = (title) => `Archive “${title}”? It is hidden from the library until you restore it. Nothing is deleted.`;

const defaultFetch = (/** @type {any[]} */ ...a) => /** @type {any} */ (globalThis.fetch)(...a);

/**
 * Set a book's status: read book.md for its sha256, then save `{ status }` with it.
 * @param {string} bookId @param {string} status @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ ok: true } | { ok: false, message: string }>}
 */
export async function setBookStatus(bookId, status, fetchImpl = defaultFetch) {
  /** @type {string | null} */
  let sha;
  try {
    const res = await fetchImpl(detailsUrls(bookId).raw, { headers: { accept: 'application/json' } });
    const json = res.ok ? await res.json().catch(() => null) : null;
    sha = typeof json?.sha256 === 'string' ? json.sha256 : null;
  } catch {
    return { ok: false, message: 'Larry could not be reached. Nothing was changed.' };
  }
  if (sha === null) return { ok: false, message: 'The book could not be read, so its status was not changed.' };
  const r = await saveDetails(bookId, { status }, sha, fetchImpl);
  return r.ok ? { ok: true } : { ok: false, message: r.message };
}

/** Archive or restore `book`. @param {{ id: string, archived?: boolean, word_count?: number | null }} book @param {typeof fetch} [fetchImpl] */
export const toggleArchived = (book, fetchImpl = defaultFetch) => setBookStatus(book.id, book.archived ? restoreStatus(book) : 'archived', fetchImpl);
