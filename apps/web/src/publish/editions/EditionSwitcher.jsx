// The edition switcher of the Publishing studio: one chip per edition (the primary is marked), "New edition", and for a book without edition files the virtual primary
// edition with "Create editions". Presentational: every state is a prop.
import { useState } from 'react';
import { FORMATS, editionLabel, isbnNoticeText } from './model.js';

/**
 * @param {{
 *   editions: any[], virtual?: boolean, selectedSlug?: string | null, loading?: boolean, loadError?: string | null, busy?: boolean, readOnly?: boolean, error?: string | null, flash?: string | null,
 *   onSelect?: (slug: string) => void, onCreate?: (v: { name: string, format: string }) => Promise<boolean> | void, onInit?: () => void
 * }} props
 */
export function EditionSwitcher({ editions, virtual = false, selectedSlug = null, loading = false, loadError = null, busy = false, readOnly = false, error = null, flash = null, onSelect = () => {}, onCreate = () => {}, onInit = () => {} }) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [format, setFormat] = useState('print');

  async function submit(/** @type {import('react').FormEvent} */ e) {
    e.preventDefault();
    if (name.trim() === '' || busy) return;
    const ok = await onCreate({ name, format });
    if (ok !== false) {
      setAdding(false);
      setName('');
    }
  }

  return (
    <section className="studio-edition-switcher" aria-labelledby="studio-editions-h">
      <h2 className="sr-only" id="studio-editions-h">
        Editions
      </h2>
      {loadError ? (
        <p role="alert" className="field-error">
          {loadError}
        </p>
      ) : loading ? (
        <p role="status" className="secondary">
          Loading editions&hellip;
        </p>
      ) : virtual ? (
        <div className="studio-edition">
          <span className="studio-edition-label">Edition:</span> <span className="sf-chip">Primary edition (from book details)</span>
          {!readOnly && (
            <button type="button" className="btn" disabled={busy} onClick={onInit}>
              Create editions
            </button>
          )}
        </div>
      ) : (
        <div className="studio-edition">
          <span className="studio-edition-label" id="studio-edition-chips-label">
            Edition:
          </span>
          <div className="studio-edition-chips" role="group" aria-labelledby="studio-edition-chips-label">
            {editions.map((e) => (
              <button key={e.slug} type="button" className="sf-chip edition-chip" aria-pressed={e.slug === selectedSlug} onClick={() => onSelect(e.slug)}>
                {editionLabel(e)}
              </button>
            ))}
          </div>
          {!readOnly && !adding && (
            <button type="button" className="btn" onClick={() => setAdding(true)}>
              New edition
            </button>
          )}
        </div>
      )}
      {virtual && !loading && !loadError && !readOnly && !adding && (
        <p>
          <button type="button" className="btn btn-quiet" onClick={() => setAdding(true)}>
            New edition
          </button>
        </p>
      )}
      {adding && !readOnly && (
        <form className="edition-new" aria-label="New edition" noValidate onSubmit={submit}>
          <div className="field">
            <label htmlFor="edition-new-name">Edition name</label>
            <input id="edition-new-name" type="text" value={name} maxLength={80} placeholder="Paperback" autoComplete="off" onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="edition-new-format">Format</label>
            <select id="edition-new-format" value={format} onChange={(e) => setFormat(e.target.value)}>
              {FORMATS.map((f) => (
                <option key={f.key} value={f.key}>
                  {f.label}
                </option>
              ))}
            </select>
          </div>
          <div className="edition-new-actions">
            <button type="submit" className="btn btn-primary" disabled={busy || name.trim() === ''}>
              {busy ? 'Making…' : 'Make edition'}
            </button>{' '}
            <button type="button" className="btn" onClick={() => setAdding(false)}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {flash && !error && (
        <p role="status" className="secondary">
          {flash}
        </p>
      )}
    </section>
  );
}

/**
 * The ISBN notice (ADR 0012): the primary edition's ISBN wins over the one in Book details; "Update book details" copies it there.
 * @param {{ notice: { primaryIsbn: string, bookIsbn: string } | null, busy?: boolean, dirty?: boolean, readOnly?: boolean, message?: string | null, onUpdate?: () => void }} props
 */
export function IsbnNotice({ notice, busy = false, dirty = false, readOnly = false, message = null, onUpdate = () => {} }) {
  if (!notice) return null;
  return (
    <div className="edition-isbn-notice" role="note">
      <p className="secondary">{isbnNoticeText(notice)}</p>
      {!readOnly && (
        <p>
          <button type="button" className="btn" disabled={busy || dirty} onClick={onUpdate}>
            {busy ? 'Updating…' : 'Update book details'}
          </button>
          {dirty && <span className="secondary"> Save your changes to Book details first.</span>}
        </p>
      )}
      {message && (
        <p role="alert" className="field-error">
          {message}
        </p>
      )}
    </div>
  );
}
