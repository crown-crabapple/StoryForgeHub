// v3 Phase 9 M1: the planning facts of a book on Project Home and the project card: "x of y" text against the planned totals and the six milestones as a stepper.
// Pure: no DOM, no fetch. Milestones are the `milestones` of the book summary ({ stage: { done, done_at?, target? } } or null); they are saved whole through PUT /api/books/:b/metadata.

/** The six stages, in order. */
export const STAGES = [
  { key: 'outline', label: 'Outline' },
  { key: 'first_draft', label: 'First draft' },
  { key: 'revision', label: 'Revision' },
  { key: 'beta_read', label: 'Beta read' },
  { key: 'final_edit', label: 'Final edit' },
  { key: 'publish', label: 'Publish' },
];

const nf = new Intl.NumberFormat('en-US');
const whole = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/**
 * "x of y" (or "x / y" with `sep` ' / ') when a planned total is set; just x otherwise; null when x is not known.
 * @param {number | null | undefined} actual @param {number | null | undefined} planned @param {' of ' | ' / '} [sep]
 */
export function plannedText(actual, planned, sep = ' of ') {
  if (!whole(actual)) return null;
  return whole(planned) && planned > 0 ? `${nf.format(actual)}${sep}${nf.format(planned)}` : nf.format(actual);
}

/** Is `v` a real calendar day YYYY-MM-DD? @param {unknown} v */
export function isIsoDay(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Today as YYYY-MM-DD on the author's clock. @param {Date} [now] */
export const todayIso = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

/**
 * The stepper: each stage with its state: 'done', 'current' (the first one not done) or 'todo' (the rest), and the date to show under it (the done date for a done stage, else its target; null when none).
 * @param {Record<string, { done?: boolean, done_at?: string, target?: string }> | null | undefined} milestones
 * @returns {{ key: string, label: string, state: 'done' | 'current' | 'todo', done: boolean, date: string | null, dateKind: 'done' | 'target' | null }[]}
 */
export function stepperModel(milestones) {
  const map = milestones && typeof milestones === 'object' ? milestones : {};
  let currentSeen = false;
  return STAGES.map((s) => {
    const m = Object.hasOwn(map, s.key) && map[s.key] && typeof map[s.key] === 'object' ? map[s.key] : {};
    const done = m.done === true;
    let state = /** @type {'done' | 'current' | 'todo'} */ ('todo');
    if (done) state = 'done';
    else if (!currentSeen) {
      state = 'current';
      currentSeen = true;
    }
    const date = done ? (m.done_at ?? m.target ?? null) : (m.target ?? null);
    return { key: s.key, label: s.label, state, done, date: typeof date === 'string' ? date : null, dateKind: date === null || date === undefined ? null : done && m.done_at ? 'done' : 'target' };
  });
}

/** The editor's starting values for one stage. @param {Record<string, any> | null | undefined} milestones @param {string} key @returns {{ done: boolean, done_at: string, target: string }} */
export function stageDraft(milestones, key) {
  const m = milestones && Object.hasOwn(milestones, key) && milestones[key] ? milestones[key] : {};
  return { done: m.done === true, done_at: typeof m.done_at === 'string' ? m.done_at : '', target: typeof m.target === 'string' ? m.target : '' };
}

/** Ticking Done puts today in "Done on" when it is empty; unticking clears "Done on". @param {{ done: boolean, done_at: string, target: string }} draft @param {boolean} done @param {string} today */
export const toggleDone = (draft, done, today) => ({ ...draft, done, done_at: done ? (draft.done_at || today) : '' });

/** What is wrong with the editor's values, by field: dates must be real days. @param {{ done: boolean, done_at: string, target: string }} draft @returns {Record<string, string>} */
export function draftProblems(draft) {
  /** @type {Record<string, string>} */
  const out = {};
  if (draft.done && draft.done_at !== '' && !isIsoDay(draft.done_at)) out.done_at = 'Use a date as YYYY-MM-DD.';
  if (draft.target !== '' && !isIsoDay(draft.target)) out.target = 'Use a date as YYYY-MM-DD.';
  return out;
}

/**
 * The whole milestones map with one stage replaced: every other stage is kept as it was (the server takes the whole map). A stage that is neither done nor has a target is left out.
 * @param {Record<string, any> | null | undefined} milestones @param {string} key @param {{ done: boolean, done_at: string, target: string }} draft
 */
export function withStage(milestones, key, draft) {
  /** @type {Record<string, any>} */
  const out = {};
  for (const s of STAGES) {
    if (s.key === key) {
      if (!draft.done && draft.target === '') continue;
      out[key] = { done: draft.done, ...(draft.done && draft.done_at !== '' ? { done_at: draft.done_at } : {}), ...(draft.target !== '' ? { target: draft.target } : {}) };
    } else if (milestones && Object.hasOwn(milestones, s.key) && milestones[s.key]) out[s.key] = milestones[s.key];
  }
  return out;
}
