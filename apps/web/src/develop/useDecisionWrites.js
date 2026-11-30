// The Decisions writes of the Studio view as one hook: make, change, archive. Every change carries the hash the decision was read at; on a 409 the list is read again and the
// author is told. One write at a time, and `bump` changes after each so the caller reads the lists again.
import { useState } from 'react';
import { useNavigate } from '../router.jsx';
import { useWrites } from '../shell/writes.jsx';
import { send } from '../structure/helpers.js';
import { decisionArchiveRequest, decisionRequest, explainDecisionFailure, newDecisionRequest, studioHref } from './model.js';

const okStatus = (r) => r.status >= 200 && r.status < 300;

/**
 * @param {string} bookId
 * @returns {{ bump: number, busy: boolean, error: string | null, flash: string | null, create: (v: { title: string, question?: string, links?: string[] }) => Promise<boolean>, save: (d: any, patch: Record<string, unknown>) => Promise<boolean>, archive: (d: any) => Promise<boolean> }}
 */
export function useDecisionWrites(bookId) {
  const { track } = useWrites();
  const navigate = useNavigate();
  const [bump, setBump] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [flash, setFlash] = useState(null);

  async function write(req, onOk) {
    setBusy(true);
    setError(null);
    setFlash(null);
    let ok;
    try {
      const res = await track(bookId, () => send(req.url, req.body));
      ok = okStatus(res);
      if (ok) onOk?.(res);
      else setError(explainDecisionFailure(res.status, res.json));
    } finally {
      setBusy(false);
      setBump((n) => n + 1);
    }
    return ok;
  }

  return {
    bump,
    busy,
    error,
    flash,
    create: (v) =>
      write(newDecisionRequest(bookId, v), (res) => {
        setFlash(`Made the decision “${v.title.trim()}”.`);
        if (typeof res.json?.slug === 'string') navigate(studioHref(bookId, { decision: res.json.slug }));
      }),
    save: (d, patch) => write(decisionRequest(bookId, d, patch)),
    archive: (d) =>
      write(decisionArchiveRequest(bookId, d), () => {
        setFlash(`Archived “${d.title}”.`);
        navigate(studioHref(bookId));
      }),
  };
}
