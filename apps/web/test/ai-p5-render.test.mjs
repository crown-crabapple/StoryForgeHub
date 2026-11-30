// V3-P5 web: the AI panel's Phase 5 features, rendered without a browser (same setup as ai-render.test.mjs: ai-stubs.mjs stands in for useApi / useExchange).
//   - pure helpers: cost and facts text, chip list (add / dedupe / limit), findings view, run rows, problem texts
//   - preview with model facts / no facts / over the window, the role picker, "Add from" and chips, review findings, recent runs, the cloud dialog, the a11y auditor
//   - nothing AI is drawn without an active provider
// Contract: docs/contracts/V3-P5-ai-collaboration.md sections 1 to 5 and Accessibility.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, afterEach, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const STUBS = path.join(webDir, 'test', 'ai-stubs.mjs').replace(/\\/g, '/');

let vite;
const mod = {};
const html = (el) => renderToStaticMarkup(el);
const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();

before(async () => {
  const stubPlugin = {
    name: 'ai-p5-test-stubs',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !importer.replace(/\\/g, '/').includes('/src/ai/')) return null;
      if (source === '../api.js' || source === './useExchange.js') return STUBS;
      return null;
    },
  };
  vite = await createServer({ root: webDir, logLevel: 'silent', plugins: [stubPlugin], server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  mod.p5 = await vite.ssrLoadModule('/src/ai/p5-model.js');
  mod.parts = await vite.ssrLoadModule('/src/ai/parts.jsx');
  mod.p5parts = await vite.ssrLoadModule('/src/ai/p5-parts.jsx');
  mod.panel = await vite.ssrLoadModule('/src/ai/AiPanel.jsx');
  mod.ctx = await vite.ssrLoadModule('/src/ai/AiContext.jsx');
  mod.requests = await vite.ssrLoadModule('/src/ai/requests.js');
});
after(async () => {
  await vite?.close();
});
afterEach(() => {
  delete globalThis.__sfApi;
  delete globalThis.__sfExchange;
});

const B = 'book_01S5000000000000000000000A';
const LOCAL = { id: 'prof_local', name: 'Local Llama', kind: 'openai-compatible', baseUrl: 'http://127.0.0.1:11434/v1', model: 'llama3', contextBudget: 8000, locality: 'local', host: '127.0.0.1:11434' };
const CLOUD = { ...LOCAL, id: 'prof_cloud', name: 'Big Cloud', baseUrl: 'https://api.example.com/v1', model: 'gpt-4o', locality: 'cloud', host: 'api.example.com' };
const BOOK = { id: B, title: 'The Salt Orchard', path: 'salt-orchard', acts: [{ chapters: [{ scenes: [{ id: 'scene_1', title: 'Arrival', path: 'salt-orchard/manuscript/a/0010-arrival.md' }] }] }] };
const SCENE = { id: 'scene_1', title: 'Arrival', path: 'manuscript/a/0010-arrival.md' };
const FACTS = { id: 'gpt-4o', label: 'GPT-4o', contextWindow: 128000, imageInput: true, pricePerMTok: { input: 2.5, output: 10 } };
const SID = 'scene_01S5000000000000000000000A';
const SCENE_REF = `scene:${SID}`;
const PKG = {
  contextId: 'ctx_1',
  messages: [{ role: 'system', content: 'You are a writing assistant.' }, { role: 'user', content: 'Request:\nReview' }],
  files: [{ path: 'manuscript/a/0010-arrival.md', sha256: 'a'.repeat(64), bytes: 700, tokens: 175, included: 'full' }],
  tokens: { estimate: 412, budget: 1000 },
  provider: { name: 'Big Cloud', model: 'gpt-4o', baseUrl: 'https://api.example.com/v1', locality: 'cloud' },
  contextSha256: 'f'.repeat(64),
  facts: FACTS,
  estimate: { promptTokens: 412, maxCompletionTokens: 1024, costUsd: 0.01234 },
  overWindow: false,
  role: null,
  refs: [{ ref: SCENE_REF, title: 'Arrival', path: 'manuscript/a/0010-arrival.md' }],
};
const ENTRY_REF = 'entry:ilse-hollis';
const REVIEW = {
  reply: 'FINDING: ...',
  findings: [
    { text: 'The ferry arrives at noon here but at dusk later.', evidence: [{ ref: SCENE_REF, cited: true }, { ref: 'scene:ghost', cited: false }], confidence: 'high' },
    { text: 'Ilse is called a widow once.', evidence: [{ ref: 'scene:ghost', cited: false }], confidence: 'low' },
    { text: 'The tone drifts.', evidence: [], confidence: 'medium' },
  ],
  unparsed: ['A general remark with <b>markup</b>.'],
  tokens: { promptTokens: 400, completionTokens: 50, estimated: false },
};
const panel = (props = {}) => html(h(mod.panel.AiPanel, { book: BOOK, active: LOCAL, records: false, scene: SCENE, onClose() {}, ...props }));

describe('pure helpers', () => {
  test('costText: estimated cost, no price, no details', () => {
    const { costText } = mod.p5;
    assert.equal(costText(PKG), 'estimated, US$0.0123');
    assert.equal(costText({ facts: { ...FACTS, pricePerMTok: undefined }, estimate: { costUsd: null } }), 'No price for this model');
    assert.equal(costText({ facts: null, estimate: { costUsd: null } }), 'No details for this model');
  });
  test('factsLine: window, images and price; empty without facts', () => {
    const { factsLine } = mod.p5;
    assert.equal(factsLine(null), '');
    assert.match(factsLine(FACTS), /GPT-4o · context window 128,000 tokens · accepts images · estimated price US\$2\.5 in \/ US\$10 out/);
    assert.match(factsLine({ id: 'l', label: 'Llama 3', contextWindow: 8192, imageInput: false }), /text only · no price/);
  });
  test('chips: add, dedupe, limit, remove, refs strings', () => {
    const { addChips, removeChip, refStrings, chipOf, MAX_REFS } = mod.p5;
    const a = chipOf({ kind: 'scene', id: SID }, 'Arrival');
    const b = chipOf({ kind: 'entry', id: 'ilse-hollis' }, 'Ilse');
    assert.deepEqual(a, { ref: SCENE_REF, title: 'Arrival' });
    assert.equal(chipOf({ kind: 'nonsense', id: 'x' }, 'x'), null);
    const list = addChips(addChips([], [a, b]), [a, null]);
    assert.deepEqual(refStrings(list), [SCENE_REF, ENTRY_REF]);
    assert.deepEqual(removeChip(list, SCENE_REF), [b]);
    const many = Array.from({ length: 80 }, (_, i) => ({ ref: `scene:s${i}`, title: `S${i}` }));
    const full = addChips([], many);
    assert.equal(full.length, MAX_REFS);
    assert.equal(addChips(full, [a]).length, MAX_REFS);
  });
  test('roleOptions keeps roles without problems', () => {
    assert.deepEqual(mod.p5.roleOptions({ roles: [{ slug: 'a', name: 'A', problems: [] }, { slug: 'b', name: 'B', problems: ['x'] }, { slug: 'c' }] }), [{ slug: 'a', name: 'A' }, { slug: 'c', name: 'c' }]);
    assert.deepEqual(mod.p5.roleOptions(null), []);
  });
  test('findingsView: cited has a link, uncited none, no cited evidence is noSource, unparsed kept', () => {
    const v = mod.p5.findingsView(REVIEW, B, PKG.refs);
    assert.equal(v.findings.length, 3);
    assert.equal(v.findings[0].noSource, false);
    assert.equal(v.findings[0].evidence[0].title, 'Arrival');
    assert.match(v.findings[0].evidence[0].href, /^\/books\//);
    assert.equal(v.findings[0].evidence[1].href, null);
    assert.equal(v.findings[1].noSource, true);
    assert.equal(v.findings[2].noSource, true);
    assert.deepEqual(v.unparsed, ['A general remark with <b>markup</b>.']);
  });
  test('taskTitleFrom is one line of at most 120 characters', () => {
    assert.equal(mod.p5.taskTitleFrom('  a\n b  '), 'a b');
    assert.ok(mod.p5.taskTitleFrom('x'.repeat(300)).length <= 120);
  });
  test('runRow: time, task, prompt or role, tokens with the estimated marker, outcome, findings', () => {
    const r = mod.p5.runRow({ id: 'run_1', at: '2026-11-29T14:05:09.000Z', task: 'review', prompt: { slug: 'tone' }, role: 'line-editor', model: 'gpt-4o', tokens: { prompt: 400, completion: 50, estimated: true }, outcome: 'completed', findings: 1 });
    assert.deepEqual({ ...r }, { id: 'run_1', time: '2026-11-29 14:05 UTC', task: 'Review', what: 'Prompt tone, role line-editor', model: 'gpt-4o', tokens: '450 tokens (estimated)', estimated: true, outcome: 'Completed', findings: '1 finding' });
    const f = mod.p5.runRow({ id: 'run_2', at: '2026-11-29T14:05:09.000Z', task: 'chat', model: 'm', tokens: { prompt: 1, completion: 0, estimated: false }, outcome: 'failed', code: 'PROVIDER_ERROR' });
    assert.equal(f.what, 'No prompt or role');
    assert.equal(f.outcome, 'Failed (PROVIDER_ERROR)');
    assert.equal(f.findings, '');
  });
  test('problemText says the new codes in plain words', () => {
    for (const code of ['BAD_REF', 'REF_MISSING', 'ROLE_NOT_FOUND', 'AI_RUNS_DAMAGED']) {
      const t = mod.requests.problemText({ status: 400, json: { code, message: 'raw' } });
      assert.doesNotMatch(t, new RegExp(code));
      assert.notEqual(t, 'raw');
    }
  });
});

describe('context preview', () => {
  const render = (pkg) => html(h(mod.parts.ContextPreview, { pkg }));
  test('with facts: model label, window, size, estimated cost, role', () => {
    const t = text(render({ ...PKG, role: { slug: 'line-editor', name: 'Line editor' } }));
    assert.match(t, /Model: GPT-4o/);
    assert.match(t, /Context window: 128,000 tokens/);
    assert.match(t, /About 412 tokens to send, up to 1,024 tokens in the reply/);
    assert.match(t, /Cost: estimated, US\$0\.0123/);
    assert.match(t, /Role: Line editor/);
    assert.match(t, /Story objects: Arrival/);
    assert.doesNotMatch(render(PKG), /ai-over-window/);
  });
  test('without facts and without a price', () => {
    assert.match(text(render({ ...PKG, facts: null, estimate: { promptTokens: 412, maxCompletionTokens: 1024, costUsd: null } })), /No details for this model/);
    assert.match(text(render({ ...PKG, facts: { ...FACTS, pricePerMTok: undefined }, estimate: { promptTokens: 412, maxCompletionTokens: 1024, costUsd: null } })), /No price for this model/);
  });
  test('over the window: a warning that is an alert', () => {
    const out = render({ ...PKG, overWindow: true });
    assert.match(out, /<p role="alert" class="form-error ai-over-window">/);
    assert.match(text(out), /may not fit/);
  });
});

describe('role picker, task select and chips', () => {
  test('role picker: "No role" first, roles after, selected value', () => {
    const out = html(h(mod.p5parts.RolePicker, { id: 'r', roles: [{ slug: 'line-editor', name: 'Line editor' }], value: 'line-editor', onChange() {} }));
    assert.match(out, /<label[^>]*for="r"[^>]*>Role</);
    assert.match(out, /<option value="">No role<\/option>/);
    assert.match(out, /<option value="line-editor" selected="">Line editor<\/option>/);
  });
  test('chips: title and a Remove button named with the title', () => {
    const chips = [{ ref: SCENE_REF, title: 'Arrival' }];
    const out = html(h(mod.p5parts.ContextChips, { bookId: B, chips, onChange() {} }));
    assert.match(out, /aria-label="Remove Arrival"/);
    assert.match(text(out), /Add from/);
    assert.match(text(out), /Open object/);
    assert.match(text(out), /Pinned \(0\)/);
    assert.match(text(out), /Basket \(0\)/);
  });
  test('the panel has task, role (from GET /api/prompts) and the Add from section', () => {
    globalThis.__sfApi = { '/api/prompts': { prompts: [], workflows: [], roles: [{ slug: 'line-editor', name: 'Line editor', problems: [] }] } };
    const out = panel();
    assert.match(out, /<option value="review">Review<\/option>/);
    assert.match(out, /<option value="line-editor">Line editor<\/option>/);
    assert.match(text(out), /Add from/);
    assert.match(text(out), /Recent runs/);
  });
});

describe('review findings', () => {
  const render = () => html(h(mod.p5parts.FindingsList, { bookId: B, result: REVIEW, refs: PKG.refs }));
  test('a <ul> of findings with confidence; cited evidence links by name; uncited struck through', () => {
    const out = render();
    assert.match(out, /<ul[^>]*aria-label="Findings"/);
    assert.equal((out.match(/class="ai-finding"/g) ?? []).length, 3);
    assert.match(text(out), /Confidence: high/);
    assert.match(out, /<a [^>]*aria-label="Evidence: Arrival"[^>]*>Arrival<\/a>/);
    assert.match(out, /<del>scene:ghost<\/del>/);
    assert.match(text(out), /not in the context/);
  });
  test('a finding with no cited evidence says so; unparsed lines are plain text', () => {
    const out = render();
    assert.equal((text(out).match(/No source in the context/g) ?? []).length, 2);
    assert.match(out, /A general remark with &lt;b&gt;markup&lt;\/b&gt;\./);
    assert.match(text(out), /Make a task/);
  });
  test('the panel renders findings for a review result', () => {
    globalThis.__sfExchange = { pkg: PKG, result: REVIEW };
    const out = panel({ active: CLOUD });
    assert.match(out, /<h3>Review<\/h3>/);
    assert.match(out, /class="ai-finding"/);
  });
});

describe('recent runs', () => {
  test('rows with time, task, prompt or role, model, tokens and outcome; empty list says so', () => {
    const run = { id: 'run_aaaaaaaaaaaa', at: '2026-11-29T14:05:09.000Z', task: 'review', role: 'line-editor', model: 'gpt-4o', tokens: { prompt: 400, completion: 50, estimated: true }, outcome: 'completed', findings: 3, refs: 1, files: 1 };
    globalThis.__sfApi = { [`/api/books/${B}/ai/runs`]: { runs: [run] } };
    const t = text(panel());
    assert.match(t, /2026-11-29 14:05 UTC/);
    assert.match(t, /role line-editor/);
    assert.match(t, /450 tokens \(estimated\)/);
    assert.match(t, /Completed, 3 findings/);
    assert.match(text(html(h(mod.p5parts.RunsTable, { runs: [] }))), /No runs yet/);
  });
});

describe('accessibility', () => {
  test('CloudConfirm is a modal dialog with a named heading and Cancel', () => {
    const out = html(h(mod.parts.CloudConfirm, { bookId: B, host: 'api.example.com', tokens: 412, onConfirm() {}, onCancel() {} }));
    assert.match(out, /role="dialog"/);
    assert.match(out, /aria-modal="true"/);
    assert.match(out, /aria-label="Send to a cloud provider"/);
    assert.match(out, /<h2[^>]*>Send to a cloud provider\?<\/h2>/);
    assert.match(text(out), /Cancel/);
  });
  test('the reply region is polite and busy while working; Cancel is a button', () => {
    globalThis.__sfExchange = { busy: true, streaming: true, streamText: 'partial' };
    const out = panel();
    assert.match(out, /class="ai-live" aria-live="polite" aria-busy="true"/);
    assert.match(out, /<button[^>]*>Cancel<\/button>/);
  });
  test('errors are role=alert and in plain words', () => {
    globalThis.__sfExchange = { error: mod.requests.problemText({ status: 400, json: { code: 'ROLE_NOT_FOUND' } }) };
    const out = panel();
    assert.match(out, /role="alert"/);
    assert.match(text(out), /role no longer exists/);
  });
  test('the auditor is clean for the panel with preview, review, runs and a cloud dialog', () => {
    globalThis.__sfApi = {
      '/api/prompts': { prompts: [], workflows: [], roles: [{ slug: 'line-editor', name: 'Line editor', problems: [] }] },
      [`/api/books/${B}/ai/runs`]: { runs: [{ id: 'run_aaaaaaaaaaaa', at: '2026-11-29T14:05:09.000Z', task: 'chat', model: 'm', tokens: { prompt: 1, completion: 1, estimated: false }, outcome: 'completed' }] },
    };
    globalThis.__sfExchange = { pkg: { ...PKG, overWindow: true, role: { slug: 'line-editor', name: 'Line editor' } }, result: REVIEW, pendingCloud: true };
    assert.deepEqual(audit(panel({ active: CLOUD }), { landmarks: ['complementary'] }), []);
  });
});

describe('without an active provider', () => {
  test('nothing AI is drawn: no panel, no runs, no runner', () => {
    globalThis.__sfApi = { [`/api/books/${B}/ai/status`]: { active: null, records: false } };
    const out = html(h(mod.ctx.AiProvider, { book: BOOK }, h('span', null, 'child')));
    assert.match(out, />child</);
    assert.doesNotMatch(out, /AI workshop|Recent runs|Add from|Run a prompt/);
  });
});
