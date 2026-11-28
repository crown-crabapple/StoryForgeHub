// codex_export_check: a read tool that asks the server to build an export and returns the check result (never the file). Against a fake `call`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createMcpServer, TOOLS } from '../src/index.mjs';

const BOOK = '/api/v1/books/salt-orchard';

function setup(permissions) {
  const calls = [];
  const call = async (req) => {
    calls.push(req);
    return { status: 200, body: { ok: true, format: 'epub', filename: 'salt-orchard.epub', bytes: 1234, warnings: [], verification: { ok: true, problems: [] }, download: '/api/books/salt-orchard/export?format=epub' } };
  };
  const server = createMcpServer({ call, permissions, serverInfo: { name: 'storyforge', version: '0.1.0' } });
  let n = 0;
  const rpc = (method, params) => server.handle({ jsonrpc: '2.0', id: ++n, method, ...(params === undefined ? {} : { params }) });
  const tool = async (name, args) => (await rpc('tools/call', { name, arguments: { book: 'salt-orchard', ...args } })).result;
  return { calls, rpc, tool };
}

test('codex_export_check is a read tool with read-only annotations and says it does not return the file', async () => {
  const t = TOOLS.find((x) => x.name === 'codex_export_check');
  assert.equal(t.need, 'read');
  assert.equal(t.annotations.readOnlyHint, true);
  assert.match(t.description, /does not return the file/);
  assert.match(t.description, /Export page/);
});

test('codex_export_check maps its arguments onto the export-check query', async () => {
  const { calls, tool } = setup(['read']);
  const r = await tool('codex_export_check', { format: 'epub' });
  assert.equal(r.isError, undefined);
  assert.deepEqual(calls[0], { method: 'GET', path: `${BOOK}/export-check`, query: { format: 'epub' } });
  assert.equal(r.structuredContent.bytes, 1234);
  await tool('codex_export_check', { format: 'pdf', exclude_statuses: ['idea', 'cut'], scene_titles: false, page: 'a4' });
  assert.deepEqual(calls[1].query, { format: 'pdf', excludeStatuses: 'idea,cut', sceneTitles: '0', page: 'a4' });
  await tool('codex_export_check', { format: 'docx', scene_titles: true });
  assert.deepEqual(calls[2].query, { format: 'docx', sceneTitles: '1' });
  assert.equal((await tool('codex_export_check', {})).isError, true, 'format is required');
  assert.equal((await tool('codex_export_check', { format: 'odt' })).isError, true, 'format is an enum');
  assert.equal((await tool('codex_export_check', { format: 'pdf', page: 'a3' })).isError, true, 'page is an enum');
  assert.equal(calls.length, 3, 'bad input made no request');
});
