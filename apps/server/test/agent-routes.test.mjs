// The in-app agent: the session routes, the run manager and the grant, end to end with a fake CLI (a node script that behaves like `claude -p --output-format
// stream-json`: it reads its --mcp-config, calls this server's /mcp with the run's token, then prints stream-json). Plus the runner's pure helpers.
// The fake takes its mode from a file next to it, because the runner gives a child nothing of the server's environment.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { userConfigDir } from '../../../packages/store/src/index.mjs';
import { AGENT_MODELS, agentArgs, agentAvailability, agentEnv, createEventReader, systemNote, toolSummary } from '../src/agent-runner.mjs';
import { BOOK, bootPersonal, closeAll as closePersonal, raw, sleep } from './plugin-helpers.mjs';
import { boot as bootShared, closeAll as closeShared } from './shared-helpers.mjs';

const SID = '11111111-2222-4333-8444-555555555555';
const FAKE = `
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const mode = fs.readFileSync(path.join(here, 'mode.txt'), 'utf8').trim();
const arg = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1]; };
const cfg = JSON.parse(fs.readFileSync(arg('--mcp-config'), 'utf8')).mcpServers.storyforge;
const token = cfg.headers.Authorization.replace(/^Bearer /, '');
fs.writeFileSync(path.join(here, 'token.txt'), token);
fs.writeFileSync(path.join(here, 'argv.json'), JSON.stringify(argv));
process.stdin.resume();
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const delta = (text, parent = null) => out({ type: 'stream_event', parent_tool_use_id: parent, event: { type: 'content_block_delta', delta: { type: 'text_delta', text } } });
out({ type: 'system', subtype: 'init', session_id: '${SID}' });
if (mode === 'sleep') {
  setInterval(() => {}, 1000);
} else {
  const r = await fetch(cfg.url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codex_status', arguments: {} } }) });
  const j = await r.json();
  const title = j.result?.structuredContent?.books?.[0]?.title ?? 'NO-TITLE';
  delta('Book: ' + title + '. MCP ' + r.status + '.');
  delta('SUBAGENT-NOISE', 'toolu_1');
  delta(' RESUME=' + arg('--resume'));
  out({ type: 'stream_event', parent_tool_use_id: null, event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'hmm' } } });
  out({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'mcp__storyforge__codex_status', input: {} }] } });
  out({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok', is_error: false }] } });
  out({ type: 'result', subtype: 'success', is_error: false, session_id: '${SID}', total_cost_usd: 0.0123, usage: { input_tokens: 5 } });
  process.exit(0);
}
`;

const b = `/api/books/${BOOK}`;
/** @type {{ dir: string, engine: string, cli: string, mode: (m: string) => Promise<void>, token: () => Promise<string>, argv: () => Promise<string[]> }} */
let fake;
const saved = {};

before(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-fake-cli-'));
  const engine = path.join(dir, 'engine');
  await fs.mkdir(engine);
  await fs.writeFile(path.join(engine, 'CLAUDE.md'), '# fake engine\n');
  const cli = path.join(dir, 'fake-cli.mjs');
  await fs.writeFile(cli, FAKE);
  fake = {
    dir, engine, cli,
    mode: (m) => fs.writeFile(path.join(dir, 'mode.txt'), m),
    token: async () => (await fs.readFile(path.join(dir, 'token.txt'), 'utf8')).trim(),
    argv: async () => JSON.parse(await fs.readFile(path.join(dir, 'argv.json'), 'utf8')),
  };
  await fake.mode('ok');
  for (const k of ['STORYFORGE_CLAUDE_CLI', 'STORYFORGE_ENGINE_DIR']) saved[k] = process.env[k];
  Object.assign(process.env, { STORYFORGE_CLAUDE_CLI: cli, STORYFORGE_ENGINE_DIR: engine });
});

after(async () => {
  await closePersonal();
  await closeShared();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

/** Poll a run's events until it is done; returns every event. */
async function finish(t, runId, { from = 0, timeoutMs = 30_000 } = {}) {
  const events = [];
  const until = Date.now() + timeoutMs;
  let next = from;
  for (;;) {
    const r = await t.member('GET', `${b}/agent/runs/${runId}/events?from=${next}`);
    assert.equal(r.status, 200, r.text);
    events.push(...r.json.events);
    next = r.json.next;
    if (r.json.done) return events;
    assert.ok(Date.now() < until, 'the run did not finish in time');
    await sleep(50);
  }
}
async function waitFor(fn, what, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    assert.ok(Date.now() < until, `timed out waiting for ${what}`);
    await sleep(50);
  }
}
const newSession = async (t, title) => (await t.member('POST', `${b}/agent/sessions`, title === undefined ? {} : { title })).json;
const MCP_CALL = { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codex_status', arguments: {} } };

describe('agent routes with a fake CLI', () => {
  test('GET /agent: available, with models and no sessions yet', async () => {
    const t = await bootPersonal();
    const r = await t.member('GET', `${b}/agent`);
    assert.equal(r.status, 200, r.text);
    assert.deepEqual(r.json, { available: true, code: null, reason: null, models: ['opus', 'sonnet', 'haiku'], default_model: 'opus', running: null, sessions: [] });
    assert.equal((await t.member('GET', '/api/books/book_nope/agent')).status, 404);
  });

  test('GET /agent: unavailable without the CLI setting, and without the engine folder', async () => {
    const t = await bootPersonal();
    const cli = process.env.STORYFORGE_CLAUDE_CLI;
    const eng = process.env.STORYFORGE_ENGINE_DIR;
    try {
      delete process.env.STORYFORGE_CLAUDE_CLI;
      let r = await t.member('GET', `${b}/agent`);
      assert.equal(r.status, 200);
      assert.equal(r.json.available, false);
      assert.equal(r.json.code, 'CLI_NOT_CONFIGURED');
      assert.match(r.json.reason, /STORYFORGE_CLAUDE_CLI/);
      // a message is refused with the same code and nothing runs
      const s = await newSession(t);
      const m = await t.member('POST', `${b}/agent/sessions/${s.id}/messages`, { text: 'hello' });
      assert.equal(m.status, 503, m.text);
      assert.equal(m.json.code, 'CLI_NOT_CONFIGURED');
      process.env.STORYFORGE_CLAUDE_CLI = cli;
      process.env.STORYFORGE_ENGINE_DIR = path.join(fake.dir, 'no-such-engine');
      r = await t.member('GET', `${b}/agent`);
      assert.equal(r.json.code, 'NO_ENGINE');
    } finally {
      process.env.STORYFORGE_CLAUDE_CLI = cli;
      process.env.STORYFORGE_ENGINE_DIR = eng;
    }
  });

  test('GET /agent: INTEGRATIONS_OFF when the integrations module is off; a message is 503', async () => {
    const t = await bootPersonal();
    const s = await newSession(t);
    assert.equal((await t.member('PUT', '/api/profile', { modules: { integrations: false } })).status, 200);
    const r = await t.member('GET', `${b}/agent`);
    assert.equal(r.json.available, false);
    assert.equal(r.json.code, 'INTEGRATIONS_OFF');
    assert.ok(r.json.reason.length > 10);
    const m = await t.member('POST', `${b}/agent/sessions/${s.id}/messages`, { text: 'hello' });
    assert.equal(m.status, 503, m.text);
    assert.equal(m.json.code, 'INTEGRATIONS_OFF');
  });

  test('shared mode: every agent route is 503 HOSTED and nothing is started', async () => {
    const t = await bootShared();
    const cookie = t.c.owner;
    await fs.rm(path.join(fake.dir, 'token.txt'), { force: true });
    const get = await t.call('GET', `${b}/agent`, { cookie });
    assert.equal(get.status, 503, get.text);
    assert.equal(get.json.code, 'HOSTED');
    for (const [method, p, body] of [
      ['POST', `${b}/agent/sessions`, {}],
      ['POST', `${b}/agent/sessions/x/messages`, { text: 'hi' }],
      ['POST', `${b}/agent/runs/x/cancel`, {}],
      ['GET', `${b}/agent/sessions/x`],
      ['GET', `${b}/agent/runs/x/events`],
    ]) {
      const r = await t.call(method, p, { cookie, ...(body ? { body } : {}) });
      assert.equal(r.status, 503, `${method} ${p}: ${r.text}`);
      assert.equal(r.json.code, 'HOSTED');
    }
    assert.equal(await fs.stat(path.join(fake.dir, 'token.txt')).then(() => true, () => false), false, 'the CLI was never started');
  });

  test('a turn end to end: the grant works during the run and is dead after it; the reply is saved with its tools and cost', async () => {
    const t = await bootPersonal();
    // creating a chat
    const s = await newSession(t);
    assert.match(s.id, /^[0-9a-f-]{36}$/);
    assert.equal(s.title, 'New chat');
    const titled = await newSession(t, '  My own title  ');
    assert.equal(titled.title, 'My own title');

    // the first message: 202, then poll the events
    const long = `Please check the book ${'x'.repeat(100)}`;
    const m1 = await t.member('POST', `${b}/agent/sessions/${s.id}/messages`, { text: long, model: 'sonnet' });
    assert.equal(m1.status, 202, m1.text);
    assert.match(m1.json.run_id, /^[0-9a-f-]{36}$/);
    const events = await finish(t, m1.json.run_id);
    assert.equal(events[0].kind, 'session');
    assert.equal(events[0].id, SID);
    assert.equal(events.at(-1).kind, 'done');
    assert.equal(events.at(-1).ok, true);
    assert.equal(events.at(-1).cost, 0.0123);
    const title = (await t.member('GET', b)).json.title;
    const text = events.filter((e) => e.kind === 'text' && e.parent === null).map((e) => e.delta).join('');
    assert.ok(text.includes(`Book: ${title}. MCP 200.`), `the MCP call with the run's token worked during the run: ${text}`);
    assert.ok(events.some((e) => e.kind === 'tool' && e.name === 'mcp__storyforge__codex_status'));
    assert.ok(events.some((e) => e.kind === 'tool_result' && e.id === 'toolu_1' && e.ok === true));
    // the CLI got the fixed arguments, the chosen model, no resume the first time, and the token only in the (now removed) config file
    const argv1 = await fake.argv();
    assert.equal(argv1[argv1.indexOf('--model') + 1], 'sonnet');
    assert.equal(argv1.includes('--resume'), false);
    assert.equal(argv1.join(' ').includes(await fake.token()), false, 'the token is not on the command line');

    // the session: user + agent messages, tools, cost; the CLI's own session id never leaves the server
    const got = await t.member('GET', `${b}/agent/sessions/${s.id}`);
    assert.equal(got.status, 200, got.text);
    assert.equal(got.json.running_run, null);
    assert.equal(got.json.title, long.slice(0, 60));
    assert.equal(got.json.messages.length, 2);
    const [u, a] = got.json.messages;
    assert.equal(u.role, 'user');
    assert.equal(u.text, long);
    assert.equal(a.role, 'agent');
    assert.ok(a.text.includes(`Book: ${title}.`));
    assert.equal(a.text.includes('SUBAGENT-NOISE'), false, 'only top-level text is the reply');
    assert.equal(a.thinking, 'hmm');
    assert.deepEqual(a.tools, [{ id: 'toolu_1', name: 'mcp__storyforge__codex_status', summary: '', ok: true, parent: null }]);
    assert.equal(a.cost, 0.0123);
    assert.equal(a.error, null);
    assert.equal(a.model, 'sonnet');
    assert.equal(got.text.includes(SID), false, 'claude_session_id is never sent to the client');
    const list = await t.member('GET', `${b}/agent`);
    assert.equal(list.json.running, null);
    assert.deepEqual(list.json.sessions.map((x) => x.id), [s.id, titled.id], 'newest first');
    assert.equal(list.text.includes(SID), false);

    // the grant is revoked once the run is over: the same token is refused now
    const token = await fake.token();
    const after = await t.plugin(token, 'POST', '/mcp', { body: MCP_CALL });
    assert.equal(after.status, 401, after.text);

    // the second message resumes the CLI's session
    const m2 = await t.member('POST', `${b}/agent/sessions/${s.id}/messages`, { text: 'And again?' });
    assert.equal(m2.status, 202, m2.text);
    const ev2 = await finish(t, m2.json.run_id);
    assert.ok(ev2.filter((e) => e.kind === 'text').map((e) => e.delta).join('').includes(`RESUME=${SID}`));
    assert.deepEqual((await fake.argv()).slice(-2), ['--resume', SID]);
    assert.equal((await fake.argv())[(await fake.argv()).indexOf('--model') + 1], 'opus', 'the default model');
    const got2 = await t.member('GET', `${b}/agent/sessions/${s.id}`);
    assert.equal(got2.json.messages.length, 4);
    assert.equal(got2.json.title, long.slice(0, 60), 'the title stays');
    assert.equal((await t.plugin(await fake.token(), 'POST', '/mcp', { body: MCP_CALL })).status, 401);

    // the chat survives a restart of the process: it is a file in the config folder
    assert.ok((await fs.readdir(userConfigDir())).includes(`agent-sessions-${BOOK}.json`));
  });

  test('bad arguments and unknown ids', async () => {
    const t = await bootPersonal();
    const s = await newSession(t);
    const post = (body, id = s.id) => t.member('POST', `${b}/agent/sessions/${id}/messages`, body);
    for (const body of [{}, { text: '' }, { text: '   ' }, { text: 5 }, { text: 'x'.repeat(20_001) }, { text: 'hi', model: 'gpt' }, { text: 'hi', model: 7 }]) {
      const r = await post(body);
      assert.equal(r.status, 400, JSON.stringify(body).slice(0, 60));
    }
    assert.equal((await post({ text: 'x'.repeat(20_000) }, 'no-such-session')).status, 404);
    assert.equal((await t.member('GET', `${b}/agent/sessions/no-such-session`)).status, 404);
    assert.equal((await t.member('GET', `${b}/agent/runs/no-such-run/events`)).status, 404);
    assert.equal((await t.member('POST', `${b}/agent/runs/no-such-run/cancel`, {})).status, 404);
    assert.equal((await t.member('POST', `${b}/agent/sessions`, { title: 5 })).status, 400);
    // a write without the app's header is refused like any other write
    assert.equal((await raw(t.port, 'POST', `${b}/agent/sessions`, { body: {}, headers: { 'content-type': 'application/json' } })).status, 403);
    assert.equal(AGENT_MODELS.length, 3);
  });

  test('BUSY while a run is going; cancel stops it, saves what there was and kills the grant', async () => {
    const t = await bootPersonal();
    const s = await newSession(t);
    const other = await newSession(t);
    await fake.mode('sleep');
    try {
      const m = await t.member('POST', `${b}/agent/sessions/${s.id}/messages`, { text: 'work for a while' });
      assert.equal(m.status, 202, m.text);
      const runId = m.json.run_id;
      await waitFor(async () => (await t.member('GET', `${b}/agent/runs/${runId}/events`)).json.events.some((e) => e.kind === 'session'), 'the run to start');
      const info = await t.member('GET', `${b}/agent`);
      assert.deepEqual(info.json.running, { run_id: runId, session_id: s.id });
      assert.equal((await t.member('GET', `${b}/agent/sessions/${s.id}`)).json.running_run, runId);
      assert.equal((await t.member('GET', `${b}/agent/sessions/${other.id}`)).json.running_run, null);
      const busy = await t.member('POST', `${b}/agent/sessions/${other.id}/messages`, { text: 'me too' });
      assert.equal(busy.status, 409, busy.text);
      assert.equal(busy.json.code, 'BUSY');
      // while it runs the grant works
      const token = await waitFor(() => fake.token().catch(() => null), 'the token file');
      assert.equal((await t.plugin(token, 'POST', '/mcp', { body: MCP_CALL })).status, 200);

      const c = await t.member('POST', `${b}/agent/runs/${runId}/cancel`, {});
      assert.equal(c.status, 200);
      assert.deepEqual(c.json, { ok: true });
      const events = await finish(t, runId);
      assert.equal(events.at(-1).kind, 'done');
      assert.equal(events.at(-1).ok, false);
      assert.equal(events.at(-1).error, 'stopped');
      const got = await t.member('GET', `${b}/agent/sessions/${s.id}`);
      assert.equal(got.json.messages.at(-1).role, 'agent');
      assert.equal(got.json.messages.at(-1).error, 'stopped');
      assert.equal((await t.member('GET', `${b}/agent`)).json.running, null);
      assert.equal((await t.plugin(token, 'POST', '/mcp', { body: MCP_CALL })).status, 401, 'the grant died with the run');
      // cancelling a finished run is harmless
      assert.equal((await t.member('POST', `${b}/agent/runs/${runId}/cancel`, {})).status, 200);
      // and the book is free again
      await fake.mode('ok');
      const again = await t.member('POST', `${b}/agent/sessions/${other.id}/messages`, { text: 'now me' });
      assert.equal(again.status, 202, again.text);
      await finish(t, again.json.run_id);
    } finally {
      await fake.mode('ok');
    }
  });

  test('AI_OFF: a book whose AI level is off refuses the message and starts nothing', async () => {
    const t = await bootPersonal();
    const s = await newSession(t);
    const lv = await t.member('POST', `${b}/ai-level`, { level: 'off' });
    assert.equal(lv.status, 200, lv.text);
    await fs.rm(path.join(fake.dir, 'token.txt'), { force: true });
    const r = await t.member('POST', `${b}/agent/sessions/${s.id}/messages`, { text: 'hello' });
    assert.equal(r.status, 409, r.text);
    assert.equal(r.json.code, 'AI_OFF');
    assert.equal(await fs.stat(path.join(fake.dir, 'token.txt')).then(() => true, () => false), false, 'the CLI was not started');
    assert.equal((await t.member('GET', `${b}/agent/sessions/${s.id}`)).json.messages.length, 0, 'the message was not stored either');
    assert.equal((await t.member('GET', `${b}/agent`)).json.running, null);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------------------------------
// agent-runner.mjs helpers

describe('agent-runner helpers', () => {
  const book = { slug: 'salt-orchard', title: 'Salt Orchard' };
  const ARGS = () => agentArgs({ model: 'opus', mcpConfig: '/tmp/mcp.json', book });

  test('agentArgs: print mode, stream-json, dontAsk, one MCP server only, a fixed tool list and allow list, and no Bash wildcard', () => {
    const a = ARGS();
    const after = (flag) => a[a.indexOf(flag) + 1];
    assert.equal(a[0], '-p');
    assert.equal(after('--output-format'), 'stream-json');
    assert.ok(a.includes('--include-partial-messages'));
    assert.equal(after('--model'), 'opus');
    assert.equal(after('--permission-mode'), 'dontAsk');
    assert.ok(a.includes('--strict-mcp-config'));
    assert.equal(after('--mcp-config'), '/tmp/mcp.json');
    assert.equal(after('--setting-sources'), 'project');
    assert.ok(a.includes('--disable-slash-commands'));
    assert.deepEqual(after('--tools').split(','), ['Read', 'Write', 'Edit', 'Glob', 'Grep', 'Task', 'Bash', 'Skill', 'TodoWrite']);
    const from = a.indexOf('--allowedTools') + 1;
    const allowed = [];
    for (let i = from; i < a.length && !a[i].startsWith('--'); i++) allowed.push(a[i]);
    assert.ok(allowed.includes('mcp__storyforge'));
    assert.ok(allowed.includes('Write(./.work/**)') && allowed.includes('Write(./voice/**)'));
    assert.equal(allowed.includes('Write') || allowed.includes('Edit') || allowed.includes('Write(./**)'), false, 'no unrestricted write');
    assert.equal(allowed.some((x) => x === 'Bash' || x === 'Bash(*)' || x.startsWith('Bash(*') || x.startsWith('Bash(:')), false, 'no Bash wildcard');
    const bash = allowed.filter((x) => x.startsWith('Bash('));
    assert.ok(bash.length >= 1);
    for (const x of bash) assert.match(x, /^Bash\((python3?|py) scripts\/style\/style_checker\.py:\*\)$/);
    assert.equal(allowed.some((x) => /^(WebFetch|WebSearch)/.test(x)), false);
    assert.equal(a.includes('--resume'), false);
    assert.match(after('--append-system-prompt'), /Salt Orchard/);
    assert.equal(a.includes('--dangerously-skip-permissions'), false);
  });

  test('agentArgs: resume only a uuid, and only a known model', () => {
    const a = agentArgs({ model: 'haiku', mcpConfig: 'x', book, resume: SID });
    assert.deepEqual(a.slice(-2), ['--resume', SID]);
    assert.throws(() => agentArgs({ model: 'opus', mcpConfig: 'x', book, resume: '--help' }), /bad session id/);
    assert.throws(() => agentArgs({ model: 'gpt-9', mcpConfig: 'x', book }), /unknown model/);
    assert.match(systemNote(book), /salt-orchard/);
  });

  test('agentEnv keeps what the CLI needs and drops everything else, secrets of the server included', () => {
    const env = agentEnv({ PATH: '/bin', HOME: '/h', USERPROFILE: 'C:\\u', ANTHROPIC_API_KEY: 'sk-x', STORYFORGE_CLAUDE_CLI: '/c', STORYFORGE_KEY: 'secret', DATABASE_URL: 'postgres://x', AWS_SECRET_ACCESS_KEY: 'y', NODE_OPTIONS: '--inspect' });
    assert.equal(env.PATH, '/bin');
    assert.equal(env.HOME, '/h');
    assert.equal(env.USERPROFILE, 'C:\\u');
    assert.equal(env.ANTHROPIC_API_KEY, 'sk-x');
    assert.equal(env.DISABLE_AUTOUPDATER, '1');
    for (const k of ['STORYFORGE_CLAUDE_CLI', 'STORYFORGE_KEY', 'DATABASE_URL', 'AWS_SECRET_ACCESS_KEY', 'NODE_OPTIONS']) assert.equal(k in env, false, k);
  });

  test('agentAvailability: hosted, no CLI, a script wrapper, no engine, ok', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-avail-'));
    await fs.writeFile(path.join(dir, 'CLAUDE.md'), '#');
    const abs = (n) => path.join(dir, n);
    assert.equal((await agentAvailability({ env: { STORYFORGE_CLAUDE_CLI: abs('c.exe') }, shared: true })).code, 'HOSTED');
    assert.equal((await agentAvailability({ env: {}, shared: false })).code, 'CLI_NOT_CONFIGURED');
    assert.equal((await agentAvailability({ env: { STORYFORGE_CLAUDE_CLI: 'claude' }, shared: false })).code, 'CLI_NOT_CONFIGURED');
    assert.equal((await agentAvailability({ env: { STORYFORGE_CLAUDE_CLI: abs('claude.cmd') }, shared: false })).code, 'CLI_WRAPPER');
    assert.equal((await agentAvailability({ env: { STORYFORGE_CLAUDE_CLI: abs('claude.exe'), STORYFORGE_ENGINE_DIR: abs('nope') }, shared: false })).code, 'NO_ENGINE');
    const ok = await agentAvailability({ env: { STORYFORGE_CLAUDE_CLI: abs('claude.exe'), STORYFORGE_ENGINE_DIR: dir }, shared: false });
    assert.deepEqual(ok, { ok: true, cli: abs('claude.exe'), engine: dir });
  });

  test('createEventReader maps stream-json lines to events', () => {
    const events = [];
    const r = createEventReader((e) => events.push(e));
    const line = (o) => r.onLine(JSON.stringify(o));
    r.onLine('not json');
    line({ type: 'system', subtype: 'init', session_id: SID });
    line({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hi' } } });
    line({ type: 'stream_event', parent_tool_use_id: 'toolu_9', event: { type: 'content_block_delta', delta: { type: 'thinking_delta', thinking: 'deep' } } });
    line({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'input_json_delta', partial_json: '{' } } });
    line({ type: 'assistant', message: { content: [{ type: 'text', text: 'ignored' }, { type: 'tool_use', id: 'toolu_1', name: 'Read', input: { file_path: 'rules/README.md' } }] } });
    line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: [{ type: 'text', text: 'abc' }, { type: 'text', text: 'def' }], is_error: true }, { type: 'text', text: 'x' }] } });
    line({ type: 'result', session_id: SID, total_cost_usd: 1 });
    assert.deepEqual(events, [
      { kind: 'session', id: SID },
      { kind: 'text', delta: 'Hi', parent: null },
      { kind: 'thinking', delta: 'deep', parent: 'toolu_9' },
      { kind: 'tool', id: 'toolu_1', name: 'Read', summary: 'rules/README.md', parent: null },
      { kind: 'tool_result', id: 'toolu_1', ok: false, summary: 'abcdef' },
    ]);
    assert.equal(r.state.sessionId, SID);
    assert.equal(r.state.result.total_cost_usd, 1);
  });

  test('toolSummary shortens a tool input to a path, a pattern or the short fields of an MCP call, and never more than 200 characters', () => {
    assert.equal(toolSummary('Read', { file_path: 'a/b.md' }), 'a/b.md');
    assert.equal(toolSummary('Grep', { pattern: 'foo' }), 'foo');
    assert.equal(toolSummary('Bash', { command: 'python scripts/style/style_checker.py x' }), 'python scripts/style/style_checker.py x');
    assert.equal(toolSummary('mcp__storyforge__codex_get_scene', { scene: 's1', body: 'LONG PROSE', text: 'more' }), 'scene=s1');
    assert.equal(toolSummary('Read', null), '');
    assert.equal(toolSummary('TodoWrite', {}), '');
    const long = toolSummary('Read', { file_path: 'x'.repeat(500) });
    assert.equal(long.length, 200);
    assert.ok(long.endsWith('...'));
    assert.equal(toolSummary('Read', { file_path: 'x'.repeat(200) }).length, 200);
  });
});
