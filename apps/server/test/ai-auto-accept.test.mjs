// Book settings -> AI approval: `ai.auto_accept` in book.md. On, a proposal from an AI connection is accepted at once; off (the default) it waits for the author.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { withAiSetting } from '../../../packages/core/src/fs-writes.mjs';
import { BOOK, SCENE, SLUG, bootPersonal, closeAll, sceneBytes } from './plugin-helpers.mjs';

after(closeAll);

test('withAiSetting sets and removes auto_accept next to level, leaving the rest of the front matter', () => {
  const text = '---\nid: x\n# keep me\npreferences:\n  ai:\n    level: advisor\n---\nBody\n';
  const on = withAiSetting(Buffer.from(text), 'auto_accept', true);
  assert.equal(on.ok, true);
  assert.match(on.buf.toString(), /level: advisor\n\s+auto_accept: true/);
  assert.match(on.buf.toString(), /# keep me/);
  const off = withAiSetting(on.buf, 'auto_accept', null);
  assert.equal(off.buf.toString(), text);
  const fresh = withAiSetting(Buffer.from('---\nid: x\n---\nB\n'), 'auto_accept', false);
  assert.match(fresh.buf.toString(), /preferences:\n\s+ai:\n\s+auto_accept: false/);
});

test('the route saves the setting in book.md; bad values are refused', async () => {
  const t = await bootPersonal();
  for (const body of [{ auto_accept: 'yes' }, { auto_accept: true, scope: 'shelf' }, {}]) assert.equal((await t.member('POST', `/api/books/${BOOK}/ai-auto-accept`, body)).status, 400, JSON.stringify(body));
  const before = await t.member('GET', `/api/preferences?book=${BOOK}`);
  assert.equal(before.json.effective.ai.auto_accept, false, 'off unless set');
  const r = await t.member('POST', `/api/books/${BOOK}/ai-auto-accept`, { auto_accept: true });
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json, { ok: true, auto_accept: true, scope: 'book' });
  const now = await t.member('GET', `/api/preferences?book=${BOOK}`);
  assert.equal(now.json.effective.ai.auto_accept, true);
  assert.equal(now.json.sources['ai.auto_accept'], 'book');
  const diags = await t.member('GET', `/api/books/${BOOK}/diagnostics`);
  assert.deepEqual(diags.json.filter((d) => d.severity === 'error'), [], 'book.md still validates');
});

test('with auto-accept on, a proposal is applied at once and says so; off, it stays pending and the scene is unchanged', async () => {
  const t = await bootPersonal();
  const { token } = await t.grant({ permissions: ['read', 'propose'] });
  const scene = (await t.plugin(token, 'GET', `/api/v1/books/${SLUG}/scenes/${SCENE}`)).json;
  const original = (await sceneBytes(t.root)).toString('utf8');
  const at = scene.body.indexOf('ferry');
  assert.ok(at > 0);

  const pending = await t.plugin(token, 'POST', `/api/v1/books/${SLUG}/proposals`, { body: { target: SCENE, hunks: [{ from: at, to: at + 5, replacement: 'boat' }] } });
  assert.equal(pending.status, 201, pending.text);
  assert.equal(pending.json.auto_accepted, undefined);
  assert.equal(pending.json.suggestion.hunks[0].status, 'pending');
  assert.equal((await sceneBytes(t.root)).toString('utf8'), original);
  assert.equal((await t.member('POST', `/api/books/${BOOK}/suggestions/${pending.json.suggestion.id}`, { decision: 'decline' })).status, 200);

  assert.equal((await t.member('POST', `/api/books/${BOOK}/ai-auto-accept`, { auto_accept: true })).status, 200);
  const auto = await t.plugin(token, 'POST', `/api/v1/books/${SLUG}/proposals`, { body: { target: SCENE, hunks: [{ from: at, to: at + 5, replacement: 'boat' }] } });
  assert.equal(auto.status, 201, auto.text);
  assert.equal(auto.json.auto_accepted, true);
  assert.equal(auto.json.suggestion.hunks[0].status, 'accepted');
  const after = (await sceneBytes(t.root)).toString('utf8');
  assert.notEqual(after, original);
  assert.ok(after.includes('boat'));
  const open = await t.member('GET', `/api/books/${BOOK}/suggestions?state=open`);
  assert.equal(open.json.suggestions.length, 0, 'nothing waits in the queue');
});
