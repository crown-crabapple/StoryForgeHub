import { Link } from '../router.jsx';
import { AddToPass } from './PassPanels.jsx';
import { inPass } from './model.js';

/**
 * The actions of the selected item, the same in the detail panel and the inspector: suggestions Accept / Decline (and Compare in the detail, Apply & next in the inspector),
 * findings Dismiss, tasks Mark done, and Open in scene where the item names a scene. Open items also get Defer (deferred ones Reopen) and, with `passCtx`, Add to pass.
 * Resolved items only keep the links.
 * @param {{ item: any, busy?: boolean, actions: any, compare?: boolean, onCompare?: () => void, inspector?: boolean, passCtx?: { pass: any | null, active: any[], onAdd: (pass: any, item: any) => void, onRemove: (pass: any, item: any) => void } | null }} props
 */
export function ReviewActions({ item, busy = false, actions, compare = false, onCompare = undefined, inspector = false, passCtx = null }) {
  const open = !item.resolved;
  return (
    <div className="rq-actions" role="group" aria-label={inspector ? 'Inspector actions' : 'Item actions'}>
      {open && item.source === 'suggestion' && (
        <>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={() => actions.accept(item)}>
            Accept
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => actions.decline(item)}>
            Decline
          </button>
          {!inspector && onCompare && (
            <button type="button" className="btn" aria-pressed={compare ? 'true' : 'false'} onClick={onCompare}>
              Compare
            </button>
          )}
          {inspector && (
            <button type="button" className="btn" disabled={busy} onClick={() => actions.applyNext(item)}>
              Apply &amp; next
            </button>
          )}
        </>
      )}
      {open && item.source === 'continuity' && (
        <button type="button" className="btn" disabled={busy} onClick={() => actions.dismiss(item)}>
          Dismiss
        </button>
      )}
      {open && item.source === 'task' && (
        <button type="button" className="btn btn-primary" disabled={busy} onClick={() => actions.done(item)}>
          Mark done
        </button>
      )}
      {open && !item.deferred && (
        <button type="button" className="btn" disabled={busy} onClick={() => actions.defer(item)}>
          <span aria-hidden="true">◷</span> Defer
        </button>
      )}
      {open && item.deferred && (
        <button type="button" className="btn" disabled={busy} onClick={() => actions.reopen(item)}>
          Reopen
        </button>
      )}
      {open && passCtx && <AddToPass item={item} pass={passCtx.pass} active={passCtx.active} busy={busy} member={inPass(passCtx.pass, item)} onAdd={passCtx.onAdd} onRemove={passCtx.onRemove} />}
      {item.sceneHref && (
        <Link to={item.sceneHref} className="btn">
          Open in scene
        </Link>
      )}
      {item.source === 'task' && (
        <Link to={item.href} className="btn">
          Open task
        </Link>
      )}
    </div>
  );
}
