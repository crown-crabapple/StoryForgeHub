// The editions of the Publishing studio as one hook: load them, keep the selected edition in the address (?edition=), write, and read again after every write. A write answered
// with a conflict reads the editions again and says so. One write at a time.
import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from '../../router.jsx';
import { useWrites } from '../../shell/writes.jsx';
import { editionHref, newEditionBody, parseEditionSearch, selectedEdition } from './model.js';
import { archiveEdition, createEdition, fetchEditions, fetchExportLog, initEditions, makePrimary, updateEdition } from './requests.js';

/**
 * @param {string} bookId @param {string} [search] the query string (?edition= the selected edition)
 */
export function useEditions(bookId, search = '') {
  const { track } = useWrites();
  const navigate = useNavigate();
  const [version, setVersion] = useState(0);
  const [read, setRead] = useState(/** @type {{ bookId: string, editions: any[], virtual: boolean } | null} */ (null));
  const [loadError, setLoadError] = useState(/** @type {string | null} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [flash, setFlash] = useState(/** @type {string | null} */ (null));

  useEffect(() => {
    let live = true;
    fetchEditions(bookId).then((r) => {
      if (!live) return;
      if (r.ok) {
        setRead({ bookId, editions: r.editions, virtual: r.virtual });
        setLoadError(null);
      } else setLoadError(r.message);
    });
    return () => {
      live = false;
    };
  }, [bookId, version]);

  const current = read && read.bookId === bookId ? read : null;
  const editions = current?.editions ?? [];
  const slug = parseEditionSearch(search);
  const selected = selectedEdition(editions, slug);

  const select = useCallback(
    (/** @type {string | null} */ next) => {
      navigate(editionHref(window.location.pathname, window.location.search, window.location.hash, next), { replace: true });
    },
    [navigate],
  );

  /** Run one write; reads the editions again afterwards. `onOk` gets the answer. */
  async function write(/** @type {() => Promise<any>} */ run, /** @type {((r: any) => void) | undefined} */ onOk = undefined) {
    if (busy) return false;
    setBusy(true);
    setError(null);
    setFlash(null);
    let ok;
    try {
      const r = await track(bookId, run);
      ok = r.ok;
      if (ok) onOk?.(r);
      else setError(r.message);
    } finally {
      setBusy(false);
      setVersion((v) => v + 1);
    }
    return ok;
  }

  return {
    loading: current === null && loadError === null,
    loadError,
    editions,
    virtual: current?.virtual ?? false,
    selected,
    selectedSlug: selected && !selected.virtual ? selected.slug : null,
    busy,
    error,
    flash,
    version,
    onSelect: select,
    onInit: () => write(() => initEditions(bookId), () => setFlash('The primary edition was written from your book details.')),
    /** @param {{ name: string, format: string }} v */
    onCreate: (v) =>
      write(
        () => createEdition(bookId, newEditionBody(v)),
        (r) => {
          setFlash(`Made the edition “${v.name.trim()}”.`);
          if (typeof r.json?.slug === 'string') select(r.json.slug);
        },
      ),
    /** @param {Record<string, unknown>} patch */
    onSave: (patch) => {
      if (!selected || !selected.slug) return Promise.resolve(false);
      return write(
        () => updateEdition(bookId, selected.slug, patch, String(selected.sha256 ?? '')),
        () => setFlash('Saved'),
      );
    },
    onPrimary: () => (selected?.slug ? write(() => makePrimary(bookId, selected.slug), () => setFlash(`“${selected.name}” is now the primary edition.`)) : Promise.resolve(false)),
    onArchive: () =>
      selected?.slug
        ? write(
            () => archiveEdition(bookId, selected.slug),
            () => {
              setFlash(`Archived “${selected.name}”.`);
              select(null);
            },
          )
        : Promise.resolve(false),
  };
}

/**
 * The export history of a book (the newest rows). `bump` changes after an export so the rows are read again.
 * @param {string} bookId @param {number} bump
 * @returns {{ state: 'loading' | 'ready' | 'damaged' | 'error', rows: any[] }}
 */
export function useExportLog(bookId, bump) {
  const [state, setState] = useState(/** @type {{ key: string, state: 'ready' | 'damaged' | 'error', rows: any[] } | null} */ (null));
  const key = `${bookId}#${bump}`;
  useEffect(() => {
    let live = true;
    fetchExportLog(bookId).then((r) => {
      if (!live) return;
      setState(r.ok ? { key, state: 'ready', rows: r.rows } : { key, state: r.damaged ? 'damaged' : 'error', rows: [] });
    });
    return () => {
      live = false;
    };
  }, [bookId, key]);
  return state ? { state: state.state, rows: state.rows } : { state: 'loading', rows: [] };
}
