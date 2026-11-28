// GET /api/v1/books/:b/export-check (and codex_export_check over POST /mcp): builds the export on the server, answers name, size, warnings and verification, never the file.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { v1RouteOf } from '../src/api-v1.mjs';
import { decidePlugin } from '../src/plugin-policy.mjs';
import { BOOK, SLUG, bootPersonal, closeAll } from './plugin-helpers.mjs';

after(closeAll);

const base = `/api/v1/books/${BOOK}`;

test('the policy: export-check needs read at any level; no other verb reaches it', () => {
  const grant = (permissions) => ({ id: 'g1', plugin: 'p', permissions, books: 'all' });
  const slugOf = (x) => (x === BOOK || x === SLUG ? SLUG : null);
  const d = decidePlugin(grant(['read']), 'GET', `${base}/export-check`, slugOf);
  assert.deepEqual([d.ok, d.need, d.level], [true, 'read', 'off']);
  assert.equal(decidePlugin(grant(['read', 'propose', 'workspace']), 'POST', `${base}/export-check`, slugOf).ok, false);
  assert.equal(v1RouteOf('GET', `${base}/export-check`), 'export-check');
});

test('a plugin gets the check for markdown: ok, a size, a download path and no file content', async () => {
  const t = await bootPersonal();
  const { token } = await t.grant({ plugin: 'checker', permissions: ['read'] });
  const r = await t.plugin(token, 'GET', `${base}/export-check?format=markdown`);
  assert.equal(r.status, 200, r.text);
  assert.equal(r.json.ok, true);
  assert.equal(r.json.format, 'markdown');
  assert.equal(r.json.filename, `${SLUG}.md`);
  assert.ok(Number.isInteger(r.json.bytes) && r.json.bytes > 0);
  assert.ok(Array.isArray(r.json.warnings));
  assert.equal(r.json.verification.ok, true);
  assert.equal(r.json.download, `/api/books/${SLUG}/export?format=markdown`);
  assert.deepEqual(Object.keys(r.json).sort(), ['bytes', 'download', 'filename', 'format', 'mime', 'ok', 'verification', 'warnings']);
  assert.ok(r.text.length < 2000, 'the answer is a small report, not the manuscript');
  const epub = await t.plugin(token, 'GET', `${base}/export-check?format=epub&sceneTitles=1&excludeStatuses=idea`);
  assert.equal(epub.status, 200, epub.text);
  assert.equal(epub.json.filename, `${SLUG}.epub`);
});

test('bad parameters are 400; a book the token was not granted is refused', async () => {
  const t = await bootPersonal();
  const { token } = await t.grant({ plugin: 'checker', permissions: ['read'] });
  for (const q of ['', '?format=odt', '?format=pdf&page=a3', '?format=pdf&sceneTitles=2', '?format=pdf&excludeStatuses=a;b']) {
    const r = await t.plugin(token, 'GET', `${base}/export-check${q}`);
    assert.equal(r.status, 400, `${q}: ${r.text}`);
  }
  assert.equal((await t.plugin(token, 'GET', '/api/v1/books/nope/export-check?format=markdown')).status, 403);
});

test('codex_export_check over POST /mcp returns the check result', async () => {
  const t = await bootPersonal();
  const { token } = await t.grant({ plugin: 'mcp', permissions: ['read'] });
  const r = await t.plugin(token, 'POST', '/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'codex_export_check', arguments: { book: SLUG, format: 'markdown' } } } });
  assert.equal(r.status, 200, r.text);
  const sc = r.json.result.structuredContent;
  assert.equal(sc.ok, true);
  assert.ok(sc.bytes > 0);
});
