import { useState } from 'react';
import { readOpen, writeOpen } from '../shell/disclosure.js';
import { useApi } from '../api.js';
import { Link } from '../router.jsx';
import { useWrites } from '../shell/writes.jsx';
import { explainFailure, send } from '../structure/helpers.js';
import { useStructure } from '../structure/useStructure.jsx';
import { arcName, milestoneSummary, relationshipName } from './model.js';
import {
  arcMilestonesForScene,
  arcsUrl,
  beatsForScene,
  structuresUrl,
  PLAN_FIELDS,
  fieldValue,
  linksForScene,
  linksUrl,
  planHref,
  relationLabel,
  relationshipChangesForScene,
  relationshipsUrl,
  scenePlanBody,
  scenePlanUrl,
} from './requests.js';

/** One plan field: a labelled single-line input. Enter or leaving it saves a change; Escape puts the saved text back. */
function PlanField({ id, label, hint, saved, onSave }) {
  const [text, setText] = useState(saved);
  const [skip, setSkip] = useState(false);
  const commit = () => {
    if (skip) {
      setSkip(false);
      return;
    }
    if (fieldValue(text) !== fieldValue(saved)) onSave(fieldValue(text));
  };
  return (
    <div>
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        value={text}
        placeholder={hint ?? 'Not set'}
        autoComplete="off"
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setSkip(true);
            setText(saved);
            e.currentTarget.blur();
          }
        }}
      />
    </div>
  );
}

const sceneTitle = (t) => t || 'Untitled scene';

/** What each empty plan field asks, so a blank reads as a prompt rather than an unfinished form. */
const FIELD_HINTS = {
  goal: 'What does the POV character want here?',
  opposition: 'Who or what stands in the way?',
  conflict: 'How do they clash?',
  turn: 'What changes the direction?',
  outcome: 'How does it end for them?',
  consequence: 'What does that lead to?',
  stakes: 'What could be lost?',
  emotional_start: 'How do they feel going in?',
  emotional_end: 'How do they feel coming out?',
  purpose: 'Why does the story need this scene?',
};

/**
 * The presentational part of the "Plan" section.
 * @param {{ bookId: string, sceneId: string, plan: any | null, links: { links?: any[] } | null, arcs?: { arcs?: any[] } | null, relationships?: { relationships?: any[] } | null, structures?: { structures?: any[] } | null, message?: string | null, error?: string | null,
 *   onSave?: (key: string, value: string | null) => void }} props
 *   `plan` is GET /scene-plans/:sceneId (null while it loads), `links` is GET /links (null while it loads), `arcs` is GET /arcs (null while it loads or not given), `relationships` is GET /relationships (likewise), `structures` is GET /structures (likewise), `message` a short notice, `error` a refusal shown inline,
 *   `onSave(key, value)` is called for one changed field (value null when emptied).
 */
export function ScenePlanView({ bookId, sceneId, plan, links, arcs = null, relationships = null, structures = null, message = null, error = null, onSave, initialOpen = null }) {
  const { outgoing, incoming } = linksForScene(links, sceneId);
  const none = outgoing.length === 0 && incoming.length === 0;
  const milestones = arcMilestonesForScene(arcs, sceneId);
  const changes = relationshipChangesForScene(relationships, sceneId);
  const beats = beatsForScene(structures, sceneId);
  const [open, setOpen] = useState(() => initialOpen ?? readOpen('scene-plan'));
  const filled = plan ? PLAN_FIELDS.filter((f) => fieldValue(plan.fields?.[f.key] ?? '') !== null).length : null;
  // arcs, relationships and beats with nothing here are one quiet line, not three
  const planTouches = [arcs !== null && milestones.length > 0, relationships !== null && changes.length > 0, structures !== null && beats.length > 0];
  const allLoaded = arcs !== null && relationships !== null && structures !== null;
  const nothingPlanned = allLoaded && !planTouches.some(Boolean);
  return (
    <section className="inspector-section">
      <details
        className="inspector-disclosure"
        open={open}
        onToggle={(e) => {
          const next = e.currentTarget.open;
          setOpen(next);
          writeOpen('scene-plan', next);
        }}
      >
        <summary>
          <h2>Scene plan</h2>
          {filled !== null && (
            <span className="disclosure-count">
              {filled === 0 ? 'not started' : `${filled} of ${PLAN_FIELDS.length} set`}
            </span>
          )}
        </summary>
      {plan === null ? (
        <p className="muted">Loading…</p>
      ) : (
        <div className="plan-fields">
          {PLAN_FIELDS.map((f) => {
            const saved = plan.fields?.[f.key] ?? '';
            return <PlanField key={`${f.key}:${plan.sha256 ?? ''}:${saved}`} id={`plan-${f.key}`} label={f.label} hint={FIELD_HINTS[f.key]} saved={saved} onSave={(value) => onSave?.(f.key, value)} />;
          })}
        </div>
      )}
      {message && (
        <p className="muted" role="status">
          {message}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <h3 className="plan-links-heading">Links</h3>
      {links === null ? (
        <p className="muted">Loading…</p>
      ) : none ? (
        <div className="empty-prompt">
          <p>Not linked to other scenes yet. Links show what this scene causes, and what causes it.</p>
          <Link to={planHref(bookId, { select: sceneId })} className="empty-prompt-action">
            Connect this scene in Flow
          </Link>
        </div>
      ) : (
        <ul className="rail-links plan-links" aria-label="Links of this scene">
          {outgoing.map((l) => (
            <li key={l.id}>
              <Link to={planHref(bookId, { view: 'flow', link: l.slug })}>
                → {relationLabel(l.relation)} {sceneTitle(l.to_title)}
              </Link>
            </li>
          ))}
          {incoming.map((l) => (
            <li key={l.id}>
              <Link to={planHref(bookId, { view: 'flow', link: l.slug })}>
                {sceneTitle(l.from_title)} {relationLabel(l.relation)} →
              </Link>
            </li>
          ))}
        </ul>
      )}
      {nothingPlanned && (
        <>
          <h3 className="plan-links-heading">Arcs, relationships and beats</h3>
          <p className="empty-prompt-hint">
            No arc milestone, relationship change or beat uses this scene yet. <Link to={planHref(bookId, { view: 'arcs' })}>Open the Plan</Link>
          </p>
        </>
      )}
      {arcs !== null && !nothingPlanned && (
        <>
          <h3 className="plan-links-heading">Arc milestones in this scene</h3>
          {milestones.length === 0 ? (
            <p className="muted">No character arc has a milestone here.</p>
          ) : (
            <ul className="rail-links plan-links" aria-label="Arc milestones in this scene">
              {milestones.map(({ arc, milestone }) => (
                <li key={`${arc.slug}:${milestone.index}`}>
                  <Link to={planHref(bookId, { view: 'arcs', arc: arc.slug })}>
                    {arcName(arc)}: {milestoneSummary(milestone) || `milestone ${milestone.index + 1}`}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {relationships !== null && !nothingPlanned && (
        <>
          <h3 className="plan-links-heading">Relationship changes in this scene</h3>
          {changes.length === 0 ? (
            <p className="muted">No relationship changes here.</p>
          ) : (
            <ul className="rail-links plan-links" aria-label="Relationship changes in this scene">
              {changes.map(({ relationship, development }, i) => (
                <li key={`${relationship.slug}:${i}`}>
                  <Link to={planHref(bookId, { view: 'arcs', relationship: relationship.slug })}>
                    {relationshipName(relationship)}: {development.change}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {structures !== null && !nothingPlanned && (
        <>
          <h3 className="plan-links-heading">Beats in this scene</h3>
          {beats.length === 0 ? (
            <p className="muted">No beat uses this scene.</p>
          ) : (
            <ul className="rail-links plan-links" aria-label="Beats in this scene">
              {beats.map(({ structure, beat }) => (
                <li key={`${structure.slug}:${beat.id}`}>
                  <Link to={planHref(bookId, { view: 'structure', structure: structure.slug })}>{`${structure.name}: ${beat.name}`}</Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      </details>
    </section>
  );
}

/**
 * The "Plan" section of the scene rail: the scene's planning fields (each saved on its own, with Undo) and its causal links.
 * @param {{ book: any, sceneId: string, onChanged?: () => void }} props
 */
export function ScenePlanSection({ book, sceneId, onChanged }) {
  const { track } = useWrites();
  const [version, setVersion] = useState(0);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);
  const refresh = () => setVersion((v) => v + 1);
  const changed = (info) => {
    refresh();
    onChanged?.(info);
  };
  const structure = useStructure({ book, activeId: sceneId, onChanged: changed });
  const plan = useApi(scenePlanUrl(book.id, sceneId), version);
  const links = useApi(linksUrl(book.id), version);
  const arcs = useApi(arcsUrl(book.id), version);
  const relationships = useApi(relationshipsUrl(book.id), version);
  const structures = useApi(structuresUrl(book.id), version);

  async function save(key, value) {
    setMessage(null);
    setError(null);
    const body = scenePlanBody({ fields: { [key]: value }, sha: plan.data?.sha256 ?? null });
    const { status, json } = await track(book.id, () => send(scenePlanUrl(book.id, sceneId), body));
    if (status === 200 || status === 201) {
      structure.showToast({ message: 'Plan saved.', opId: json?.opId ?? null });
      changed(json);
    } else if (status === 409) {
      setMessage('This plan changed elsewhere; reloaded.');
      refresh();
    } else {
      setError(explainFailure(status, json));
      refresh();
    }
  }

  return (
    <>
      <ScenePlanView
        bookId={book.id}
        sceneId={sceneId}
        plan={plan.data}
        links={links.error ? { links: [] } : links.data}
        arcs={arcs.error ? { arcs: [] } : arcs.data}
        relationships={relationships.error ? { relationships: [] } : relationships.data}
        structures={structures.error ? { structures: [] } : structures.data}
        message={message}
        error={error ?? (plan.error ? 'The plan could not be loaded.' : null)}
        onSave={save}
      />
      {structure.ui}
    </>
  );
}
