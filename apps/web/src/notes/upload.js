// Upload one file to the book (POST /api/books/:b/attachments). The file goes to the server and nowhere else; the answer holds the Markdown link to insert.
import { explainUploadFailure } from './requests.js';

/** The most one upload may carry; the server refuses more with 413. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** The `accept` list of the file picker (the server's allowlist). */
export const ACCEPT = '.png,.jpg,.jpeg,.webp,.gif,.pdf,.txt,.md,.csv';

/**
 * @param {string} bookId @param {File} file @param {string | null} noteId the note the link will be inserted in (the link is made relative to its folder)
 * @param {typeof fetch} [fetchImpl]
 * @returns {Promise<{ ok: true, path: string, markdown: string } | { ok: false, message: string }>}
 */
export async function uploadAttachment(bookId, file, noteId = null, fetchImpl = (...a) => globalThis.fetch(...a)) {
  if (file.size > MAX_UPLOAD_BYTES) return { ok: false, message: explainUploadFailure(413, null) };
  const query = `name=${encodeURIComponent(file.name)}${noteId ? `&note=${encodeURIComponent(noteId)}` : ''}`;
  let status = 0;
  let json = null;
  try {
    const res = await fetchImpl(`/api/books/${encodeURIComponent(bookId)}/attachments?${query}`, {
      method: 'POST',
      headers: { 'content-type': file.type || 'application/octet-stream', 'x-storyforge': '1', accept: 'application/json' },
      body: file,
    });
    status = res.status;
    json = await res.json().catch(() => null);
  } catch {
    // no answer at all: status stays 0
  }
  if (status === 201 && typeof json?.markdown === 'string' && typeof json?.path === 'string') return { ok: true, path: json.path, markdown: json.markdown };
  return { ok: false, message: explainUploadFailure(status, json) };
}

/** The most one image (a cover or a portrait) may carry; the server refuses more with 413. */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
/** The `accept` list of the image pickers. */
export const IMAGE_ACCEPT = 'image/png,image/jpeg,image/webp,image/gif';

/** The refusal of an image upload, in words the author can act on. @param {number} status @param {any} json */
export function explainImageFailure(status, json) {
  if (status === 0) return 'The server could not be reached. The image was not uploaded.';
  if (status === 403) return 'The server refused the upload.';
  if (status === 413) return 'That image is too large. Images can be at most 10 MB.';
  if (status === 415) return 'That file is not an image Larry can use. Choose a PNG, JPEG, WebP or GIF.';
  return typeof json?.message === 'string' ? json.message : `The image was not uploaded (${json?.code ?? status}).`;
}

/**
 * Upload one image to the book's assets (POST /api/books/:b/assets?for=cover|entry|inspiration). The answer holds the path inside the book to store in book.md or the entry.
 * `where` ('series' or 'universe', for an entry image only): the image of a shared entry goes to that folder, where the entry is.
 * @param {string} bookId @param {File} file @param {'cover' | 'entry' | 'inspiration'} purpose @param {typeof fetch} [fetchImpl] @param {{ where?: 'book' | 'series' | 'universe' | null }} [opts]
 * @returns {Promise<{ ok: true, path: string } | { ok: false, message: string }>}
 */
export async function uploadAsset(bookId, file, purpose, fetchImpl = (...a) => globalThis.fetch(...a), { where = null } = {}) {
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, message: explainImageFailure(413, null) };
  let status = 0;
  let json = null;
  const scope = where === 'series' || where === 'universe' ? `&where=${where}` : '';
  try {
    const res = await fetchImpl(`/api/books/${encodeURIComponent(bookId)}/assets?for=${purpose}${scope}&name=${encodeURIComponent(file.name)}`, {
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

/** Open the browser's file picker for one image and call `onFile` with the chosen file (not at all when the author cancels). The picker is made when asked, so no hidden field sits in the page. @param {(file: File) => void} onFile */
export function chooseImage(onFile) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = IMAGE_ACCEPT;
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) onFile(file);
  });
  input.click();
}
