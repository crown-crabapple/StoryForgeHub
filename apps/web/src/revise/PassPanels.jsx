import { useState } from 'react';
import { Link } from '../router.jsx';
import { addGoal, editGoal, passProgress, queuePath, removeGoal, toggleGoal, withChapter } from './model.js';

/**
 * The "Editorial passes" section of the explorer: the passes in progress (title and progress), the done ones collapsed, and "+ New pass" (an inline title field).
 * @param {{ bookId: string, passes: { active: any[], done: any[] }, chapters: { id: string }[], selected: string | null, busy: boolean, onCreate: (title: string) => Promise<any> }} props
 */
export function PassesExplorer({ bookId, passes, chapters, selected, busy, onCreate }) {
  const [adding, setAdding] = useState(false);
  const [title, setTitle] = useState('');
  const href = (p) => `${queuePath(bookId)}?pass=${encodeURIComponent(p.slug)}`;
  const row = (p) => (
    <li key={p.slug}>
      <Link to={href(p)} aria-current={p.slug === selected ? 'true' : undefined} className={`rq-pass-link${p.slug === selected ? ' sf-active' : ''}`}>
        <span className="rq-pass-title">{p.title}</span> <span className="muted rq-pass-pct">{passProgress(p, chapters).percent}%</span>
      </Link>
    </li>
  );
  async function submit(e) {
    e.preventDefault();
    if (title.trim() === '' || busy) return;
    const r = await onCreate(title);
    if (r?.ok) {
      setTitle('');
      setAdding(false);
    }
  }
  return (
    <section className="rq-passes" aria-label="Editorial passes">
      <h3 className="rq-passes-head">Editorial passes</h3>
      {passes.active.length === 0 && !adding && <p className="muted rq-note">No passes in progress.</p>}
      {passes.active.length > 0 && <ul className="rq-pass-list">{passes.active.map(row)}</ul>}
      {passes.done.length > 0 && (
        <details className="rq-pass-done">
          <summary>Done ({passes.done.length})</summary>
          <ul className="rq-pass-list">{passes.done.map(row)}</ul>
        </details>
      )}
      {adding ? (
        <form className="rq-pass-new" onSubmit={submit}>
          <label className="rq-pass-label">
            <span className="sr-only">Pass title</span>
            <input type="text" value={title} placeholder="Pass title" onChange={(e) => setTitle(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-small btn-primary" disabled={busy || title.trim() === ''}>
            Create
          </button>
          <button type="button" className="btn btn-small" onClick={() => setAdding(false)}>
            Cancel
          </button>
        </form>
      ) : (
        <button type="button" className="btn btn-small" onClick={() => setAdding(true)}>
          + New pass
        </button>
      )}
    </section>
  );
}

/**
 * What sits beside the pass title: the status chip (In progress / Done; a button that toggles it) and the ⋮ menu (Rename, Archive).
 * @param {{ pass: any, busy: boolean, onToggleStatus: () => void, onRename: (title: string) => Promise<any>, onArchive: () => void }} props
 */
export function PassHeaderControls({ pass, busy, onToggleStatus, onRename, onArchive }) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [title, setTitle] = useState(pass.title);
  const done = pass.status === 'done';
  async function submit(e) {
    e.preventDefault();
    if (title.trim() === '' || busy) return;
    const r = await onRename(title.trim());
    if (r?.ok) setRenaming(false);
  }
  return (
    <div className="rq-pass-controls">
      <button type="button" className={`sf-chip rq-pass-status${done ? ' rq-done' : ''}`} disabled={busy} aria-label={`Status: ${done ? 'Done' : 'In progress'}. Change to ${done ? 'In progress' : 'Done'}`} onClick={onToggleStatus}>
        {done ? 'Done' : 'In progress'}
      </button>
      <div className="rq-menu">
        <button type="button" className="btn btn-small" aria-haspopup="menu" aria-expanded={menu ? 'true' : 'false'} aria-label="Pass menu" onClick={() => setMenu((m) => !m)}>
          <span aria-hidden="true">⋮</span>
        </button>
        {menu && (
          <ul className="rq-menu-list" role="menu" aria-label="Pass menu">
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setTitle(pass.title);
                  setRenaming(true);
                  setMenu(false);
                }}
              >
                Rename
              </button>
            </li>
            <li role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenu(false);
                  onArchive();
                }}
              >
                Archive
              </button>
            </li>
          </ul>
        )}
      </div>
      {renaming && (
        <form className="rq-pass-new" onSubmit={submit}>
          <label className="rq-pass-label">
            <span className="sr-only">Pass title</span>
            <input type="text" value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <button type="submit" className="btn btn-small btn-primary" disabled={busy || title.trim() === ''}>
            Save
          </button>
          <button type="button" className="btn btn-small" onClick={() => setRenaming(false)}>
            Cancel
          </button>
        </form>
      )}
    </div>
  );
}

/**
 * The "Pass objectives" card: the goals as a checklist (tick, add, edit the text, remove). Every change is saved at once through `onSave(goals)`.
 * @param {{ pass: any, busy: boolean, onSave: (goals: { text: string, done: boolean }[]) => Promise<any> }} props
 */
export function PassObjectives({ pass, busy, onSave }) {
  const goals = pass.goals ?? [];
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(/** @type {number | null} */ (null));
  const [draft, setDraft] = useState('');
  async function add(e) {
    e.preventDefault();
    if (text.trim() === '' || busy) return;
    const r = await onSave(addGoal(goals, text));
    if (r?.ok) setText('');
  }
  async function saveEdit(e) {
    e.preventDefault();
    if (editing === null || draft.trim() === '' || busy) return;
    const r = await onSave(editGoal(goals, editing, draft));
    if (r?.ok) setEditing(null);
  }
  return (
    <section className="sf-card rq-objectives" aria-label="Pass objectives">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Pass objectives</h2>
        <span className="sf-count">
          {goals.filter((g) => g.done).length} / {goals.length}
        </span>
      </div>
      {goals.length === 0 && <p className="muted">No objectives yet.</p>}
      <ul className="rq-goals">
        {goals.map((g, i) => (
          <li key={i} className="rq-goal">
            {editing === i ? (
              <form className="rq-pass-new" onSubmit={saveEdit}>
                <label className="rq-pass-label">
                  <span className="sr-only">Objective text</span>
                  <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} />
                </label>
                <button type="submit" className="btn btn-small btn-primary" disabled={busy || draft.trim() === ''}>
                  Save
                </button>
                <button type="button" className="btn btn-small" onClick={() => setEditing(null)}>
                  Cancel
                </button>
              </form>
            ) : (
              <>
                <label className="rq-goal-text">
                  <input type="checkbox" checked={g.done} disabled={busy} onChange={() => onSave(toggleGoal(goals, i))} /> <span className={g.done ? 'rq-goal-done' : undefined}>{g.text}</span>
                </label>
                <button
                  type="button"
                  className="btn btn-small"
                  disabled={busy}
                  aria-label={`Edit objective: ${g.text}`}
                  onClick={() => {
                    setEditing(i);
                    setDraft(g.text);
                  }}
                >
                  Edit
                </button>
                <button type="button" className="btn btn-small" disabled={busy} aria-label={`Remove objective: ${g.text}`} onClick={() => onSave(removeGoal(goals, i))}>
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form className="rq-pass-new" onSubmit={add}>
        <label className="rq-pass-label">
          <span className="sr-only">New objective</span>
          <input type="text" value={text} placeholder="Add an objective" onChange={(e) => setText(e.target.value)} />
        </label>
        <button type="submit" className="btn btn-small" disabled={busy || text.trim() === ''}>
          Add
        </button>
      </form>
    </section>
  );
}

/**
 * The "Chapters reviewed" control: the outline chapters that have an id, each with a checkbox; a change is saved at once through `onSave(ids)`.
 * @param {{ pass: any, chapters: { id: string, label: string, title: string }[], busy: boolean, onSave: (ids: string[]) => Promise<any> }} props
 */
export function ChaptersReviewed({ pass, chapters, busy, onSave }) {
  const reviewed = pass.chapters_reviewed ?? [];
  return (
    <section className="sf-card rq-chapters" aria-label="Chapters reviewed">
      <div className="sf-card-head">
        <h2 className="sf-card-title">Chapters reviewed</h2>
        <span className="sf-count">{passProgress(pass, chapters).done}</span>
      </div>
      {chapters.length === 0 ? (
        <p className="muted">No chapters can be marked yet.</p>
      ) : (
        <ul className="rq-chapter-list">
          {chapters.map((c) => (
            <li key={c.id}>
              <label>
                <input type="checkbox" checked={reviewed.includes(c.id)} disabled={busy} onChange={(e) => onSave(withChapter(reviewed, c.id, e.target.checked))} /> {c.label}
                {c.title ? `: ${c.title}` : ''}
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Add an item to a pass: with a pass selected a button "Add to pass" / "Remove from pass"; with none, a menu "Add to pass…" of the passes in progress.
 * @param {{ item: any, pass: any | null, active: any[], busy?: boolean, member: boolean, onAdd: (pass: any, item: any) => void, onRemove: (pass: any, item: any) => void }} props
 */
export function AddToPass({ item, pass, active, busy = false, member, onAdd, onRemove }) {
  if (pass) {
    return member ? (
      <button type="button" className="btn" disabled={busy} onClick={() => onRemove(pass, item)}>
        Remove from pass
      </button>
    ) : (
      <button type="button" className="btn" disabled={busy} onClick={() => onAdd(pass, item)}>
        Add to pass
      </button>
    );
  }
  if (active.length === 0) return null;
  return (
    <label className="rq-add-pass">
      <span className="sr-only">Add to pass…</span>
      <select
        value=""
        disabled={busy}
        onChange={(e) => {
          const p = active.find((x) => x.slug === e.target.value);
          if (p) onAdd(p, item);
        }}
      >
        <option value="">Add to pass…</option>
        {active.map((p) => (
          <option key={p.slug} value={p.slug}>
            {p.title}
          </option>
        ))}
      </select>
    </label>
  );
}
