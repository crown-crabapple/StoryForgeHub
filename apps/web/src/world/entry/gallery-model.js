// The gallery of a Codex entry: pure list helpers. The page saves the whole list as `images` (PATCH of the entry's fields); nothing here writes.

/** The most images one entry holds (the server refuses more). */
export const GALLERY_LIMIT = 50;
/** The longest caption. */
export const CAPTION_MAX = 200;

/** The list as the server takes it: { path, caption? } only (the `url` the server adds is dropped). @param {{ path: string, caption?: string }[]} images */
export const toSaved = (images) => images.map((im) => (im.caption ? { path: im.path, caption: im.caption } : { path: im.path }));

/** Move one image by `by` places (-1 earlier, 1 later); null when it cannot move. @param {any[]} images @param {number} i @param {number} by */
export function moveImage(images, i, by) {
  const j = i + by;
  if (i < 0 || i >= images.length || j < 0 || j >= images.length) return null;
  const next = [...images];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

/** Without image i. @param {any[]} images @param {number} i */
export const removeImage = (images, i) => images.filter((_, k) => k !== i);

/** Image i with a new caption (trimmed; empty removes it), or an error. @param {any[]} images @param {number} i @param {string} caption */
export function captionImage(images, i, caption) {
  const c = String(caption ?? '').trim();
  if (c.length > CAPTION_MAX) return { error: `A caption can be at most ${CAPTION_MAX} characters.` };
  if (/[\r\n]/.test(c)) return { error: 'A caption is one line.' };
  return { images: images.map((im, k) => (k === i ? (c ? { ...im, caption: c } : { path: im.path, url: im.url }) : im)) };
}

/** The list with new uploads added at the end (a path already listed is not added twice), or an error past the limit. @param {any[]} images @param {string[]} paths */
export function addImages(images, paths) {
  const have = new Set(images.map((im) => im.path));
  const fresh = paths.filter((p, k) => !have.has(p) && paths.indexOf(p) === k);
  if (images.length + fresh.length > GALLERY_LIMIT) return { error: `An entry can hold at most ${GALLERY_LIMIT} images.` };
  return { images: [...images, ...fresh.map((path) => ({ path }))] };
}

/** The alt text of an image: its caption, else "<name>, image n". @param {{ caption?: string }} im @param {string} name @param {number} i */
export const altOf = (im, name, i) => im.caption || `${name || 'Entry'}, image ${i + 1}`;
