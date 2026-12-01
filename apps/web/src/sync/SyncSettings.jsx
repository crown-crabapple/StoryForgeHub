// Settings -> Sync with a server (personal mode only): the address of a hosted StoryForge and a device sync key made there (Settings, Sync keys).
// Nothing is sent until Connect is pressed. The key is kept in the secure store of this computer and is never shown again.
import { useId, useState } from 'react';
import { postJson, putJson, useApi } from '../api.js';
import { Dialog } from '../shell/Dialog.jsx';
import { errorText, lastSync } from './sync-model.js';

/**
 * The panel, from the client's config (GET /api/sync/config).
 * @param {{ config: any, loadError?: string | null, busy?: boolean, error?: string | null, notice?: string | null, confirming?: boolean,
 *   onConnect?: (url: string, key: string) => void, onAskDisconnect?: () => void, onCancel?: () => void, onDisconnect?: () => void }} props
 */
export function SyncSettingsView({ config, loadError = null, busy = false, error = null, notice = null, confirming = false, onConnect = () => {}, onAskDisconnect = () => {}, onCancel = () => {}, onDisconnect = () => {} }) {
  const id = useId();
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const connected = config?.connected === true;
  const last = lastSync(config);
  return (
    <section aria-labelledby="sync-heading" className="pref-section">
      <h2 id="sync-heading">Sync with a server</h2>
      <p className="muted">
        Keep this library and a hosted StoryForge in step, one book at a time. Nothing is sent until you press Connect, and after that only when you press Sync now in the Library. Conflicts are shown to you and never overwritten. Make a sync key on the server in Settings, Sync keys.
      </p>
      {loadError && (
        <p role="alert" className="field-error">
          {loadError}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!config && !loadError && <p className="muted">Loading…</p>}
      {config && !connected && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            onConnect(url.trim(), key.trim());
          }}
        >
          <div className="field">
            <label htmlFor={`${id}-url`}>Server address</label>
            <input id={`${id}-url`} type="text" value={url} onChange={(e) => setUrl(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          <div className="field">
            <label htmlFor={`${id}-key`}>Sync key</label>
            <input id={`${id}-key`} type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} />
          </div>
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <p>
            <button type="submit" className="btn btn-primary" disabled={busy || url.trim() === '' || key.trim() === ''}>
              {busy ? 'Connecting…' : 'Connect'}
            </button>
          </p>
        </form>
      )}
      {config && connected && (
        <>
          <dl className="sync-facts">
            <dt>Server</dt>
            <dd>{config.url}</dd>
            <dt>Signed in as</dt>
            <dd>{config.user?.display_name || config.user?.username || 'unknown'}</dd>
            <dt>Key</dt>
            <dd>{config.key_name || 'unnamed'}</dd>
            <dt>Books synced</dt>
            <dd>{last.count === 0 ? 'none yet' : `${last.count}${last.latest ? `, the latest on ${last.latest.slice(0, 10)}` : ''}`}</dd>
          </dl>
          {error && (
            <p role="alert" className="field-error">
              {error}
            </p>
          )}
          <p>
            <button type="button" className="btn" onClick={onAskDisconnect}>
              Disconnect
            </button>
          </p>
        </>
      )}
      {confirming && (
        <Dialog label="Disconnect from the server" onClose={onCancel}>
          <h2>Disconnect from the server?</h2>
          <p>This computer forgets the server address and the sync key. Your books here and on the server stay as they are. You can connect again with a key.</p>
          <div className="dialog-actions">
            <button type="button" className="btn" onClick={onCancel}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={onDisconnect}>
              {busy ? 'Disconnecting…' : 'Disconnect'}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

/** Settings -> Sync with a server, with its requests. */
export function SyncSettings() {
  const [version, setVersion] = useState(0);
  const { data, error: loadError } = useApi('/api/sync/config', String(version));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const [confirming, setConfirming] = useState(false);

  const connect = async (url, key) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const r = await putJson('/api/sync/config', { url, key });
      if (r.status === 200 && r.json?.ok) {
        setNotice('Connected.');
        setVersion((v) => v + 1);
      } else setError(errorText(r.status, r.json));
    } catch {
      setError(errorText(0, null));
    }
    setBusy(false);
  };
  const disconnect = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await postJson('/api/sync/disconnect', {});
      if (r.status === 200 && r.json?.ok) {
        setConfirming(false);
        setNotice('Disconnected.');
        setVersion((v) => v + 1);
      } else {
        setConfirming(false);
        setError(errorText(r.status, r.json));
      }
    } catch {
      setConfirming(false);
      setError(errorText(0, null));
    }
    setBusy(false);
  };
  return (
    <SyncSettingsView
      config={data}
      loadError={loadError ? 'Sync settings could not be loaded.' : null}
      busy={busy}
      error={error}
      notice={notice}
      confirming={confirming}
      onConnect={connect}
      onAskDisconnect={() => setConfirming(true)}
      onCancel={() => setConfirming(false)}
      onDisconnect={disconnect}
    />
  );
}
