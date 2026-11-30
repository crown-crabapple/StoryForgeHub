// The requests of the chapter-art writes in the Structure view. Pure builders, and the one upload (the chapter picture) that notes/upload.js did not offer.
import { MAX_IMAGE_BYTES, explainImageFailure } from '../../notes/upload.js';

const enc = encodeURIComponent;

/** GET /api/books/:b/chapters/images */
export const chapterImagesUrl = (bookId) => `/api/books/${enc(bookId)}/chapters/images`;

/** The request that sets (path) or removes (null) the picture of a chapter. @param {string} bookId @param {number} chapter @param {string | null} image */
export const chapterImageRequest = (bookId, chapter, image) => ({ url: `/api/books/${enc(bookId)}/chapters/${enc(String(chapter))}/fields`, body: { image } });

/**
 * Upload one chapter picture (POST /api/books/:b/assets?for=chapter). The answer holds the path inside the book to store with chapterImageRequest.
 * @param {string} bookId @param {File} file @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ ok: true, path: string } | { ok: false, message: string }>}
 */
export async function uploadChapterImage(bookId, file, fetchImpl = (...a) => globalThis.fetch(...a)) {
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, message: explainImageFailure(413, null) };
  let status = 0;
  let json = null;
  try {
    const res = await fetchImpl(`/api/books/${enc(bookId)}/assets?for=chapter&name=${enc(file.name)}`, {
      method: 'POST',
      headers: { 'content-type': file.type || 'application/octet-stream', 'x-storyforge': '1', accept: 'application/json' },
      body: file,
    });
    status = res.status;
    json = await res.json().catch(() => null);
  } catch {
    // no answer at all: status stays 0
  }
  if (status === 201 && typeof json?.path === 'string') return { ok: true, path: json.path };
  return { ok: false, message: explainImageFailure(status, json) };
}
