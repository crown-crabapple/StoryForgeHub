// ADR 0017: what the read paths say about the Story Engine's mark on an item file. Additive fields only: `ai_owned` is true while the file still matches its mark.
import { isAiOwned, readAiMade } from '@storyforge/format';

/**
 * @param {string | null | undefined} text the whole file text
 * @param {'markdown'|'canvas'} [kind]
 * @returns {{ ai_owned: boolean, ai_made: { run: string, at: string, sha256: string } | null }} `ai_made` is the mark while the item is still AI-owned, else null
 */
export function aiOwnership(text, kind) {
  if (typeof text !== 'string' || !text.includes('ai_made')) return { ai_owned: false, ai_made: null };
  const owned = isAiOwned(text, kind);
  return { ai_owned: owned, ai_made: owned ? readAiMade(text, kind) : null };
}
