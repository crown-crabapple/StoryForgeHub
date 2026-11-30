// Pure helpers of the World > Graph page: addresses, the neighbourhood of one node (capped), its radial layout, the legend and the grouped list. No React, no fetch.

/** Most neighbours drawn and listed at once. */
export const GRAPH_CAP = 40;
export const GRAPH_VIEWS = ['relationships', 'connections'];

/** How the two kinds of edge are told apart without colour: the line style (SVG dash pattern) and the words. */
export const GRAPH_LEGEND = [
  { kind: 'explicit', label: 'Written link', note: 'solid line: a link written in the text or fields', dash: '' },
  { kind: 'inferred', label: 'Mentioned', note: 'dashed line: the name appears in the scene text', dash: '6 4' },
];

const KIND_LABELS = { scene: 'Scenes', entry: 'Entries', thread: 'Plot threads', event: 'Events' };
const KIND_ORDER = ['entry', 'scene', 'thread', 'event'];
const enc = encodeURIComponent;

/** @param {string} search @returns {{ view: 'relationships' | 'connections', node: string | null }} */
export function parseGraphSearch(search = '') {
  const p = new URLSearchParams(search);
  const view = p.get('view');
  const node = p.get('node');
  return { view: view === 'connections' ? 'connections' : 'relationships', node: node && node.trim() !== '' ? node : null };
}

/** @param {string} bookId @param {{ view?: string, node?: string | null }} [q] */
export function graphHref(bookId, { view = 'relationships', node = null } = {}) {
  const q = [];
  if (view !== 'relationships') q.push(`view=${enc(view)}`);
  if (node) q.push(`node=${enc(node)}`);
  return `/books/${enc(bookId)}/graph${q.length ? `?${q.join('&')}` : ''}`;
}

/** GET /api/books/:b/graph around one node, both kinds of edge. */
export const graphUrl = (/** @type {string} */ bookId, /** @type {string} */ node) => `/api/books/${enc(bookId)}/graph?node=${enc(node)}&kinds=explicit,inferred`;
export const objectsUrl = (/** @type {string} */ bookId) => `/api/books/${enc(bookId)}/objects?kinds=entry`;

/** The words for one edge: its rel, the `as` label of a related entry, or how often a name is mentioned. @param {{ rel: string, label?: string, count?: number }} e */
export function edgeText(e) {
  if (e.rel === 'mention') return e.count && e.count > 1 ? `mentioned ${e.count} times` : 'mentioned';
  if (e.rel === 'related' && e.label) return e.label;
  return e.label ? `${e.rel}: ${e.label}` : e.rel;
}

/** @param {{ name?: string | null, id: string }} n */
const nameOf = (n) => (typeof n.name === 'string' && n.name !== '' ? n.name : n.id);

/**
 * The neighbourhood of `centreId`: the centre, its neighbours (entries first, then by name then id; at most `cap`), and per neighbour the edges that join it to the centre.
 * `total` is the number of neighbours before the cap. Null when the centre is not in the graph.
 * @param {{ nodes: any[], edges: any[] } | null | undefined} graph
 * @param {string} centreId @param {number} [cap]
 */
export function neighbourhood(graph, centreId, cap = GRAPH_CAP) {
  const nodes = graph?.nodes ?? [];
  const centre = nodes.find((n) => n.id === centreId);
  if (!centre) return null;
  const byId = new Map(nodes.map((n) => [n.id, n]));
  /** @type {Map<string, any[]>} */
  const joins = new Map();
  for (const e of graph?.edges ?? []) {
    const other = e.from === centreId ? e.to : e.to === centreId ? e.from : null;
    if (other === null || other === centreId || !byId.has(other)) continue;
    if (!joins.has(other)) joins.set(other, []);
    joins.get(other).push({ kind: e.kind, rel: e.rel, ...(e.label !== undefined ? { label: e.label } : {}), ...(e.count !== undefined ? { count: e.count } : {}), outgoing: e.from === centreId });
  }
  const rank = (k) => {
    const i = KIND_ORDER.indexOf(k);
    return i === -1 ? KIND_ORDER.length : i;
  };
  const all = [...joins.keys()]
    .map((id) => ({ node: byId.get(id), edges: joins.get(id) }))
    .sort((a, b) => rank(a.node.kind) - rank(b.node.kind) || nameOf(a.node).localeCompare(nameOf(b.node)) || a.node.id.localeCompare(b.node.id));
  return { centre, neighbours: all.slice(0, cap), total: all.length, shown: Math.min(all.length, cap) };
}

/** A neighbour's edges as one line: dashed only when every edge is inferred. @param {{ edges: any[] }} nb */
export function lineOf(nb) {
  const explicit = nb.edges.some((e) => e.kind === 'explicit');
  const dash = explicit ? '' : GRAPH_LEGEND[1].dash;
  return { kind: explicit ? 'explicit' : 'inferred', dash, label: [...new Set(nb.edges.map(edgeText))].join(', ') };
}

const r2 = (/** @type {number} */ n) => Math.round(n * 100) / 100;

/**
 * Radial layout: the centre in the middle, neighbours evenly on a circle, the first at the top and the rest clockwise. Deterministic.
 * @param {NonNullable<ReturnType<typeof neighbourhood>>} hood @param {{ width?: number, height?: number }} [size]
 */
export function radialLayout(hood, { width = 720, height = 560 } = {}) {
  const cx = width / 2;
  const cy = height / 2;
  const rx = width / 2 - 110;
  const ry = height / 2 - 60;
  const n = hood.neighbours.length;
  const nodes = [{ id: hood.centre.id, kind: hood.centre.kind, name: nameOf(hood.centre), x: cx, y: cy, centre: true }];
  const lines = [];
  hood.neighbours.forEach((nb, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    const x = r2(cx + rx * Math.cos(a));
    const y = r2(cy + ry * Math.sin(a));
    nodes.push({ id: nb.node.id, kind: nb.node.kind, name: nameOf(nb.node), x, y, centre: false });
    const l = lineOf(nb);
    lines.push({ to: nb.node.id, x1: cx, y1: cy, x2: x, y2: y, mx: r2((cx + x) / 2), my: r2((cy + y) / 2), ...l });
  });
  return { width, height, nodes, lines };
}

/** The same neighbours as a list grouped by kind (entries, scenes, plot threads, events). @param {NonNullable<ReturnType<typeof neighbourhood>>} hood */
export function groupConnections(hood) {
  /** @type {Map<string, any[]>} */
  const by = new Map();
  for (const nb of hood.neighbours) {
    if (!by.has(nb.node.kind)) by.set(nb.node.kind, []);
    by.get(nb.node.kind).push(nb);
  }
  return [...by.keys()]
    .sort((a, b) => KIND_ORDER.indexOf(a) - KIND_ORDER.indexOf(b))
    .map((kind) => ({ kind, label: KIND_LABELS[kind] ?? kind, items: by.get(kind) }));
}

/** "showing 40 of 63" when capped, else null. @param {{ total: number, shown: number }} hood */
export const capNote = (hood) => (hood.total > hood.shown ? `Showing ${hood.shown} of ${hood.total} connections.` : null);

export { nameOf as graphNodeName };
