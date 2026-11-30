import { coverColors } from '../library/cover-palette.js';
import './project-card.css';

/**
 * The book's cover: its image, or a cover generated from its title and pen name. Without `width`/`height` it fills its container at 2:3 (the library card);
 * with them it is that many pixels.
 * @param {{ book: any, width?: number, height?: number }} props
 */
export function BookCover({ book, width = undefined, height = undefined }) {
  const title = book.title ?? book.slug ?? book.id;
  const size = width !== undefined || height !== undefined ? { width, height } : undefined;
  if (book.cover_state === 'image' && book.cover_url) {
    return <img className="cover cover-image" src={book.cover_url} alt={`Cover of ${title}`} loading="lazy" style={size} />;
  }
  const { background, color } = coverColors(book);
  // below 56px wide the title cannot be read: the generated cover shows its colours only (the label still names it)
  const tiny = width !== undefined && width < 56;
  return (
    <div className="cover cover-generated" role="img" aria-label={`Generated cover for ${title}`} style={{ backgroundColor: background, color, ...size }}>
      {tiny ? null : (
        <>
          <span className="cover-title" style={width !== undefined ? { fontSize: `${Math.max(9, Math.min(22, Math.round(width / 7)))}px` } : undefined}>
            {title}
          </span>
          <span className="cover-rule" style={{ backgroundColor: color }} />
          {book.pen_name_display && <span className="cover-pen">{book.pen_name_display}</span>}
        </>
      )}
    </div>
  );
}
