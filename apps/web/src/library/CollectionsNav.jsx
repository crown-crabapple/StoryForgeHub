import { useState } from 'react';
import { Link } from '../router.jsx';

/**
 * The left column's "Pinned" list: the books the author pinned, each a link to where they left off in it. Nothing is drawn when none is pinned.
 * @param {{ pinned: { id: string, title: string, href: string }[] }} props
 */
export function PinnedNav({ pinned }) {
  if (pinned.length === 0) return null;
  return (
    <>
      <p className="lp-nav-group" id="lp-pinned-h">
        Pinned
      </p>
      <ul className="lp-nav-list" aria-labelledby="lp-pinned-h">
        {pinned.map((b) => (
          <li key={b.id}>
            <Link className="lp-nav-item" to={b.href}>
              <span className="lp-nav-label">{b.title}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

/** One collection's row: the button that selects it and a small menu (Rename, Delete). `mode` is what the row is doing now. */
function CollectionRow({ c, active, mode, onMode, onPick, onRename, onDelete }) {
  const [name, setName] = useState(c.name);
  const [menu, setMenu] = useState(false);
  if (mode === 'rename') {
    return (
      <form
        className="lp-inline-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() !== '') onRename(c.id, name);
          onMode(null);
        }}
      >
        <input type="text" aria-label={`New name for ${c.name}`} value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && onMode(null)} />
        <button type="submit" className="btn">
          Save
        </button>
        <button type="button" className="btn btn-quiet" onClick={() => onMode(null)}>
          Cancel
        </button>
      </form>
    );
  }
  if (mode === 'delete') {
    return (
      <div className="lp-inline-form" role="group" aria-label={`Delete ${c.name}`}>
        <p className="secondary">Delete the collection {c.name}? The books stay in your library.</p>
        <button
          type="button"
          className="btn"
          onClick={() => {
            onDelete(c.id);
            onMode(null);
          }}
        >
          Delete
        </button>
        <button type="button" className="btn btn-quiet" autoFocus onClick={() => onMode(null)}>
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div
      className="lp-collection-row"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && menu) {
          e.stopPropagation();
          setMenu(false);
          e.currentTarget.querySelector('.lp-collection-more')?.focus();
        }
      }}
    >
      <button type="button" className={`lp-nav-item${active ? ' sf-active' : ''}`} aria-current={active ? 'true' : undefined} onClick={() => onPick(c.id)}>
        <span className="lp-nav-label">{c.name}</span>
        <span className="sf-count">{c.books.length}</span>
      </button>
      <div className="lp-menu">
        <button type="button" className="btn btn-quiet lp-collection-more" aria-haspopup="menu" aria-expanded={menu} aria-label={`Actions for ${c.name}`} onClick={() => setMenu((o) => !o)}>
          <span aria-hidden="true">⋯</span>
        </button>
        {menu && (
          <ul className="lp-menu-list" role="menu" aria-label={`Actions for ${c.name}`}>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  setName(c.name);
                  onMode('rename');
                }}
              >
                Rename…
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  onMode('delete');
                }}
              >
                Delete…
              </button>
            </li>
          </ul>
        )}
      </div>
    </div>
  );
}

/**
 * The left column's "Collections": the author's own groups of books with their counts, "+" to make one (a name field opens in place), and a small menu on each to rename or delete it. Choosing one filters the grid.
 * @param {{
 *   collections: { id: string, name: string, books: string[] }[], selected: string | null,
 *   onPick: (id: string) => void, onCreate: (name: string) => void, onRename: (id: string, name: string) => void, onDelete: (id: string) => void
 * }} props
 */
export function CollectionsNav({ collections, selected, onPick, onCreate, onRename, onDelete }) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState('');
  /** The collection being renamed or deleted, and which. @type {[{ id: string, mode: 'rename' | 'delete' } | null, Function]} */
  const [busy, setBusy] = useState(null);
  const submit = (e) => {
    e.preventDefault();
    if (draft.trim() !== '') onCreate(draft);
    setDraft('');
    setAdding(false);
  };
  return (
    <>
      <div className="lp-nav-group lp-nav-group-row">
        <span id="lp-collections-h">Collections</span>
        <button type="button" className="btn btn-quiet lp-collection-add" aria-label="New collection" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>
          <span aria-hidden="true">+</span>
        </button>
      </div>
      {adding && (
        <form className="lp-inline-form" onSubmit={submit}>
          <input type="text" aria-label="Collection name" placeholder="Collection name" value={draft} maxLength={60} autoFocus onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAdding(false)} />
          <button type="submit" className="btn">
            Add
          </button>
          <button type="button" className="btn btn-quiet" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      )}
      {collections.length === 0 && !adding && <p className="secondary lp-nav-empty">Group books your own way. Choose + to start.</p>}
      {collections.length > 0 && (
        <ul className="lp-nav-list" aria-labelledby="lp-collections-h">
          {collections.map((c) => (
            <li key={c.id}>
              <CollectionRow
                c={c}
                active={selected === c.id}
                mode={busy?.id === c.id ? busy.mode : null}
                onMode={(mode) => setBusy(mode ? { id: c.id, mode } : null)}
                onPick={onPick}
                onRename={onRename}
                onDelete={onDelete}
              />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
