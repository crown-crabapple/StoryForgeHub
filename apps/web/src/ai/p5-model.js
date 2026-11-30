// Pure helpers for the Phase 5 AI features (contract V3-P5): model facts and cost text, the context chip list, the findings view, run rows. No DOM, no fetch.
import { formatRef, parseRef } from '@storyforge/format/story-ref';
import { refHref } from '../platform/ref-href.js';
import { tokensText } from './model.js';

/** At most this many refs go in one request (the server's limit). */
export const MAX_REFS = 50;

const usd = (n) => `US$${n.toFixed(4)}`;

/** The model's facts as one line for Settings, or '' when none are known. @param {{ label?: string, contextWindow: number, imageInput: boolean, pricePerMTok?: { input: number, output: number } } | null | undefined} facts */
export function factsLine(facts) {
  if (!facts || typeof facts !== 'object') return '';
  const parts = [`${facts.label ?? 'Model'}`, `context window ${tokensText(facts.contextWindow)}`, facts.imageInput ? 'accepts images' : 'text only'];
  parts.push(facts.pricePerMTok ? `estimated price US$${facts.pricePerMTok.input} in / US$${facts.pricePerMTok.output} out per million tokens` : 'no price');
  return parts.join(' · ');
}

/** The cost sentence of a preview. @param {{ facts?: any, estimate?: { costUsd: number | null } | null }} pkg */
export function costText(pkg) {
  if (!pkg?.facts) return 'No details for this model';
  const cost = pkg.estimate?.costUsd;
  if (typeof cost !== 'number') return 'No price for this model';
  return `estimated, ${usd(cost)}`;
}

/** The model details of a preview as lines of text: label, window, size, cost, warning. @param {any} pkg */
export function previewFacts(pkg) {
  const facts = pkg?.facts ?? null;
  const est = pkg?.estimate ?? null;
  const lines = [];
  lines.push({ key: 'model', text: `Model: ${facts?.label ?? pkg?.provider?.model ?? ''}` });
  if (facts) lines.push({ key: 'window', text: `Context window: ${tokensText(facts.contextWindow)}` });
  if (est) lines.push({ key: 'size', text: `About ${tokensText(est.promptTokens)} to send, up to ${tokensText(est.maxCompletionTokens)} in the reply` });
  lines.push({ key: 'cost', text: `Cost: ${costText(pkg)}` });
  return { lines, warning: pkg?.overWindow === true ? 'This request may not fit in the model’s context window. The reply could be cut short or refused.' : '' };
}

/** @typedef {{ ref: string, title: string }} Chip */

/** Chips for the objects of a list, skipping any that is not a valid ref. @param {{ kind: string, id: string, bookId?: string }} ref @param {string} title @returns {Chip | null} */
export function chipOf(ref, title) {
  try {
    const text = formatRef(ref);
    return { ref: text, title: title && title.trim() !== '' ? title.trim() : text };
  } catch {
    return null;
  }
}

/** Add items to the chip list: duplicates and invalid refs are dropped, and the list never grows past `max`. @param {Chip[]} list @param {Chip[]} items @param {number} [max] @returns {Chip[]} */
export function addChips(list, items, max = MAX_REFS) {
  const out = [...list];
  for (const it of items) {
    if (!it || typeof it.ref !== 'string' || out.length >= max) continue;
    if (out.some((c) => c.ref === it.ref)) continue;
    out.push({ ref: it.ref, title: it.title || it.ref });
  }
  return out;
}

/** @param {Chip[]} list @param {string} ref */
export const removeChip = (list, ref) => list.filter((c) => c.ref !== ref);

/** The `refs` of a request: strings, deduped, at most `max`. @param {Chip[]} list */
export function refStrings(list, max = MAX_REFS) {
  return [...new Set(list.map((c) => c.ref))].slice(0, max);
}

/** Stored pins or basket items ({ ref, label }) as chips. @param {{ ref: string, label: string }[]} items @param {string} bookId @returns {Chip[]} */
export function chipsFromItems(items, bookId) {
  return items.flatMap((i) => {
    const r = parseRef(i.ref, bookId);
    const c = r ? chipOf(r, i.label) : null;
    return c ? [c] : [];
  });
}

/** The role picker's options: roles without problems. @param {any} library the GET /api/prompts answer @returns {{ slug: string, name: string }[]} */
export function roleOptions(library) {
  return (library?.roles ?? []).filter((r) => r && typeof r.slug === 'string' && (r.problems ?? []).length === 0).map((r) => ({ slug: r.slug, name: r.name ?? r.slug }));
}

/** The "Add from" counts and labels do not need logic; this names the task choices. */
export const TASKS = [
  { value: 'chat', label: 'Chat' },
  { value: 'review', label: 'Review' },
];

/**
 * The review result as a list the UI can draw. Evidence names come from the preview's `refs` (ref -> title).
 * @param {{ findings?: { text: string, evidence?: { ref: string, cited: boolean }[], confidence?: string }[], unparsed?: string[] } | null | undefined} result
 * @param {string} bookId @param {{ ref: string, title: string | null }[]} [refs]
 */
export function findingsView(result, bookId, refs = []) {
  const titles = new Map(refs.map((r) => [r.ref, r.title]));
  const findings = (result?.findings ?? []).map((f, i) => {
    const evidence = (f.evidence ?? []).map((e) => {
      const parsed = parseRef(e.ref, bookId);
      const title = titles.get(e.ref) || e.ref;
      return { ref: e.ref, title, cited: e.cited === true, href: e.cited === true && parsed ? refHref(parsed) : null };
    });
    return { key: `f${i}`, text: f.text, confidence: f.confidence ?? 'low', evidence, noSource: !evidence.some((e) => e.cited) };
  });
  return { findings, unparsed: (result?.unparsed ?? []).filter((l) => typeof l === 'string' && l.trim() !== '') };
}

/** A task title from a finding: one line, at most 120 characters. @param {string} text */
export function taskTitleFrom(text) {
  const one = String(text).replace(/\s+/g, ' ').trim();
  return one.length <= 120 ? one : `${one.slice(0, 119).trimEnd()}…`;
}

const TASK_NAMES = { chat: 'Chat', rewrite: 'Rewrite', review: 'Review' };
const OUTCOMES = { completed: 'Completed', cancelled: 'Cancelled', failed: 'Failed' };

/** One run of GET ai/runs as texts for a table row. @param {any} run */
export function runRow(run) {
  const at = typeof run.at === 'string' ? `${run.at.slice(0, 10)} ${run.at.slice(11, 16)} UTC` : '';
  const what = run.prompt?.slug ? `Prompt ${run.prompt.slug}` : run.prompt?.workflow ? `Workflow ${run.prompt.workflow}, step ${(run.prompt.step ?? 0) + 1}` : '';
  const withRole = run.role ? `${what ? `${what}, ` : ''}role ${run.role}` : what;
  const total = (run.tokens?.prompt ?? 0) + (run.tokens?.completion ?? 0);
  return {
    id: run.id,
    time: at,
    task: TASK_NAMES[run.task] ?? String(run.task ?? ''),
    what: withRole || 'No prompt or role',
    model: run.model ?? '',
    tokens: `${tokensText(total)}${run.tokens?.estimated ? ' (estimated)' : ''}`,
    estimated: run.tokens?.estimated === true,
    outcome: (OUTCOMES[run.outcome] ?? String(run.outcome ?? '')) + (run.outcome === 'failed' && run.code ? ` (${run.code})` : ''),
    findings: typeof run.findings === 'number' ? `${run.findings} finding${run.findings === 1 ? '' : 's'}` : '',
  };
}
