// V3-P5 section 1: the built-in model facts table.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MODEL_FACTS, estimateCost, modelFacts } from '../src/index.mjs';

test('the table is frozen and every row has a pattern and a window', () => {
  assert.equal(Object.isFrozen(MODEL_FACTS), true);
  for (const row of MODEL_FACTS) {
    assert.ok(row.match instanceof RegExp);
    assert.ok(row.contextWindow > 0);
    assert.equal(typeof row.imageInput, 'boolean');
  }
});

test('Claude CLI ids and gateway ids match, case-insensitively', () => {
  for (const id of ['sonnet', 'opus', 'haiku', 'SONNET', 'claude-sonnet-4-5', 'anthropic.claude-3-haiku', 'claude-opus-4']) {
    const f = modelFacts(id);
    assert.ok(f, id);
    assert.equal(f.contextWindow, 200000);
    assert.equal(f.imageInput, true);
    assert.ok(f.pricePerMTok.input > 0);
  }
  assert.equal(modelFacts('Opus').id, 'claude-opus');
  assert.equal(modelFacts('claude-3-5-haiku-latest').id, 'claude-haiku');
});

test('the first match wins: mini rows come before the base row', () => {
  assert.equal(modelFacts('gpt-4o-mini').id, 'gpt-4o-mini');
  assert.equal(modelFacts('gpt-4o-2024-08-06').id, 'gpt-4o');
  assert.equal(modelFacts('gpt-4.1-mini').id, 'gpt-4.1-mini');
  assert.equal(modelFacts('GPT-4.1').id, 'gpt-4.1');
});

test('local families have no price and no image input', () => {
  for (const id of ['llama3.1:8b', 'mistral:7b', 'qwen2.5-coder']) {
    const f = modelFacts(id);
    assert.ok(f, id);
    assert.equal('pricePerMTok' in f, false);
    assert.equal(f.imageInput, false);
    assert.equal(estimateCost(f, 1000, 1000), null);
  }
});

test('unknown models and bad input give null, and the answer has no match pattern', () => {
  assert.equal(modelFacts('some-new-model'), null);
  assert.equal(modelFacts(''), null);
  assert.equal(modelFacts(undefined), null);
  assert.equal('match' in modelFacts('sonnet'), false);
});

test('facts are copies: changing one never changes the table', () => {
  const f = modelFacts('sonnet');
  f.pricePerMTok.input = 999;
  assert.notEqual(modelFacts('sonnet').pricePerMTok.input, 999);
});

test('estimateCost is per million tokens and null without a price', () => {
  const f = { id: 'x', label: 'x', contextWindow: 1, imageInput: false, pricePerMTok: { input: 3, output: 15 } };
  assert.equal(estimateCost(f, 1_000_000, 0), 3);
  assert.equal(estimateCost(f, 0, 1_000_000), 15);
  assert.ok(Math.abs(estimateCost(f, 2000, 500) - 0.0135) < 1e-12);
  assert.equal(estimateCost(null, 10, 10), null);
});
