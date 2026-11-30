import { plannedText } from '../home/plan-model.js';
import { Link } from '../router.jsx';
import { BookCover } from './BookCover.jsx';
import { modeHref } from './mode-registry.js';
import './project-card.css';

const fmt = (n) => Number(n).toLocaleString('en-US');
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/**
 * The explorer's project card: cover, title (a link to Project Home), genre, word progress, status and a stats row. Tiles whose data is missing are left out.
 * Uses the book summary fields title, slug, genre (list), status, word_count, word_target, scene_count and the cover fields (the summary has no chapter count, so a Chapters tile shows only if `chapter_count` ever appears).
 * Phase 9 M1: `draft_version` replaces the status line ("Draft (v2)"); `planned_chapters` and `planned_scenes` make the Chapters and Scenes tiles read "x of y".
 * @param {{ book: any }} props
 */
export function ProjectCard({ book }) {
  const title = book.title ?? book.slug ?? book.id;
  const genre = Array.isArray(book.genre) ? book.genre.filter(Boolean).join(', ') : typeof book.genre === 'string' ? book.genre : '';
  const words = typeof book.word_count === 'number' ? book.word_count : null;
  const target = typeof book.word_target === 'number' && book.word_target > 0 ? book.word_target : null;
  const percent = words !== null && target !== null ? Math.round((Math.min(words, target) / target) * 100) : null;
  const draftPercent = words !== null && target !== null ? Math.round((words / target) * 100) : null;
  const draftVersion = typeof book.draft_version === 'string' && book.draft_version.trim() !== '' ? book.draft_version.trim() : null;
  const stats = [
    typeof book.chapter_count === 'number' ? { label: 'Chapters', value: plannedText(book.chapter_count, book.planned_chapters) } : null,
    typeof book.scene_count === 'number' ? { label: 'Scenes', value: plannedText(book.scene_count, book.planned_scenes) } : null,
    draftPercent !== null ? { label: 'Draft', value: `${draftPercent}%` } : null,
  ].filter(Boolean);
  return (
    <section className="project-card" aria-label="Project">
      <p className="project-card-head">Project: {title}</p>
      <div className="project-card-main">
        <BookCover book={book} width={92} height={118} />
        <div className="project-card-info">
          <Link to={modeHref(book.id, 'home')} className="project-card-title">
            {title}
          </Link>
          {genre && <p className="project-card-genre">Novel · {genre}</p>}
          {percent !== null && (
            <span
              className="project-card-bar"
              role="progressbar"
              aria-label="Words written toward the target"
              aria-valuemin={0}
              aria-valuemax={target ?? undefined}
              aria-valuenow={Math.min(words ?? 0, target ?? 0)}
              aria-valuetext={`${fmt(words)} of ${fmt(target)} words`}
            >
              <span className="project-card-bar-fill" style={{ width: `${percent}%` }} />
            </span>
          )}
          {(draftVersion || book.status) && <p className="project-card-status">{draftVersion ? `Draft (${draftVersion})` : cap(book.status)}</p>}
          {words !== null && <p className="project-card-words">{target !== null ? `${fmt(words)} / ${fmt(target)} words` : `${fmt(words)} words`}</p>}
        </div>
      </div>
      {stats.length > 0 && (
        <dl className="project-card-stats" style={{ gridTemplateColumns: `repeat(${stats.length}, 1fr)` }}>
          {stats.map((s) => (
            <div key={s.label} className="project-card-stat">
              <dd>{s.value}</dd>
              <dt>{s.label}</dt>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
