import './project-card.css';

/** Up to two initials of a name. @param {string} name */
export function initialsOf(name) {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return '?';
  const first = Array.from(words[0])[0];
  const last = words.length > 1 ? Array.from(words[words.length - 1])[0] : '';
  return `${first}${last}`.toUpperCase();
}

/**
 * A codex entry's portrait: its image when it has one, else its initials.
 * The image URL is the entry's `image_url` (GET /api/books/:b/entries/:id/image?v=<sha8>), or that route built from `bookId` and the entry id when only `image` is set.
 * @param {{ bookId: string, entry: any, size?: number, shape?: 'circle' | 'rounded' }} props
 */
export function EntryPortrait({ bookId, entry, size = 40, shape = 'circle' }) {
  const name = entry.name ?? entry.slug ?? entry.id;
  const url = entry.image_url ?? (entry.image ? `/api/books/${encodeURIComponent(bookId)}/entries/${encodeURIComponent(entry.id)}/image` : null);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.4) };
  const className = `entry-portrait entry-portrait-${shape}`;
  if (url) return <img className={className} src={url} alt={name} loading="lazy" style={style} />;
  return (
    <span className={`${className} entry-portrait-initials`} role="img" aria-label={name} style={style}>
      <span aria-hidden="true">{initialsOf(name)}</span>
    </span>
  );
}
