import { useId } from 'react';
import { useApi } from '../../api.js';
import { EntryPortrait } from '../../platform/EntryPortrait.jsx';
import { Link } from '../../router.jsx';
import { codexHref } from '../../codex/model.js';
import { graphHref, graphUrl } from '../graph-model.js';
import { legendOf, relationsOfEntry, ringLayout } from './entry-model.js';

/**
 * The "Relationships" card, presentational: the entry in the centre, its direct relations around it as portraits with the relation on each line, a legend of the line kinds
 * that occur, and "Open full graph". With no relations: one line and (when `onAdd` is given) a button to add one.
 * @param {{ bookId: string, entry: any, relations: ReturnType<typeof relationsOfEntry>, onAdd?: () => void }} props
 */
export function RelationshipsCardView({ bookId, entry, relations, onAdd }) {
  const titleId = useId();
  const spots = ringLayout(relations.length);
  const legend = legendOf(relations);
  return (
    <section className="sf-card entry-relations" aria-labelledby={titleId}>
      <div className="sf-card-head">
        <h2 className="sf-card-title" id={titleId}>
          Relationships
        </h2>
        {relations.length > 0 && <span className="sf-count">{relations.length}</span>}
      </div>
      {relations.length === 0 ? (
        <p className="muted entry-relations-empty">
          {entry.name} has no relationships yet.
          {onAdd && (
            <>
              {' '}
              <button type="button" className="btn btn-small" onClick={onAdd}>
                Add one
              </button>
            </>
          )}
        </p>
      ) : (
        <>
          <div className="entry-relations-map">
            <svg className="entry-relations-lines" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              {relations.map((r, i) => (
                <line key={r.id} x1="50" y1="50" x2={spots[i].x} y2={spots[i].y} stroke="currentColor" strokeWidth="0.6" strokeDasharray={r.dash ? '2 1.5' : undefined} vectorEffect="non-scaling-stroke" />
              ))}
            </svg>
            {relations.map((r, i) => (
              <span key={`${r.id}-label`} className="entry-relations-line-label" style={{ left: `${(50 + spots[i].x) / 2}%`, top: `${(50 + spots[i].y) / 2}%` }}>
                {r.label}
              </span>
            ))}
            <span className="entry-relations-node is-centre" style={{ left: '50%', top: '50%' }}>
              <span aria-hidden="true">
                <EntryPortrait bookId={bookId} entry={entry} size={56} />
              </span>
            </span>
            {relations.map((r, i) => (
              <Link key={r.id} className="entry-relations-node" to={codexHref(bookId, { entry: r.id })} style={{ left: `${spots[i].x}%`, top: `${spots[i].y}%` }} aria-label={`${r.name}: ${r.label}`}>
                <span aria-hidden="true">
                  <EntryPortrait bookId={bookId} entry={r.entry} size={40} />
                </span>
                <span className="entry-relations-name">{r.name}</span>
              </Link>
            ))}
          </div>
          <ul className="entry-relations-legend" aria-label="Legend">
            {legend.map((l) => (
              <li key={l.kind}>
                <svg width="28" height="8" aria-hidden="true" focusable="false">
                  <line x1="0" y1="4" x2="28" y2="4" stroke="currentColor" strokeWidth="2" strokeDasharray={l.dash || undefined} />
                </svg>{' '}
                {l.label}
              </li>
            ))}
          </ul>
        </>
      )}
      <p className="entry-relations-full">
        <Link to={graphHref(bookId, { node: entry.id })}>Open full graph</Link>
      </p>
    </section>
  );
}

/** The card with its data: the entry's neighbourhood from GET /graph (its own `related` list until that has loaded). @param {{ bookId: string, entry: any, entries?: any[], version?: string, onAdd?: () => void }} props */
export function RelationshipsCard({ bookId, entry, entries = [], version = '', onAdd }) {
  const { data: graph } = useApi(graphUrl(bookId, entry.id), version);
  return <RelationshipsCardView bookId={bookId} entry={entry} relations={relationsOfEntry(entry, graph, entries)} onAdd={onAdd} />;
}
