// V3-P5 server behaviour (docs/contracts/V3-P5-ai-collaboration.md sections 1 to 5), against real server processes and mock providers:
// model facts and the estimate, roles, StoryRefs as context, the review task with findings, the run history (and that it holds no text),
// and the zero-traffic guarantee with no provider.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { AI, ARRIVAL, ARRIVAL_PATH, BOOK, KEY, KEY_PATH, freshLibrary, makeHome, profileBody, readConfigFiles, setupProvider, startApp, stopAll } from './ai-helpers.mjs';
import { closeMocks, startProvider, until } from './j03-helpers.mjs';
import { boot as bootShared, closeAll as closeShared } from './shared-helpers.mjs';

after(async () => {
  await stopAll();
  await closeMocks();
  await closeShared();
});

const ARCHIVED_SCENE = 'scene_01S50000000000000000000007';
const THREAD = 'thread_01S5000000000000000000000T';
const NOTE = 'note_01S50000000000000000000011';
const MISSING_SCENE = 'scene_01S50000000000000000000099';
const runsUrl = (q = '') => `/api/books/${BOOK}/ai/runs${q}`;
const cancelUrl = `/api/books/${BOOK}/ai/cancel`;
const INSTRUCTION = 'Zebra-quartz instruction: look at the ferry.';
const REPLY = 'Kestrel-lantern reply text that must never be stored.';

const roleFile = ({ slug = 'line-editor', name = 'Line editor', extra = 'constraints:\n  - Never change dialogue attribution.\nreview_criteria:\n  - Sentence rhythm\n', body = 'Edit for rhythm and clarity.', id = 'note_01S50000000000000000000021' } = {}) =>
  `---\nschema: storyforge.ai-role/v1\nid: ${id}\nslug: ${slug}\nname: ${name}\n${extra}---\n${body}\n`;
async function writeLib(library, rel, text) {
  const file = path.join(library, '_prompts', ...rel.split('/'));
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, text);
}
const promptFile = ({ slug = 'look-over', task = 'chat', role = null, id = 'note_01S50000000000000000000031' } = {}) =>
  `---\nschema: storyforge.prompt/v1\nid: ${id}\nslug: ${slug}\nname: Look over\ninputs: [scene]\ntask: ${task}\n${role ? `role: ${role}\n` : ''}---\nLook over {{scene}} and say what you notice.\n`;

async function boot({ mockOpts = {}, profile = {}, library = null } = {}) {
  const mock = await startProvider({ reply: REPLY, ...mockOpts });
  const lib = library ?? (await freshLibrary());
  const home = await makeHome();
  const app = await startApp({ library: lib, home });
  const id = await setupProvider(app, { baseUrl: mock.baseUrl, model: 'llama3', ...profile });
  return { library: lib, home, app, mock, id };
}
const ctxBody = (over = {}) => ({ task: 'chat', files: [], instruction: INSTRUCTION, ...over });
const textOf = (messages) => messages.map((m) => m.content).join('\n');
const runsOf = async (app, q) => (await app.get(runsUrl(q))).json.runs;

// ---------------------------------------------------------------- facts and estimate

test('profiles carry facts (null for an unknown model); the preview has facts, an estimate and overWindow', async () => {
  const { app, mock } = await boot({ profile: { model: 'llama3', maxTokens: 100 } });
  const profiles = (await app.get(AI.profiles)).json.profiles;
  assert.equal(profiles[0].facts.contextWindow, 8192);
  assert.equal(profiles[0].facts.pricePerMTok, undefined);
  const odd = await app.post(AI.profiles, profileBody({ baseUrl: mock.baseUrl, model: 'no-such-model-xyz' }));
  assert.equal(odd.status < 300, true);
  const again = (await app.get(AI.profiles)).json.profiles;
  assert.equal(again.find((p) => p.model === 'no-such-model-xyz').facts, null, 'unknown model: no details, nothing invented');

  const pv = (await app.post(AI.context(), ctxBody())).json;
  assert.equal(pv.facts.id, 'llama3');
  assert.equal(pv.estimate.promptTokens, pv.tokens.estimate);
  assert.equal(pv.estimate.maxCompletionTokens, 100);
  assert.equal(pv.estimate.costUsd, null, 'a local model has no cost');
  assert.equal(pv.overWindow, false);
  assert.equal(pv.role, null);
  assert.deepEqual(pv.refs, []);
});

test('preview: maxTokens defaults to 1024; overWindow is a warning, not a refusal; an unknown model has facts null and no warning', async () => {
  const a = await boot({ profile: { model: 'llama3', maxTokens: 9000 } });
  const big = await a.app.post(AI.context(), ctxBody());
  assert.equal(big.status, 200);
  assert.equal(big.json.overWindow, true);
  const b = await boot({ profile: { model: 'no-such-model-xyz' } });
  const pv = (await b.app.post(AI.context(), ctxBody())).json;
  assert.equal(pv.facts, null);
  assert.equal(pv.estimate.maxCompletionTokens, 1024);
  assert.equal(pv.estimate.costUsd, null);
  assert.equal(pv.overWindow, false);
});

// ---------------------------------------------------------------- refs

test('refs: ok, archived allowed, merged after files and de-duplicated; the objects are listed in the messages', async () => {
  const { app } = await boot();
  const r = await app.post(AI.context(), ctxBody({ task: 'review', files: [KEY_PATH], refs: [`scene:${ARRIVAL}`, `scene:${KEY}`, `scene:${ARCHIVED_SCENE}`, `scene:${ARRIVAL}`, `thread:${THREAD}`, `note:${NOTE}`] }));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.refs.map((x) => x.ref), [`scene:${ARRIVAL}`, `scene:${KEY}`, `scene:${ARCHIVED_SCENE}`, `thread:${THREAD}`, `note:${NOTE}`], 'request order, duplicates dropped');
  assert.equal(r.json.refs[0].path, ARRIVAL_PATH);
  for (const x of r.json.refs) {
    assert.equal(typeof x.title, 'string');
    assert.equal(typeof x.path, 'string');
  }
  const paths = r.json.files.map((f) => f.path);
  assert.equal(paths[0], KEY_PATH, 'files come first');
  assert.deepEqual(paths, [...new Set(paths)], 'the key scene is both a file and a ref, once');
  assert.equal(paths.length, 5);
  const text = textOf(r.json.messages);
  assert.match(text, /--- OBJECTS ---/);
  assert.match(text, new RegExp(`scene:${ARRIVAL} = .* \\(${ARRIVAL_PATH.replace(/[.]/g, '\\.')}\\)`));
  assert.match(text, /Review criteria|FINDING:/);
});

test('refs: a missing object is REF_MISSING and names the ref; a bad kind, bad text, too many or a non-list are refused', async () => {
  const { app } = await boot();
  const missing = await app.post(AI.context(), ctxBody({ refs: [`scene:${ARRIVAL}`, `scene:${MISSING_SCENE}`] }));
  assert.equal(missing.status, 400);
  assert.equal(missing.json.code, 'REF_MISSING');
  assert.match(missing.json.message, new RegExp(`scene:${MISSING_SCENE}`));
  for (const bad of ['canvas:canvas_01S5000000000000000000000A', 'suggestion:sugg_01S50000000000000000000001', 'nonsense', 'scene:']) {
    const r = await app.post(AI.context(), ctxBody({ refs: [bad] }));
    assert.equal(r.status, 400, bad);
    assert.equal(r.json.code, 'BAD_REF', bad);
  }
  assert.equal((await app.post(AI.context(), ctxBody({ refs: 'scene:x' }))).status, 400);
  assert.equal((await app.post(AI.context(), ctxBody({ refs: [5] }))).status, 400);
  const many = Array.from({ length: 51 }, () => `scene:${ARRIVAL}`);
  assert.equal((await app.post(AI.context(), ctxBody({ refs: many }))).status, 400);
});

// ---------------------------------------------------------------- roles

test('role: shown in the system message and the answer; body.role overrides the prompt role; unknown is 404; a role with problems is 400', async () => {
  const library = await freshLibrary();
  await writeLib(library, 'roles/line-editor.md', roleFile());
  await writeLib(library, 'roles/plain.md', roleFile({ slug: 'plain', name: 'Plain', extra: '', body: 'Be plain.', id: 'note_01S50000000000000000000022' }));
  await writeLib(library, 'roles/broken.md', roleFile({ slug: 'broken', body: '', id: 'note_01S50000000000000000000023' }));
  await writeLib(library, 'look-over.md', promptFile({ role: 'line-editor' }));
  await writeLib(library, 'ghost.md', promptFile({ slug: 'ghost', role: 'no-such-role', id: 'note_01S50000000000000000000032' }));
  const { app } = await boot({ library });

  const r = await app.post(AI.context(), ctxBody({ role: 'line-editor' }));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.role, { slug: 'line-editor', name: 'Line editor' });
  const system = r.json.messages.find((m) => m.role === 'system').content;
  assert.match(system, /Role: Line editor\nEdit for rhythm and clarity\./);
  assert.match(system, /Constraints:\n- Never change dialogue attribution\./);
  assert.match(system, /Review criteria:\n- Sentence rhythm/);

  const viaPrompt = await app.post(AI.context(), { prompt: { slug: 'look-over', inputs: { sceneId: ARRIVAL } } });
  assert.equal(viaPrompt.status, 200, viaPrompt.text);
  assert.equal(viaPrompt.json.role.slug, 'line-editor', 'the prompt names a role');
  const override = await app.post(AI.context(), { prompt: { slug: 'look-over', inputs: { sceneId: ARRIVAL } }, role: 'plain' });
  assert.equal(override.json.role.slug, 'plain', 'body.role overrides the prompt role');
  assert.doesNotMatch(override.json.messages.find((m) => m.role === 'system').content, /Constraints:/);

  const ghost = await app.post(AI.context(), { prompt: { slug: 'ghost', inputs: { sceneId: ARRIVAL } } });
  assert.equal(ghost.status, 404);
  assert.equal(ghost.json.code, 'ROLE_NOT_FOUND');
  const none = await app.post(AI.context(), ctxBody({ role: 'nope' }));
  assert.equal(none.status, 404);
  assert.equal(none.json.code, 'ROLE_NOT_FOUND');
  const broken = await app.post(AI.context(), ctxBody({ role: 'broken' }));
  assert.equal(broken.status, 400);
  assert.equal(broken.json.code, 'ROLE_INVALID');
});

// ---------------------------------------------------------------- review and findings

test('review: needs no selection; findings cite only refs that were in the context; nothing is written to the book; one completed run is recorded', async () => {
  const outside = `scene:${ARCHIVED_SCENE}`;
  const reply = (body) => {
    void body;
    return [
      `FINDING: The ferry arrives twice. | EVIDENCE: scene:${ARRIVAL}, scene:${KEY} | CONFIDENCE: high`,
      `FINDING: The cut scene contradicts the key. | EVIDENCE: ${outside} | CONFIDENCE: low`,
      'A loose remark that is not in the form.',
    ].join('\n');
  };
  const { library, app, home, id } = await boot({ mockOpts: { reply } });
  const before = await fs.readdir(library, { recursive: true });
  const pv = (await app.post(AI.context(), ctxBody({ task: 'review', refs: [`scene:${ARRIVAL}`, `scene:${KEY}`] }))).json;
  assert.match(textOf(pv.messages), /FINDING: <one sentence>/);
  const sent = await app.post(AI.send(), { contextId: pv.contextId });
  assert.equal(sent.status, 200, sent.text);
  const { findings, unparsed } = sent.json;
  assert.equal(findings.length, 2);
  assert.deepEqual(findings[0].evidence, [{ ref: `scene:${ARRIVAL}`, cited: true }, { ref: `scene:${KEY}`, cited: true }]);
  assert.equal(findings[0].confidence, 'high');
  assert.deepEqual(findings[1].evidence, [{ ref: outside, cited: false }], 'a ref that was not in the context is not cited');
  assert.deepEqual(unparsed, ['A loose remark that is not in the form.']);
  assert.equal(sent.json.suggestion, undefined, 'a review makes no suggestion');
  assert.equal(sent.json.replacement, undefined);
  assert.deepEqual((await fs.readdir(library, { recursive: true })).filter((f) => !f.startsWith('.storyforge') && !f.startsWith('provenance')).sort(), before.filter((f) => !f.startsWith('.storyforge') && !f.startsWith('provenance')).sort(), 'nothing is written to the book (only the provenance receipt, as for chat)');

  const runs = await runsOf(app);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].task, 'review');
  assert.equal(runs[0].outcome, 'completed');
  assert.equal(runs[0].findings, 2);
  assert.equal(runs[0].refs, 2);
  assert.equal(runs[0].files, 2);
  assert.equal(runs[0].owner, 'local');
  assert.equal(runs[0].profileId, id);
  assert.equal(runs[0].model, 'llama3');
  assert.equal(runs[0].locality, 'local');
  assert.equal(runs[0].contextSha256, pv.contextSha256);
  assert.equal(runs[0].tokens.estimated, false);
  assert.equal(typeof runs[0].tokens.prompt, 'number');
  assert.match(runs[0].id, /^run_[0-9a-f]{12}$/);
  assert.ok(home.configDir);
});

test('review as a streamed send: the final stream result has findings and unparsed', async () => {
  const { app } = await boot({ mockOpts: { reply: `FINDING: One. | EVIDENCE: scene:${ARRIVAL} | CONFIDENCE: medium\nstray line` } });
  const pv = (await app.post(AI.context(), ctxBody({ task: 'review', refs: [`scene:${ARRIVAL}`] }))).json;
  assert.equal((await app.post(AI.send(), { contextId: pv.contextId, stream: true })).status, 202);
  const done = await until(async () => {
    const r = await app.get(`/api/books/${BOOK}/ai/stream?context=${pv.contextId}`);
    return r.json.state === 'done' && r.json;
  }, 'the stream to finish');
  assert.equal(done.result.findings.length, 1);
  assert.equal(done.result.findings[0].evidence[0].cited, true);
  assert.deepEqual(done.result.unparsed, ['stray line']);
  await until(async () => (await runsOf(app)).length === 1, 'the run record');
  assert.equal((await runsOf(app))[0].outcome, 'completed');
});

// ---------------------------------------------------------------- run history

test('runs: completed, failed and cancelled each leave one record; the history holds no text', async () => {
  const library = await freshLibrary();
  await writeLib(library, 'roles/line-editor.md', roleFile());
  await writeLib(library, 'look-over.md', promptFile({ role: 'line-editor' }));
  const { app, home, mock } = await boot({ library, mockOpts: { reply: REPLY } });

  // completed (with a prompt and a role)
  const pv = (await app.post(AI.context(), { prompt: { slug: 'look-over', inputs: { sceneId: ARRIVAL } }, role: 'line-editor' })).json;
  const sent = await app.post(AI.send(), { contextId: pv.contextId });
  assert.equal(sent.status, 200, sent.text);
  const ok = (await runsOf(app))[0];
  assert.deepEqual([ok.outcome, ok.task, ok.role, ok.prompt], ['completed', 'chat', 'line-editor', { slug: 'look-over' }]);

  // a second send of a plain chat with the instruction
  const pv2 = (await app.post(AI.context(), ctxBody({ files: [ARRIVAL_PATH] }))).json;
  assert.equal((await app.post(AI.send(), { contextId: pv2.contextId })).status, 200);
  assert.equal((await runsOf(app)).length, 2);
  assert.equal((await runsOf(app))[0].files, 1);

  // cancelled: a streamed send that is held open
  mock.state.hold = true;
  const pv3 = (await app.post(AI.context(), ctxBody())).json;
  assert.equal((await app.post(AI.send(), { contextId: pv3.contextId, stream: true })).status, 202);
  await mock.onHeld;
  const c1 = await app.post(cancelUrl, { contextId: pv3.contextId });
  assert.equal(c1.json.cancelled, true);
  const c2 = await app.post(cancelUrl, { contextId: pv3.contextId });
  assert.equal(c2.json.cancelled, false, 'a second cancel does nothing');
  await new Promise((r) => setTimeout(r, 300));
  const cancelled = (await runsOf(app)).filter((r) => r.outcome === 'cancelled');
  assert.equal(cancelled.length, 1, 'cancel records once');
  assert.equal(cancelled[0].tokens.estimated, true);
  assert.equal((await runsOf(app)).length, 3);

  // failed: a provider that is not listening
  const dead = await app.post(AI.profiles, profileBody({ baseUrl: 'http://127.0.0.1:1/v1', model: 'llama3', name: 'Dead' }));
  const deadId = dead.json.id ?? dead.json.profile.id;
  assert.equal((await app.put(AI.bookProfile(), { profileId: deadId })).status, 200);
  const pv4 = (await app.post(AI.context(), ctxBody())).json;
  const failed = await app.post(AI.send(), { contextId: pv4.contextId });
  assert.equal(failed.status, 502);
  const runs = await runsOf(app);
  assert.equal(runs.length, 4);
  assert.equal(runs[0].outcome, 'failed');
  assert.match(runs[0].code, /^[A-Z][A-Z0-9_]*$/);
  assert.equal(runs[0].profileId, deadId);

  // a preview that is never sent records nothing
  await app.post(AI.context(), ctxBody());
  assert.equal((await runsOf(app)).length, 4);

  // no text anywhere in the stored file or the route answer
  const files = await readConfigFiles(home.configDir);
  assert.ok(files['ai-runs.json'], 'the history is kept in ai-runs.json beside the other user files');
  const everything = `${files['ai-runs.json']}\n${JSON.stringify(await runsOf(app))}`;
  for (const secret of [INSTRUCTION, 'Zebra-quartz', REPLY, 'Kestrel-lantern', 'ferry nudged', 'Look over']) assert.ok(!everything.includes(secret), `the run history must not hold: ${secret}`);
});

test('runs route: default and explicit limit, bad limits are 400, newest first', async () => {
  const { app } = await boot();
  for (let i = 0; i < 3; i++) {
    const pv = (await app.post(AI.context(), ctxBody())).json;
    assert.equal((await app.post(AI.send(), { contextId: pv.contextId })).status, 200);
  }
  const all = await runsOf(app);
  assert.equal(all.length, 3);
  assert.ok(all[0].at >= all[2].at);
  assert.equal((await runsOf(app, '?limit=2')).length, 2);
  for (const bad of ['0', '201', 'x', '-1', '1.5']) assert.equal((await app.get(runsUrl(`?limit=${bad}`))).status, 400, bad);
  assert.equal((await app.get(runsUrl('?limit=200'))).status, 200);
  assert.equal((await app.get('/api/books/book_01S5000000000000000000009Z/ai/runs')).status, 404);
});

test('a run that cannot be recorded never fails the send (damaged ai-runs.json is left alone)', async () => {
  const mock = await startProvider({ reply: REPLY });
  const library = await freshLibrary();
  const home = await makeHome();
  await fs.mkdir(home.configDir, { recursive: true });
  await fs.writeFile(path.join(home.configDir, 'ai-runs.json'), '{ not json');
  const app = await startApp({ library, home });
  await setupProvider(app, { baseUrl: mock.baseUrl, model: 'llama3' });
  const pv = (await app.post(AI.context(), ctxBody())).json;
  const sent = await app.post(AI.send(), { contextId: pv.contextId });
  assert.equal(sent.status, 200, sent.text);
  assert.equal(sent.json.reply, REPLY);
  assert.match(app.output(), /ai run not recorded/);
  assert.equal((await app.get(runsUrl())).status, 503);
  assert.equal(await fs.readFile(path.join(home.configDir, 'ai-runs.json'), 'utf8'), '{ not json', 'left as it was');
});

test('shared mode: the owner sees every run, an editor only their own; removing a member clears their runs', async () => {
  const mock = await startProvider({ reply: REPLY });
  const t = await bootShared();
  assert.equal((await t.settings.set({ ai_for_members: true })).ok, true);
  const made = await t.call('POST', '/api/ai/profiles', { cookie: t.c.owner, body: profileBody({ baseUrl: mock.baseUrl, model: 'llama3' }) });
  assert.equal(made.status < 300, true, made.text);
  const profileId = made.json.id ?? made.json.profile.id;
  assert.equal((await t.call('PUT', AI.bookProfile(), { cookie: t.c.owner, body: { profileId } })).status, 200);
  for (const who of ['owner', 'editor', 'editor2']) {
    const pv = await t.call('POST', AI.context(), { cookie: t.c[who], body: ctxBody() });
    assert.equal(pv.status, 200, `${who}: ${pv.text}`);
    const sent = await t.call('POST', AI.send(), { cookie: t.c[who], body: { contextId: pv.json.contextId } });
    assert.equal(sent.status, 200, `${who}: ${sent.text}`);
  }
  const list = async (who) => (await t.call('GET', runsUrl(), { cookie: t.c[who] }));
  const asOwner = (await list('owner')).json.runs;
  assert.deepEqual(asOwner.map((r) => r.owner).sort(), [t.users.owner.id, t.users.editor.id, t.users.editor2.id].sort());
  const asEditor = (await list('editor')).json.runs;
  assert.deepEqual(asEditor.map((r) => r.owner), [t.users.editor.id], 'an editor sees only their own runs');
  assert.equal((await t.call('GET', runsUrl(), { cookie: t.c.viewer })).status, 403, 'AI history is AI use: a viewer is refused');

  const gone = await t.call('DELETE', `/api/shared/members/${t.users.editor.id}`, { cookie: t.c.owner });
  assert.equal(gone.status, 200, gone.text);
  const after = (await list('owner')).json.runs;
  assert.deepEqual(after.map((r) => r.owner).sort(), [t.users.owner.id, t.users.editor2.id].sort(), 'the removed member\'s runs are gone');
  const file = JSON.parse(await fs.readFile(path.join(t.dir, 'ai-runs.json'), 'utf8'));
  assert.ok(!JSON.stringify(file).includes(t.users.editor.id));
});

// ---------------------------------------------------------------- zero traffic

test('with no provider: the AI routes answer 409 and the server makes no outbound call', async () => {
  const library = await freshLibrary();
  const home = await makeHome();
  const app = await startApp({ library, home, net: true });
  const body = ctxBody({ task: 'review', role: 'whatever', refs: [`scene:${ARRIVAL}`] });
  const r = await app.post(AI.context(), body);
  assert.equal(r.status, 409);
  assert.equal(r.json.code, 'AI_NOT_CONFIGURED');
  assert.equal((await app.post(AI.send(), { contextId: 'ctx_x' })).status, 409);
  assert.equal((await app.get(runsUrl())).status, 200);
  assert.deepEqual((await app.get(runsUrl())).json.runs, []);
  assert.deepEqual(await app.netCalls(), []);
});
