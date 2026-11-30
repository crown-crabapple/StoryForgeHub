// The Inspiration board's writes as one hook: upload images, save an image's note, archive an image. Uploaded images are queued so each one opens the note editor in turn.
// `current` is the asset whose editor is open (the one the author clicked, else the first of the queue).
import { useState } from 'react';
import { uploadAsset } from '../notes/upload.js';
import { useWrites } from '../shell/writes.jsx';
import { send } from '../structure/helpers.js';
import { explainInspirationFailure, inspirationArchiveRequest, inspirationNoteRequest } from './model.js';

const okStatus = (r) => r.status >= 200 && r.status < 300;

/** Open the browser's file picker for one or more images and call `onFiles` with them (not at all when the author cancels). @param {(files: File[]) => void} onFiles */
export function chooseImages(onFiles) {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/png,image/jpeg,image/webp,image/gif';
  input.multiple = true;
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    if (files.length > 0) onFiles(files);
  });
  input.click();
}

/**
 * @param {string} bookId
 * @returns {{ bump: number, busy: boolean, uploading: boolean, error: string | null, current: string | null, open: (asset: string) => void, close: () => void, upload: (files: File[]) => Promise<void>, saveNote: (v: { asset: string, caption?: string, tags?: string[], links?: string[] }) => Promise<boolean>, archive: (asset: string) => Promise<boolean> }}
 */
export function useInspirationWrites(bookId) {
  const { track } = useWrites();
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState(null);
  const [opened, setOpened] = useState(null);
  const [queue, setQueue] = useState(/** @type {string[]} */ ([]));
  const current = opened ?? queue[0] ?? null;

  const close = () => {
    setError(null);
    if (opened) setOpened(null);
    else setQueue((q) => q.slice(1));
  };

  async function upload(files) {
    setUploading(true);
    setError(null);
    const made = [];
    const failed = [];
    try {
      for (const file of files) {
        const res = await track(bookId, async () => {
          const r = await uploadAsset(bookId, file, 'inspiration');
          return { status: r.ok ? 201 : 400, r };
        });
        if (res.r.ok) made.push(res.r.path);
        else failed.push(`${file.name}: ${res.r.message}`);
      }
    } finally {
      setUploading(false);
      setBump((n) => n + 1);
    }
    if (failed.length > 0) setError(failed.join(' '));
    if (made.length > 0) setQueue((q) => [...q, ...made]);
  }

  async function write(req, failure) {
    setBusy(true);
    setError(null);
    let ok;
    try {
      const res = await track(bookId, () => send(req.url, req.body));
      ok = okStatus(res);
      if (ok) close();
      else setError(failure(res));
    } finally {
      setBusy(false);
      setBump((n) => n + 1);
    }
    return ok;
  }

  return {
    bump,
    busy,
    uploading,
    error,
    current,
    open: (asset) => setOpened(asset),
    close,
    upload,
    saveNote: (v) => write(inspirationNoteRequest(bookId, v), (r) => explainInspirationFailure(r.status, r.json)),
    archive: (asset) => write(inspirationArchiveRequest(bookId, asset), (r) => explainInspirationFailure(r.status, r.json)),
  };
}
