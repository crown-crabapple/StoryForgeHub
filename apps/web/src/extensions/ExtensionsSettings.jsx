// Settings -> Extensions (v3 Phase 7). An extension is a folder of settings in the library (_extensions/<name>/extension.md): it can add modes, colour themes and layouts made of what
// StoryForge already has, and it never runs code. It adds nothing until the owner approves exactly what it adds; if the file changes later it goes quiet until it is approved again.
import { useState } from 'react';
import { postJson, useApi } from '../api.js';
import { viewLabel } from '../platform/mode-registry.js';
import { Dialog } from '../shell/Dialog.jsx';
import { useSession } from '../shared/session.jsx';
import { useExtensions } from './ExtensionsContext.jsx';
import { approveRefusal, describeContributes, diffLines, statusText } from './extensions-model.js';

/** The contributions of one extension, in words: modes with their pages, themes as swatches, layout names. @param {{ contributes: any }} props */
export function ContributionList({ contributes }) {
  const c = describeContributes(contributes, viewLabel);
  if (c.modes.length === 0 && c.themes.length === 0 && c.layouts.length === 0) return <p className="muted">It adds nothing.</p>;
  return (
    <ul className="ext-contributes">
      {c.modes.map((m) => (
        <li key={`mode-${m.id}-${m.label}`}>
          Mode <strong>{m.label}</strong>: {m.views.length > 0 ? m.views.join(', ') : 'no pages'}
        </li>
      ))}
      {c.themes.map((t) => (
        <li key={`theme-${t.name}`}>
          Theme <strong>{t.name}</strong>{' '}
          {t.swatches.map((s) => (
            <span key={s.token} className="ext-swatch" title={`${s.token} ${s.colour}`}>
              <span aria-hidden="true" style={{ display: 'inline-block', width: '1em', height: '1em', verticalAlign: '-0.15em', border: '1px solid currentColor', background: s.colour }} /> <span className="sr-only">{`${s.token} `}</span>
              <code>{s.colour}</code>{' '}
            </span>
          ))}
        </li>
      ))}
      {c.layouts.map((n) => (
        <li key={`layout-${n}`}>
          Layout <strong>{n}</strong>
        </li>
      ))}
    </ul>
  );
}

/**
 * What the owner reads before approving: the description, the version and every contribution; for a changed extension also what was added and removed.
 * @param {{ item: any, busy: boolean, error: string | null, onApprove: () => void, onCancel: () => void }} props
 */
export function ReviewDialog({ item, busy, error, onApprove, onCancel }) {
  const added = diffLines(item.added);
  const removed = diffLines(item.removed);
  return (
    <Dialog label={`Review ${item.name ?? item.extension}`} onClose={onCancel}>
      <h2>Review {item.name ?? item.extension}</h2>
      <p className="muted">Version {item.version ?? 'unknown'}</p>
      {item.description && <p>{item.description}</p>}
      <h3>What it adds</h3>
      <ContributionList contributes={item.contributes} />
      {item.status === 'changed' && (
        <>
          <h3>What changed since you last approved it</h3>
          {added.length === 0 && removed.length === 0 && <p className="muted">The file changed, but what it adds is the same.</p>}
          {added.length > 0 && (
            <>
              <p>Added:</p>
              <ul>
                {added.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </>
          )}
          {removed.length > 0 && (
            <>
              <p>Removed:</p>
              <ul>
                {removed.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </>
          )}
        </>
      )}
      <p className="muted">An extension only arranges or restyles what StoryForge already has. It cannot run code or read your writing.</p>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <div className="dialog-actions">
        <button type="button" className="btn" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="btn btn-primary" disabled={busy || !item.manifest_sha256} onClick={onApprove}>
          {busy ? 'Approving…' : 'Approve'}
        </button>
      </div>
    </Dialog>
  );
}

/**
 * The panel, from the server's answer (GET /api/extensions). Without `owner` the list is shown without buttons.
 * @param {{ data: any, loadError?: string | null, owner?: boolean, reviewing?: any, busy?: boolean, error?: string | null, notice?: string | null,
 *   onReview?: (item: any) => void, onCancel?: () => void, onApprove?: (item: any) => void, onRevoke?: (item: any) => void }} props
 */
export function ExtensionsView({ data, loadError = null, owner = false, reviewing = null, busy = false, error = null, notice = null, onReview = () => {}, onCancel = () => {}, onApprove = () => {}, onRevoke = () => {} }) {
  const list = Array.isArray(data?.extensions) ? data.extensions : [];
  const safe = data?.safeMode === true;
  return (
    <section aria-labelledby="extensions-heading" className="pref-section">
      <h2 id="extensions-heading">Extensions</h2>
      <p className="muted">
        An extension is a folder in your library (<code>_extensions/&lt;name&gt;/extension.md</code>) that can add modes, colour themes and layouts made from what StoryForge already has. It never runs code. It adds nothing until the owner approves it, and if its file changes it is switched off until it is approved again.
      </p>
      {safe && <p className="field-warning">Safe mode is on: extensions are turned off, whatever you approve.</p>}
      {!owner && <p className="muted">Only the owner of this library can approve or revoke extensions.</p>}
      {loadError && (
        <p role="alert" className="field-error">
          {loadError}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {list.length === 0 ? (
        <p className="muted">None found. Put an extension in the <code>_extensions</code> folder of your library.</p>
      ) : (
        <ul className="ai-profile-list" aria-label="Extensions found in this library">
          {list.map((x) => {
            const problems = Array.isArray(x.problems) ? x.problems : [];
            const approved = x.approved != null || x.status === 'active' || x.status === 'changed';
            const canApprove = x.status === 'unapproved' || x.status === 'changed' || (x.status === 'safe-mode' && x.approved == null);
            const label = x.name ?? x.extension;
            return (
              <li key={x.extension} className="ai-profile-row">
                <p>
                  <strong>{label}</strong> {x.version ? <span className="muted">version {x.version}</span> : null}
                </p>
                {x.description && <p className="muted">{x.description}</p>}
                <p>{statusText(x)}</p>
                {problems.map((p, i) => (
                  <p key={`${p.code}-${p.location}-${i}`} className="field-error">
                    {p.code === 'W316' ? 'This extension needs a newer StoryForge.' : `${p.code ?? ''} ${p.location ?? ''}: ${p.message ?? ''}`.trim()}
                  </p>
                ))}
                {owner && (
                  <p>
                    {canApprove && (
                      <button type="button" className="btn btn-small" aria-label={`Review and approve ${label}`} onClick={() => onReview(x)}>
                        Review and approve
                      </button>
                    )}{' '}
                    {approved && (
                      <button type="button" className="btn btn-small" aria-label={`Revoke approval for ${label}`} onClick={() => onRevoke(x)}>
                        Revoke
                      </button>
                    )}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {reviewing && <ReviewDialog item={reviewing} busy={busy} error={error} onApprove={() => onApprove(reviewing)} onCancel={onCancel} />}
    </section>
  );
}

/**
 * Approve exactly what was reviewed: the list item carries the sha256 of the manifest bytes it was read at, and the server refuses (409 MANIFEST_CHANGED) when the file is different now.
 * @param {{ extension: string, name?: string, manifest_sha256?: string }} item @param {typeof postJson} [post]
 * @returns {Promise<{ kind: 'approved' | 'stale' | 'error', message: string }>}
 */
export async function approveExtension(item, post = postJson) {
  const label = item.name ?? item.extension;
  try {
    const r = await post(`/api/extensions/${encodeURIComponent(item.extension)}/approve`, { manifest_sha256: item.manifest_sha256 });
    if (r.status === 200 || r.status === 201) return { kind: 'approved', message: `Approved ${label}.` };
    // the file changed or is invalid: what was reviewed is out of date
    if (r.status === 409) return { kind: 'stale', message: approveRefusal(r.status, r.json) };
    return { kind: 'error', message: approveRefusal(r.status, r.json) };
  } catch {
    return { kind: 'error', message: 'The server could not be reached.' };
  }
}

/** Remove the approval. @param {{ extension: string, name?: string }} item @param {typeof postJson} [post] @returns {Promise<{ ok: boolean, message: string }>} */
export async function revokeExtension(item, post = postJson) {
  const label = item.name ?? item.extension;
  try {
    const r = await post(`/api/extensions/${encodeURIComponent(item.extension)}/revoke`, {});
    return r.status === 200 || r.status === 204 ? { ok: true, message: `Revoked ${label}.` } : { ok: false, message: r.status === 403 ? approveRefusal(403, r.json) : (r.json?.message ?? `Not revoked (${r.status}).`) };
  } catch {
    return { ok: false, message: 'The server could not be reached.' };
  }
}

/** Settings -> Extensions with its requests. The owner (or anyone in personal mode) gets the buttons; the server refuses everyone else. */
export function ExtensionsSettings() {
  const { user, mode } = useSession();
  const owner = mode !== 'shared' || user?.role === 'owner';
  const { reload } = useExtensions();
  const [bump, setBump] = useState(0);
  const { data, error: loadError } = useApi('/api/extensions', String(bump));
  const [reviewing, setReviewing] = useState(/** @type {any} */ (null));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(/** @type {string | null} */ (null));
  const [notice, setNotice] = useState(/** @type {string | null} */ (null));
  const refresh = () => {
    setBump((n) => n + 1);
    reload();
  };

  async function approve(item) {
    setBusy(true);
    setError(null);
    const r = await approveExtension(item);
    if (r.kind === 'error') setError(r.message);
    else {
      // approved, or the file changed or is invalid (what was reviewed is out of date): close the review, say what happened, and show the list as it is now
      setReviewing(null);
      setNotice(r.message);
      refresh();
    }
    setBusy(false);
  }
  async function revoke(item) {
    if (!window.confirm(`Revoke approval for ${item.name ?? item.extension}? Its modes, themes and layouts will disappear at once.`)) return;
    setNotice((await revokeExtension(item)).message);
    refresh();
  }
  return (
    <ExtensionsView
      data={data}
      loadError={loadError}
      owner={owner}
      reviewing={reviewing}
      busy={busy}
      error={error}
      notice={notice}
      onReview={(x) => {
        setError(null);
        setNotice(null);
        setReviewing(x);
      }}
      onCancel={() => setReviewing(null)}
      onApprove={approve}
      onRevoke={revoke}
    />
  );
}
