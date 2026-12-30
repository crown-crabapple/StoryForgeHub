import { useState } from 'react';
import { ShellInspector } from '../platform/regions.jsx';
import { Link } from '../router.jsx';
import { ItemChip } from './ItemList.jsx';
import { ReviewActions } from './ReviewActions.jsx';
import { proposalSides } from './model.js';

/** The text the Evidence block quotes: the finding's or task's evidence, or the original text of a suggestion. @param {any} item @param {any} suggestionData */
function evidenceText(item, suggestionData) {
  if (item.source === 'suggestion') return proposalSides(suggestionData).original.trim();
  return item.evidence[0]?.text ?? '';
}

/**
 * The Editorial inspector (right region, only while an item is selected): header, Summary, Evidence with a copy button, Why it matters (only when the data explains the rule),
 * Linked context and the review actions (with Apply & next for a suggestion).
 * @param {{ item: any | null, suggestionData: any, busy: boolean, actions: any, passCtx?: any }} props
 */
export function EditorialInspector({ item, suggestionData, busy, actions, passCtx = null }) {
  const [copied, setCopied] = useState(false);
  if (!item) return null;
  const quote = evidenceText(item, suggestionData);
  const summary = item.summary || item.detail;
  return (
    <ShellInspector label="Editorial inspector">
      <div className="rq-inspector">
        <header className="rq-insp-head">
          <p className="rq-meta">
            <span className="rq-id">{item.label}</span>
            <ItemChip item={item} />
          </p>
          <h2 className="rq-insp-title">{item.title}</h2>
        </header>
        {summary && (
          <section aria-label="Summary">
            <h3>Summary</h3>
            <p>{summary}</p>
          </section>
        )}
        {quote !== '' && (
          <section aria-label="Evidence">
            <h3>Evidence</h3>
            <blockquote className="rq-quote">{quote}</blockquote>
            {item.source === 'continuity' && item.evidence.slice(1).map((e, i) => (
              <div key={i}>
                <p className="muted">{e.where}</p>
                <blockquote className="rq-quote">{e.text}</blockquote>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-small"
              onClick={async () => {
                try {
                  await actions.copy(item.source === 'continuity' ? item.evidence.map((e) => e.text).join('\n') : quote);
                  setCopied(true);
                } catch {
                  setCopied(false);
                }
              }}
            >
              {copied ? 'Copied' : 'Copy'}
            </button>
          </section>
        )}
        {item.explanation !== '' && (
          <section aria-label="Why it matters">
            <h3>Why it matters</h3>
            <p>{item.explanation}</p>
          </section>
        )}
        {item.links.length > 0 && (
          <section aria-label="Linked context">
            <h3>Linked context</h3>
            <ul className="rq-links">
              {item.links.map((l) => (
                <li key={l.href}>
                  <Link to={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-label="Review actions">
          <h3>Review actions</h3>
          <ReviewActions item={item} busy={busy} actions={actions} inspector passCtx={passCtx} />
        </section>
      </div>
    </ShellInspector>
  );
}
