import { useRef, useState } from 'react';
import { MarkdownView } from '../MarkdownView.jsx';
import { Link } from '../router.jsx';
import { Avatar, StatusChip } from './CodexCard.jsx';
import { LinkedText } from './LinkedText.jsx';
import { AiBadge, MarkAsMine } from '../shared/AiBadge.jsx';
import { isAiOwned } from '../shared/ai-owned.js';
import { LabelChips } from '../world/LabelChip.jsx';
import { sharedBadge, sharedNotice, sharedTitle } from '../world/model.js';
import { PresenceBars } from './PresenceBars.jsx';
import { EntryStory } from '../world/EntryStory.jsx';
import { SeriesUsage } from '../series/SeriesUsage.jsx';
import { ResearchList } from '../notes/RailResearch.jsx';
import { codexHref, factsOf, nextTabIndex, roleLabel, sceneHref, sceneRows } from './model.js';

function Section({ title, children, card = false }) {
  return (
    <section className={card ? 'codex-detail-section sf-card' : 'codex-detail-section'}>
      {card ? (
        <div className="sf-card-head">
          <h2 className="sf-card-title">{title}</h2>
        </div>
      ) : (
        <h3>{title}</h3>
      )}
      {children}
    </section>
  );
}

/** One relationship: out ("Tobin Reyes", "childhood friend") or in ("← carried by Brass Key"). Each is a button that selects that entry. */
function Relation({ bookId, rel, onSelect }) {
  const who = rel.name ?? rel.id;
  const out = rel.direction !== 'in';
  const label = out ? who : `← ${rel.as ? `${rel.as} ` : ''}${who}`;
  return (
    <li className="codex-rel">
      {onSelect ? (
        <button type="button" className="codex-rel-who" onClick={() => onSelect(rel.id)}>
          {label}
        </button>
      ) : (
        <Link className="codex-rel-who" to={codexHref(bookId, { entry: rel.id })}>
          {label}
        </Link>
      )}
      {out && <span className="codex-rel-how">{rel.as ?? 'related'}</span>}
    </li>
  );
}

const TAB_KEYS = ['ArrowRight', 'ArrowLeft', 'Home', 'End'];

/**
 * The details pane for one entry. Always on top: avatar, name, type and role, the shared notice, labels, then a bar with "Open in manuscript"
 * (the first scene that links it explicitly) and the buttons for Edit, Archive and so on (only those the page gives a handler for). Below,
 * a tablist ("Entry sections") with one tabpanel each: Details (facts, aliases, each `##` section drawn as Markdown by MarkdownView), Mentions (presence by chapter, where it
 * appears; not for archived entries), Research (when `research` is given; not for archived), Relations, and Needs review (only when there are
 * problems, with a count). All panels are rendered; inactive ones are `hidden`. The chosen tab persists across entries; a tab that the entry
 * does not have falls back to Details. Presentational: `entry` is one entry of GET /codex/entries (or GET /entries/:id).
 * @param {{ bookId: string, entry: any | null, chapters?: { chapter: number, scene_ids?: string[] }[], types?: { type: string, name: string }[],
 *   resolve?: (ref: string) => { id: string } | null, onSelect?: (entryId: string) => void, onEdit?: () => void, onEditText?: () => void,
 *   onChangeSlug?: () => void, onArchive?: () => void, onRestore?: () => void, research?: { id: string, title: string | null }[] | null,
 *   onMoveToSeries?: () => void, onCopyIntoBook?: () => void, labelDefs?: any[] | null, initialTab?: string, linkOf?: (ref: string) => { href: string, name?: string | null } | null, suggestions?: import('react').ReactNode }} props
 *   A shared entry shows its badge, the path of the series file and the notice that changes apply to every book of the series. `onMoveToSeries` is the menu entry
 *   "Move to series…" of a book's own entry, `onCopyIntoBook` "Copy into this book…" of a shared one.
 *   `initialTab`: the tab selected at first, one of 'details' (default), 'mentions', 'research', 'relations', 'needs-review'.
 *   `onMarkedMine`: when the author can change the entry and it is AI-owned (ADR 0017), the "AI" badge is followed by "Mark as mine"; this runs once it is done (the page loads again).
 *   `suggestions`: a node drawn below the tab panels (the page gives the "Suggestions" section for the entry when the suggestions module is on).
 *   `seriesUsage` (tests only): replaces the read of GET /entries/:id/series-usage behind the "Used across the series" section a shared entry shows.
 *   `variant`: 'pane' (default: the head with avatar, labels and buttons on top) or 'page' (studio: the page's EntryHeader shows those, the tabs are the page's tab row, and Details draws the body in an "Overview" card and the fields in cards).
 *   `research` (M04-J04): the research notes whose `links` name the entry; when given (even empty) the inspector shows a "Research" tab.
 */
export function EntryInspector({ bookId, entry, chapters = [], types = [], resolve, onSelect, onEdit, onEditText, onChangeSlug, onArchive, onRestore, research = null, onMoveToSeries, onCopyIntoBook, labelDefs = null, initialTab, linkOf, suggestions = null, seriesUsage = undefined, variant = 'pane', onMarkedMine }) {
  const [tab, setTab] = useState(initialTab ?? 'details');
  const tablistRef = useRef(null);
  if (!entry) return <p className="muted">Select an entry to see its details.</p>;
  const facts = factsOf(entry.fields);
  const rows = sceneRows(entry.appears_in);
  const firstExplicit = rows.find((r) => r.kind === 'explicit');
  const typeName = types.find((t) => t.type === entry.type)?.name ?? entry.type;
  const subtitle = [typeName, entry.role].filter(Boolean).join(' · ') || roleLabel(entry, types);
  const related = entry.related ?? [];
  const problems = entry.problems ?? [];
  const sections = entry.sections ?? [];
  const page = variant === 'page';
  const hasActions = onEdit || onEditText || onChangeSlug || onArchive || onRestore || onMoveToSeries || onCopyIntoBook;
  const tabs = [
    { key: 'details', label: 'Details' },
    ...(!entry.archived ? [{ key: 'mentions', label: 'Mentions' }] : []),
    ...(research !== null && !entry.archived ? [{ key: 'research', label: 'Research' }] : []),
    { key: 'relations', label: 'Relations' },
    ...(problems.length > 0 ? [{ key: 'needs-review', label: 'Needs review', count: problems.length }] : []),
  ];
  const active = tabs.some((t) => t.key === tab) ? tab : 'details';
  const onTabKeyDown = (e) => {
    if (!TAB_KEYS.includes(e.key)) return;
    const at = tabs.findIndex((t) => t.key === active);
    const to = nextTabIndex(at, e.key, tabs.length);
    e.preventDefault();
    setTab(tabs[to].key);
    tablistRef.current?.querySelectorAll('[role="tab"]')[to]?.focus();
  };
  return (
    <div className={page ? 'codex-inspector entry-page-tabs' : 'codex-inspector'}>
      {!page && (
        <div className="codex-detail-head">
          <Avatar entry={entry} size="large" />
          <div className="codex-detail-id">
            <h2>{entry.name}</h2>
            <span className="codex-detail-sub">{subtitle}</span>
            <StatusChip entry={entry} />
          </div>
        </div>
      )}

      {isAiOwned(entry) && (
        <div className="ai-owned-row">
          <AiBadge item={entry} />
          <MarkAsMine bookId={bookId} item={entry} readOnly={!onMarkedMine} onDone={() => onMarkedMine?.()} />
        </div>
      )}
      {entry.shared && (
        <div className="shared-info">
          <span className="shared-badge" title={sharedTitle(entry)}>{sharedBadge(entry)}</span>
          <p className="muted shared-path">
            {entry.scope === 'universe' ? 'Universe file' : 'Series file'}: <code>{entry.path}</code>
          </p>
          <p className="muted" role="note">
            {sharedNotice(entry)}
          </p>
        </div>
      )}
      {!page && <LabelChips labels={entry.labels} defs={labelDefs} />}

      {!page && ((firstExplicit && !entry.archived) || hasActions) && (
        <div className="codex-detail-bar">
          {firstExplicit && !entry.archived && (
            <Link className="btn codex-open" to={sceneHref(bookId, firstExplicit.scene_id)}>
              Open in manuscript
            </Link>
          )}
          {hasActions && (
            <div className="codex-actions">
              {onEdit && (
                <button type="button" className="btn" onClick={onEdit}>
                  Edit fields…
                </button>
              )}
              {onEditText && (
                <button type="button" className="btn" onClick={onEditText}>
                  Edit text…
                </button>
              )}
              {onChangeSlug && (
                <button type="button" className="btn" onClick={onChangeSlug}>
                  Change slug…
                </button>
              )}
              {onMoveToSeries && (
                <button type="button" className="btn" onClick={onMoveToSeries}>
                  Move to series…
                </button>
              )}
              {onCopyIntoBook && (
                <button type="button" className="btn" onClick={onCopyIntoBook}>
                  Copy into this book…
                </button>
              )}
              {onArchive && (
                <button type="button" className="btn" onClick={onArchive}>
                  Archive…
                </button>
              )}
              {onRestore && (
                <button type="button" className="btn" onClick={onRestore}>
                  Restore…
                </button>
              )}
            </div>
          )}
        </div>
      )}

      <div role="tablist" aria-label="Entry sections" className="entry-tabs" ref={tablistRef} onKeyDown={onTabKeyDown}>
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            id={`entry-tab-${t.key}`}
            aria-controls={`entry-panel-${t.key}`}
            aria-selected={active === t.key}
            tabIndex={active === t.key ? 0 : -1}
            className="entry-tab"
            onClick={() => setTab(t.key)}
          >
            {t.label}
            {t.count !== undefined && <span className="entry-tab-count">{t.count}</span>}
          </button>
        ))}
      </div>

      {tabs.map((t) => (
        <div key={t.key} role="tabpanel" id={`entry-panel-${t.key}`} aria-labelledby={`entry-tab-${t.key}`} className="entry-panel" hidden={active !== t.key}>
          {t.key === 'details' && page && (
            <>
              <Section title="Overview" card>
                {sections.length === 0 ? (
                  <p className="muted">Nothing written yet.</p>
                ) : (
                  sections.map((sec, i) => (
                    <div key={`${sec.heading}-${i}`} className="codex-section-text">
                      {sec.heading ? <h3 className="entry-overview-heading">{sec.heading}</h3> : null}
                      {(sec.markdown ?? sec.text ?? '') === '' ? <p className="muted">Nothing written yet.</p> : <MarkdownView source={sec.markdown ?? sec.text} resolve={resolve} linkOf={linkOf} entryHref={(id) => codexHref(bookId, { entry: id })} />}
                    </div>
                  ))
                )}
              </Section>
              {facts.length > 0 && (
                <Section title="Fields" card>
                  <dl className="codex-facts">
                    {facts.map((f) => (
                      <div key={f.label}>
                        <dt>{f.label}</dt>
                        <dd>{f.value === '' ? <span className="muted">—</span> : <LinkedText text={f.value} bookId={bookId} resolve={resolve} linkOf={linkOf} />}</dd>
                      </div>
                    ))}
                  </dl>
                </Section>
              )}
              {(entry.aliases ?? []).length > 0 && (
                <Section title="Also called" card>
                  <p className="codex-aliases">{entry.aliases.join(', ')}</p>
                </Section>
              )}
            </>
          )}
          {t.key === 'details' && !page && (
            <>
              {facts.length > 0 && (
                <dl className="codex-facts">
                  {facts.map((f) => (
                    <div key={f.label}>
                      <dt>{f.label}</dt>
                      <dd>{f.value === '' ? <span className="muted">—</span> : <LinkedText text={f.value} bookId={bookId} resolve={resolve} linkOf={linkOf} />}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {(entry.aliases ?? []).length > 0 && (
                <Section title="Also called" card={page}>
                  <p className="codex-aliases">{entry.aliases.join(', ')}</p>
                </Section>
              )}
              {sections.map((s, i) => (
                <Section key={`${s.heading}-${i}`} title={s.heading}>
                  <div className="codex-section-text">
                    {(s.markdown ?? s.text ?? '') === '' ? <p className="muted">Nothing written yet.</p> : <MarkdownView source={s.markdown ?? s.text} resolve={resolve} linkOf={linkOf} entryHref={(id) => codexHref(bookId, { entry: id })} />}
                  </div>
                </Section>
              ))}
            </>
          )}
          {t.key === 'mentions' && (
            <>
              {chapters.length > 0 && (
                <Section title="Presence by chapter" card={page}>
                  <PresenceBars name={entry.name} appearsIn={entry.appears_in ?? []} chapters={chapters} />
                </Section>
              )}
              <Section title="Appears in" card={page}>
                {rows.length === 0 ? (
                  <p className="muted">Not linked from any scene yet.</p>
                ) : (
                  <ul className="codex-appears">
                    {rows.map((r) => (
                      <li key={r.scene_id}>
                        <Link to={sceneHref(bookId, r.scene_id)}>{r.title}</Link>
                        {r.kind === 'inferred' && <span className="tag">mentioned</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            </>
          )}
          {t.key === 'research' && (
            <Section title="Research" card={page}>
              <ResearchList bookId={bookId} notes={research} empty="No research notes link to this entry." />
            </Section>
          )}
          {t.key === 'relations' &&
            (related.length > 0 ? (
              <Section title="Relationships" card={page}>
                <ul className="codex-rels">
                  {related.map((r) => (
                    <Relation key={`${r.direction}-${r.id}-${r.as}`} bookId={bookId} rel={r} onSelect={onSelect} />
                  ))}
                </ul>
              </Section>
            ) : (
              <p className="muted">No relationships yet.</p>
            ))}
          {t.key === 'needs-review' && (
            <Section title="Needs review" card={page}>
              <ul className="codex-problems">
                {problems.map((p, i) => (
                  <li key={`${p.code}-${p.location}-${i}`} className={`diag-${p.severity}`}>
                    <strong>{p.code}</strong> {p.message}
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>
      ))}
      <EntryStory bookId={bookId} entry={entry} chapters={chapters} />
      <SeriesUsage bookId={bookId} entry={entry} usage={seriesUsage} />
      {suggestions}
    </div>
  );
}
