// The Claude CLI provider (kind 'claude-cli'): a fake `claude` program records what it was given and answers in the CLI's stream-json, so these tests
// never run the real CLI. They check the lock-down (no tools, no MCP, no settings, prompt on stdin, minimal environment), the reply and its failures.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { CLI_BASE_URL, CLI_KIND, cliArgs, cliAvailable, cliCompletion, cliEnv, cliPath, promptOf } from '../src/claude-cli.mjs';
import { discoverCapabilities, localityOf, sendPackage, streamPackage, validateProfileInput } from '../src/index.mjs';

let dir;
let fake;
let script; // the file holding the fake's code; on Windows `fake` is a small launcher .exe that runs it (Windows cannot run shebang scripts, and Node refuses to spawn .cmd files)
let log;
const saved = { ...process.env };

/** A fake CLI: writes its argv, env and stdin to `log`, then answers as `mode` says. */
function writeFake(mode) {
  fs.writeFileSync(
    script,
    `#!${process.execPath}
const fs = require('node:fs');
let input = '';
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', () => {
  fs.writeFileSync(${JSON.stringify(log)}, JSON.stringify({ argv: process.argv.slice(2), env: process.env, cwd: process.cwd(), input }));
  const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
  const mode = ${JSON.stringify(mode)};
  if (mode === 'crash') { process.stderr.write('boom'); process.exit(3); }
  if (mode === 'hang') return setTimeout(() => {}, ${process.platform === 'win32' ? 5000 : 60000}); // on Windows killing the launcher leaves this process behind, so keep it short
  out({ type: 'system', subtype: 'init', tools: [], mcp_servers: [] });
  if (mode === 'error') { out({ type: 'result', is_error: true, result: 'Not logged in' }); process.exit(1); }
  out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Hello ' } } });
  out({ type: 'stream_event', event: { type: 'content_block_delta', delta: { type: 'text_delta', text: 'there.' } } });
  out({ type: 'assistant', message: { model: 'claude-sonnet-x', content: [{ type: 'text', text: 'Hello there.' }] } });
  out({ type: 'result', subtype: 'success', is_error: false, result: 'Hello there.', usage: { input_tokens: 10, cache_read_input_tokens: 5, output_tokens: 3 }, total_cost_usd: 0.001 });
});
`,
  );
  if (process.platform !== 'win32') fs.chmodSync(script, 0o755);
}
const seen = () => JSON.parse(fs.readFileSync(log, 'utf8'));

before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-cli-'));
  if (process.platform === 'win32') {
    // A real Windows `claude` is a native claude.exe. Build an equivalent: it starts node on the fake's script with the same arguments and the same stdio.
    script = path.join(dir, 'claude.cjs');
    fake = path.join(dir, 'claude.exe');
    const src = path.join(dir, 'launcher.cs');
    fs.writeFileSync(
      src,
      `using System; using System.Diagnostics; using System.Text;
class L { static int Main(string[] a) {
  var sb = new StringBuilder("\\"" + ${JSON.stringify(script)} + "\\"");
  foreach (var x in a) sb.Append(" \\"" + x.Replace("\\"", "\\\\\\"") + "\\"");
  var p = new Process(); p.StartInfo.FileName = ${JSON.stringify(process.execPath)}; p.StartInfo.Arguments = sb.ToString(); p.StartInfo.UseShellExecute = false;
  p.Start(); p.WaitForExit(); return p.ExitCode; } }`,
    );
    execFileSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', `/out:${fake}`, src]);
  } else {
    script = path.join(dir, 'claude');
    fake = script;
  }
  log = path.join(dir, 'log.json');
  process.env.STORYFORGE_CLAUDE_CLI = fake;
  process.env.STORYFORGE_DATABASE = 'postgres://secret@db/x';
  process.env.CLAUDE_CODE_OAUTH_TOKEN = 'oauth-token-123456';
});
after(() => {
  for (const k of Object.keys(process.env)) if (!(k in saved)) delete process.env[k];
  Object.assign(process.env, saved);
  fs.rmSync(dir, { recursive: true, force: true });
});

const PROFILE = { kind: CLI_KIND, model: 'sonnet', baseUrl: CLI_BASE_URL };
const STORED = { model: 'sonnet', messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: 'Chapter text here.' }], settings: { temperature: null, maxTokens: null } };

test('availability: only an absolute STORYFORGE_CLAUDE_CLI turns it on', () => {
  assert.equal(cliPath({ STORYFORGE_CLAUDE_CLI: 'claude' }), null);
  assert.equal(cliAvailable({}), false);
  assert.equal(cliAvailable({ STORYFORGE_CLAUDE_CLI: '/usr/bin/claude' }), true);
});

test('lock-down: no tools, no MCP, no settings, no sessions; the model is the last value; --bare only with an API key', () => {
  const a = cliArgs('sonnet', false);
  const at = (flag) => a[a.indexOf(flag) + 1];
  assert.equal(at('--tools'), '');
  assert.equal(at('--setting-sources'), '');
  assert.equal(at('--output-format'), 'stream-json');
  for (const f of ['-p', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands']) assert.ok(a.includes(f), f);
  assert.ok(!a.includes('--mcp-config') && !a.includes('--allowedTools') && !a.includes('--dangerously-skip-permissions'));
  assert.equal(at('--model'), 'sonnet');
  assert.ok(!a.includes('--bare'));
  assert.ok(cliArgs('sonnet', true).includes('--bare'));
});

test('environment: only what the CLI needs; never the database URL or other server settings', () => {
  const env = cliEnv({ PATH: '/bin', HOME: '/home/s', STORYFORGE_DATABASE: 'postgres://x', STORYFORGE_LIBRARY: '/lib', CLAUDE_CODE_OAUTH_TOKEN: 't', SECRET: 'x' });
  assert.deepEqual(Object.keys(env).sort(), ['CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC', 'CLAUDE_CODE_OAUTH_TOKEN', 'DISABLE_AUTOUPDATER', 'DISABLE_TELEMETRY', 'HOME', 'PATH']);
});

test('prompt: one user message as it is; system messages and turns are tagged', () => {
  assert.equal(promptOf([{ role: 'user', content: 'Hi' }]), 'Hi');
  assert.equal(promptOf(STORED.messages), '<instructions>\nBe brief.\n</instructions>\n\n<user>\nChapter text here.\n</user>');
});

test('a run: the book text goes on stdin (never in argv), the reply streams, usage is the CLI\'s own', async () => {
  writeFake('ok');
  const deltas = [];
  const r = await streamPackage(PROFILE, null, STORED, { onDelta: (t) => deltas.push(t) });
  assert.equal(r.ok, true, r.message);
  assert.equal(r.reply, 'Hello there.');
  assert.deepEqual(deltas, ['Hello ', 'there.']);
  assert.equal(r.model, 'claude-sonnet-x');
  assert.deepEqual(r.tokens, { promptTokens: 15, completionTokens: 3, totalTokens: 18, estimated: false });
  const s = seen();
  assert.match(s.input, /Chapter text here\./);
  assert.ok(!s.argv.join(' ').includes('Chapter text here'));
  assert.equal(s.env.STORYFORGE_DATABASE, undefined);
  assert.equal(s.env.CLAUDE_CODE_OAUTH_TOKEN, 'oauth-token-123456');
  assert.equal(s.cwd, path.parse(process.cwd()).root); // the filesystem root: '/' on POSIX, the current drive's root on Windows
  const whole = await sendPackage(PROFILE, null, STORED);
  assert.equal(whole.reply, 'Hello there.');
});

test('failures: the CLI\'s own reason, a crash, a hang (timeout) and a cancel keep no text; secrets are redacted', async () => {
  writeFake('error');
  let r = await sendPackage(PROFILE, null, STORED);
  assert.deepEqual([r.ok, r.code], [false, 'PROVIDER_ERROR']);
  assert.match(r.message, /Not logged in/);
  writeFake('crash');
  r = await sendPackage(PROFILE, null, STORED);
  assert.deepEqual([r.ok, r.code], [false, 'PROVIDER_ERROR']);
  assert.match(r.message, /exit 3.*boom/);
  writeFake('hang');
  r = await cliCompletion(PROFILE, STORED, { timeoutMs: 300 });
  assert.deepEqual([r.ok, r.code], [false, 'TIMEOUT']);
  const ac = new AbortController();
  const p = cliCompletion(PROFILE, STORED, { signal: ac.signal });
  setTimeout(() => ac.abort(), 200);
  r = await p;
  assert.deepEqual([r.ok, r.code], [false, 'ABORTED']);
  assert.equal((await cliCompletion(PROFILE, STORED, { env: {} })).code, 'CLI_NOT_CONFIGURED');
});

test('discovery: the aliases, after one test run shows it is signed in', async () => {
  writeFake('ok');
  const r = await discoverCapabilities(PROFILE, null);
  assert.equal(r.ok, true);
  assert.deepEqual(r.models, ['sonnet', 'opus', 'haiku']);
  assert.equal(r.streaming, true);
  assert.match(seen().input, /Reply with OK\./);
});

test('profiles: a CLI profile is a cloud provider with no key and a safe model; refused when the server does not offer it', () => {
  const ok = validateProfileInput({ name: 'Claude', kind: CLI_KIND, model: 'opus', baseUrl: 'https://evil.example', apiKey: 'sk-x', keyStorage: 'config' });
  assert.equal(ok.ok, true);
  assert.deepEqual([ok.value.baseUrl, ok.value.keyStorage, ok.value.model, ok.apiKey], [CLI_BASE_URL, 'none', 'opus', undefined]);
  assert.equal(localityOf(ok.value.baseUrl), 'cloud');
  assert.equal(validateProfileInput({ name: 'C', kind: CLI_KIND }).value.model, 'sonnet');
  for (const bad of ['--dangerously-skip-permissions', '-p', 'a b', 'x;rm']) assert.equal(validateProfileInput({ name: 'C', kind: CLI_KIND, model: bad }).ok, false, bad);
  const keep = process.env.STORYFORGE_CLAUDE_CLI;
  delete process.env.STORYFORGE_CLAUDE_CLI;
  try {
    assert.equal(validateProfileInput({ name: 'C', kind: CLI_KIND, model: 'sonnet' }).code, 'CLI_NOT_CONFIGURED');
  } finally {
    process.env.STORYFORGE_CLAUDE_CLI = keep;
  }
});
