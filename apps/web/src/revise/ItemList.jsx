import { Link } from '../router.jsx';
import { PRIORITY_LABEL, SEVERITY_ICON, SOURCE_LABEL, TABS, TAB_LABEL } from './model.js';

/** The chip of a row: the priority of a finding (never by colour alone), else the kind of item. @param {{ item: any }} props */
export function ItemChip({ item }) {
  if (item.severity) {
    return (
      <span className={`sf-chip rq-sev-${item.severity}`}>
        <span aria-hidden="true">{SEVERITY_ICON[item.severity]}</span>&nbsp;{PRIORITY_LABEL[item.severity]}
      </span>
    );
  }
  return <span className="sf-chip">{SOURCE_LABEL[item.source]}</span>;
}

/**
 * One row of the list as a card: id label, chip, title (a link that selects it in the URL), a line or two of detail and the fix hint when there is one.
 * @param {{ item: any, selected: boolean, href: string, checked?: boolean, onCheck?: (id: string, on: boolean) => void }} props
 */
export function ItemRow({ item, selected, href, checked = false, onCheck = undefined }) {
  const pickable = item.source === 'suggestion' && !item.resolved && onCheck;
  return (
    <li className={`sf-card rq-item rq-${item.source}${selected ? ' sf-active rq-selected' : ''}`} data-key={item.key}>
      <p className="rq-meta">
        {pickable && <input type="checkbox" className="rq-check-box" aria-label={`Select ${item.title}`} checked={checked} onChange={(e) => onCheck(item.suggestionId, e.target.checked)} />}
        <span className="rq-id">{item.label}</span>
        <ItemChip item={item} />
        {item.resolved && <span className="sf-chip rq-outcome">{item.outcome}</span>}
        {item.deferred && <span className="sf-chip rq-outcome">Deferred</span>}
        {item.badge && <span className="rq-badge">{item.badge}</span>}
      </p>
      <p className="rq-title">
        <Link to={href} aria-current={selected ? 'true' : undefined}>
          {item.title}
        </Link>
      </p>
      {item.detail && <p className="rq-detail muted">{item.detail}</p>}
      {item.hint && <p className="rq-hint">{`→ ${item.hint}`}</p>}
    </li>
  );
}

/**
 * The list card: the tabs ("Open (N)", "Deferred (N)", "Resolved (N)", "All (N)"), an "In pass" filter when a pass is selected, the rows and, when suggestions are listed, the batch actions.
 * @param {{ tab: string, counts: { open: number, deferred: number, resolved: number, all: number }, items: any[], selectedKey: string | null, hrefFor: (key: string | null, tab?: string) => string,
 *   selected: string[], onCheck: (id: string, on: boolean) => void, onBatch: (decision: 'accept' | 'decline' | 'defer' | 'reopen') => void, batch: { busy: boolean, summary: any }, loading: boolean, emptyOk: boolean,
 *   pass?: { title: string } | null, inPass?: boolean, onInPass?: (on: boolean) => void }} props
 */
export function ItemList({ tab, counts, items, selectedKey, hrefFor, selected, onCheck, onBatch, batch, loading, emptyOk, pass = null, inPass = true, onInPass = () => {} }) {
  const hasSuggestions = items.some((i) => i.source === 'suggestion' && !i.resolved);
  const none = selected.length === 0 || batch.busy;
  return (
    <section className="sf-card rq-list-card" aria-label="Findings list">
      <div className="rq-tabs" role="group" aria-label="Show">
        {TABS.map((t) => (
          <Link key={t} to={hrefFor(t === tab ? selectedKey : null, t)} className={`rq-tab${t === tab ? ' sf-active' : ''}`} aria-current={t === tab ? 'true' : undefined}>
            {TAB_LABEL[t]} ({counts[t]})
          </Link>
        ))}
      </div>
      {pass && (
        <label className="rq-check rq-in-pass">
          <input type="checkbox" checked={inPass} onChange={(e) => onInPass(e.target.checked)} /> In pass
        </label>
      )}
      {!loading && items.length === 0 && emptyOk && <p className="muted rq-empty">{tab === 'resolved' ? 'Nothing resolved yet' : tab === 'deferred' ? 'Nothing deferred' : pass && inPass ? 'Nothing in this pass' : 'Nothing to review'}</p>}
      {items.length > 0 && (
        <ul className="rq-list" aria-label="Items to review">
          {items.map((i) => (
            <ItemRow key={i.key} item={i} selected={i.key === selectedKey} href={hrefFor(i.key, tab)} checked={selected.includes(i.suggestionId)} onCheck={onCheck} />
          ))}
        </ul>
      )}
      {hasSuggestions && (
        <div className="rq-batch" role="group" aria-label="Batch review of suggestions">
          <span className="rq-batch-label">Batch actions:</span>
          <button type="button" className="btn btn-small rq-batch-accept" disabled={none} onClick={() => onBatch('accept')}>
            Accept selected
          </button>
          <button type="button" className="btn btn-small rq-batch-decline" disabled={none} onClick={() => onBatch('decline')}>
            Decline selected
          </button>
          {tab === 'deferred' ? (
            <button type="button" className="btn btn-small rq-batch-reopen" disabled={none} onClick={() => onBatch('reopen')}>
              Reopen selected
            </button>
          ) : (
            <button type="button" className="btn btn-small rq-batch-defer" disabled={none} onClick={() => onBatch('defer')}>
              Defer selected
            </button>
          )}
          <span className="muted rq-batch-count">{selected.length} selected</span>
        </div>
      )}
      <div className="rq-batch-result" role="status">
        {batch.summary && (
          <>
            <p>{batch.summary.headline}</p>
            {batch.summary.failed.length > 0 && (
              <ul>
                {batch.summary.failed.map((f) => (
                  <li key={f.id}>
                    {f.title}: {f.reason}.
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
