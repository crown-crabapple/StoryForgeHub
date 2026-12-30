import { useEffect, useRef } from 'react';
import { Link } from '../router.jsx';
import { ItemDetail } from './ItemDetail.jsx';
import { manuscriptParagraphs, manuscriptRanges } from './manuscript.js';

/** The class of a mark: the selected item, else its source and severity. @param {any} r */
const markClass = (r) => `rq-ms-mark rq-ms-${r.source}${r.severity ? ` rq-ms-sev-${r.severity}` : ''}${r.selected ? ' rq-ms-selected' : ''}`;

/**
 * The scene as manuscript text, every open item of the scene marked where it is: the mark and its margin badge link to the item (?item=), the selected one stands out.
 * Reads only. @param {{ body: string, ranges: ReturnType<typeof manuscriptRanges>, hrefFor: (key: string) => string }} props
 */
export function ManuscriptText({ body, ranges, hrefFor }) {
  const paras = manuscriptParagraphs(body, ranges);
  return (
    <div className="rq-ms-text">
      {paras.map((p) => (
        <div key={p.from} className="rq-ms-para" data-marked={p.badges.length > 0 || p.segments.some((s) => s.marks.length > 0) ? 'true' : undefined}>
          {p.badges.length > 0 && (
            <span className="rq-ms-badges" aria-hidden="true">
              {p.badges.map((b) => (
                <span key={b.key} className={`rq-ms-badge rq-ms-${b.source}${b.selected ? ' rq-ms-selected' : ''}`}>
                  {b.label}
                </span>
              ))}
            </span>
          )}
          <p>
            {p.segments.map((s, i) => {
              if (s.marks.length === 0) return <span key={i}>{s.text}</span>;
              const top = s.marks.find((r) => r.selected) ?? s.marks[0];
              return (
                <Link key={i} to={hrefFor(top.key)} className={markClass(top)} aria-current={top.selected ? 'true' : undefined} data-selected={top.selected ? 'true' : undefined} title={`${top.label}: ${top.title}`}>
                  <span className="sr-only">{`${top.label}: `}</span>
                  {s.text}
                </Link>
              );
            })}
          </p>
        </div>
      ))}
    </div>
  );
}

/**
 * The centre of the editorial studio when the selected item is about a scene: the scene's text with the items marked inline (scrolled to the selected one), and the item's
 * panel (proposed revision, Accept / Decline / Defer) docked under the text. `scene` is GET /scenes/:id; `suggestionMarks` the scene's pending hunks (useInlineSuggestions).
 * @param {{ item: any, items: any[], scene: { loading: boolean, data: any, error?: string | null }, sceneId: string, suggestionMarks?: any[], pager: { n: number, total: number, prev: string | null, next: string | null },
 *   hrefFor: (key: string | null) => string, detail: Record<string, any> }} props `detail` is passed on to ItemDetail
 */
export function ManuscriptPane({ item, items, scene, sceneId, suggestionMarks = [], pager, hrefFor, detail }) {
  const ref = useRef(/** @type {HTMLDivElement | null} */ (null));
  const body = typeof scene.data?.body === 'string' ? scene.data.body : null;
  const ranges = body === null ? [] : manuscriptRanges({ body, sceneId, items: [item, ...items], selectedKey: item.key, suggestionMarks });
  const here = ranges.filter((r) => r.label);
  const keys = [...new Set(here.map((r) => r.key))];
  const at = keys.indexOf(item.key);
  const placed = ranges.some((r) => r.selected);
  useEffect(() => {
    const el = ref.current?.querySelector('[data-selected="true"]');
    // Center only the paper's own scroll area. Opening Revise should not move the entire app.
    const paper = ref.current;
    if (el && paper) paper.scrollTop += el.getBoundingClientRect().top - paper.getBoundingClientRect().top - (paper.clientHeight - el.clientHeight) / 2;
  }, [item.key, body]);
  const title = scene.data?.title || item.sceneLabel || 'Scene';
  return (
    <section className="sf-card rq-ms-card" aria-label="Manuscript" data-scene={sceneId}>
      <header className="rq-ms-head">
        <h2 className="rq-ms-title">{title}</h2>
        {keys.length > 0 && (
          <nav className="rq-ms-nav" aria-label="Items in this scene">
            <span className="muted">{at >= 0 ? `${at + 1} of ${keys.length} in this scene` : `${keys.length} in this scene`}</span>
            {at > 0 ? <Link to={hrefFor(keys[at - 1])} className="btn btn-small" aria-label="Previous item in this scene">▲</Link> : <span className="btn btn-small rq-ms-off" aria-hidden="true">▲</span>}
            {at >= 0 && at < keys.length - 1 ? <Link to={hrefFor(keys[at + 1])} className="btn btn-small" aria-label="Next item in this scene">▼</Link> : <span className="btn btn-small rq-ms-off" aria-hidden="true">▼</span>}
          </nav>
        )}
        {item.sceneHref && (
          <Link to={item.sceneHref} className="btn btn-small">
            Edit scene
          </Link>
        )}
      </header>
      <div className="rq-ms-paper" ref={ref}>
        {scene.loading && body === null ? (
          <p className="muted">Loading the scene…</p>
        ) : body === null ? (
          <p className="muted">{scene.error ?? 'The scene cannot be read right now.'}</p>
        ) : (
          <ManuscriptText body={body} ranges={ranges} hrefFor={hrefFor} />
        )}
      </div>
      {body !== null && !placed && !item.resolved && <p className="muted rq-ms-note">This item’s text is not in the scene as it is now, so it is not marked above.</p>}
      <div className="rq-ms-dock">
        <ItemDetail {...detail} item={item} pager={pager} hrefFor={hrefFor} inline />
      </div>
    </section>
  );
}
