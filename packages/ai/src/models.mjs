// Model facts (V3-P5 contract section 1): a built-in table of well-known models, matched on the model id. Values are never invented:
// an id with no matching row has no facts (null). Prices are list prices in USD per million tokens, shown only as estimates.

/** @typedef {{ id: string, label: string, contextWindow: number, imageInput: boolean, pricePerMTok?: { input: number, output: number } }} ModelFacts */

/** @type {readonly (ModelFacts & { match: RegExp })[]} */
export const MODEL_FACTS = Object.freeze(
  [
    // Anthropic list prices, checked 2026-11, estimate (anthropic.com/pricing). The Claude CLI ids are sonnet, opus and haiku.
    { id: 'claude-sonnet', label: 'Claude Sonnet', match: /^sonnet$|claude-.*sonnet/i, contextWindow: 200000, imageInput: true, pricePerMTok: { input: 3, output: 15 } },
    { id: 'claude-opus', label: 'Claude Opus', match: /^opus$|claude-.*opus/i, contextWindow: 200000, imageInput: true, pricePerMTok: { input: 5, output: 25 } },
    { id: 'claude-haiku', label: 'Claude Haiku', match: /^haiku$|claude-.*haiku/i, contextWindow: 200000, imageInput: true, pricePerMTok: { input: 1, output: 5 } },
    // OpenAI list prices, checked 2026-11, estimate (openai.com/api/pricing).
    { id: 'gpt-4o-mini', label: 'GPT-4o mini', match: /^gpt-4o-mini/i, contextWindow: 128000, imageInput: true, pricePerMTok: { input: 0.15, output: 0.6 } },
    { id: 'gpt-4o', label: 'GPT-4o', match: /^gpt-4o/i, contextWindow: 128000, imageInput: true, pricePerMTok: { input: 2.5, output: 10 } },
    { id: 'gpt-4.1-mini', label: 'GPT-4.1 mini', match: /^gpt-4\.1-mini/i, contextWindow: 1047576, imageInput: true, pricePerMTok: { input: 0.4, output: 1.6 } },
    { id: 'gpt-4.1', label: 'GPT-4.1', match: /^gpt-4\.1/i, contextWindow: 1047576, imageInput: true, pricePerMTok: { input: 2, output: 8 } },
    // Local model families: no price (they run on the author's machine). Windows are the families' published defaults, checked 2026-11.
    { id: 'llama3', label: 'Llama 3', match: /llama-?3/i, contextWindow: 8192, imageInput: false },
    { id: 'mistral', label: 'Mistral', match: /mistral/i, contextWindow: 32768, imageInput: false },
    { id: 'qwen', label: 'Qwen', match: /qwen/i, contextWindow: 32768, imageInput: false },
  ].map((row) => Object.freeze(row)),
);

/**
 * The facts for a model id (case-insensitive, first matching row wins), or null when the model is not in the table.
 * @param {unknown} modelId @returns {ModelFacts | null}
 */
export function modelFacts(modelId) {
  if (typeof modelId !== 'string') return null;
  const row = MODEL_FACTS.find((r) => r.match.test(modelId));
  if (!row) return null;
  const { id, label, contextWindow, imageInput } = row;
  return { id, label, contextWindow, imageInput, ...(row.pricePerMTok ? { pricePerMTok: { ...row.pricePerMTok } } : {}) };
}

/**
 * Estimated cost in USD, or null when the model has no price.
 * @param {ModelFacts | null | undefined} facts @param {number} promptTokens @param {number} completionTokens @returns {number | null}
 */
export function estimateCost(facts, promptTokens, completionTokens) {
  const p = facts?.pricePerMTok;
  if (!p) return null;
  return (promptTokens * p.input + completionTokens * p.output) / 1e6;
}
