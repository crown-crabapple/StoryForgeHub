// The edition editor of the Publishing studio: one card for the selected edition. For the virtual primary edition it only says where its values come from. Saving sends only the keys
// that changed, with the hash the edition was read at. Presentational apart from the cover upload and the author's presets.
import { useState } from 'react';
import { chooseImage, uploadAsset } from '../../notes/upload.js';
import { useWorkspace } from '../../platform/WorkspaceContext.jsx';
import { presetsOf } from '../../platform/workspace-state.js';
import { Card, goTo } from '../studio/Parts.jsx';
import { ANCHORS } from '../studio/model.js';
import { BACK_OPTIONS, CURRENCIES, FORMATS, FRONT_OPTIONS, INTERIOR_FIELDS, STATUS_OPTIONS, formFromEdition, isReal, patchOf, validateForm } from './model.js';

/** A group of checkboxes over a list of keys. @param {{ legend: string, name: string, options: { key: string, label: string }[], value: string[], disabled?: boolean, onChange: (next: string[]) => void }} props */
function Checks({ legend, name, options, value, disabled = false, onChange }) {
  return (
    <fieldset className="field">
      <legend>{legend}</legend>
      {options.map((o) => (
        <label key={o.key} className="choice">
          <input type="checkbox" name={name} value={o.key} checked={value.includes(o.key)} disabled={disabled} onChange={(e) => onChange(e.target.checked ? [...value, o.key] : value.filter((x) => x !== o.key))} />
          <span>{o.label}</span>
        </label>
      ))}
    </fieldset>
  );
}

/** A labelled text input with its problem. @param {{ id: string, label: string, value: string, problem?: string, hint?: string, disabled?: boolean, onChange: (v: string) => void, inputMode?: 'text' | 'numeric' | 'decimal' }} props */
function TextField({ id, label, value, problem, hint, disabled = false, onChange, inputMode = 'text' }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" value={value} disabled={disabled} inputMode={inputMode} autoComplete="off" aria-invalid={problem ? 'true' : undefined} aria-describedby={problem ? `${id}-error` : hint ? `${id}-help` : undefined} onChange={(e) => onChange(e.target.value)} />
      {hint && !problem && (
        <p className="secondary field-hint" id={`${id}-help`}>
          {hint}
        </p>
      )}
      {problem && (
        <p className="field-error" id={`${id}-error`}>
          {problem}
        </p>
      )}
    </div>
  );
}

/**
 * The form of one real edition. Remount it (key) when the edition is read again.
 * @param {{
 *   bookId: string, edition: any, readOnly?: boolean, busy?: boolean, others?: boolean, error?: string | null,
 *   onSave?: (patch: Record<string, unknown>) => Promise<boolean> | void, onPrimary?: () => void, onArchive?: () => void
 * }} props
 */
function EditionForm({ bookId, edition, readOnly = false, busy = false, error = null, onSave = () => {}, onPrimary = () => {}, onArchive = () => {} }) {
  const { workspace } = useWorkspace();
  const presets = presetsOf(workspace);
  const [form, setForm] = useState(() => formFromEdition(edition));
  const [typed, setTyped] = useState(/** @type {Record<string, string>} */ ({}));
  const [presetId, setPresetId] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState(/** @type {string | null} */ (null));
  const problems = validateForm(form);
  const patch = patchOf(edition, form);
  const dirty = Object.keys(patch).length > 0;
  const locked = readOnly || busy;

  const set = (/** @type {string} */ key, /** @type {any} */ value) => setForm((f) => ({ ...f, [key]: value }));
  const setInterior = (/** @type {string} */ key, /** @type {unknown} */ value) =>
    setForm((f) => {
      const interior = { ...f.interior };
      if (value === undefined) delete interior[key];
      else interior[key] = value;
      return { ...f, interior };
    });

  function applyPreset() {
    const p = presets.find((x) => x.id === presetId);
    if (!p) return;
    setTyped({});
    setForm((f) => ({ ...f, interior: structuredClone(p.interior) }));
  }

  async function pickCover(/** @type {File} */ file) {
    setUploading(true);
    setUploadError(null);
    const r = await uploadAsset(bookId, file, 'cover');
    setUploading(false);
    if (r.ok) set('cover', r.path);
    else setUploadError(r.message);
  }

  async function submit(/** @type {import('react').FormEvent} */ e) {
    e.preventDefault();
    if (locked || !dirty || Object.keys(problems).length > 0) return;
    await onSave(patch);
  }

  const id = (/** @type {string} */ k) => `edition-${k}`;
  return (
    <form aria-label="Edition settings" noValidate onSubmit={submit}>
      <div className="edition-grid">
        <TextField id={id('name')} label="Name" value={form.name} problem={problems.name} disabled={locked} onChange={(v) => set('name', v)} />
        <div className="field">
          <label htmlFor={id('format')}>Format</label>
          <select id={id('format')} value={form.format} disabled={locked} onChange={(e) => set('format', e.target.value)}>
            {FORMATS.map((f) => (
              <option key={f.key} value={f.key}>
                {f.label}
              </option>
            ))}
          </select>
        </div>
        <TextField id={id('isbn')} label="ISBN" value={form.isbn} problem={problems.isbn} hint="ISBN-10 or ISBN-13. Hyphens are fine." disabled={locked} onChange={(v) => set('isbn', v)} />
        <TextField id={id('version')} label="Version" value={form.version} problem={problems.version} hint="For example “Second edition” or “2026 reprint”." disabled={locked} onChange={(v) => set('version', v)} />
      </div>

      <div className="edition-grid">
        <Checks legend="Front matter" name="edition-front" options={FRONT_OPTIONS} value={form.front} disabled={locked} onChange={(v) => set('front', v)} />
        <Checks legend="Back matter" name="edition-back" options={BACK_OPTIONS} value={form.back} disabled={locked} onChange={(v) => set('back', v)} />
        <Checks legend="Leave out scenes with status" name="edition-status" options={STATUS_OPTIONS.map((s) => ({ key: s, label: s }))} value={form.excludeStatuses} disabled={locked} onChange={(v) => set('excludeStatuses', v)} />
      </div>

      <fieldset className="field">
        <legend>Cover</legend>
        <p>{form.cover ? <>Cover image: <code>{form.cover}</code></> : 'No cover for this edition. The book cover is used.'}</p>
        {!readOnly && (
          <p className="studio-cover-actions">
            <button type="button" className="btn" disabled={locked || uploading} onClick={() => chooseImage(pickCover)}>
              {uploading ? 'Uploading…' : 'Upload cover…'}
            </button>{' '}
            {form.cover && (
              <button type="button" className="btn btn-quiet" disabled={locked || uploading} onClick={() => set('cover', null)}>
                Remove cover
              </button>
            )}
          </p>
        )}
        {uploadError && (
          <p role="alert" className="field-error">
            {uploadError}
          </p>
        )}
      </fieldset>

      <fieldset className="field">
        <legend>Distribution</legend>
        <div className="edition-grid">
          <TextField id={id('bisac')} label="BISAC codes" value={form.bisac} problem={problems.bisac} hint="Separate with commas, like FIC019000, FIC031000." disabled={locked} onChange={(v) => set('bisac', v)} />
          <TextField id={id('keywords')} label="Keywords" value={form.keywords} hint="Separate with commas." disabled={locked} onChange={(v) => set('keywords', v)} />
          <TextField id={id('price')} label="Price" value={form.price} problem={problems.price} inputMode="decimal" disabled={locked} onChange={(v) => set('price', v)} />
          <div className="field">
            <label htmlFor={id('currency')}>Currency</label>
            <select id={id('currency')} value={form.currency} disabled={locked} onChange={(e) => set('currency', e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <TextField id={id('date')} label="Publication date" value={form.publicationDate} problem={problems.publicationDate} hint="YYYY-MM-DD" disabled={locked} onChange={(v) => set('publicationDate', v)} />
          <TextField id={id('publisher')} label="Publisher" value={form.publisher} disabled={locked} onChange={(v) => set('publisher', v)} />
        </div>
      </fieldset>

      <fieldset className="field">
        <legend>Interior overrides</legend>
        <p className="secondary field-hint">A setting left on “Use book setting” follows the book&rsquo;s Typography &amp; layout.</p>
        <div className="edition-grid">
          {INTERIOR_FIELDS.map((f) => {
            const fid = id(`interior-${f.key}`);
            const problem = problems[`interior.${f.key}`];
            const value = form.interior[f.key];
            return (
              <div className="field" key={f.key}>
                <label htmlFor={fid}>{f.label}</label>
                {f.kind === 'choice' ? (
                  <select id={fid} value={typeof value === 'string' ? value : ''} disabled={locked} onChange={(e) => setInterior(f.key, e.target.value === '' ? undefined : e.target.value)}>
                    <option value="">Use book setting</option>
                    {(f.options ?? []).map((o) => (
                      <option key={o.key} value={o.key}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id={fid}
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="Use book setting"
                    disabled={locked}
                    value={typed[f.key] ?? (value === undefined ? '' : String(value))}
                    aria-invalid={problem ? 'true' : undefined}
                    aria-describedby={problem ? `${fid}-error` : undefined}
                    onChange={(e) => {
                      const text = e.target.value;
                      setTyped((t) => ({ ...t, [f.key]: text }));
                      setInterior(f.key, text.trim() === '' ? undefined : Number(text));
                    }}
                  />
                )}
                {problem && (
                  <p className="field-error" id={`${fid}-error`}>
                    {problem}
                  </p>
                )}
              </div>
            );
          })}
        </div>
        {!readOnly && (
          <div className="edition-preset">
            <label htmlFor={id('preset')}>Preset</label>{' '}
            <select id={id('preset')} value={presetId} disabled={locked || presets.length === 0} onChange={(e) => setPresetId(e.target.value)}>
              <option value="">{presets.length === 0 ? 'No saved presets' : 'Choose a preset'}</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>{' '}
            <button type="button" className="btn" disabled={locked || presetId === ''} onClick={applyPreset}>
              Apply preset
            </button>
          </div>
        )}
      </fieldset>

      <div className="field">
        <label htmlFor={id('notes')}>Notes</label>
        <textarea id={id('notes')} rows={4} value={form.notes} disabled={locked} onChange={(e) => set('notes', e.target.value)} />
      </div>

      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      {!readOnly && (
        <div className="preflight-save edition-actions">
          <button type="submit" className="btn btn-primary" disabled={!dirty || locked || Object.keys(problems).length > 0}>
            {busy ? 'Saving…' : 'Save edition'}
          </button>{' '}
          {!edition.primary && (
            <button type="button" className="btn" disabled={busy} onClick={onPrimary}>
              Make primary
            </button>
          )}{' '}
          {!confirming && (
            <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => setConfirming(true)}>
              Archive
            </button>
          )}
        </div>
      )}
      {confirming && !readOnly && (
        <div role="alertdialog" aria-labelledby="edition-archive-q" className="edition-archive">
          <p id="edition-archive-q">Archive “{edition.name}”? It is moved out of the list of editions. Nothing else in the book changes.</p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy}
            onClick={() => {
              setConfirming(false);
              onArchive();
            }}
          >
            Archive edition
          </button>{' '}
          <button type="button" className="btn" onClick={() => setConfirming(false)}>
            Keep it
          </button>
        </div>
      )}
    </form>
  );
}

/**
 * The "Edition" card. Without edition files (the virtual edition) it explains where the values come from and offers "Create editions".
 * @param {{
 *   bookId: string, edition: any, virtual?: boolean, readOnly?: boolean, busy?: boolean, error?: string | null,
 *   onSave?: (patch: Record<string, unknown>) => Promise<boolean> | void, onPrimary?: () => void, onArchive?: () => void, onInit?: () => void
 * }} props
 */
export function EditionEditor({ bookId, edition, virtual = false, readOnly = false, busy = false, error = null, onSave, onPrimary, onArchive, onInit = () => {} }) {
  if (!edition) return null;
  if (virtual || !isReal(edition)) {
    return (
      <Card title="Edition" id="studio-edition">
        <p>This is the primary edition. Its values come from Book details: the ISBN, the edition text and the cover. Create editions to give it its own settings and to add more.</p>
        <p className="studio-edition-actions">
          <button type="button" className="btn btn-quiet" onClick={() => goTo(ANCHORS.details)}>
            Go to Book details
          </button>{' '}
          {!readOnly && (
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onInit}>
              Create editions
            </button>
          )}
        </p>
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
      </Card>
    );
  }
  return (
    <Card title={`Edition: ${edition.name}`} id="studio-edition" meta={edition.primary ? 'Primary' : null}>
      <EditionForm key={`${edition.slug}:${edition.sha256 ?? ''}`} bookId={bookId} edition={edition} readOnly={readOnly} busy={busy} error={error} onSave={onSave} onPrimary={onPrimary} onArchive={onArchive} />
    </Card>
  );
}
