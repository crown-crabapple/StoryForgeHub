import { useId, useState } from 'react';
import { useApi } from '../api.js';
import { codexHref } from '../codex/model.js';
import { Link } from '../router.jsx';
import { InspectorSection } from '../shell/InspectorSection.jsx';
import { LINK_GROUPS, sceneLinkItems } from './scene-context.js';

const show = (v) => (Array.isArray(v) ? v.join(', ') : v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));

/** A short card for one entry: name, type and status, the opening of its first section and its fields. */
export function EntryPreview({ bookId, entryRef, id }) {
  const { data, error, loading } = useApi(`/api/books/${encodeURIComponent(bookId)}/entries/${encodeURIComponent(entryRef)}`);
  const fields = Object.entries(data?.fields ?? {});
  const first = data?.sections?.[0];
  return (
    <div id={id} className="entry-preview" role="region" aria-label="Entry preview">
      {loading && <p className="muted">Loading…</p>}
      {error && <p className="error">{error}</p>}
      {!loading && !error && !data && <p className="muted">There is no Codex entry to preview for this.</p>}
      {data && (
        <>
          <p className="entry-preview-name">
            <strong>{data.name}</strong>
          </p>
          <p className="muted">{[data.type, data.status].filter(Boolean).join(' · ')}</p>
          {first && <p className="entry-preview-text">{first.text}</p>}
          {fields.length > 0 && (
            <dl className="entry-preview-fields">
              {fields.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{show(v)}</dd>
                </div>
              ))}
            </dl>
          )}
        </>
      )}
    </div>
  );
}

function LinkItem({ bookId, item, actions = null }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li className="link-item">
      <button type="button" className="link-chip" title={item.ref} aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}>
        <span>{item.name}</span>
      </button>
      {item.mentioned && <span className="tag">mentioned</span>}
      {item.kind === 'entry' && item.id && (
        <Link to={codexHref(bookId, { entry: item.id })} className="link-codex">
          Open in Codex
        </Link>
      )}
      {actions}
      {open && <EntryPreview bookId={bookId} entryRef={item.ref} id={id} />}
    </li>
  );
}

/**
 * "In this scene": the characters, locations and threads of the front matter and every [[link]] of the body, each once; a link that
 * only the body makes is tagged "mentioned". Each is a button that opens an entry preview.
 * `threadActions(item)` (M04-J03) may return extra controls for an item, such as "Mark this scene as setup / development / payoff" under a plot thread.
 * @param {{ bookId: string, front: Record<string, any> | null | undefined, body: string, objects?: any[] | null, threadActions?: ((item: any) => import('react').ReactNode) | null }} props
 */
export function LinkedEntries({ bookId, sceneId = null, front, body, objects = null, threadActions = null }) {
  const items = sceneLinkItems(front, body, objects);
  return (
    <InspectorSection title="In this scene">
      {items.length === 0 ? (
        <div className="empty-prompt">
          <p>Nothing is linked to this scene yet. Linked characters and places show here, with their Codex notes a click away.</p>
          {sceneId ? (
            <Link to={`/books/${encodeURIComponent(bookId)}?scene=${encodeURIComponent(sceneId)}&view=source`} className="empty-prompt-action">
              Connect a character or place
            </Link>
          ) : null}
          {sceneId && <p className="empty-prompt-hint">In the source view, type [[ and a name.</p>}
        </div>
      ) : (
        LINK_GROUPS.map((g) => {
          const list = items.filter((i) => i.group === g.id);
          if (list.length === 0) return null;
          return (
            <div className="refs" key={g.id}>
              <span className="refs-label">{g.title}</span>
              <ul>
                {list.map((item) => (
                  <LinkItem key={item.key} bookId={bookId} item={item} actions={threadActions ? threadActions(item) : null} />
                ))}
              </ul>
            </div>
          );
        })
      )}
    </InspectorSection>
  );
}
