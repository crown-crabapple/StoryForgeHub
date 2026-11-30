// The Inspiration board and the Development threads row of the Studio. Presentational.
import { useState } from 'react';
import { Link } from '../router.jsx';
import { Dialog } from '../shell/Dialog.jsx';
import { LinkPicker } from './LinkPicker.jsx';
import { boardTags, filterBoard, parseTags, studioHref, threadLabel } from './model.js';

/**
 * The board: a strip of thumbnails with their captions, tag filter chips (All and the tags in use) and "+ Add".
 * @param {{ images: any[], busy: boolean, uploading: boolean, error: string | null, onAdd: () => void, onOpen: (asset: string) => void }} props
 */
export function InspirationCard({ images, busy, uploading, error, onAdd, onOpen }) {
  const [tag, setTag] = useState(/** @type {string | null} */ (null));
  const tags = boardTags(images);
  const active = tag && tags.includes(tag) ? tag : null;
  const shown = filterBoard(images, active);
  return (
    <section className="sf-card dv-card" aria-label="Inspiration board">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Inspiration board ({images.length})</h2>
        <button type="button" className="btn" disabled={busy || uploading} onClick={onAdd}>
          {uploading ? 'Uploading…' : '+ Add'}
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {tags.length > 0 && (
        <div className="dv-filter" role="group" aria-label="Filter by tag">
          {[null, ...tags].map((t) => (
            <button key={t ?? '__all'} type="button" className="sf-chip dv-filter-chip" aria-pressed={active === t} onClick={() => setTag(t)}>
              {t ?? 'All'}
            </button>
          ))}
        </div>
      )}
      {images.length === 0 ? (
        <p className="muted">No images yet. Add pictures that set the mood.</p>
      ) : (
        <ul className="dv-board" aria-label="Images">
          {shown.map((img) => (
            <li key={img.asset}>
              <button type="button" className="dv-thumb" onClick={() => onOpen(img.asset)} aria-label={`Open image${img.caption ? `: ${img.caption}` : ''}`}>
                <img src={img.url} alt={img.caption ? '' : 'Inspiration image'} loading="lazy" />
                {img.caption && <span className="dv-thumb-caption">{img.caption}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * The editor of one image (a dialog: focus moves in and stays, Escape closes): the picture, caption, tags and links, Save and Archive.
 * `image` is null while the list has not shown a just-uploaded image yet.
 * @param {{ asset: string, image: any | null, options: { id: string, label: string, kind: 'entry' | 'idea' }[], busy: boolean, error: string | null, remaining?: number, onSave: (v: { asset: string, caption: string, tags: string[], links: string[] }) => void, onArchive: (asset: string) => void, onClose: () => void }} props
 */
export function InspirationEditor({ asset, image, options, busy, error, remaining = 0, onSave, onArchive, onClose }) {
  const [caption, setCaption] = useState(image?.caption ?? '');
  const [tags, setTags] = useState((image?.tags ?? []).join(', '));
  const [links, setLinks] = useState(image?.links ?? []);
  return (
    <Dialog label="Inspiration image" onClose={onClose}>
      <h2>Inspiration image</h2>
      {image?.url && <img className="dv-lightbox" src={image.url} alt={caption || 'Inspiration image'} />}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave({ asset, caption, tags: parseTags(tags), links });
        }}
      >
        <div className="form-row">
          <label>
            <span className="form-label">Caption</span>
            <input type="text" value={caption} maxLength={500} onChange={(e) => setCaption(e.target.value)} />
          </label>
        </div>
        <div className="form-row">
          <label>
            <span className="form-label">Tags (separated by commas)</span>
            <input type="text" value={tags} onChange={(e) => setTags(e.target.value)} />
          </label>
        </div>
        <LinkPicker label="Links" options={options} value={links} disabled={busy} onChange={setLinks} />
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {remaining > 0 && <p className="muted">{remaining} more to describe after this one.</p>}
        <div className="dialog-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => onArchive(asset)}>
            Archive
          </button>
          <button type="button" className="btn" onClick={onClose}>
            {remaining > 0 || !image ? 'Skip' : 'Close'}
          </button>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            Save
          </button>
        </div>
      </form>
    </Dialog>
  );
}

/**
 * The Development threads row: one tile per tag two or more ideas use. A tile filters the Idea inbox to that tag; the active one clears the filter.
 * @param {{ bookId: string, threads: { tag: string, ideas: number, questions: number }[], activeTag: string | null }} props
 */
export function ThreadsCard({ bookId, threads, activeTag }) {
  if (threads.length === 0) return null;
  return (
    <section className="sf-card dv-card" aria-label="Development threads">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Development threads</h2>
        <span className="sf-count">{threads.length}</span>
      </div>
      <ul className="dv-threads">
        {threads.map((t) => {
          const on = t.tag === activeTag;
          return (
            <li key={t.tag}>
              <Link to={studioHref(bookId, { tag: on ? null : t.tag })} className={on ? 'dv-thread sf-active' : 'dv-thread'} aria-current={on ? 'true' : undefined}>
                <strong>{t.tag}</strong>
                <span className="sf-card-meta">{threadLabel(t)}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
