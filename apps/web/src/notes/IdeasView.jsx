import { useMemo } from 'react';
import { useApi } from '../api.js';
import { bookVersion, useStatus } from '../status.jsx';
import { inboxIdeas, parseIdeasSearch } from './ideas-model.js';
import { IdeasPage, PromoteHost } from './ideas-page.jsx';
import { useIdeaWrites } from './useIdeaWrites.js';

const enc = encodeURIComponent;

/**
 * /books/:id/ideas. The inbox is the research notes tagged `idea` (GET /notes). Every write goes through the Notes and Codex routes with the file hash the list showed;
 * one write at a time, and the list is read again after each (see useIdeaWrites).
 * @param {{ bookId: string, search?: string }} props `search` is the query string of the URL
 */
export function IdeasView({ bookId, search = '' }) {
  const { status } = useStatus();
  const writes = useIdeaWrites(bookId);
  const version = `${bookVersion(status, bookId)}|${writes.bump}`;
  const api = `/api/books/${enc(bookId)}`;
  const { show } = parseIdeasSearch(search);
  const { data, error, loading } = useApi(`${api}/notes`, version);
  const { data: types } = useApi(`${api}/codex/types`, version);
  const ideas = useMemo(() => inboxIdeas(data?.notes ?? []), [data]);

  if (loading && !data) {
    return (
      <main id="main" tabIndex={-1} className="page muted">
        Loading…
      </main>
    );
  }
  if (error) {
    return (
      <main id="main" tabIndex={-1} className="page error">
        {error}
      </main>
    );
  }

  return (
    <IdeasPage
      bookId={bookId}
      ideas={ideas}
      show={show}
      busy={writes.busy}
      error={writes.failure}
      flash={writes.flash}
      captureError={writes.captureError}
      handlers={writes.handlers}
      dialog={<PromoteHost bookId={bookId} writes={writes} types={types} />}
    />
  );
}
