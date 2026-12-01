// Settings -> Sync keys (shared mode, any signed-in member): device keys a local StoryForge uses to sync this member's books with this server.
// A key is shown once, when it is made; the server keeps only a fingerprint of it.
import { useId, useState } from 'react';
import { postJson, useApi } from '../api.js';
import { Dialog } from '../shell/Dialog.jsx';
import { dayText } from './sync-model.js';

export const DEFAULT_KEY_NAME = 'My laptop';

/**
 * The panel, from GET /api/me/sync-keys. `made` is the key just created ({ key, record }), shown once.
 * @param {{ data: any, loadError?: string | null, busy?: boolean, error?: string | null, made?: { key: string, record?: any } | null, revoking?: any,
 *   copied?: boolean, onCreate?: (name: string) => void, onCopy?: () => void, onDismiss?: () => void, onAskRevoke?: (k: any) => void, onCancel?: () => void, onRevoke?: (k: any) => void }} props
 */
export function SyncKeysView({ data, loadError = null, busy = false, error = null, made = null, revoking = null, copied = false, onCreate = () => {}, onCopy = () => {}, onDismiss = () => {}, onAskRevoke = () => {}, onCancel = () => {}, onRevoke = () => {} }) {
  const id = useId();
  const [name, setName] = useState(DEFAULT_KEY_NAME);
  const keys = Array.isArray(data?.keys) ? data.keys : [];
  return (
    <section aria-labelledby="synckeys-heading" className="pref-section">
      <h2 id="synckeys-heading">Sync keys</h2>
      <p className="muted">A sync key lets StoryForge on your computer sync your books with this server, as you. Make one for each computer and paste it into Settings, Sync with a server. Revoke a key to stop that computer at once.</p>
      {loadError && (
        <p role="alert" className="field-error">
          {loadError}
        </p>
      )}
      {made && (
        <div role="group" aria-label="Your new sync key" className="sync-made">
          <p>
            <strong>Copy this key now. It is not shown again.</strong>
          </p>
          <div className="field">
            <label htmlFor={`${id}-made`}>New sync key</label>
            <input id={`${id}-made`} type="text" readOnly value={made.key} onFocus={(e) => e.target.select()} spellCheck={false} autoComplete="off" />
          </div>
          <p>
            <button type="button" className="btn btn-primary" onClick={onCopy}>
              {copied ? 'Copied' : 'Copy key'}
            </button>{' '}
            <button type="button" className="btn" onClick={onDismiss}>
              Done
            </button>
          </p>
        </div>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onCreate(name.trim());
        }}
      >
        <div className="field">
          <label htmlFor={`${id}-name`}>Name for the new key</label>
          <input id={`${id}-name`} type="text" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="off" />
        </div>
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        <p>
          <button type="submit" className="btn btn-primary" disabled={busy || name.trim() === ''}>
            {busy ? 'Making…' : 'Make a key'}
          </button>
        </p>
      </form>
      {keys.length === 0 ? (
        <p className="muted">No keys yet.</p>
      ) : (
        <ul className="ai-profile-list" aria-label="Your sync keys">
          {keys.map((k) => (
            <li key={k.id} className="ai-profile-row">
              <p>
                <strong>{k.name}</strong> {k.revoked ? <span className="badge badge-warn">Revoked</span> : null}
              </p>
              <p className="muted">
                Made {dayText(k.created, 'unknown')} · Last used {dayText(k.last_used)}
              </p>
              {!k.revoked && (
                <p>
                  <button type="button" className="btn btn-small" aria-label={`Revoke ${k.name}`} onClick={() => onAskRevoke(k)}>
                    Revoke
                  </button>
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {revoking && (
        <Dialog label={`Revoke ${revoking.name}`} onClose={onCancel}>
          <h2>Revoke {revoking.name}?</h2>
          <p>The computer that uses this key stops syncing at once. Its books stay on that computer. This cannot be undone; make a new key to sync again.</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => onRevoke(revoking)}>
              {busy ? 'Revoking…' : 'Revoke'}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

/** Settings -> Sync keys, with its requests. */
export function SyncKeysSettings() {
  const [version, setVersion] = useState(0);
  const { data, error: loadError } = useApi('/api/me/sync-keys', String(version));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [made, setMade] = useState(/** @type {any} */ (null));
  const [copied, setCopied] = useState(false);
  const [revoking, setRevoking] = useState(/** @type {any} */ (null));

  const create = async (name) => {
    setBusy(true);
    setError(null);
    try {
      const r = await postJson('/api/me/sync-keys', { name });
      if (r.status === 201 && r.json?.key) {
        setMade({ key: r.json.key, record: r.json.record });
        setCopied(false);
        setVersion((v) => v + 1);
      } else setError(r.json?.message ?? `The key could not be made (${r.status}).`);
    } catch {
      setError('The server could not be reached.');
    }
    setBusy(false);
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(made.key);
      setCopied(true);
    } catch {
      setError('Could not copy. Select the key and copy it by hand.');
    }
  };
  const revoke = async (k) => {
    setBusy(true);
    setError(null);
    try {
      const r = await postJson(`/api/me/sync-keys/${encodeURIComponent(k.id)}/revoke`, {});
      if (r.status === 200 && r.json?.ok) setVersion((v) => v + 1);
      else setError(r.json?.message ?? `The key could not be revoked (${r.status}).`);
    } catch {
      setError('The server could not be reached.');
    }
    setRevoking(null);
    setBusy(false);
  };
  return (
    <SyncKeysView
      data={data}
      loadError={loadError ? 'Your sync keys could not be loaded.' : null}
      busy={busy}
      error={error}
      made={made}
      revoking={revoking}
      copied={copied}
      onCreate={create}
      onCopy={copy}
      onDismiss={() => setMade(null)}
      onAskRevoke={setRevoking}
      onCancel={() => setRevoking(null)}
      onRevoke={revoke}
    />
  );
}
