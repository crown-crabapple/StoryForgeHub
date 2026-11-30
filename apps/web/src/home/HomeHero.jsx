// Project Home: the hero card (cover, title, series line, genre and status chips, blurb). Only facts the book has; nothing invented.
import { BookCover } from '../platform/BookCover.jsx';
import { heroModel } from './model.js';

/** @param {{ title: string, book: any | null }} props `book` is the summary (GET /api/books/:b), or null when it could not be read. */
export function HomeHero({ title, book }) {
  const hero = heroModel(book);
  return (
    <header className="sf-card home-hero">
      {hero?.coverImage && <img className="home-hero-art" src={hero.coverImage} alt="" aria-hidden="true" />}
      {book && (
        <div className="home-hero-cover">
          <BookCover book={book} width={130} height={176} />
        </div>
      )}
      <div className="home-hero-body">
        <h1 className="home-title">{title}</h1>
        {hero?.series && <p className="home-series">{hero.series}</p>}
        {hero && (hero.genre.length > 0 || hero.status) && (
          <p className="home-chips">
            {hero.genre.map((g) => (
              <span key={g} className="sf-chip">
                {g}
              </span>
            ))}
            {hero.status && <span className="sf-chip sf-active">{hero.status}</span>}
          </p>
        )}
        {hero?.blurb && <p className="home-blurb">{hero.blurb}</p>}
      </div>
    </header>
  );
}
