// The AI Workspace as a pipeline (2026-11 design): the page's sections in four stages, each step with a short count and a state worked out from the
// book's real data. Pure: no DOM, no fetch, so every state is testable.
//   done       the step is set up (a level is chosen, the starter docs exist, chapter state is written)
//   attention  something waits for the author (an overdue promise, open AI tasks, pending suggestions)
//   idle       nothing to do, or not known yet (its data is still loading)

/** The stages, in order, and the sections in each. */
export const STAGES = [
  { key: 'setup', label: 'Set up', steps: ['overview', 'docs'] },
  { key: 'track', label: 'Track', steps: ['state', 'ledgers'] },
  { key: 'act', label: 'Act', steps: ['tasks', 'suggestions'] },
  { key: 'review', label: 'Review', steps: ['activity'] },
  { key: 'optional', label: 'Optional', steps: ['engine'] },
];

/** The step names in the rail (the Overview section is where the AI level is shown). */
export const STEP_LABEL = { engine: 'Story Engine', overview: 'AI level', docs: 'Workspace docs', state: 'Chapter state', ledgers: 'Ledgers', tasks: 'AI tasks', suggestions: 'Suggestions', activity: 'AI activity' };

/** The lowest AI level at which the AI does the work of a step (null: every level, the step only reads). */
export const STEP_LEVEL = { engine: 'planner', overview: null, docs: 'planner', state: 'planner', ledgers: 'planner', tasks: 'advisor', suggestions: 'advisor', activity: null };
const LEVEL_ORDER = ['off', 'advisor', 'planner', 'cowriter'];

/** Does the book's level let the AI work in this step? null when the step needs no level. @param {string} step @param {string} level */
export function levelAllows(step, level) {
  const need = STEP_LEVEL[step] ?? null;
  if (need === null) return null;
  return LEVEL_ORDER.indexOf(level) >= LEVEL_ORDER.indexOf(need);
}

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/**
 * The steps of the rail, in stage order.
 * @param {{ level: string | null, levelLabel?: (id: string) => string, docs: any[] | null, missingStarters: number | null, stateChapters: number | null, overdue: number | null,
 *   tasksOpen: number | null, waiting: number | null, changes: number | null, suggestionsOn?: boolean }} facts every count null while it is not known
 * @returns {{ key: string, label: string, stage: string, chip: string, state: 'done' | 'attention' | 'idle' }[]}
 */
export function pipelineSteps(facts) {
  const { level, levelLabel = (id) => id, docs, missingStarters, stateChapters, overdue, tasksOpen, waiting, changes, suggestionsOn = true } = facts;
  /** @type {Record<string, { chip: string, state: 'done' | 'attention' | 'idle' }>} */
  const by = {
    overview: level === null ? { chip: '', state: 'idle' } : { chip: levelLabel(level), state: level === 'off' ? 'idle' : 'done' },
    docs:
      docs === null
        ? { chip: '', state: 'idle' }
        : missingStarters
          ? { chip: 'not set up', state: 'attention' }
          : { chip: plural(docs.filter((d) => !d.path.startsWith('state/')).length, 'doc'), state: 'done' },
    state: stateChapters === null ? { chip: '', state: 'idle' } : stateChapters === 0 ? { chip: 'none yet', state: 'idle' } : { chip: plural(stateChapters, 'chapter'), state: 'done' },
    ledgers: overdue === null ? { chip: '', state: 'idle' } : overdue > 0 ? { chip: `${overdue} overdue`, state: 'attention' } : { chip: 'nothing overdue', state: 'idle' },
    tasks: tasksOpen === null ? { chip: '', state: 'idle' } : { chip: `${tasksOpen} open`, state: tasksOpen > 0 ? 'attention' : 'idle' },
    suggestions: waiting === null ? { chip: '', state: 'idle' } : { chip: `${waiting} waiting`, state: waiting > 0 ? 'attention' : 'idle' },
    activity: changes === null ? { chip: '', state: 'idle' } : { chip: plural(changes, 'change'), state: 'idle' },
    // Story Engine is opt-in: never 'attention', 'done' once workspace/pipeline-state exists
    engine: docs === null ? { chip: '', state: 'idle' } : docs.some((d) => d.path === 'workspace/pipeline-state') ? { chip: 'set up', state: 'done' } : { chip: 'not used', state: 'idle' },
  };
  return STAGES.flatMap((s) => s.steps.filter((k) => suggestionsOn || k !== 'suggestions').map((k) => ({ key: k, label: STEP_LABEL[k], stage: s.label, ...by[k] })));
}

/** How far set-up is: the steps of the first two stages that are done. @param {ReturnType<typeof pipelineSteps>} steps */
export function setupProgress(steps) {
  const setup = steps.filter((s) => s.stage === 'Set up' || s.stage === 'Track');
  const done = setup.filter((s) => s.state === 'done').length;
  return { done, total: setup.length, percent: setup.length === 0 ? 0 : Math.round((done / setup.length) * 100) };
}

/** How many steps wait for the author. @param {ReturnType<typeof pipelineSteps>} steps */
export const attentionCount = (steps) => steps.filter((s) => s.state === 'attention').length;

/** The chapters that have at least one state doc. @param {{ docs?: any[] } | null | undefined} list */
export function stateChapterCount(list) {
  if (!list) return null;
  return new Set((list.docs ?? []).filter((d) => d.workspace === 'state' && Number.isInteger(d.chapter)).map((d) => d.chapter)).size;
}

/** The parts of the Ledgers step, one tab each. */
export const LEDGER_PARTS = [
  { key: 'promises', label: 'Promises' },
  { key: 'questions', label: 'Questions' },
  { key: 'clues', label: 'Clues' },
  { key: 'cast', label: 'Cast' },
  { key: 'knowledge', label: 'Knowledge' },
  { key: 'events', label: 'State events' },
];
