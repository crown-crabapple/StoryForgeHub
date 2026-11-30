// A suggestion as a Proposal (master spec section 8.2; V3 Phase 5 contract section 6). Pure: the Review queue uses it for the row's source badge.
import { makeRef } from '@storyforge/format/story-ref';

const text = (v) => (typeof v === 'string' ? v : '');
const KIND_BY_TARGET = { scene: 'text-edit', entry: 'metadata-edit', thread: 'metadata-edit', event: 'metadata-edit' };
const STATUS = { pending: 'pending', partial: 'pending', accepted: 'accepted', declined: 'rejected', rejected: 'rejected' };

/**
 * @param {any} s one suggestion of GET /suggestions (id, target, target_kind, base_sha256, rationale, source, plugin, ai, status, hunks)
 * @param {string} [bookId] the book the target ref points into
 * @returns {{ id: string, kind: 'text-edit' | 'metadata-edit', targetRefs: any[], baseRevision: string, rationale: string,
 *   generatedBy: { kind: 'ai' | 'plugin' | 'person', model?: string, plugin?: string, source: string } | null, status: 'pending' | 'accepted' | 'rejected' | 'stale' }}
 * `status` is 'stale' when the suggestion still waits (pending or partial) and the server marks it, or one of its hunks, stale.
 */
export function toProposal(s, bookId = '') {
  const kind = KIND_BY_TARGET[s?.target_kind] ?? 'text-edit';
  let ref = null;
  if (bookId && text(s?.target) && KIND_BY_TARGET[s?.target_kind]) {
    try {
      ref = makeRef(/** @type {any} */ (s.target_kind), bookId, s.target);
    } catch {
      ref = null;
    }
  }
  const source = text(s?.source);
  /** @type {'ai' | 'plugin' | 'person' | null} */
  const by = source === 'ai' || s?.ai ? 'ai' : s?.plugin || source === 'plugin' ? 'plugin' : source ? 'person' : null;
  const generatedBy = by === null ? null : { kind: by, ...(by === 'ai' && text(s?.ai?.model) ? { model: s.ai.model } : {}), ...(by === 'plugin' && text(s?.plugin) ? { plugin: s.plugin } : {}), source };
  const base = STATUS[text(s?.status)] ?? 'pending';
  const stale = s?.stale === true || (Array.isArray(s?.hunks) && s.hunks.some((h) => h?.stale === true && h?.status === 'pending'));
  return {
    id: text(s?.id),
    kind,
    targetRefs: ref ? [ref] : [],
    baseRevision: text(s?.base_sha256),
    rationale: text(s?.rationale),
    generatedBy,
    status: base === 'pending' && stale ? 'stale' : base,
  };
}

/** The badge words for a proposal's origin: "From AI (model)", "From AI", "From plugin", or '' for a person. @param {ReturnType<typeof toProposal>} p */
export function sourceBadge(p) {
  const g = p.generatedBy;
  if (g?.kind === 'ai') return g.model ? `From AI (${g.model})` : 'From AI';
  if (g?.kind === 'plugin') return 'From plugin';
  return '';
}
