// The cards of the Structure view. Presentational: each takes what planning/structure/model.js worked out and draws a section only when it has data.
import { useState } from 'react';
import { Link } from '../../router.jsx';
import { EntryPortrait } from '../../platform/EntryPortrait.jsx';
import { viewHref } from '../../platform/mode-registry.js';
import { timelineHref } from '../../timeline/model.js';
import { chapterShort, sceneHref } from '../model.js';
import { IMAGE_ACCEPT } from '../../notes/upload.js';
import { statsText, structureHref } from './model.js';
import '../../theme/cards.css';
import './structure.css';

const COL_W = 24;
const ROW_H = 28;

/** The links to the other Plan views, as tabs; Structure is the current one. @param {{ bookId: string, links: { key: string, label: string }[] }} props */
export function StructureHeader({ bookId, title, links }) {
  return (
    <header className="sf-card st-header">
      <h1 className="st-title">{title ? `Narrative Planning Studio — ${title}` : 'Narrative Planning Studio'}</h1>
      <p className="sf-card-meta">Outline · scenes · arcs · timeline · threads</p>
      <nav aria-label="Plan views" className="st-tabs">
        <ul>
          <li>
            <Link to={structureHref(bookId)} className="st-tab sf-active" aria-current="page">
              Structure
            </Link>
          </li>
          {links.map((l) => (
            <li key={l.key}>
              <Link to={viewHref(bookId, l.key)} className="st-tab">
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}

/** One chevron band per part; the part holding the selected chapter is active. Each band opens its first chapter. @param {{ bookId: string, parts: any[], activeKey: string | null }} props */
export function ActsStrip({ bookId, parts, activeKey }) {
  return (
    <nav aria-label="Acts" className="st-acts">
      <ol>
        {parts.map((p) => (
          <li key={p.key}>
            <Link to={structureHref(bookId, { ch: p.chapters[0]?.chapter ?? null })} className={`st-act${p.key === activeKey ? ' sf-active' : ''}`} aria-current={p.key === activeKey ? 'true' : undefined}>
              <span className="st-act-name">{p.whole ? `Manuscript · ${p.range}` : p.name}</span>
              {!p.whole && <span className="sf-card-meta">{p.range}</span>}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}

const cap = (list, n = 2) => (list.length > n ? [...list.slice(0, n), `+${list.length - n}`] : list);

/** The chapter cards of the selected part, scrolling sideways, with an arrow between them. @param {{ bookId: string, chapters: any[], selected: any, stats: (c: any) => any, badges: (c: any) => { beats: string[], arcs: string[], threads: string[] }, art?: (c: any) => { url: string } | null, warnings?: (c: any) => number }} props */
export function ChapterRow({ bookId, chapters, selected, stats, badges, art = () => null, warnings = () => 0 }) {
  return (
    <section aria-label="Chapters" className="st-chapters">
      <ol className="st-chapter-row">
        {chapters.map((c, i) => {
          const on = selected && c.chapter === selected.chapter && c.act === selected.act;
          const b = badges(c);
          const image = art(c);
          const warned = warnings(c);
          return (
            <li key={`${c.act}:${c.chapter}`} className="st-chapter-item">
              <Link to={structureHref(bookId, { ch: c.chapter })} className={`sf-card st-chapter${on ? ' st-chapter-on' : ''}`} aria-current={on ? 'true' : undefined}>
                {image && <img className="st-chapter-art" src={image.url} alt="" loading="lazy" />}
                <span className="st-chapter-title">
                  {chapterShort(c.chapter)}
                  {c.title ? ` ${c.title}` : ''}
                </span>
                <span className="sf-card-meta">{statsText(stats(c))}</span>
                {warned > 0 && (
                  <span className="st-warn" title={`${warned} ${warned === 1 ? 'scene' : 'scenes'} out of order`}>
                    <span aria-hidden="true">⚠ {warned}</span>
                    <span className="sr-only">{`${warned} ${warned === 1 ? 'order warning' : 'order warnings'}`}</span>
                  </span>
                )}
                {(b.beats.length > 0 || b.arcs.length > 0 || b.threads.length > 0) && (
                  <span className="st-badges">
                    {cap(b.beats).map((t) => (
                      <span key={`b${t}`} className="sf-chip">
                        {t.startsWith('+') ? t : `Beat: ${t}`}
                      </span>
                    ))}
                    {cap(b.arcs).map((t) => (
                      <span key={`a${t}`} className="sf-chip">
                        {t.startsWith('+') ? t : `Arc: ${t}`}
                      </span>
                    ))}
                    {cap(b.threads).map((t) => (
                      <span key={`t${t}`} className="sf-chip">
                        {t.startsWith('+') ? t : `Thread: ${t}`}
                      </span>
                    ))}
                  </span>
                )}
              </Link>
              {i < chapters.length - 1 && (
                <span className="st-arrow" aria-hidden="true">
                  →
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The arcs with their character and a track across the book's chapters (dots where the arc has milestones). Without any milestone in a chapter, just the list. @param {{ bookId: string, tracks: ReturnType<typeof import('./model.js').arcTracks>, selected: any, entryFor: (character: any) => any }} props */
export function ArcTracksCard({ bookId, tracks, selected, entryFor }) {
  const width = Math.max(1, tracks.columns.length) * COL_W;
  const selIndex = selected ? tracks.columns.findIndex((c) => c.chapter === selected.chapter && c.act === selected.act) : -1;
  return (
    <section className="sf-card st-card" aria-labelledby="st-arcs-h">
      <div className="sf-card-head">
        <h2 id="st-arcs-h" className="sf-card-title">
          Arc tracks
        </h2>
        <span className="sf-count">{tracks.rows.length}</span>
      </div>
      <ul className="st-arcs">
        {tracks.rows.map((r) => (
          <li key={r.slug} className="st-arc">
            <span className="st-arc-who">
              {r.character && <EntryPortrait bookId={bookId} entry={entryFor(r.character)} size={28} />}
              <span>{r.name}</span>
            </span>
            {tracks.hasChart && (
              <span className="st-track-scroll">
                <svg className="st-track" width={width} height={ROW_H} viewBox={`0 0 ${width} ${ROW_H}`} role="img" aria-label={`${r.name}: ${r.points.length === 0 ? 'no milestones in a chapter' : `milestones in ${r.points.map((p) => chapterShort(p.chapter)).join(', ')}`}`}>
                  {selIndex >= 0 && <rect className="st-track-sel" x={selIndex * COL_W} y={0} width={COL_W} height={ROW_H} />}
                  <line className="st-track-line" x1={0} x2={width} y1={ROW_H / 2} y2={ROW_H / 2} />
                  {r.points.map((p) => (
                    <circle key={p.index} className="st-track-dot" cx={p.index * COL_W + COL_W / 2} cy={ROW_H / 2} r={p.count > 1 ? 6 : 4} />
                  ))}
                </svg>
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "Manuscript order vs. story chronology": two lanes of chapter blocks, and key events as markers over the chapter they are told in. @param {{ bookId: string, lanes: ReturnType<typeof import('./model.js').timelineLanes> }} props */
export function TimelineCard({ bookId, lanes }) {
  const block = (c, lane) => (
    <li key={`${lane}:${c.act}:${c.chapter}`} className={`st-block${c.selected ? ' st-block-on' : ''}${c.inPart ? '' : ' st-block-out'}`} title={c.name}>
      <span>{c.label}</span>
      {lane === 'reading' &&
        lanes.events
          .filter((e) => e.chapter === c.chapter && e.act === c.act)
          .map((e) => (
            <span key={e.id} className="st-event" role="img" aria-label={`Event: ${e.title}`} title={e.title}>
              ◆
            </span>
          ))}
      {lane === 'story' && c.story.when && <span className="sf-card-meta">{c.story.when}</span>}
    </li>
  );
  return (
    <section className="sf-card st-card" aria-labelledby="st-timeline-h">
      <div className="sf-card-head">
        <h2 id="st-timeline-h" className="sf-card-title">
          Manuscript order vs. story chronology
        </h2>
        <Link to={timelineHref(bookId)} className="sf-card-meta">
          Open Timeline
        </Link>
      </div>
      <p className="sf-card-meta">Reading order</p>
      <ol className="st-lane" aria-label="Chapters in reading order">
        {lanes.reading.map((c) => block(c, 'reading'))}
      </ol>
      {lanes.story ? (
        <>
          <p className="sf-card-meta">Story time{lanes.untimed > 0 ? ` (${lanes.untimed} without a story time left out)` : ''}</p>
          <ol className="st-lane" aria-label="Chapters in story time order">
            {lanes.story.map((c) => block(c, 'story'))}
          </ol>
        </>
      ) : (
        <p className="muted">
          No story times yet. <Link to={timelineHref(bookId)}>Add them in the Timeline</Link>.
        </p>
      )}
    </section>
  );
}

/** One titled block of the inspector. */
const Section = ({ title, children }) => (
  <section className="st-insp-section">
    <h3 className="st-insp-h">{title}</h3>
    {children}
  </section>
);

/** One scene or beat of the Requires / Enables lists: a link to the scene when it is in the manuscript. */
function DepItem({ bookId, dep, children }) {
  return (
    <li>
      {children}
      {dep.inBook ? <Link to={sceneHref(bookId, dep.id)}>{dep.title}</Link> : <span>{dep.title}</span>}
      {dep.scene && <span className="sf-card-meta">{` (${dep.scene.title || dep.scene.id})`}</span>}
    </li>
  );
}

/** "+ Add dependency": pick a scene of this chapter and a scene it requires. Native controls only. @param {{ own: { id: string, label: string }[], others: { id: string, label: string }[], busy: boolean, onAdd: (v: { scene: string, requires: string }) => Promise<boolean> }} props */
function AddDependency({ own, others, busy, onAdd }) {
  const [open, setOpen] = useState(false);
  const [scene, setScene] = useState('');
  const [requires, setRequires] = useState('');
  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)} disabled={own.length === 0}>
        + Add dependency
      </button>
    );
  }
  const sceneId = own.some((o) => o.id === scene) ? scene : (own[0]?.id ?? '');
  const choices = others.filter((o) => o.id !== sceneId);
  const requiresId = choices.some((o) => o.id === requires) ? requires : (choices[0]?.id ?? '');
  return (
    <form
      className="st-dep-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onAdd({ scene: sceneId, requires: requiresId })) setOpen(false);
      }}
    >
      <label>
        <span className="sf-card-meta">Scene in this chapter</span>
        <select value={sceneId} onChange={(e) => setScene(e.target.value)}>
          {own.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="sf-card-meta">Requires scene</span>
        <select value={requiresId} onChange={(e) => setRequires(e.target.value)}>
          {choices.map((o) => (
            <option key={o.id} value={o.id}>
              {o.label}
            </option>
          ))}
        </select>
      </label>
      <span className="st-dep-actions">
        <button type="submit" className="btn btn-primary" disabled={busy || requiresId === ''}>
          Add
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </span>
    </form>
  );
}

/**
 * The Narrative inspector for the selected chapter. A section with no data is left out.
 * `art` is { url } or null; `deps` is { requires, enables, warnings, scenes (every scene as { id, label }) } or null (no planner); `edit` is { busy, error, setImage, removeImage, addDependency } or null for a role that cannot write.
 * @param {{ bookId: string, chapter: any, stats: any, purpose: any, characters: any[], clues: any[], placement: { order: number, when: string | null } | null, threads: any[], art?: { url: string } | null, deps?: any, edit?: any }} props
 */
export function NarrativeInspector({ bookId, chapter, stats, purpose, characters, clues, placement, threads, art = null, deps = null, edit = null }) {
  if (!chapter) return <p className="muted">No chapter selected.</p>;
  return (
    <div className="st-inspector">
      <h2 className="st-insp-title">
        {chapterShort(chapter.chapter)}
        {chapter.title ? `: ${chapter.title}` : ''}
      </h2>
      {stats.statuses.length > 0 && (
        <p className="sf-card-meta">
          Status: {stats.statuses.map((s) => (stats.statuses.length > 1 ? `${s.count} ${s.status}` : s.status)).join(', ')}
        </p>
      )}
      {(art || edit) && (
        <Section title="Chapter art">
          {art && <img className="st-insp-art" src={art.url} alt={`Art for ${chapterShort(chapter.chapter)}`} />}
          {edit && (
            <div className="st-art-actions">
              <label className="btn">
                Upload image…
                <input
                  type="file"
                  className="sr-only"
                  accept={IMAGE_ACCEPT}
                  disabled={edit.busy}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (file) edit.setImage(chapter.chapter, file);
                  }}
                />
              </label>
              {art && (
                <button type="button" className="btn" disabled={edit.busy} onClick={() => edit.removeImage(chapter.chapter)}>
                  Remove image
                </button>
              )}
            </div>
          )}
          {edit?.error && (
            <p role="alert" className="error">
              {edit.error}
            </p>
          )}
        </Section>
      )}
      {purpose && (
        <Section title="Narrative purpose">
          <p>{purpose.text}</p>
          <p className="sf-card-meta">{`${purpose.kind === 'summary' ? 'Summary' : purpose.kind === 'goal' ? 'Goal' : 'Purpose'} of ${purpose.scene || 'the first scene'}`}</p>
        </Section>
      )}
      {characters.length > 0 && (
        <Section title="Related characters">
          <ul className="st-people">
            {characters.map((c) => (
              <li key={c.key}>
                <EntryPortrait bookId={bookId} entry={c.entry} size={28} />
                <span>{c.name}</span>
                <span className="sf-chip">{c.roles.join(', ')}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {clues.length > 0 && (
        <Section title="Setup / payoff links">
          <ul className="st-clues">
            {clues.map((c) => (
              <li key={c.slug}>
                {c.tags.map((t) => (
                  <span key={t} className="sf-chip" title={t === 'S' ? 'Setup: planted here' : 'Payoff: revealed here'}>
                    {t}
                  </span>
                ))}
                <span>{c.fact}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {deps && (
        <Section title="Dependencies">
          {deps.warnings.length > 0 && (
            <ul className="st-dep-warnings" aria-label="Order warnings">
              {deps.warnings.map((w) => (
                <li key={w.id} className="st-warn">
                  <span aria-hidden="true">⚠ </span>
                  {w.text}
                </li>
              ))}
            </ul>
          )}
          <h4 className="st-dep-h">Requires</h4>
          {deps.requires.length > 0 ? (
            <ul className="st-deps">
              {deps.requires.map((d) => (
                <DepItem key={`${d.id}>${d.scene?.id}`} bookId={bookId} dep={d}>
                  {d.met === true && (
                    <span className="sf-chip" title="This comes earlier in the manuscript">
                      <span aria-hidden="true">✓</span>
                      <span className="sr-only">Earlier: </span>
                    </span>
                  )}
                </DepItem>
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing is required.</p>
          )}
          <h4 className="st-dep-h">Enables</h4>
          {deps.enables.length > 0 ? (
            <ul className="st-deps">
              {deps.enables.map((d) => (
                <DepItem key={`${d.scene?.id}>${d.id}`} bookId={bookId} dep={d} />
              ))}
            </ul>
          ) : (
            <p className="muted">Nothing is enabled.</p>
          )}
          {edit && <AddDependency own={chapter.scenes.map((s) => ({ id: s.id, label: s.title || s.id }))} others={deps.scenes} busy={edit.busy} onAdd={edit.addDependency} />}
        </Section>
      )}
      {placement && (
        <Section title="Timeline placement">
          <p>{placement.when ?? `Story order ${placement.order}`}</p>
        </Section>
      )}
      {threads.length > 0 && (
        <Section title="Threads">
          <ul className="st-threads">
            {threads.map((t) => (
              <li key={t.id}>
                <span>{t.title}</span>
                <span className="sf-card-meta">{`${t.scenes} of ${t.total} ${t.total === 1 ? 'scene' : 'scenes'}`}</span>
                <span className="sf-progress" role="img" aria-label={`${t.title}: ${t.percent}% of the scenes`}>
                  <span className="sf-progress-fill" style={{ display: 'block', width: `${t.percent}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}
