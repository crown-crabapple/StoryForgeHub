// Story Engine session routes: GET /api/books/:b/engine and POST /api/books/:b/engine/gate (not on /api/v1).
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { WRITE_CLASSES } from '../src/policy.mjs';
import { matchWriteRoute } from '../src/router.mjs';
import { BOOK, bootPersonal, closeAll } from './plugin-helpers.mjs';

after(closeAll);

const app = `/api/books/${BOOK}`;
const STATE = 'workspace/pipeline-state';
const doc = async (t, addr) => (await t.member('GET', `${app}/workspace/docs?path=${encodeURIComponent(addr)}`)).json;
const today = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
};

test('GET engine: no setup gives set_up false and the stage list; setup gives the state, its sha and no reports', async () => {
  const t = await bootPersonal();
  const bare = await t.member('GET', `${app}/engine`);
  assert.equal(bare.status, 200, bare.text);
  assert.deepEqual(Object.keys(bare.json).sort(), ['reports', 'set_up', 'stages', 'state', 'state_problem', 'state_sha256']);
  assert.equal(bare.json.set_up, false);
  assert.equal(bare.json.state, null);
  assert.equal(bare.json.state_sha256, null);
  assert.equal(bare.json.state_problem, null);
  assert.deepEqual(bare.json.reports, []);
  assert.equal(bare.json.stages.length, 14);
  assert.deepEqual(bare.json.stages[0], { id: 'S0', label: 'Author & voice', gate: true });
  assert.deepEqual(bare.json.stages.filter((s) => !s.gate).map((s) => s.id), ['S4', 'S5', 'S6']);
  assert.equal((await t.member('GET', '/api/books/book_NOPE/engine')).status, 404);

  assert.equal((await t.member('POST', `${app}/workspace/setup`, { profile: 'engine' })).status, 201);
  const r = await t.member('GET', `${app}/engine`);
  assert.equal(r.json.set_up, true);
  assert.equal(r.json.state_problem, null);
  assert.equal(r.json.state.stage, 'S0');
  assert.deepEqual(r.json.state.confirmed, []);
  assert.deepEqual(r.json.state.history, []);
  assert.equal(r.json.state_sha256, (await doc(t, STATE)).sha256);
  assert.deepEqual(r.json.reports, []);
});

test('POST engine/gate: confirm then revert, sha chaining, Undo journal, and the refusals', async () => {
  const t = await bootPersonal();
  const body = { stage: 'S0', action: 'confirm', base_sha256: 'x'.repeat(64) };
  assert.equal((await t.member('POST', `${app}/engine/gate`, body)).status, 404, 'not set up');
  await t.member('POST', `${app}/workspace/setup`, { profile: 'engine' });
  const sha0 = (await doc(t, STATE)).sha256;

  assert.equal((await t.member('POST', `${app}/engine/gate`, { stage: 'S0', action: 'confirm' })).status, 400, 'base required');
  assert.equal((await t.member('POST', `${app}/engine/gate`, { stage: 'S0', action: 'bad', base_sha256: sha0 })).status, 400);
  assert.equal((await t.member('POST', `${app}/engine/gate`, { stage: 5, action: 'confirm', base_sha256: sha0 })).status, 400);
  const nongate = await t.member('POST', `${app}/engine/gate`, { stage: 'S4', action: 'confirm', base_sha256: sha0 });
  assert.equal(nongate.status, 400);
  assert.equal(nongate.json.code, 'NOT_GATE');
  assert.equal((await t.member('POST', `${app}/engine/gate`, { stage: 'S1', action: 'revert', base_sha256: sha0 })).json.code, 'NOT_CONFIRMED');
  assert.equal((await doc(t, STATE)).sha256, sha0, 'refusals write nothing');

  const c0 = await t.member('POST', `${app}/engine/gate`, { stage: 'S0', action: 'confirm', base_sha256: sha0, note: 'voice done' });
  assert.equal(c0.status, 200, c0.text);
  assert.equal(c0.json.ok, true);
  assert.equal(typeof c0.json.opId, 'string');
  assert.deepEqual(c0.json.state.confirmed, ['S0']);
  assert.deepEqual(c0.json.state.history, [{ stage: 'S0', action: 'confirmed', date: today(), by: 'author', note: 'voice done' }]);
  assert.equal(c0.json.state_sha256, (await doc(t, STATE)).sha256);
  assert.notEqual(c0.json.state_sha256, sha0);

  const again = await t.member('POST', `${app}/engine/gate`, { stage: 'S0', action: 'confirm', base_sha256: c0.json.state_sha256 });
  assert.equal(again.status, 400);
  assert.equal(again.json.code, 'ALREADY');

  const stale = await t.member('POST', `${app}/engine/gate`, { stage: 'S1', action: 'confirm', base_sha256: sha0 });
  assert.equal(stale.status, 409);
  assert.equal(stale.json.error, 'conflict');
  assert.equal(stale.json.code, 'CONFLICT');
  assert.equal(stale.json.current.sha256, c0.json.state_sha256);

  const c1 = await t.member('POST', `${app}/engine/gate`, { stage: 'S1', action: 'confirm', base_sha256: c0.json.state_sha256 });
  assert.equal(c1.status, 200, c1.text);
  assert.deepEqual(c1.json.state.confirmed, ['S0', 'S1']);
  const rev = await t.member('POST', `${app}/engine/gate`, { stage: 'S0', action: 'revert', base_sha256: c1.json.state_sha256 });
  assert.equal(rev.status, 200, rev.text);
  assert.deepEqual(rev.json.state.confirmed, []);
  assert.deepEqual(rev.json.state.history.map((h) => [h.stage, h.action]), [['S0', 'confirmed'], ['S1', 'confirmed'], ['S0', 'reverted']]);
  const get = await t.member('GET', `${app}/engine`);
  assert.equal(get.json.state_sha256, rev.json.state_sha256);
  assert.deepEqual(get.json.state, rev.json.state);

  // the rest of the doc (everything outside the yaml fence) is what setup wrote
  const text = (await doc(t, STATE)).body;
  assert.ok(text.startsWith('# Pipeline state'));
  assert.match(text, /Stage ids:\nS0 Author & voice/);
});

test('GET engine: report docs under development/ show with their headers, newest first; plain docs and other folders do not', async () => {
  const t = await bootPersonal();
  await t.member('POST', `${app}/workspace/setup`, { profile: 'engine' });
  const hdr = (o) => `---\nreport: ${o.report}\nbook: ${BOOK}\nchapter: ${o.chapter}\nverdict: ${o.verdict}\nblocking: ${o.blocking}\nwarnings: ${o.warnings ?? 0}\nquestions: 0\niteration: 1\n---\n\n# Report\n`;
  const save = (path, title, body) => t.member('POST', `${app}/workspace/docs`, { path, title, body });
  assert.equal((await save('development/revision/cycle-1/reader-report', 'Reader report', hdr({ report: 'reader', chapter: '03', verdict: 'FAIL', blocking: 2, warnings: 1 }))).status, 201);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal((await save('development/plan-check', 'Inconsistent', hdr({ report: 'plan', chapter: 'n/a', verdict: 'FAIL', blocking: 0 }))).status, 201);
  assert.equal((await save('development/notes', 'Plain notes', '# Notes, no header\n')).status, 201);
  assert.equal((await save('development/headless', 'Dashes only', '---\ntitle: nothing\n---\n\ntext\n')).status, 201);
  assert.equal((await save('workspace/other-notes', 'Other', hdr({ report: 'style', chapter: '01', verdict: 'PASS', blocking: 0 }))).status, 201);

  const r = await t.member('GET', `${app}/engine`);
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.reports.map((x) => x.path), ['development/plan-check', 'development/revision/cycle-1/reader-report']);
  const reader = r.json.reports[1];
  assert.deepEqual(Object.keys(reader).sort(), ['header', 'path', 'problem', 'title', 'updated_at']);
  assert.equal(reader.title, 'Reader report');
  assert.equal(reader.problem, null);
  assert.deepEqual(reader.header, { report: 'reader', book: BOOK, chapter: '03', verdict: 'FAIL', blocking: 2, warnings: 1, questions: 0, iteration: 1 });
  assert.match(reader.updated_at, /^\d{4}-\d\d-\d\dT/);
  assert.match(r.json.reports[0].problem, /FAIL with no blocking/);
  assert.equal(r.json.reports[0].header.report, 'plan');
});

test('routing and policy: engine/gate is a workspace write route, GET is not a write route, no v1 route', async () => {
  assert.equal(WRITE_CLASSES['workspace-engine-gate'], 'write');
  assert.equal(matchWriteRoute('POST', `${app}/engine/gate`)?.route, 'workspace-engine-gate');
  assert.equal(matchWriteRoute('GET', `${app}/engine`) ?? undefined, undefined);
  assert.equal(matchWriteRoute('POST', `${app}/engine`) ?? undefined, undefined);
  const t = await bootPersonal();
  await t.member('POST', `${app}/workspace/setup`, { profile: 'engine' });
  const sha = (await doc(t, STATE)).sha256;
  assert.equal((await t.member('PUT', '/api/profile', { modules: { workspace: false } })).status, 200);
  const off = await t.member('POST', `${app}/engine/gate`, { stage: 'S0', action: 'confirm', base_sha256: sha });
  assert.equal(off.status, 403);
  assert.equal(off.json.code, 'MODULE_OFF');
  assert.equal((await t.member('GET', `/api/v1/books/salt-orchard/engine`)).status === 200, false);
});
