import { BookCover } from '../platform/BookCover.jsx';
import { landingHref } from '../platform/landing.js';
import { Link } from '../router.jsx';
import { genresOf } from './filter.js';
import { ago } from './recent.js';

const fmt = (n) => Number(n).toLocaleString('en-US');

/** The genre line of a book: "Novel · Fantasy, Mystery" (just "Novel" without a genre). @param {any} b */
export const kindLine = (b) => {
  const g = genresOf(b).join(', ');
  return g ? `Novel · ${g}` : 'Novel';
};

/** Progress toward the word target as a bar, or the plain word count without a target. */
export function SmallProgress({ book }) {
  const words = book.word_count ?? 0;
  const target = book.word_target;
  const title = book.title ?? book.slug ?? book.id;
  if (!(target > 0)) return <span className="lp-words">{fmt(words)} {words === 1 ? 'word' : 'words'}</span>;
  const percent = Math.round((Math.min(words, target) / target) * 100);
  return (
    <span className="lp-progress">
      <span className="sf-progress" role="progressbar" aria-label={`${title}: words toward the target`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${fmt(words)} of ${fmt(target)} words`}>
        <span className="sf-progress-fill" style={{ width: `${percent}%` }} />
      </span>
      <span className="lp-words">{percent}%</span>
    </span>
  );
}

/**
 * "Resume where you left off": the most recently touched books as horizontal cards, each linking to where the book was left.
 * @param {{ picks: { book: any, r: { opened?: string, edited?: string } }[], workspace: any }} props `picks` from recentBooks()
 */
export function ResumeRow({ picks, workspace }) {
  if (picks.length === 0) return null;
  const last = (id) => (workspace?.recent ?? []).find((r) => r.bookId === id)?.label ?? null;
  return (
    <section className="lp-resume" aria-labelledby="resume-heading">
      <h2 id="resume-heading" className="lp-section-title">Resume where you left off</h2>
      <ul className="lp-resume-list">
        {picks.map(({ book, r }) => {
          const title = book.title ?? book.slug ?? book.id;
          const place = last(book.id);
          const writing = landingHref(workspace, book.id, 'write');
          const previous = landingHref(workspace, book.id);
          const scene = workspace?.recent?.find((r) => r.bookId === book.id && r.url === writing)?.label;
          return (
            <li key={book.id}>
              <div className="lp-resume-card sf-card">
                <BookCover book={book} width={64} height={92} />
                <span className="lp-resume-body">
                  <span className="lp-resume-title">{title}</span>
                  <span className="sf-card-meta">{kindLine(book)}</span>
                  <SmallProgress book={book} />
                  <span className="lp-resume-foot">
                    {book.status && <span className="sf-chip">{book.status}</span>}
                    {scene && <span className="sf-card-meta lp-resume-place">{scene}</span>}
                  </span>
                  <span className="sf-card-meta">{r.edited ? `Edited ${ago(r.edited)}` : `Opened ${ago(r.opened)}`}</span>
                  <Link className="btn btn-primary btn-small" to={writing} aria-label={`Resume writing ${title}`}>Resume writing</Link>
                  {previous !== writing && <Link to={previous}>Return to {place || 'last view'}</Link>}
                </span>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
