// GET /api/v1/books/:b/export-check: builds an export on the server and reports what came out (file name, size, warnings, verification). The file bytes are never part
// of the answer; the author downloads the file from the Export page (`download` names the app route). Read only: the book folder is never written.
import { ExportError, ExportVerificationError, FORMATS, exportBook } from '@storyforge/export';

const badRequest = (/** @type {string} */ message) => ({ status: 400, body: { error: 'bad_request', code: 'BAD_ARGS', message } });

/**
 * @param {any} repository @param {{ id: string, slug: string }} book @param {URLSearchParams} params
 * @returns {Promise<{ status: number, body: unknown }>}
 */
export async function handleExportCheck(repository, book, params) {
  const format = params.get('format');
  if (format === null || !Object.hasOwn(FORMATS, format)) return badRequest(`format must be one of: ${Object.keys(FORMATS).join(', ')}`);
  const st = params.get('sceneTitles');
  if (st !== null && st !== '0' && st !== '1') return badRequest('sceneTitles must be 0 or 1');
  const page = params.get('page') ?? 'letter';
  if (page !== 'letter' && page !== 'a4') return badRequest('page must be letter or a4');
  const statusParam = params.get('excludeStatuses');
  const excludeStatuses = statusParam === null || statusParam === '' ? [] : statusParam.split(',').map((x) => x.trim());
  if (excludeStatuses.some((x) => !/^[A-Za-z0-9_-]{1,40}$/.test(x))) return badRequest('excludeStatuses must be a comma-separated list of status names');
  const root = await repository.bookRoot(book.id);
  if (!root) return { status: 404, body: { error: 'not_found' } };
  try {
    // exportBook verifies the bytes against the manuscript itself and throws when they do not match
    const file = await exportBook(root, /** @type {'markdown' | 'docx' | 'epub' | 'pdf'} */ (format), { excludeStatuses, sceneTitles: st === '1', page });
    return {
      status: 200,
      body: {
        ok: true,
        format,
        filename: file.filename,
        mime: file.mime,
        bytes: file.bytes.length,
        warnings: file.warnings ?? [],
        verification: { ok: true, problems: [], epubcheck: format === 'epub' ? 'not_run' : null },
        download: `/api/books/${encodeURIComponent(book.slug)}/export?format=${format}`,
      },
    };
  } catch (e) {
    if (e instanceof ExportVerificationError) return { status: 422, body: { ok: false, code: 'EXPORT_FAILED', problems: e.problems } };
    if (e instanceof ExportError) return e.code === 'NOT_A_BOOK' ? { status: 404, body: { error: 'not_found' } } : badRequest(e.message);
    throw e;
  }
}
