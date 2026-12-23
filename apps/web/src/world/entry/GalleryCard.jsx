import { useState } from 'react';
import { IMAGE_ACCEPT, uploadAsset } from '../../notes/upload.js';
import { GALLERY_LIMIT, CAPTION_MAX, addImages, altOf, captionImage, moveImage, removeImage, toSaved } from './gallery-model.js';

/** Open the browser's file picker for several images; `onFiles` gets the chosen ones (not called when the author cancels). @param {(files: File[]) => void} onFiles */
function chooseImages(onFiles) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = IMAGE_ACCEPT;
  input.multiple = true;
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    if (files.length > 0) onFiles(files);
  });
  input.click();
}

/** The caption form of one image. */
function CaptionForm({ caption, busy, onSubmit, onCancel }) {
  const [text, setText] = useState(caption ?? '');
  return (
    <form
      className="gallery-caption-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(text);
      }}
    >
      <label className="canon-field">
        Caption
        <input type="text" value={text} maxLength={CAPTION_MAX} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="canon-form-actions">
        <button type="submit" className="btn btn-primary btn-small" disabled={busy}>
          Save
        </button>
        <button type="button" className="btn btn-small" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * "Images": the entry's gallery (reference art, maps, sketches) as a grid of pictures with their captions. Each opens full size; with `onSave` the author can add images
 * (several at once; each is uploaded to the book's assets, then the list is saved), caption, reorder and remove them. The portrait is separate (EntryHeader).
 * `onSave(patch)` saves `{ images }` (the whole list) and answers an error message or null. Without it the card only shows the pictures, and is left out when there are none.
 * @param {{ bookId: string, entry: any, onSave?: (patch: Record<string, unknown>) => Promise<string | null>, upload?: typeof uploadAsset }} props
 */
export function GalleryCard({ bookId, entry, onSave, upload = uploadAsset }) {
  const images = Array.isArray(entry.images) ? entry.images : [];
  const [editing, setEditing] = useState(/** @type {number | null} */ (null));
  const [busy, setBusy] = useState(/** @type {string | null} */ (null));
  const [error, setError] = useState(/** @type {string | null} */ (null));
  if (!onSave && images.length === 0) return null;

  async function save(next, done = false) {
    if (!onSave || !next) return;
    setBusy('Saving…');
    setError(null);
    const failure = await onSave({ images: toSaved(next) });
    setBusy(null);
    if (failure) setError(failure);
    else if (done) setEditing(null);
  }

  async function add(files) {
    if (images.length + files.length > GALLERY_LIMIT) return setError(`An entry can hold at most ${GALLERY_LIMIT} images.`);
    setError(null);
    const paths = [];
    const failed = [];
    for (const [k, file] of files.entries()) {
      setBusy(files.length > 1 ? `Uploading ${k + 1} of ${files.length}…` : 'Uploading…');
      const r = await upload(bookId, file, 'entry', undefined, { where: entry.shared ? (entry.scope ?? 'series') : null });
      if (r.ok) paths.push(r.path);
      else failed.push(`${file.name}: ${r.message}`);
    }
    setBusy(null);
    if (paths.length > 0) {
      const r = addImages(images, paths);
      if (r.error) return setError(r.error);
      await save(r.images);
    }
    if (failed.length > 0) setError(failed.join(' '));
    return undefined;
  }

  return (
    <section className="sf-card gallery-card" aria-label="Images">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Images</h2>
        {images.length > 0 && <span className="sf-count">{images.length}</span>}
      </div>
      {images.length === 0 && <p className="sf-card-meta">No images yet. Add reference art, maps or sketches for this entry.</p>}
      <ul className="gallery-grid">
        {images.map((im, i) => (
          <li key={im.path} className="gallery-item">
            {im.url ? (
              <a href={im.url} target="_blank" rel="noopener noreferrer" className="gallery-thumb" aria-label={`Open full size: ${altOf(im, entry.name, i)}`}>
                <img src={im.url} alt={altOf(im, entry.name, i)} loading="lazy" />
              </a>
            ) : (
              <span className="gallery-thumb gallery-missing">{im.path}</span>
            )}
            {editing === i ? (
              <CaptionForm caption={im.caption} busy={Boolean(busy)} onCancel={() => setEditing(null)} onSubmit={(text) => {
                const r = captionImage(images, i, text);
                if (r.error) setError(r.error);
                else void save(r.images, true);
              }} />
            ) : (
              im.caption && <p className="gallery-caption">{im.caption}</p>
            )}
            {onSave && editing !== i && (
              <div className="gallery-actions">
                <button type="button" className="btn btn-small" disabled={Boolean(busy)} aria-label={`Caption: ${altOf(im, entry.name, i)}`} onClick={() => setEditing(i)}>
                  Caption
                </button>
                <button type="button" className="btn btn-small" disabled={Boolean(busy) || i === 0} aria-label={`Move earlier: ${altOf(im, entry.name, i)}`} onClick={() => save(moveImage(images, i, -1))}>
                  ←
                </button>
                <button type="button" className="btn btn-small" disabled={Boolean(busy) || i === images.length - 1} aria-label={`Move later: ${altOf(im, entry.name, i)}`} onClick={() => save(moveImage(images, i, 1))}>
                  →
                </button>
                <button type="button" className="btn btn-small" disabled={Boolean(busy)} aria-label={`Remove: ${altOf(im, entry.name, i)}`} onClick={() => save(removeImage(images, i))}>
                  Remove
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
      {onSave && (
        <button type="button" className="btn btn-small canon-add" disabled={Boolean(busy) || images.length >= GALLERY_LIMIT} onClick={() => chooseImages((files) => void add(files))}>
          {busy ?? '+ Add images'}
        </button>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </section>
  );
}
