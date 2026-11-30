import { arcSteps, canonLabel } from './canon-model.js';

/** The canon level as a chip ("Canon: Primary"); nothing when the entry has none. @param {{ level?: string | null }} props */
export function CanonChip({ level }) {
  const label = canonLabel(level);
  if (!label) return null;
  return (
    <span className="sf-chip canon-chip" data-canon={level}>
      Canon: {label}
    </span>
  );
}

/**
 * The arc stepper: the entry's states in chapter order as steps; the one the current chapter falls in is marked (aria-current). Nothing when there are no states.
 * @param {{ states?: any[] | null, chapters?: { id: string, chapter: number }[], currentChapterId?: string | null }} props
 */
export function ArcStepper({ states, chapters = [], currentChapterId = null }) {
  const steps = arcSteps(states, chapters, currentChapterId);
  if (steps.length === 0) return null;
  return (
    <ol className="arc-stepper" aria-label="Arc">
      {steps.map((s, i) => (
        <li key={`${i}:${s.name}`} className={s.current ? 'arc-step sf-active' : 'arc-step'} aria-current={s.current ? 'step' : undefined}>
          <span className="arc-step-name">{s.name}</span>
          {s.range && <span className="sf-card-meta"> {s.range}</span>}
        </li>
      ))}
    </ol>
  );
}
