import { feedSentence, feedTime } from './feed-model.js';

/**
 * The rows of an activity feed as a list. With `withBook` each row says which book it is in (the library's merged feed).
 * @param {{ rows: any[], label?: string, withBook?: boolean, now?: number }} props
 */
export function ActivityList({ rows, label = 'Recent activity', withBook = false, now }) {
  return (
    <ul className="activity-list" aria-label={label}>
      {rows.map((r) => (
        <li key={`${r.bookId ?? ''}${r.id}`}>
          <span className="activity-text">
            {feedSentence(r)}
            {withBook && r.bookTitle ? <span className="sf-card-meta"> · {r.bookTitle}</span> : null}
          </span>
          <span className="activity-time">{feedTime(r, now)}</span>
        </li>
      ))}
    </ul>
  );
}
