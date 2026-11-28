// Story Engine pipeline state (Workspace doc `workspace/pipeline-state`) and report headers (development/** docs). Pure: strings in, strings and plain objects out.
import { isMap, parseDocument } from 'yaml';

/** Stage ids in pipeline order. */
export const ENGINE_STAGES = ['S0', 'S1', 'S2', 'S3', 'S4', 'S5a', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12'];
/** The stages the author confirms (the diamond stages); S4, S5 and S6 are not gates. */
export const ENGINE_GATES = new Set(['S0', 'S1', 'S2', 'S3', 'S5a', 'S7', 'S8', 'S9', 'S10', 'S11', 'S12']);
export const ENGINE_STAGE_LABELS = {
  S0: 'Author & voice',
  S1: 'Pitch',
  S2: 'World build',
  S3: 'Scaffold',
  S4: 'Chapter loop',
  S5a: 'Act checkpoint',
  S5: 'Alpha read',
  S6: 'Structural assessment',
  S7: 'Revision plan',
  S8: 'Revise',
  S9: 'Verify + second read',
  S10: 'Copy edit',
  S11: 'Build',
  S12: 'Publish package',
};

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/**
 * The first ```yaml (or ```yml) fence of a body: `start`/`end` bound the text between the fence lines (without the newline before the closing fence).
 * @param {string} body @returns {{ start: number, end: number, text: string } | null}
 */
function findFence(body) {
  const lines = body.split('\n');
  let offset = 0;
  let open = null;
  for (const line of lines) {
    const bare = line.replace(/\r$/, '');
    if (open === null) {
      if (/^```(yaml|yml)[ \t]*$/.test(bare)) open = offset + line.length + 1;
    } else if (/^```[ \t]*$/.test(bare)) {
      const end = Math.max(open, offset - 1);
      const raw = body.slice(open, end);
      return { start: open, end: raw.endsWith('\r') ? end - 1 : end, text: raw.replace(/\r$/, '') };
    }
    offset += line.length + 1;
  }
  return null;
}

/** @param {unknown} v @returns {string[]} */
const strings = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);

/**
 * Read the state block of a pipeline-state body.
 * @param {string} body
 * @returns {{ state: null | { book: string | null, stage: string, confirmed: string[], cycle: number, draft: { last_chapter: number, acts_read: any[] } & Record<string, any>, world: Record<string, any>, history: any[] }, problem: string | null }}
 */
export function parseEngineState(body) {
  const fence = typeof body === 'string' ? findFence(body) : null;
  if (!fence) return { state: null, problem: 'no yaml block' };
  const doc = parseDocument(fence.text);
  if (doc.errors.length) return { state: null, problem: 'the yaml block is not valid YAML' };
  const raw = doc.toJS();
  if (!isObj(raw)) return { state: null, problem: 'the yaml block is not a mapping' };
  const notes = [];
  const known = strings(raw.confirmed).filter((s) => ENGINE_STAGES.includes(s));
  const dropped = strings(raw.confirmed).filter((s) => !ENGINE_STAGES.includes(s));
  if (dropped.length) notes.push(`unknown stage ids in confirmed: ${dropped.join(', ')}`);
  if (raw.confirmed !== undefined && !Array.isArray(raw.confirmed)) notes.push('confirmed is not a list');
  const draft = isObj(raw.draft) ? raw.draft : {};
  const world = isObj(raw.world) ? raw.world : {};
  const state = {
    book: raw.book === undefined || raw.book === null ? null : String(raw.book),
    stage: typeof raw.stage === 'string' ? raw.stage : 'S0',
    confirmed: known,
    cycle: num(raw.cycle, 1),
    draft: { ...draft, last_chapter: num(draft.last_chapter, 0), acts_read: Array.isArray(draft.acts_read) ? draft.acts_read : [] },
    world: { mode: null, gap_item: null, blocked_chapter: null, ...world },
    history: Array.isArray(raw.history) ? raw.history.filter(isObj) : [],
  };
  return { state, problem: notes.length ? notes.join('; ') : null };
}

/**
 * Confirm or revert one gate in a pipeline-state body. Only the yaml fence contents change.
 * @param {string} body
 * @param {{ stage: string, action: 'confirm' | 'revert', date: string, by: string, note?: string }} args
 * @returns {{ body: string } | { error: { code: string, message: string } }}
 */
export function applyGate(body, { stage, action, date, by, note }) {
  const err = (code, message) => ({ error: { code, message } });
  if (action !== 'confirm' && action !== 'revert') return err('BAD_ACTION', "action must be 'confirm' or 'revert'");
  if (!ENGINE_STAGES.includes(stage)) return err('BAD_STAGE', `unknown stage ${stage}`);
  const fence = typeof body === 'string' ? findFence(body) : null;
  if (!fence) return err('BAD_STATE', 'the pipeline state has no yaml block');
  const doc = parseDocument(fence.text);
  if (doc.errors.length || !isMap(doc.contents)) return err('BAD_STATE', 'the pipeline state yaml block is not a valid mapping');
  const raw = doc.toJS();
  const confirmed = strings(raw.confirmed);
  let next;
  if (action === 'confirm') {
    if (!ENGINE_GATES.has(stage)) return err('NOT_GATE', `${stage} is not a gate`);
    if (confirmed.includes(stage)) return err('ALREADY', `${stage} is already confirmed`);
    next = [...confirmed, stage];
  } else {
    if (!confirmed.includes(stage)) return err('NOT_CONFIRMED', `${stage} is not confirmed`);
    const from = ENGINE_STAGES.indexOf(stage);
    next = confirmed.filter((s) => {
      const i = ENGINE_STAGES.indexOf(s);
      return i === -1 || i < from; // an id this module does not know is left alone
    });
  }
  const row = { stage, action: action === 'confirm' ? 'confirmed' : 'reverted', date, by, ...(typeof note === 'string' && note.trim() ? { note: note.trim() } : {}) };
  const history = [...(Array.isArray(raw.history) ? raw.history : []), row];
  const confirmedNode = doc.createNode(next);
  confirmedNode.flow = true;
  const historyNode = doc.createNode(history);
  for (const item of historyNode.items) item.flow = true;
  doc.set('confirmed', confirmedNode);
  doc.set('history', historyNode);
  const text = doc.toString({ lineWidth: 0 }).replace(/\n+$/, '');
  return { body: body.slice(0, fence.start) + text + body.slice(fence.end) };
}

const REPORT_KEYS = ['report', 'book', 'chapter', 'verdict', 'blocking', 'warnings', 'questions', 'iteration'];
const COUNT_KEYS = ['blocking', 'warnings', 'questions', 'iteration'];
const VERDICTS = ['PASS', 'FAIL', 'N/A'];

/**
 * Read the leading `---` header block of a report doc. `header` is null when there is no block or it has no `report:` key (not a report);
 * a block with a `report:` key always gives a header (all eight keys, missing ones null), with `problem` set when it is malformed.
 * @param {string} body
 * @returns {{ header: null | { report: string | null, book: string | null, chapter: string | null, verdict: string | null, blocking: number | null, warnings: number | null, questions: number | null, iteration: number | null }, problem: string | null }}
 */
export function parseReportHeader(body) {
  const m = typeof body === 'string' ? /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(body) : null;
  if (!m) return { header: null, problem: null };
  const doc = parseDocument(m[1], { schema: 'failsafe' }); // every value stays a string, so chapter 03 stays "03"
  if (doc.errors.length) return { header: null, problem: 'the header is not valid YAML' };
  const raw = doc.toJS();
  if (!isObj(raw) || raw.report === undefined) return { header: null, problem: null };
  const text = (k) => (raw[k] === undefined || raw[k] === null || raw[k] === '' ? null : String(raw[k]).trim());
  const header = {};
  const problems = [];
  const missing = [];
  for (const k of REPORT_KEYS) {
    if (COUNT_KEYS.includes(k)) {
      const t = text(k);
      if (t === null) {
        header[k] = null;
        missing.push(k);
      } else if (/^\d+$/.test(t)) header[k] = Number(t);
      else {
        header[k] = null;
        problems.push(`${k} is not a number`);
      }
    } else {
      header[k] = text(k);
      if (header[k] === null) missing.push(k);
    }
  }
  if (missing.length) problems.unshift(`missing ${missing.join(', ')}`);
  if (header.verdict !== null && !VERDICTS.includes(header.verdict)) problems.push('verdict must be PASS, FAIL or N/A');
  if (typeof header.blocking === 'number') {
    if (header.verdict === 'FAIL' && header.blocking === 0) problems.push('verdict FAIL with no blocking findings');
    if (header.verdict === 'PASS' && header.blocking > 0) problems.push('verdict PASS with blocking findings');
  }
  return { header, problem: problems.length ? problems.join('; ') : null };
}
