import { useMemo, useState } from 'react';
import { putJson, useApi } from '../api.js';
import { explainCodexFailure } from '../codex/requests.js';
import { useWrites } from '../shell/writes.jsx';
import { bookVersion, useStatus } from '../status.jsx';
import { send } from '../structure/helpers.js';
import { archiveIdeaRequest, inboxIdeas, newIdeaRequest, noteBodyRequest, parkRequest, parseIdeasSearch, promoteEntryRequest, promoteLinkRequest } from './ideas-model.js';
import { IdeasPage, PromoteDialog } from './ideas-page.jsx';
import { explainNotesFailure, noteUrl } from './requests.js';

const enc = encodeURIComponent;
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
 * /books/:id/ideas. The inbox is the research notes tagged `idea` (GET /notes). Every write goes through the Notes and Codex routes with the file hash the list showed;
 * one write at a time, and the list is read again after each.
 * @param {{ bookId: string, search?: string }} props `search` is the query string of the URL
 */
export function IdeasView({ bookId, search = '' }) {
  const { status } = useStatus();
  const { track } = useWrites();
  const [bump, setBump] = useState(0);
  const version = `${bookVersion(status, bookId)}|${bump}`;
  const api = `/api/books/${enc(bookId)}`;
  const { show } = parseIdeasSearch(search);
  const { data, error, loading } = useApi(`${api}/notes`, version);
  const { data: types } = useApi(`${api}/codex/types`, version);
  const ideas = useMemo(() => inboxIdeas(data?.notes ?? []), [data]);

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

  if (loading && !data) {
    return (
      <main id="main" tabIndex={-1} className="page muted">
        Loading…
      </main>
    );
  }
  if (error) {
    return (
      <main id="main" tabIndex={-1} className="page error">
        {error}
      </main>
    );
  }

  return (
    <IdeasPage
      bookId={bookId}
      ideas={ideas}
      show={show}
      busy={busy}
      error={failure}
      flash={flash}
      captureError={captureError}
      handlers={{ onCapture: capture, onPark, onArchive, onPromote: (n) => setPromo({ note: n, phase: 'form', error: null, entry: null }) }}
      dialog={
        promo ? (
          <PromoteDialog
            key={promo.note.id}
            bookId={bookId}
            note={promo.note}
            types={Array.isArray(types) ? types : []}
            phase={promo.phase}
            busy={busy}
            error={promo.error}
            entry={promo.entry}
            onSubmit={(v) => promote(promo.note, v)}
            onClose={() => setPromo(null)}
          />
        ) : null
      }
    />
  );
}
