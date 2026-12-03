// ADR 0017 on the server: the Story Engine agent's writes are marked ai_made and protected from overwriting the author's, new MCP tools (codex_create_event, the wider
// codex_update_event, codex_propose_change, codex_get_changes), `made` run events, Undo this run, Mark as mine, and the author-change digest at the start of a run.
// A fake CLI (a node script; never the real `claude`) starts a run and then sleeps, so the test can use the run's real grant: it reads the token the run was given and calls
// this server's /mcp with it, exactly as the agent would. A normal plugin token is used for the "no change for others" checks.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { isAiOwned, readAiMade } from '../../../packages/format/src/index.mjs';
import { BOOK, SLUG, SCENE, bootPersonal, closeAll, raw, sleep } from './plugin-helpers.mjs';

const SID = '11111111-2222-4333-8444-555555555555';
const FAKE = `
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(n); return i < 0 ? null : argv[i + 1]; };
const cfg = JSON.parse(fs.readFileSync(arg('--mcp-config'), 'utf8')).mcpServers.storyforge;
let prompt = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => { prompt += c; });
process.stdin.on('end', () => fs.writeFileSync(path.join(here, 'prompt.txt'), prompt));
fs.writeFileSync(path.join(here, 'token.txt'), cfg.headers.Authorization.replace(/^Bearer /, ''));
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
out({ type: 'system', subtype: 'init', session_id: '${SID}' });
if (fs.readFileSync(path.join(here, 'mode.txt'), 'utf8').trim() === 'sleep') {
  setInterval(() => {}, 1000);
} else {
  out({ type: 'result', subtype: 'success', is_error: false, session_id: '${SID}', total_cost_usd: 0.01, num_turns: 1, duration_ms: 5, usage: { input_tokens: 1, output_tokens: 1 } });
  setTimeout(() => process.exit(0), 50);
}
`;

const b = `/api/books/${BOOK}`;
const v1 = `/api/v1/books/${BOOK}`;
/** @type {{ dir: string, mode: (m: string) => Promise<void> }} */
let fake;
const saved = {};

before(async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sf-fake-engine-'));
  const engine = path.join(dir, 'engine');
  await fs.mkdir(engine);
  await fs.writeFile(path.join(engine, 'CLAUDE.md'), '# fake engine\n');
  const cli = path.join(dir, 'fake-cli.mjs');
  await fs.writeFile(cli, FAKE);
  fake = { dir, mode: (m) => fs.writeFile(path.join(dir, 'mode.txt'), m) };
  for (const k of ['STORYFORGE_CLAUDE_CLI', 'STORYFORGE_ENGINE_DIR']) saved[k] = process.env[k];
  Object.assign(process.env, { STORYFORGE_CLAUDE_CLI: cli, STORYFORGE_ENGINE_DIR: engine });
});

after(async () => {
  await closeAll();
  for (const [k, v] of Object.entries(saved)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

async function waitFor(fn, what, timeoutMs = 20_000) {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    assert.ok(Date.now() < until, `timed out waiting for ${what}`);
    await sleep(40);
  }
}

/** A server at AI level cowriter (every tool of the engine's grant works). */
async function boot() {
  const t = await bootPersonal();
  assert.equal((await t.member('POST', `${b}/ai-level`, { level: 'cowriter' })).status, 200);
  return t;
}

/**
 * Start an agent run with the fake CLI and hand back its grant: `call` runs one MCP tool with the run's own token, `events()` reads the run's events, `stop()` cancels the run and waits for it to end.
 * @param {any} t @param {{ mode?: 'sleep' | 'finish', text?: string, session?: string }} [o]
 */
async function startRun(t, { mode = 'sleep', text = 'go', session } = {}) {
  await fake.mode(mode);
  await fs.rm(path.join(fake.dir, 'token.txt'), { force: true });
  await fs.rm(path.join(fake.dir, 'prompt.txt'), { force: true });
  const sessionId = session ?? (await t.member('POST', `${b}/agent/sessions`, {})).json.id;
  const sent = await t.member('POST', `${b}/agent/sessions/${sessionId}/messages`, { text });
  assert.equal(sent.status, 202, sent.text);
  const runId = sent.json.run_id;
  const run = {
    id: runId, sessionId,
    prompt: () => waitFor(() => fs.readFile(path.join(fake.dir, 'prompt.txt'), 'utf8').catch(() => null), 'the prompt reaching the CLI'),
    events: async () => (await t.member('GET', `${b}/agent/runs/${runId}/events`)).json.events,
    made: async () => (await run.events()).filter((e) => e.type === 'made'),
    async stop() {
      await t.member('POST', `${b}/agent/runs/${runId}/cancel`, {});
      await waitFor(async () => (await t.member('GET', `${b}/agent/runs/${runId}/events`)).json.done, 'the run to end');
    },
    token: '',
    /** @returns {Promise<{ isError: boolean, text: string, data: any }>} */
    async call(name, args = {}) {
      const r = await raw(t.port, 'POST', '/mcp', { headers: { authorization: `Bearer ${run.token}`, 'content-type': 'application/json' }, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: { book: SLUG, ...args } } } });
      assert.equal(r.status, 200, r.text);
      const res = r.json.result;
      return { isError: res.isError === true, text: res.content?.[0]?.text ?? '', data: res.structuredContent };
    },
  };
  run.token = (await waitFor(() => fs.readFile(path.join(fake.dir, 'token.txt'), 'utf8').catch(() => null), 'the run token')).trim();
  return run;
}

const read = (t, rel) => fs.readFile(path.join(t.root, ...rel.split('/')), 'utf8');
const exists = (t, rel) => fs.stat(path.join(t.root, ...rel.split('/'))).then(() => true, () => false);
const idOf = (text) => /^id: (\S+)$/m.exec(text)?.[1];
const threadPath = (slug) => `planning/threads/${slug}.md`;

describe('the Story Engine grant (ADR 0017)', () => {
  test('the grant carries the canvas permission', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const canvas = await run.call('codex_create_canvas', { title: 'World map' });
      assert.equal(canvas.isError, false, canvas.text);
    } finally {
      await run.stop();
    }
  });

  test('an engine create is marked ai_made with the run id; an update of it keeps the mark with a new hash', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const made = await run.call('codex_create_entry', { type: 'character', name: 'Wren Ashby', body: 'A ferry clerk.' });
      assert.equal(made.isError, false, made.text);
      const text = await read(t, made.data.path);
      assert.equal(readAiMade(text)?.run, run.id);
      assert.equal(isAiOwned(text), true);

      const thread = await run.call('codex_save_ledger_item', { title: 'Who owes Wren', kind: 'promise' });
      assert.equal(thread.isError, false, thread.text);
      const file = threadPath(thread.data.slug);
      const t1 = await read(t, file);
      assert.equal(readAiMade(t1)?.run, run.id);
      const upd = await run.call('codex_save_ledger_item', { slug: thread.data.slug, status: 'planted' });
      assert.equal(upd.isError, false, upd.text);
      const t2 = await read(t, file);
      assert.match(t2, /status: planted/);
      assert.equal(isAiOwned(t2), true);
      assert.notEqual(readAiMade(t2).sha256, readAiMade(t1).sha256);
    } finally {
      await run.stop();
    }
  });

  test('after the author edits an AI-made item the engine is refused (409 AUTHOR_OWNED), the file is unchanged, and the tool says to propose', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const thread = await run.call('codex_save_ledger_item', { title: 'Who owes Wren', kind: 'promise' });
      const file = threadPath(thread.data.slug);
      const id = idOf(await read(t, file));
      // the author changes it in the app
      const edit = await t.member('POST', `${b}/threads/${id}/fields`, { status: 'developed' });
      assert.equal(edit.status, 200, edit.text);
      const mine = await read(t, file);
      assert.equal(isAiOwned(mine), false);
      // over MCP
      const refused = await run.call('codex_save_ledger_item', { slug: thread.data.slug, status: 'paid' });
      assert.equal(refused.isError, true);
      assert.match(refused.text, new RegExp(`thread ${id} belongs to the author \\(they edited it\\)\\. Do not retry the write\\. Propose it instead with codex_propose_edit \\(scene, entry, thread, event\\) or codex_propose_change \\(anything else\\)\\.`));
      assert.equal(await read(t, file), mine, 'unchanged');
      // the v1 answer
      const direct = await raw(t.port, 'POST', `${v1}/ledger/threads/${thread.data.slug}`, { headers: { authorization: `Bearer ${run.token}`, 'content-type': 'application/json' }, body: { status: 'paid' } });
      assert.equal(direct.status, 409, direct.text);
      assert.equal(direct.json.code, 'AUTHOR_OWNED');
      assert.equal(direct.json.path, file);
      assert.equal(direct.json.kind, 'thread');
      assert.equal(direct.json.id, id);
      assert.equal(typeof direct.json.message, 'string');
      assert.equal(await read(t, file), mine, 'still unchanged');
    } finally {
      await run.stop();
    }
  });

  test('items made before the mark existed (no ai_made) are the author\'s: the engine cannot update them, but can create new ones', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const before = await read(t, 'planning/threads/brass-key.md');
      const r = await run.call('codex_save_ledger_item', { slug: 'brass-key', status: 'unresolved' });
      assert.equal(r.isError, true);
      assert.match(r.text, /belongs to the author/);
      assert.equal(await read(t, 'planning/threads/brass-key.md'), before);
      const ok = await run.call('codex_create_entry', { type: 'character', name: 'Another One' });
      assert.equal(ok.isError, false, ok.text);
    } finally {
      await run.stop();
    }
  });

  test('a normal plugin token (no run) is not stamped and not refused', async () => {
    const t = await boot();
    const token = (await t.grant({ plugin: 'plain-plugin', permissions: ['read', 'workspace', 'plan'] })).token;
    const created = await t.plugin(token, 'POST', `${v1}/ledger/threads`, { body: { title: 'Plain thread', kind: 'promise' } });
    assert.equal(created.status, 201, created.text);
    const file = threadPath(created.json.slug);
    assert.equal(readAiMade(await read(t, file)), null, 'no mark');
    // it may change an item the author owns, as before
    const upd = await t.plugin(token, 'POST', `${v1}/ledger/threads/brass-key`, { body: { status: 'unresolved' } });
    assert.equal(upd.status, 200, upd.text);
    assert.match(await read(t, 'planning/threads/brass-key.md'), /status: unresolved/);
  });

  test('Mark as mine drops the mark and nothing else; the engine is then refused; a plugin token cannot call it', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const thread = await run.call('codex_save_ledger_item', { title: 'Mine soon', kind: 'question' });
      const file = threadPath(thread.data.slug);
      const marked = await read(t, file);
      assert.ok(readAiMade(marked));
      const r = await t.member('POST', `${b}/items/mine`, { path: file });
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.changed, true);
      const after = await read(t, file);
      assert.equal(readAiMade(after), null);
      assert.equal(after, marked.replace(/ai_made:\r?\n(?: {2}.*\r?\n)+/, ''), 'only the ai_made block is gone');
      assert.equal((await t.member('POST', `${b}/items/mine`, { path: file })).json.changed, false, 'a second call changes nothing');
      const refused = await run.call('codex_save_ledger_item', { slug: thread.data.slug, status: 'planted' });
      assert.equal(refused.isError, true);
      assert.match(refused.text, /belongs to the author/);
      assert.equal((await t.member('POST', `${b}/items/mine`, { path: 'planning/threads/nope.md' })).status, 404);
      assert.equal((await t.member('POST', `${b}/items/mine`, {})).status, 400);
      // a token cannot reach the app's own route
      assert.notEqual((await raw(t.port, 'POST', `${b}/items/mine`, { headers: { authorization: `Bearer ${run.token}`, 'content-type': 'application/json' }, body: { path: file } })).status, 200);
    } finally {
      await run.stop();
    }
  });
});

describe('the new MCP tools', () => {
  test('codex_create_event makes a marked event with title, order, when, date, characters and scenes', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const r = await run.call('codex_create_event', { title: 'The ferry stops', order: 55, when: 'the night of the storm', date: '1851-03', characters: ['maren-hollis'], locations: ['port-aldine'], scenes: [SCENE] });
      assert.equal(r.isError, false, r.text);
      const text = await read(t, r.data.path);
      assert.match(text, /title: The ferry stops/);
      assert.match(text, /order: 55/);
      assert.match(text, /when: "the night of the storm"/);
      assert.match(text, /characters: \[maren-hollis\]/);
      assert.equal(readAiMade(text)?.run, run.id);
      assert.equal(isAiOwned(text), true);
      // without a plan permission it is refused by the policy
      const token = (await t.grant({ plugin: 'reader', permissions: ['read'] })).token;
      assert.equal((await t.plugin(token, 'POST', `${v1}/timeline/events`, { body: { title: 'No' } })).status, 403);
    } finally {
      await run.stop();
    }
  });

  test('codex_update_event also sets title, order, when, date, characters and locations, and still adds and removes scenes', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const made = await run.call('codex_create_event', { title: 'Draft event' });
      const slug = made.data.slug;
      const r = await run.call('codex_update_event', { event: slug, title: 'Final event', order: 77, when: 'at dawn', date: '1852', characters: ['pell'], locations: ['salt-orchard'] });
      assert.equal(r.isError, false, r.text);
      const text = await read(t, made.data.path);
      assert.match(text, /title: Final event/);
      assert.match(text, /order: 77/);
      assert.match(text, /when: "?at dawn"?/);
      assert.match(text, /date: "?1852"?/);
      assert.match(text, /characters: \[pell\]/);
      assert.match(text, /locations: \[salt-orchard\]/);
      assert.equal(isAiOwned(text), true);
      const add = await run.call('codex_update_event', { event: slug, add: [SCENE] });
      assert.equal(add.isError, false, add.text);
      assert.match(await read(t, made.data.path), new RegExp(SCENE));
      const rm = await run.call('codex_update_event', { event: slug, remove: [SCENE] });
      assert.equal(rm.isError, false, rm.text);
      assert.doesNotMatch(await read(t, made.data.path), new RegExp(SCENE));
      assert.equal((await run.call('codex_update_event', { event: slug })).isError, true, 'give at least one field');
    } finally {
      await run.stop();
    }
  });

  test('codex_propose_change makes a Review task holding the fields as YAML and the reason; nothing else changes', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const flood = await read(t, 'planning/timeline/the-flood.md');
      const r = await run.call('codex_propose_change', { target: idOf(flood), fields: { order: 5, when: 'a week earlier' }, reason: 'The flood must come first.' });
      assert.equal(r.isError, false, r.text);
      assert.equal(await read(t, 'planning/timeline/the-flood.md'), flood, 'the event is untouched');
      const tasks = (await t.member('GET', `${b}/tasks`)).json;
      const list = tasks.tasks ?? tasks;
      const task = list.find((x) => /Story Engine proposes a change to /.test(x.title));
      assert.ok(task, JSON.stringify(list));
      assert.match(task.title, /^Story Engine proposes a change to The spring flood/);
      assert.equal(task.for, 'author');
      const full = (await t.member('GET', `${b}/tasks/${task.id}`)).json;
      const notes = full.notes ?? full.task?.notes ?? '';
      assert.match(notes, /order: 5/);
      assert.match(notes, /when: "a week earlier"/);
      assert.match(notes, /The flood must come first\./);
      assert.match(notes, /Story Engine/);
      // a canvas the engine made, named by its slug
      const canvas = await run.call('codex_create_canvas', { title: 'Plot board' });
      const c = await run.call('codex_propose_change', { target: canvas.data.slug, fields: { title: 'Plot board v2' }, reason: 'Clearer.' });
      assert.equal(c.isError, false, c.text);
      assert.equal((await run.call('codex_propose_change', { target: 'x', fields: {}, reason: 'r' })).isError, true);
    } finally {
      await run.stop();
    }
  });

  test('codex_get_changes lists what the author changed since a time, and leaves the engine\'s own writes out', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      const since = new Date(Date.now() - 1000).toISOString();
      await sleep(30);
      const own = await run.call('codex_save_ledger_item', { title: 'Engine thread', kind: 'promise' });
      assert.equal(own.isError, false, own.text);
      const flood = await read(t, 'planning/timeline/the-flood.md');
      const edit = await t.member('POST', `${b}/events/${idOf(flood)}/fields`, { when: 'much later' });
      assert.equal(edit.status, 200, edit.text);
      const r = await run.call('codex_get_changes', { since });
      assert.equal(r.isError, false, r.text);
      assert.equal(r.data.count, 1, r.text);
      assert.deepEqual([r.data.changes[0].what, r.data.changes[0].kind, r.data.changes[0].id], ['edited', 'event', idOf(flood)]);
      assert.equal((await run.call('codex_get_changes', { since: 'not a time' })).isError, true);
      // a token needs read; without it the route is refused
      const none = (await t.grant({ plugin: 'nothing', permissions: ['propose'] })).token;
      assert.equal((await t.plugin(none, 'GET', `${v1}/changes?since=${encodeURIComponent(since)}`)).status, 403);
    } finally {
      await run.stop();
    }
  });
});

describe('made events', () => {
  test('each engine write, refusal and proposal is one made event, in order, with a kind, id, title, href and op', async () => {
    const t = await boot();
    const run = await startRun(t);
    try {
      await run.call('codex_create_entry', { type: 'character', name: 'Wren Ashby' });
      const thread = await run.call('codex_save_ledger_item', { title: 'Who owes Wren', kind: 'promise' });
      await run.call('codex_save_ledger_item', { slug: thread.data.slug, status: 'planted' });
      assert.equal((await run.call('codex_save_ledger_item', { slug: 'brass-key', status: 'unresolved' })).isError, true);
      const flood = idOf(await read(t, 'planning/timeline/the-flood.md'));
      await run.call('codex_propose_change', { target: flood, fields: { order: 1 }, reason: 'because' });
      const made = await run.made();
      assert.deepEqual(made.map((e) => `${e.kind}:${e.op}`), ['entry:created', 'thread:created', 'thread:updated', 'thread:refused', 'event:proposed']);
      for (const e of made) {
        assert.equal(e.type, 'made');
        assert.deepEqual(Object.keys(e).sort(), ['href', 'id', 'kind', 'op', 'title', 'type']);
        assert.match(e.href, new RegExp(`^/books/${BOOK}`));
      }
      assert.equal(made[0].title, 'Wren Ashby');
      assert.match(made[0].href, /\/codex\?entry=/);
      assert.equal(made[1].id, made[2].id);
      assert.match(made[1].href, /\?view=threads&thread=thread_/);
      assert.equal(made[3].id, 'thread_01S5000000000000000000000T');
      assert.match(made[3].href, /\/queue$/);
      assert.match(made[4].href, /\/queue$/);
      assert.equal(made[4].title, 'The spring flood');
    } finally {
      await run.stop();
    }
  });
});

describe('Undo this run', () => {
  test('undoes every creation of the run end to end (the files go to the trash) and reports the count', async () => {
    const t = await boot();
    const run = await startRun(t);
    const entry = await run.call('codex_create_entry', { type: 'character', name: 'Wren Ashby' });
    const thread = await run.call('codex_save_ledger_item', { title: 'Who owes Wren', kind: 'promise' });
    const canvas = await run.call('codex_create_canvas', { title: 'World map' });
    const event = await run.call('codex_create_event', { title: 'The ferry stops' });
    const files = [entry.data.path, threadPath(thread.data.slug), canvas.data.path, event.data.path];
    for (const f of files) assert.equal(await exists(t, f), true, f);
    // still running: refused
    assert.equal((await t.member('POST', `${b}/agent/runs/${run.id}/undo`, {})).status, 409);
    await run.stop();
    const r = await t.member('POST', `${b}/agent/runs/${run.id}/undo`, {});
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.undone, 4);
    assert.equal(r.json.stopped_at, null);
    for (const f of files) assert.equal(await exists(t, f), false, `${f} is gone`);
    assert.equal((await t.member('POST', `${b}/agent/runs/nope/undo`, {})).status, 404);
    // a second undo finds nothing left
    assert.equal((await t.member('POST', `${b}/agent/runs/${run.id}/undo`, {})).json.undone, 0);
  });

  test('stops at the item the author has edited since and leaves it and everything older alone', async () => {
    const t = await boot();
    const run = await startRun(t);
    const older = await run.call('codex_create_entry', { type: 'character', name: 'Older One' });
    const middle = await run.call('codex_save_ledger_item', { title: 'Middle thread', kind: 'promise' });
    const newer = await run.call('codex_create_event', { title: 'Newest event' });
    await run.stop();
    // the author edits the middle thread
    const id = idOf(await read(t, threadPath(middle.data.slug)));
    assert.equal((await t.member('POST', `${b}/threads/${id}/fields`, { status: 'developed' })).status, 200);
    const r = await t.member('POST', `${b}/agent/runs/${run.id}/undo`, {});
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.undone, 1, 'only the newer event');
    assert.ok(r.json.stopped_at, 'it says where it stopped');
    assert.equal(await exists(t, newer.data.path), false);
    assert.equal(await exists(t, threadPath(middle.data.slug)), true);
    assert.equal(await exists(t, older.data.path), true, 'older work is left alone');
  });

  test('a finished run keeps its grant id in the run record (what Undo this run looks up)', async () => {
    const t = await boot();
    const run = await startRun(t, { mode: 'finish' });
    await waitFor(async () => (await t.member('GET', `${b}/agent/runs/${run.id}/events`)).json.done, 'the run');
    const rows = (await t.member('GET', `${b}/agent/runs`)).json.runs;
    assert.ok(rows.find((x) => x.id === run.id)?.grant_id, 'the run row keeps its grant id');
  });
});

describe('the author-change digest', () => {
  test('no earlier run: the prompt is the message as typed', async () => {
    const t = await boot();
    const run = await startRun(t, { mode: 'finish', text: 'Start the story.' });
    assert.equal(await run.prompt(), 'Start the story.');
  });

  test('an author edit after a finished run puts the Author changes block in front of the message, and the chat keeps the message alone', async () => {
    const t = await boot();
    const first = await startRun(t, { mode: 'finish', text: 'First message' });
    await waitFor(async () => (await t.member('GET', `${b}/agent/runs/${first.id}/events`)).json.done, 'the first run');
    await waitFor(async () => (await t.member('GET', `${b}/agent/runs`)).json.runs.find((x) => x.id === first.id)?.ended_at, 'the run record');
    // nothing changed since: still no block
    const quiet = await startRun(t, { mode: 'finish', text: 'Second message', session: first.sessionId });
    assert.equal(await quiet.prompt(), 'Second message');
    await waitFor(async () => (await t.member('GET', `${b}/agent/runs/${quiet.id}/events`)).json.done, 'the second run');
    await waitFor(async () => (await t.member('GET', `${b}/agent/runs`)).json.runs.find((x) => x.id === quiet.id)?.ended_at, 'the second run record');
    await sleep(20);
    // the author edits an event
    const flood = idOf(await read(t, 'planning/timeline/the-flood.md'));
    assert.equal((await t.member('POST', `${b}/events/${flood}/fields`, { when: 'much later' })).status, 200);
    const third = await startRun(t, { mode: 'finish', text: 'Third message', session: first.sessionId });
    const prompt = await third.prompt();
    assert.match(prompt, /^Author changes since the last run \(1\):\n- edited event event_\S+ "The spring flood"\n\nThird message$/);
    await waitFor(async () => (await t.member('GET', `${b}/agent/runs/${third.id}/events`)).json.done, 'the third run');
    const session = (await t.member('GET', `${b}/agent/sessions/${first.sessionId}`)).json;
    const users = session.messages.filter((m) => m.role === 'user').map((m) => m.text);
    assert.deepEqual(users, ['First message', 'Second message', 'Third message'], 'the chat holds only what the author typed');
  });
});

describe('hrefOf: where each kind of made item opens in the web app', () => {
  const b = '/books/book_1';
  test('plan items open the Plan tab on the view that shows them, with their slug', async () => {
    const { hrefOf } = await import('../src/api-v1.mjs');
    assert.equal(hrefOf('book_1', 'structure', 'structure_1', 'main-three-act'), `${b}/plan?view=structure&structure=main-three-act`);
    assert.equal(hrefOf('book_1', 'arc', 'arc_1', 'maren-hollis'), `${b}/plan?view=arcs&arc=maren-hollis`);
    assert.equal(hrefOf('book_1', 'relationship', 'rel_1', 'maren-and-pell'), `${b}/plan?view=arcs&relationship=maren-and-pell`);
    assert.equal(hrefOf('book_1', 'clue', 'clue_1', 'sea-gate-key'), `${b}/plan?view=clues&clue=sea-gate-key`);
    assert.equal(hrefOf('book_1', 'synopsis', 'syn_1', 'one-page'), `${b}/plan?view=synopsis&synopsis=one-page`);
    assert.equal(hrefOf('book_1', 'canvas', 'world-map', 'world-map'), `${b}/plan?canvas=world-map`);
    assert.equal(hrefOf('book_1', 'event', 'event_1', 'the-flood'), `${b}/timeline?event=event_1`);
    assert.equal(hrefOf('book_1', 'scene', 'scene_1', 's'), `${b}?scene=scene_1`);
  });
});
