import { splitEvidence } from '../continuity/model.js';
import { diffLines } from '../editor/line-diff.js';
import { Link } from '../router.jsx';
import { ItemChip } from './ItemList.jsx';
import { ReviewActions } from './ReviewActions.jsx';
import { SOURCE_PLURAL, contextSource, proposalSides, wordsLabel } from './model.js';

/** Text on the cream paper; `where` names it. @param {{ where: string, children: import('react').ReactNode }} props */
function Paper({ where, children }) {
  return (
    <figure className="rq-paper" aria-label="Excerpt">
      {where && <figcaption className="rq-paper-where">{where}</figcaption>}
      <div className="rq-paper-text">{children}</div>
    </figure>
  );
}

/** One line of context; the evidence range of the evidence line is marked. @param {{ line: { n: number, text: string }, evidenceLine: number, range: { from: number, to: number } | null }} props */
function ContextLine({ line, evidenceLine, range }) {
  const here = line.n === evidenceLine;
  const parts = here ? splitEvidence(line.text, range) : null;
  return (
    <p className="rq-line" aria-current={here ? 'true' : undefined}>
      <span className="rq-line-n">{line.n}</span>{' '}
      {parts ? (
        <>
          {parts.before}
          {parts.mark !== '' ? <mark>{parts.mark}</mark> : null}
          {parts.after}
        </>
      ) : (
        line.text
      )}
    </p>
  );
}

/** The excerpt of a finding: the lines around its evidence when they are loaded, else the evidence text itself. */
function FindingExcerpt({ item, context }) {
  const source = contextSource(item);
  if (source && context && Array.isArray(context.lines) && context.lines.length > 0) {
    return (
      <Paper where={`${source.file}, line ${source.line}`}>
        {context.lines.map((l) => (
          <ContextLine key={l.n} line={l} evidenceLine={source.line} range={source.range ?? null} />
        ))}
      </Paper>
    );
  }
  if (item.evidence.length === 0) return <p className="muted">There is no excerpt for this finding.</p>;
  return (
    <>
      {item.evidence.map((e, i) => (
        <Paper key={i} where={e.where}>
          <p className="rq-line">
            <mark>{e.text}</mark>
          </p>
        </Paper>
      ))}
    </>
  );
}

/** The line diff of the panel's Compare. @param {{ original: string, suggested: string }} props */
function CompareView({ original, suggested }) {
  const rows = diffLines(original, suggested);
  return (
    <table className="rq-compare" aria-label="Line comparison">
      <thead>
        <tr>
          <th scope="col">Original</th>
          <th scope="col">Suggested</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} data-type={r.type}>
            <td>{r.left}</td>
            <td>{r.right}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * The "Proposed revision" panel: Original (N words) beside Suggested (N words), Previous / n of N / Next among the open suggestions, and Compare (a line diff).
 * @param {{ suggestion: { data: any, loading: boolean, error: string | null }, pager: { n: number, total: number, prev: string | null, next: string | null }, hrefFor: (key: string | null) => string, compare: boolean }} props
 */
function ProposalPanel({ suggestion, pager, hrefFor, compare }) {
  const sides = proposalSides(suggestion.data);
  return (
    <section className="rq-proposal" aria-label="Proposed revision">
      <h3>Proposed revision</h3>
      {suggestion.loading ? (
        <p className="muted">Loading the proposal…</p>
      ) : !suggestion.data ? (
        <p className="muted">The proposed text cannot be read right now.</p>
      ) : (
        <>
          <div className="rq-sides">
            <div className="rq-side" role="group" aria-label="Original">
              <h4>Original ({wordsLabel(sides.originalWords)})</h4>
              <p className="rq-side-text">{sides.original === '' ? '(nothing)' : sides.original}</p>
            </div>
            <div className="rq-side" role="group" aria-label="Suggested">
              <h4>Suggested ({wordsLabel(sides.suggestedWords)})</h4>
              <p className="rq-side-text">{sides.suggested === '' ? '(nothing)' : sides.suggested}</p>
            </div>
          </div>
          {compare && <CompareView original={sides.original} suggested={sides.suggested} />}
        </>
      )}
      {pager.n > 0 && (
        <nav className="rq-pager" aria-label="Suggestions">
          {pager.prev ? <Link to={hrefFor(pager.prev)}>Previous</Link> : <span className="muted rq-pager-off">Previous</span>}
          <span className="rq-pager-n">
            {pager.n} of {pager.total}
          </span>
          {pager.next ? <Link to={hrefFor(pager.next)}>Next</Link> : <span className="muted rq-pager-off">Next</span>}
        </nav>
      )}
    </section>
  );
}

/** The excerpt of a suggestion: the original text of its changes, marked, on the paper. */
function SuggestionExcerpt({ item, suggestion }) {
  if (suggestion.loading) return <p className="muted">Loading the text…</p>;
  const hunks = (suggestion.data?.hunks ?? []).filter((h) => (h.originalLines ?? []).length > 0);
  if (hunks.length === 0) return <p className="muted">{suggestion.data?.new_file ? 'This suggestion creates a new file, so there is no text to mark yet.' : 'There is no original text to show.'}</p>;
  return (
    <Paper where={item.sceneLabel}>
      {hunks.map((h) => (
        <p key={h.id} className="rq-line">
          <mark>{h.originalLines.join('\n')}</mark>
        </p>
      ))}
    </Paper>
  );
}

/**
 * The left column: the selected item, or an empty state. Reads only; the actions are injected.
 * @param {{ item: any | null, suggestion: { data: any, loading: boolean, error: string | null }, context: any, pager: { n: number, total: number, prev: string | null, next: string | null }, hrefFor: (key: string | null) => string,
 *   busy: boolean, error: string | null, actions: any, compare: boolean, onCompare: () => void, passCtx?: any, inline?: boolean }} props
 *   `inline`: docked under the manuscript (ManuscriptPane), which already shows the text, so the excerpts are left out
 */
export function ItemDetail({ item, suggestion, context, pager, hrefFor, busy, error, actions, compare, onCompare, passCtx = null, inline = false }) {
  if (!item) {
    return (
      <section className="sf-card rq-detail-card" aria-label="Selected item">
        <p className="muted rq-empty-detail">Select an item from the list to see it here.</p>
      </section>
    );
  }
  return (
    <section className={inline ? 'rq-detail-card rq-docked' : 'sf-card rq-detail-card'} aria-label="Selected item" data-key={item.key}>
      {!inline && <p className="muted rq-where">{item.sceneLabel || SOURCE_PLURAL[item.source]}</p>}
      {inline ? <h3 className="rq-detail-title">{item.title}</h3> : <h2 className="rq-detail-title">{item.title}</h2>}
      <p className="rq-meta">
        <span className="rq-id">{item.label}</span>
        <ItemChip item={item} />
        {item.resolved && <span className="sf-chip rq-outcome">{item.outcome}</span>}
        {item.deferred && <span className="sf-chip rq-outcome">Deferred</span>}
      </p>
      {item.summary && <p className="rq-summary-text">{item.summary}</p>}
      {error && (
        <p className="error rq-error" role="alert">
          {error}
        </p>
      )}
      {item.source === 'continuity' && !inline && <FindingExcerpt item={item} context={context} />}
      {item.source === 'suggestion' && (
        <>
          {!inline && <SuggestionExcerpt item={item} suggestion={suggestion} />}
          <ProposalPanel suggestion={suggestion} pager={pager} hrefFor={hrefFor} compare={compare} />
        </>
      )}
      {item.source === 'task' && (
        <>
          <p className="rq-detail">{item.detail}</p>
          {!inline && item.evidence.map((e, i) => (
            <Paper key={i} where={e.where}>
              <p className="rq-line">
                <mark>{e.text}</mark>
              </p>
            </Paper>
          ))}
        </>
      )}
      <ReviewActions item={item} busy={busy} actions={actions} compare={compare} onCompare={onCompare} passCtx={passCtx} />
    </section>
  );
}
