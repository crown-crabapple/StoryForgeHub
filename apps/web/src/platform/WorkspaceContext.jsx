// The per-user workspace document on the client: loaded once from GET /api/me/workspace, saved (debounced) through PUT /api/me/workspace.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { putJson } from '../api.js';
import { emptyWorkspace, fitsSize, normalizeWorkspace } from './workspace-state.js';

export const SAVE_DELAY_MS = 1000;
const ENDPOINT = '/api/me/workspace';

/**
 * Should a change from `prev` to `next` be saved? Nothing is saved when saving is off (a damaged or unreadable stored document must not
 * be overwritten), when nothing changed, or when the document is over the size limit.
 * @param {import('./workspace-state.js').Workspace} prev @param {import('./workspace-state.js').Workspace} next @param {boolean} canSave @returns {'save' | 'skip'}
 */
export function nextSaveAction(prev, next, canSave) {
  if (!canSave || next === prev) return 'skip';
  return fitsSize(next) ? 'save' : 'skip';
}

/**
 * Turn the answer of GET /api/me/workspace into the starting state. Only a clean, readable document (or none yet) may be saved over later.
 * @param {number | null} status HTTP status, null for a network error @param {any} json @returns {{ workspace: import('./workspace-state.js').Workspace, canSave: boolean }}
 */
export function interpretLoad(status, json) {
  if (status !== 200) return { workspace: emptyWorkspace(), canSave: false };
  const stored = json && typeof json === 'object' ? json.workspace : undefined;
  if (stored === null) return { workspace: emptyWorkspace(), canSave: true };
  if (stored === undefined) return { workspace: emptyWorkspace(), canSave: false };
  const { value, problems } = normalizeWorkspace(stored);
  return { workspace: value, canSave: problems.length === 0 };
}

const DEFAULT = Object.freeze({ workspace: emptyWorkspace(), loaded: false, canSave: false, update: () => {} });
export const WorkspaceContext = createContext(DEFAULT);

/** @returns {{ workspace: import('./workspace-state.js').Workspace, loaded: boolean, canSave: boolean, update: (updater: (s: import('./workspace-state.js').Workspace) => import('./workspace-state.js').Workspace) => void }} */
export const useWorkspace = () => useContext(WorkspaceContext);

export function WorkspaceProvider({ children }) {
  const [view, setView] = useState({ workspace: emptyWorkspace(), loaded: false, canSave: false });
  const current = useRef(view.workspace);
  const loaded = useRef(false);
  const canSave = useRef(false);
  const queued = useRef(/** @type {Function[]} */ ([])); // updaters applied before the stored document arrived: replayed on top of it
  const timer = useRef(/** @type {any} */ (null));
  const dirty = useRef(false);
  const warned = useRef(false);

  const flush = useCallback(async () => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
    if (!dirty.current || !canSave.current) return;
    const state = current.current;
    if (!fitsSize(state)) return;
    dirty.current = false;
    try {
      const { status } = await putJson(ENDPOINT, state);
      if (status !== 200) throw new Error(`status ${status}`);
    } catch (e) {
      dirty.current = true; // the in-memory state stays; the next change tries again
      if (!warned.current) {
        warned.current = true;
        console.warn('StoryForge: could not save the workspace layout yet', e);
      }
    }
  }, []);

  const schedule = useCallback(() => {
    dirty.current = true;
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(flush, SAVE_DELAY_MS);
  }, [flush]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let status;
      let json = null;
      try {
        const res = await fetch(ENDPOINT, { headers: { accept: 'application/json' } });
        status = res.status;
        if (res.status === 200) json = await res.json();
      } catch {
        status = null; // a network error or an unreadable body: defaults, nothing is saved
      }
      if (cancelled) return;
      const start = interpretLoad(status, json);
      const before = start.workspace;
      let ws = before;
      for (const fn of queued.current) {
        try {
          const out = fn(ws);
          if (out) ws = out;
        } catch {
          // a broken updater is skipped
        }
      }
      queued.current = [];
      current.current = ws;
      loaded.current = true;
      canSave.current = start.canSave;
      setView({ workspace: ws, loaded: true, canSave: start.canSave });
      if (nextSaveAction(before, ws, start.canSave) === 'save') schedule();
    })();
    return () => {
      cancelled = true;
    };
  }, [schedule]);

  useEffect(() => {
    const onHide = () => {
      flush();
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      if (timer.current !== null) {
        clearTimeout(timer.current);
        timer.current = null;
      }
    };
  }, [flush]);

  const update = useCallback(
    (updater) => {
      if (typeof updater !== 'function') return;
      const prev = current.current;
      const next = updater(prev);
      if (!next || next === prev) return;
      current.current = next;
      if (!loaded.current) queued.current.push(updater);
      setView((v) => ({ ...v, workspace: next }));
      if (loaded.current && nextSaveAction(prev, next, canSave.current) === 'save') schedule();
    },
    [schedule],
  );

  const value = useMemo(() => ({ workspace: view.workspace, loaded: view.loaded, canSave: view.canSave, update }), [view, update]);
  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}
