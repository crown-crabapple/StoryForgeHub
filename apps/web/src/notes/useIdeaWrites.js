// The Ideas writes (capture, park, archive, promote) as one hook, shared by the Ideas page and the Studio view. Every write goes through the Notes and Codex routes
// with the file hash the list showed; one write at a time, and `bump` changes after each so the caller reads the lists again.
import { useState } from 'react';
import { putJson } from '../api.js';
import { explainCodexFailure } from '../codex/requests.js';
import { useWrites } from '../shell/writes.jsx';
import { send } from '../structure/helpers.js';
import { archiveIdeaRequest, ideaPriorityRequest, newIdeaRequest, noteBodyRequest, parkRequest, promoteEntryRequest, promoteLinkRequest, stageRequest } from './ideas-model.js';
import { explainNotesFailure, noteUrl } from './requests.js';

const okStatus = (r) => r.status >= 200 && r.status < 300;

/** PUT that never throws: a network failure is status 0. */
async function put(url, body) {
  try {
    return await putJson(url, body);
  } catch {
    return { status: 0, json: null };
  }
}

/** GET one note (its `sha256` is what a body write needs). Null when it cannot be read. */
async function readNote(url) {
  try {
    const res = await fetch(url, { headers: { accept: 'application/json' } });
    return res.ok ? await res.json() : null;
  } catch {
    return null;
  }
}

/**
 * @param {string} bookId
 * @returns {{ bump: number, busy: boolean, failure: string | null, captureError: string | null, flash: string | null, promo: { note: any, phase: 'form' | 'done', error: string | null, entry: { id: string, name: string } | null } | null, setPromo: (p: any) => void, promote: (note: any, v: { name: string, type: string }) => Promise<any>, handlers: { onCapture: (v: { title: string, text: string }) => Promise<boolean>, onPark: (n: any) => Promise<any>, onPromote: (n: any) => void, onArchive: (n: any) => Promise<any>, onStage: (n: any, stage: string | null) => Promise<any>, onPriority: (n: any, priority: string | null) => Promise<any> } }}
 */
export function useIdeaWrites(bookId) {
  const { track } = useWrites();
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState(null);
  const [captureError, setCaptureError] = useState(null);
  const [flash, setFlash] = useState(null);
  const [promo, setPromo] = useState(null); // { note, phase: 'form' | 'done', error, entry }

  async function write(run) {
    setBusy(true);
    setFailure(null);
    setFlash(null);
    try {
      return await track(bookId, run);
    } finally {
      setBusy(false);
      setBump((n) => n + 1);
    }
  }

  async function capture({ title, text }) {
    setCaptureError(null);
    setFlash(null);
    let saved = false;
    await write(async () => {
      const req = newIdeaRequest(bookId, { title });
      const created = await send(req.url, req.body);
      if (!okStatus(created)) {
        setCaptureError(explainNotesFailure(created.status, created.json));
        return created;
      }
      saved = true;
      if (text.trim() === '') {
        setFlash(`Captured “${title.trim()}”.`);
        return created;
      }
      const note = await readNote(noteUrl(bookId, created.json.id));
      const body = note ? noteBodyRequest(bookId, created.json.id, note.sha256, text) : null;
      const written = body ? await put(body.url, body.body) : { status: 0, json: null };
      if (okStatus(written)) setFlash(`Captured “${title.trim()}”.`);
      else setCaptureError(`The idea “${title.trim()}” was saved, but its text was not: ${body ? explainNotesFailure(written.status, written.json) : 'the new note could not be read back.'}`);
      return written;
    });
    return saved;
  }

  const onPark = (n) => {
    const park = !(n.tags ?? []).includes('parked');
    const req = parkRequest(bookId, n, park);
    return write(async () => {
      const res = await send(req.url, req.body);
      if (!okStatus(res)) setFailure(explainNotesFailure(res.status, res.json));
      return res;
    });
  };

  const onStage = (n, stage) => {
    const req = stageRequest(bookId, n, stage);
    return write(async () => {
      const res = await send(req.url, req.body);
      if (!okStatus(res)) setFailure(explainNotesFailure(res.status, res.json));
      return res;
    });
  };

  const onPriority = (n, priority) => {
    const req = ideaPriorityRequest(bookId, n, priority);
    return write(async () => {
      const res = await send(req.url, req.body);
      if (!okStatus(res)) setFailure(explainNotesFailure(res.status, res.json));
      return res;
    });
  };

  const onArchive = (n) => {
    const req = archiveIdeaRequest(bookId, n);
    return write(async () => {
      const res = await send(req.url, req.body);
      if (okStatus(res)) setFlash(`Archived “${n.title}”. It is in the Notes archive and can be restored there.`);
      else setFailure(explainNotesFailure(res.status, res.json));
      return res;
    });
  };

  // Step 1 creates the seed entry, step 2 links the idea to it. If step 2 fails the entry stays: it is reported, not undone.
  function promote(note, v) {
    setPromo((p) => ({ ...p, error: null }));
    return write(async () => {
      const make = promoteEntryRequest(bookId, note, v);
      const made = await send(make.url, make.body);
      if (!okStatus(made)) {
        setPromo((p) => ({ ...p, error: explainCodexFailure(made.status, made.json) }));
        return made;
      }
      const entry = { id: made.json.id, name: v.name.trim() };
      const link = promoteLinkRequest(bookId, note, entry.id);
      const linked = await send(link.url, link.body);
      if (okStatus(linked)) setPromo({ note, phase: 'done', error: null, entry });
      else setPromo({ note, phase: 'done', error: `The entry was created, but “${note.title}” could not be linked to it: ${explainNotesFailure(linked.status, linked.json)} The entry was left in the Codex.`, entry });
      return linked;
    });
  }

  return { bump, busy, failure, captureError, flash, promo, setPromo, promote, handlers: { onCapture: capture, onPark, onStage, onPriority, onArchive, onPromote: (n) => setPromo({ note: n, phase: 'form', error: null, entry: null }) } };
}
