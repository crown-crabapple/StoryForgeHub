import { useEffect, useState } from 'react';
import { feedUrl, mergeFeeds } from './feed-model.js';
import { ActivityList } from './ActivityList.jsx';

const FEED_BOOKS = 4;
const FEED_ROWS = 8;

/** One book's feed answer, or null when it cannot be read (not a member, server down). */
async function readFeed(bookId, signal) {
  try {
    const res = await fetch(feedUrl(bookId, 5), { signal, headers: { accept: 'application/json' } });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * The library's "Recent activity": the feeds of the most recently opened books, merged, newest first. Shows nothing when there is nothing to show.
 * @param {{ picks: { book: any }[], feeds?: { bookId: string, title: string, data: any }[], now?: number }} props
 *   `picks` from recentBooks(); `feeds` (tests only) replaces the reads.
 */
export function LibraryActivity({ picks, feeds: injected, now }) {
  const books = picks.slice(0, FEED_BOOKS).map(({ book }) => ({ bookId: book.id, title: book.title ?? book.slug ?? book.id }));
  const key = JSON.stringify(books);
  const [feeds, setFeeds] = useState(/** @type {{ bookId: string, title: string, data: any }[]} */ ([]));
  useEffect(() => {
    if (injected) return undefined;
    const list = JSON.parse(key);
    if (list.length === 0) return undefined;
    const ctrl = new AbortController();
    Promise.all(list.map(async (b) => ({ ...b, data: await readFeed(b.bookId, ctrl.signal) }))).then((all) => {
      if (!ctrl.signal.aborted) setFeeds(all);
    });
    return () => ctrl.abort();
  }, [key, injected]);
  const rows = mergeFeeds(injected ?? feeds, FEED_ROWS);
  if (rows.length === 0) return null;
  return (
    <section className="lp-activity" aria-labelledby="activity-heading">
      <h2 id="activity-heading" className="lp-section-title">
        Recent activity
      </h2>
      <ActivityList rows={rows} label="Recent activity across your books" withBook now={now} />
    </section>
  );
}
