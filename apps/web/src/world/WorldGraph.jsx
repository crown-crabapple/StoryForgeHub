import { useId, useState } from 'react';
import { useApi } from '../api.js';
import { RelationshipGraph } from '../planner/RelationshipGraph.jsx';
import { planHref, relationshipsUrl } from '../planner/requests.js';
import { RefLink } from '../platform/RefPreview.jsx';
import { refHref } from '../platform/ref-href.js';
import { ShellExplorer } from '../platform/regions.jsx';
import { useSelection } from '../platform/selection.js';
import { Link, useNavigate } from '../router.jsx';
import { GRAPH_LEGEND, GRAPH_VIEWS, capNote, edgeText, graphHref, graphNodeName, graphUrl, groupConnections, neighbourhood, objectsUrl, parseGraphSearch, radialLayout } from './graph-model.js';

const VIEW_LABELS = { relationships: 'Relationships', connections: 'Connections' };
const KIND_WORD = { scene: 'Scene', entry: 'Entry', thread: 'Plot thread', event: 'Event' };

/** The legend: how an explicit and an inferred connection are drawn (a sample line AND words). */
export function GraphLegend() {
  return (
    <ul className="world-graph-legend" aria-label="Legend">
      {GRAPH_LEGEND.map((l) => (
        <li key={l.kind}>
          <svg width="40" height="10" aria-hidden="true" focusable="false">
            <line x1="0" y1="5" x2="40" y2="5" stroke="currentColor" strokeWidth="2" strokeDasharray={l.dash || undefined} />
          </svg>{' '}
          <strong>{l.label}</strong>: {l.note}
        </li>
      ))}
    </ul>
  );
}

/**
 * The connections of one node as a picture (radial SVG: every node a link to its page, every line labelled) and, below, the same data as a list grouped by kind. Presentational.
 * @param {{ bookId: string, graph: { nodes: any[], edges: any[] }, centreId: string, cap?: number }} props
 */
export function ConnectionsView({ bookId, graph, centreId, cap }) {
  const hood = neighbourhood(graph, centreId, cap);
  if (!hood) return <p className="muted">That entry is not in the story index.</p>;
  const centreName = graphNodeName(hood.centre);
  const note = capNote(hood);
  if (hood.neighbours.length === 0) {
    return <p>{centreName} is not connected to anything yet. Link it from a scene or another entry, or mention it in a scene.</p>;
  }
  const layout = radialLayout(hood);
  return (
    <div className="world-graph-connections">
      {note && <p role="status">{note}</p>}
      <GraphLegend />
      <svg className="world-graph-svg" viewBox={`0 0 ${layout.width} ${layout.height}`} width={layout.width} height={layout.height} role="group" aria-label={`Connections of ${centreName}. The list below has the same connections.`}>
        {layout.lines.map((l) => (
          <g key={l.to} className={`world-graph-edge world-graph-edge-${l.kind}`}>
            <line x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke="currentColor" strokeWidth="2" strokeDasharray={l.dash || undefined} opacity="0.75" />
            <text x={l.mx} y={l.my} textAnchor="middle" fontSize="12" fill="currentColor" stroke="Canvas" strokeWidth="3" paintOrder="stroke">
              {l.label}
            </text>
          </g>
        ))}
        {layout.nodes.map((n) => {
          const href = refHref({ kind: n.kind, bookId, id: n.id });
          const body = (
            <>
              <circle cx={n.x} cy={n.y} r={n.centre ? 24 : 16} fill="currentColor" fillOpacity={n.centre ? 0.25 : 0.1} stroke="currentColor" strokeWidth={n.centre ? 3 : 2} />
              <text x={n.x} y={n.y + (n.centre ? 40 : 32)} textAnchor="middle" fontSize="13" fill="currentColor" stroke="Canvas" strokeWidth="3" paintOrder="stroke">
                {n.name}
              </text>
            </>
          );
          const name = `${KIND_WORD[n.kind] ?? n.kind} ${n.name}${n.centre ? ' (centre)' : ''}`;
          return href ? (
            <Link key={n.id} className="world-graph-node" to={href} aria-label={name}>
              {body}
            </Link>
          ) : (
            <g key={n.id} role="img" aria-label={name}>
              {body}
            </g>
          );
        })}
      </svg>
      <h3>Connected to {centreName}</h3>
      {groupConnections(hood).map((g) => (
        <section key={g.kind} aria-label={g.label} className="world-graph-group">
          <h4>{g.label}</h4>
          <ul>
            {g.items.map((it) => (
              <li key={it.node.id}>
                <RefLink target={{ kind: it.node.kind, bookId, id: it.node.id }} label={graphNodeName(it.node)} />{' '}
                <span className="muted">
                  ({it.edges.map((e) => `${e.kind === 'inferred' ? 'inferred' : 'written'}: ${lineLabel(e)}`).join('; ')})
                </span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const lineLabel = (/** @type {any} */ e) => `${e.outgoing ? '' : 'from it: '}${edgeText(e)}`;

/** The view switch and the node picker (placed in the studio explorer, or in the page). */
export function GraphOptions({ view, onView, node, onNode, entries }) {
  const pickId = useId();
  return (
    <div className="world-graph-options">
      <div role="group" aria-label="Graph view" className="world-graph-views">
        {GRAPH_VIEWS.map((v) => (
          <button key={v} type="button" className="btn" aria-pressed={view === v} onClick={() => onView(v)}>
            {VIEW_LABELS[v]}
          </button>
        ))}
      </div>
      {view === 'connections' && (
        <div className="field">
          <label htmlFor={pickId}>Show connections of</label>
          <select id={pickId} value={node ?? ''} onChange={(e) => onNode(e.target.value === '' ? null : e.target.value)}>
            <option value="">Pick a character</option>
            {entries.map((e) => (
              <option key={e.id} value={e.id}>
                {e.title ?? e.slug ?? e.id}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}

/** Characters first choice: the characters when the book has any, else every entry; the chosen node is always in the list. */
function pickerEntries(objects, node) {
  const all = (objects ?? []).filter((o) => o.kind === 'entry');
  const chars = all.filter((o) => o.type === 'character');
  const list = chars.length > 0 ? chars : all;
  const picked = node && !list.some((o) => o.id === node) ? all.find((o) => o.id === node) : null;
  return (picked ? [picked, ...list] : list).slice().sort((a, b) => (a.title ?? '').localeCompare(b.title ?? ''));
}

function RelationshipsView({ bookId }) {
  const rel = useApi(relationshipsUrl(bookId));
  if (rel.error) return <p role="status">Could not load the relationships ({rel.error}).</p>;
  if (rel.loading) return <p className="muted">Loading&hellip;</p>;
  const list = rel.data?.relationships ?? [];
  if (list.length === 0) {
    return (
      <p>
        No relationships yet. Create them in <Link to={planHref(bookId, { view: 'arcs', mode: 'relationships' })}>Plan &gt; Lanes</Link>.
      </p>
    );
  }
  return <RelationshipGraph bookId={bookId} relationships={list} />;
}

function ConnectionsPage({ bookId, node }) {
  const [tries, setTries] = useState(0);
  const g = useApi(node ? graphUrl(bookId, node) : null, String(tries));
  if (!node) return <p className="muted">Pick a character to see what it is connected to.</p>;
  if (g.error) {
    const notReady = /\(503\)/.test(g.error);
    return (
      <div>
        <p role="status">{notReady ? 'The story index is still being built.' : `Could not load the connections (${g.error}).`}</p>
        <button type="button" className="btn" onClick={() => setTries((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }
  if (g.loading) return <p className="muted">Loading&hellip;</p>;
  if (g.data === null) return <p className="muted">That entry is not in the story index.</p>;
  return <ConnectionsView bookId={bookId} graph={g.data} centreId={node} />;
}

/**
 * World > Graph: the relationship graph of the book and the connections of one entry. `?view=relationships|connections`, `?node=<entry id>`.
 * @param {{ bookId: string, search?: string }} props
 */
export function WorldGraph({ bookId, search = '' }) {
  const { view, node: nodeParam } = parseGraphSearch(search);
  const selection = useSelection();
  const navigate = useNavigate();
  const node = nodeParam ?? (selection && selection.kind === 'entry' && selection.bookId === bookId ? selection.id : null);
  const objects = useApi(view === 'connections' ? objectsUrl(bookId) : null);
  const go = (/** @type {{ view?: string, node?: string | null }} */ q) => navigate(graphHref(bookId, { view, node: nodeParam, ...q }), { replace: true });
  return (
    <main id="main" tabIndex={-1} className="page world-graph" data-book={bookId}>
      <h1>Graph</h1>
      <ShellExplorer label="Graph options">
        <GraphOptions view={view} onView={(v) => go({ view: v })} node={node} onNode={(n) => go({ node: n })} entries={pickerEntries(objects.data, node)} />
      </ShellExplorer>
      {view === 'connections' ? (
        <section aria-labelledby="world-graph-conn-h">
          <h2 id="world-graph-conn-h">Connections</h2>
          <ConnectionsPage bookId={bookId} node={node} />
        </section>
      ) : (
        <section aria-labelledby="world-graph-rel-h">
          <h2 id="world-graph-rel-h">Relationships</h2>
          <RelationshipsView bookId={bookId} />
        </section>
      )}
    </main>
  );
}
