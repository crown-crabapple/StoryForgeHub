// v3 Phase 3 (ADR 0008): the two additive reads behind StoryRef,
//   GET /api/books/:b/outlinks/:id      the link rows that start at an object (the other direction of backlinks)
//   GET /api/books/:b/refs?ids=<kind>:<id>,...   compact summaries for up to 50 StoryRefs, in request order
// Both live under /api/books/:b/, so shared mode treats them as member-only, book-scoped reads that a share link never reaches (no policy change).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createFsRepository } from '../../../packages/core/src/index.mjs';
import { handleApi } from '../src/router.mjs';
import { classifyRead } from '../src/policy.mjs';
import { copyFixture, request, snapshot } from './helpers.mjs';
import { BOOK, KEY, LOWTIDE, closeAll, freshBook, send } from './move-helpers.mjs';
import { BOOK as SBOOK, OTHER_BOOK, boot, closeAll as closeShared } from './shared-helpers.mjs';

after(async () => {
  await closeAll();
  await closeShared();
});

const ARRIVAL = 'scene_01S50000000000000000000002';
const ARCHIVED_SCENE = 'scene_01S50000000000000000000007';
const MAREN = 'entry_01S5000000000000000000000G';
const PORT_ALDINE = 'entry_01S5000000000000000000000N';
const TOBIN = 'entry_01S5000000000000000000000J';
const THREAD = 'thread_01S5000000000000000000000T';
const EVENT = 'event_01S5000000000000000000000W';
const NOTE = 'note_01S50000000000000000000011';
const GONE = 'scene_01S5ZZZZZZZZZZZZZZZZZZZZZZ';
const u = (...p) => `/api/books/${BOOK}/${p.join('/')}`;
const refsUrl = (...ids) => `${u('refs')}?ids=${ids.map(encodeURIComponent).join(',')}`;
const get = (port, url) => send(port, 'GET', url);

/** A library root with the index built, a server over it, and one object of every kind the fixture lacks (task, suggestion, canvas). */
async function world() {
  const t = await freshBook();
  await t.repo.rebuildIndex(BOOK);
  const task = await send(t.port, 'POST', u('tasks'), { body: { title: 'Fix the <b>ferry</b> times', notes: 'The ferry runs **twice** a day, [[tobin-reyes]] says once.\n\nSecond paragraph.', targets: [{ id: ARRIVAL }] } });
  assert.equal(task.status, 201, task.text);
  const scene = (await get(t.port, u('scenes', ARRIVAL))).json;
  const needle = 'half under water';
  const from = scene.body.indexOf(needle);
  const sug = await send(t.port, 'POST', u('suggestions'), { body: { target: ARRIVAL, proposedRange: { from, to: from + needle.length, replacement: 'waist-deep in water' }, rationale: 'Sharper image.\n\nMore.' } });
  assert.equal(sug.status, 201, sug.text);
  const canvas = await send(t.port, 'POST', u('canvases'), { body: { title: 'Neon Shadows' } });
  assert.equal(canvas.status, 201, canvas.text);
  const board = (await get(t.port, u('canvases', 'neon-shadows'))).json;
  const saved = await send(t.port, 'PUT', u('canvases', 'neon-shadows'), {
    body: { canvas: { ...board.canvas, nodes: [{ id: 'n1', type: 'text', text: 'a', x: 0, y: 0, width: 100, height: 60 }, { id: 'n2', type: 'text', text: 'b', x: 200, y: 0, width: 100, height: 60 }] }, base_sha256: board.sha256 },
  });
  assert.equal(saved.status, 200, saved.text);
  const spare = await send(t.port, 'POST', u('canvases'), { body: { title: 'Old Board' } });
  assert.equal(spare.status, 201, spare.text);
  assert.equal((await send(t.port, 'POST', u('canvases', 'old-board', 'archive'), { body: {} })).status, 200);
  return { ...t, ids: { task: task.json.id, suggestion: sug.json.id } };
}

/** Every string anywhere in a JSON value. */
const strings = (v) => (typeof v === 'string' ? [v] : Array.isArray(v) ? v.flatMap(strings) : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
const noAbsolutePaths = (json, root, label) => {
  const text = JSON.stringify(json);
  assert.ok(!text.includes(root) && !text.includes(root.split('\\').join('/')) && !text.includes(root.split('\\').join('\\\\')), `${label}: the library root leaked`);
  for (const s of strings(json)) {
    assert.ok(!/^[A-Za-z]:[\\/]/.test(s) && !/[\s"'(][A-Za-z]:[\\/]/.test(s), `${label}: a drive-letter path: ${s}`);
    assert.ok(!s.startsWith('/') && !s.startsWith('\\\\'), `${label}: a rooted path: ${s}`);
  }
};

test('outlinks: a scene lists its wiki-links and front-matter references, with the target kind and title', async () => {
  const { port } = await world();
  const r = await get(port, u('outlinks', ARRIVAL));
  assert.equal(r.status, 200, r.text);
  assert.ok(Array.isArray(r.json) && r.json.length > 0, r.text);
  for (const row of r.json) {
    assert.deepEqual(Object.keys(row).sort(), ['location', 'raw', 'resolution', 'src_id', 'src_kind', 'src_path', 'src_title', 'target_id', 'target_kind', 'target_title']);
    assert.equal(row.src_id, ARRIVAL);
    assert.equal(row.src_kind, 'scene');
    assert.equal(row.src_title, 'Arrival');
    assert.match(row.src_path, /^manuscript\/act-01-low-water\/ch-001-the-drowned-rows\/0010-arrival\.md$/, 'library-relative, as backlinks gives it');
  }
  const isBody = (x) => /^line \d+$/.test(x.location);
  assert.deepEqual(r.json.filter(isBody).map((x) => [x.location, x.raw, x.target_title]), [['line 15', 'tobin-reyes', 'Tobin Reyes'], ['line 19', 'salt-orchard', 'The Salt Orchard']], 'the wiki-links of the body');
  assert.deepEqual(r.json.filter((x) => !isBody(x)).map((x) => x.location), ['pov', 'characters[0]', 'characters[1]', 'locations[0]', 'locations[1]', 'events[0]'], 'front-matter references');
  const port1 = r.json.find((x) => x.target_id === PORT_ALDINE);
  assert.ok(port1, r.text);
  assert.equal(port1.target_kind, 'entry');
  assert.equal(port1.target_title, 'Port Aldine');
  assert.equal(port1.resolution, 'ok');
  assert.ok(r.json.some((x) => x.target_id === MAREN && x.location === 'pov'), 'the pov reference in the front matter');
  assert.equal(r.json.find((x) => x.target_kind === 'event')?.target_title, 'Maren returns', 'an event target carries its title');
});

test('outlinks and backlinks are symmetric on a pair, and an object with no links answers []', async () => {
  const { port } = await world();
  const out = (await get(port, u('outlinks', ARRIVAL))).json;
  const toPort = out.filter((x) => x.target_id === PORT_ALDINE);
  assert.ok(toPort.length > 0);
  const back = (await get(port, u('backlinks', PORT_ALDINE))).json.filter((x) => x.src_id === ARRIVAL);
  const core = (x) => ({ src_id: x.src_id, src_path: x.src_path, location: x.location, raw: x.raw, target_id: x.target_id, resolution: x.resolution });
  assert.deepEqual(toPort.map(core), back.map(core));
  // every outlink row of the scene is a backlink row of its target (for the targets the index resolved)
  for (const row of out.filter((x) => x.target_id)) {
    const b = (await get(port, u('backlinks', row.target_id))).json;
    assert.ok(b.some((x) => x.src_id === ARRIVAL && x.location === row.location && x.raw === row.raw), `${row.target_id} ${row.raw}`);
  }
  const none = await get(port, u('outlinks', 'entry_00000000000000000000000000'));
  assert.equal(none.status, 200);
  assert.deepEqual(none.json, []);
});

test('outlinks: no index yet is 503 index_not_ready, an unknown book 404, an extra segment 404, and the book id is never trusted for a path', async () => {
  const notReady = { getOutlinks: async () => { throw Object.assign(new Error('index is not ready (missing)'), { code: 'INDEX_NOT_READY' }); } };
  const r = await handleApi(/** @type {any} */ (notReady), `/api/books/${BOOK}/outlinks/${ARRIVAL}`);
  assert.deepEqual(r, { status: 503, body: { error: 'index_not_ready' } });
  const { port } = await freshBook();
  assert.equal((await get(port, `/api/books/book_NOPE/outlinks/${ARRIVAL}`)).status, 404);
  assert.equal((await get(port, u('outlinks', ARRIVAL, 'x'))).status, 404);
  assert.equal((await get(port, u('outlinks'))).status, 404);
});

test('refs: every kind resolves, in request order, with a compact summary and facts', async () => {
  const { port, root, ids } = await world();
  const asked = [
    `scene:${ARRIVAL}`, `entry:${MAREN}`, `thread:${THREAD}`, `event:${EVENT}`, `note:${NOTE}`, 'canvas:neon-shadows', `task:${ids.task}`, `suggestion:${ids.suggestion}`,
  ];
  const r = await get(port, refsUrl(...asked));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(Object.keys(r.json), ['refs']);
  assert.deepEqual(r.json.refs.map((x) => x.ref), asked, 'request order');
  const by = Object.fromEntries(r.json.refs.map((x) => [x.kind, x]));
  for (const x of r.json.refs) {
    assert.equal(x.state, 'ok', x.ref);
    assert.equal(typeof x.title, 'string');
    assert.equal(typeof x.summary, 'string');
    assert.ok(x.summary.length <= 300, x.ref);
    assert.ok(!/<[a-z/][^>]*>/i.test(JSON.stringify([x.title, x.summary])), `${x.ref}: no HTML`);
    assert.ok(x.facts === undefined || (x.facts && typeof x.facts === 'object' && !Array.isArray(x.facts)), x.ref);
  }
  assert.equal(by.scene.id, ARRIVAL);
  assert.equal(by.scene.title, 'Arrival');
  assert.equal(by.scene.facts.status, 'drafting');
  assert.equal(by.scene.facts.pov, 'maren-hollis');
  assert.ok(by.scene.summary.length > 0 && !/\[\[|\*\*/.test(by.scene.summary), `plain text: ${by.scene.summary}`);
  assert.equal(by.entry.title, 'Maren Hollis');
  assert.equal(by.entry.facts.type, 'character');
  assert.equal(by.entry.facts.status, 'canon');
  assert.equal(by.thread.title, 'The brass key');
  assert.equal(by.thread.facts.status, 'paid');
  assert.equal(by.event.title, 'The spring flood');
  assert.equal(by.event.facts.when, 'Spring, year 0');
  assert.equal(by.note.title, 'Tidal ranges on the coast');
  assert.match(by.note.summary, /^Spring tides here reach four metres/);
  assert.equal(by.note.facts.type, 'research');
  assert.deepEqual([by.canvas.title, by.canvas.facts.nodes, by.canvas.summary], ['Neon Shadows', 2, '2 cards']);
  assert.equal(by.task.title, 'Fix the ferry times', 'HTML in a title is stripped');
  assert.equal(by.task.facts.status, 'open');
  assert.equal(by.task.summary, 'The ferry runs twice a day, tobin-reyes says once.', 'the notes excerpt is plain text: first paragraph, markup removed');
  assert.match(by.suggestion.title, /^Suggestion for Arrival$/);
  assert.equal(by.suggestion.summary, 'Sharper image.');
  assert.equal(by.suggestion.facts.target, ARRIVAL);
  assert.equal(by.suggestion.facts.target_title, 'Arrival');
  assert.equal(by.suggestion.facts.status, 'pending');
  noAbsolutePaths(r.json, root, 'refs');
});

test('refs: the same note_ id is a note, a task or a suggestion only under its own kind', async () => {
  const { port, ids } = await world();
  const r = await get(port, refsUrl(`task:${ids.suggestion}`, `suggestion:${ids.task}`, `note:${ids.task}`, `note:${ids.suggestion}`, `task:${NOTE}`, `suggestion:${NOTE}`));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.refs.map((x) => x.state), ['missing', 'missing', 'missing', 'missing', 'missing', 'missing']);
});

test('refs: slugs resolve for entry, thread and event; the answer carries the object id; a wrong kind for an id is missing', async () => {
  const { port } = await world();
  const r = await get(port, refsUrl('entry:maren-hollis', 'thread:brass-key', 'event:the-flood', `entry:${THREAD}`.replace(THREAD, 'entry_01S50000000000000000000ZZZ'), 'thread:maren-hollis'));
  assert.equal(r.status, 200, r.text);
  const [e, t, ev, bad, wrong] = r.json.refs;
  assert.deepEqual([e.state, e.id, e.ref], ['ok', MAREN, 'entry:maren-hollis']);
  assert.deepEqual([t.state, t.id], ['ok', THREAD]);
  assert.deepEqual([ev.state, ev.id], ['ok', EVENT]);
  assert.equal(bad.state, 'missing');
  assert.equal(wrong.state, 'missing', 'maren-hollis is an entry, not a thread');
});

test('refs: missing and archived objects are answers, never errors', async () => {
  const { port, root } = await world();
  assert.equal((await send(port, 'POST', u('entries', TOBIN, 'archive'), { body: {} })).status, 200);
  assert.equal((await send(port, 'POST', u('notes', NOTE, 'archive'), { body: {} })).status, 200);
  const r = await get(port, refsUrl(
    `scene:${GONE}`, `scene:${ARCHIVED_SCENE}`, `entry:${TOBIN}`, `note:${NOTE}`, 'canvas:old-board', 'canvas:no-such-board', 'entry:no-such-entry', 'thread:no-such-thread', 'event:no-such-event',
    'task:note_01S5ZZZZZZZZZZZZZZZZZZZZZZ', 'suggestion:note_01S5ZZZZZZZZZZZZZZZZZZZZZZ', `scene:${KEY}`, `scene:${LOWTIDE}`,
  ));
  assert.equal(r.status, 200, r.text);
  const state = Object.fromEntries(r.json.refs.map((x) => [x.ref, x.state]));
  assert.deepEqual(state, {
    [`scene:${GONE}`]: 'missing',
    [`scene:${ARCHIVED_SCENE}`]: 'archived',
    [`entry:${TOBIN}`]: 'archived',
    [`note:${NOTE}`]: 'archived',
    'canvas:old-board': 'archived',
    'canvas:no-such-board': 'missing',
    'entry:no-such-entry': 'missing',
    'thread:no-such-thread': 'missing',
    'event:no-such-event': 'missing',
    'task:note_01S5ZZZZZZZZZZZZZZZZZZZZZZ': 'missing',
    'suggestion:note_01S5ZZZZZZZZZZZZZZZZZZZZZZ': 'missing',
    [`scene:${KEY}`]: 'ok',
    [`scene:${LOWTIDE}`]: 'ok',
  });
  const missing = r.json.refs.find((x) => x.state === 'missing');
  assert.deepEqual(missing, { ref: `scene:${GONE}`, state: 'missing', kind: 'scene', id: GONE, title: null, summary: '' });
  const archived = r.json.refs.find((x) => x.ref === 'canvas:old-board');
  assert.equal(archived.title, 'Old Board');
  assert.equal(r.json.refs.find((x) => x.ref === `entry:${TOBIN}`).title, 'Tobin Reyes');
  noAbsolutePaths(r.json, root, 'refs (missing and archived)');
});

test('refs: the same ref twice is answered twice, in place', async () => {
  const { port } = await freshBook();
  const r = await get(port, refsUrl(`entry:${MAREN}`, `scene:${KEY}`, `entry:${MAREN}`));
  assert.equal(r.status, 200, r.text);
  assert.deepEqual(r.json.refs.map((x) => x.ref), [`entry:${MAREN}`, `scene:${KEY}`, `entry:${MAREN}`]);
});

test('refs: at most 50 refs; any invalid ref is a 400 BAD_ARGS that names it; nothing is a 500', async () => {
  const { port } = await freshBook();
  const ok50 = Array.from({ length: 50 }, (_, i) => `entry:slug-${i}`);
  const full = await get(port, refsUrl(...ok50));
  assert.equal(full.status, 200, full.text);
  assert.equal(full.json.refs.length, 50);
  assert.ok(full.json.refs.every((x) => x.state === 'missing'));
  const over = await get(port, refsUrl(...ok50, 'entry:one-more'));
  assert.equal(over.status, 400);
  assert.equal(over.json.code, 'BAD_ARGS');
  assert.match(over.json.message, /at most 50/);

  for (const bad of [`chapter:chap_01S5000000000000000000000G`, 'scene:nope', 'canvas:Bad_Slug', `${ARRIVAL}`, 'entry:', ':x', 'entry:%E0%A4%A', 'canvas:../etc/passwd', 'canvas:__proto__', 'note:scene_01S50000000000000000000002', 'receipt:rcpt_01S5000000000000000000000G']) {
    const r = await get(port, refsUrl(`scene:${KEY}`, bad));
    assert.equal(r.status, 400, `${bad}: ${r.text}`);
    assert.equal(r.json.error, 'bad_request');
    assert.equal(r.json.code, 'BAD_ARGS');
    assert.ok(r.json.message.includes(bad.slice(0, 20)) || bad === '', `${bad} is named: ${r.json.message}`);
  }
  for (const url of [u('refs'), `${u('refs')}?ids=`, `${u('refs')}?ids=,`, `${u('refs')}?ids=${encodeURIComponent(`scene:${KEY},`)}`]) {
    const r = await get(port, url);
    assert.equal(r.status, 400, url);
    assert.equal(r.json.code, 'BAD_ARGS');
  }
  assert.equal((await get(port, `/api/books/book_NOPE/refs?ids=entry:x`)).status, 404);
  assert.equal((await get(port, `${u('refs', 'x')}?ids=entry:x`)).status, 404);
});

test('refs: reads change no file and cost no write route (GET only)', async () => {
  const { port, root } = await world();
  const before = await snapshot(root, { skipStoryforge: true });
  await get(port, refsUrl(`scene:${ARRIVAL}`, 'canvas:neon-shadows', `entry:${MAREN}`));
  await get(port, u('outlinks', ARRIVAL));
  assert.deepEqual(await snapshot(root, { skipStoryforge: true }), before);
  for (const url of [u('refs') + `?ids=entry:${MAREN}`, u('outlinks', ARRIVAL)]) {
    const r = await request(port, 'POST', url);
    assert.ok([403, 404, 405].includes(r.status), `POST ${url} -> ${r.status}`);
  }
});

test('refs: a repository without the index or a canvas folder still answers (a library with no .storyforge)', async () => {
  const root = await copyFixture('valid/salt-orchard');
  const repository = createFsRepository(root, { watch: false, pollMs: 0 });
  const refs = [{ kind: 'scene', bookId: BOOK, id: KEY }, { kind: 'canvas', bookId: BOOK, id: 'none' }];
  const out = await repository.resolveRefs(BOOK, refs);
  assert.deepEqual(out.map((x) => [x.ref, x.state]), [[`scene:${KEY}`, 'ok'], ['canvas:none', 'missing']]);
  assert.equal(await repository.resolveRefs('book_NOPE', refs), null);
  await repository.close?.();
});

test('policy: the new routes are member-only book reads, never shareable, with no policy change', () => {
  for (const url of [u('outlinks', ARRIVAL), u('refs')]) {
    assert.deepEqual(classifyRead(url), { cls: 'read', book: BOOK, shareable: false }, url);
  }
});

test('shared mode: a member on the book reads both routes; a member limited to another book and a share link are refused (403)', async () => {
  const t = await boot();
  const b = `/api/books/${SBOOK}`;
  const urls = [`${b}/outlinks/${ARRIVAL}`, `${b}/refs?ids=scene:${ARRIVAL},entry:${MAREN}`];
  for (const who of ['owner', 'editor', 'reviewer', 'viewer']) {
    const ref = await t.call('GET', urls[1], { cookie: t.c[who] });
    assert.equal(ref.status, 200, `${who}: ${ref.text}`);
    assert.deepEqual(ref.json.refs.map((x) => x.state), ['ok', 'ok']);
    const out = await t.call('GET', urls[0], { cookie: t.c[who] });
    assert.ok([200, 503].includes(out.status), `${who} outlinks ${out.status}: ${out.text}`);
  }
  for (const who of ['share', 'exportShare']) for (const url of urls) assert.equal((await t.call('GET', url, { cookie: t.c[who] })).status, 403, `${who} ${url}`);
  for (const url of urls) assert.equal((await t.call('GET', url)).status, 401, `signed out ${url}`);

  const limited = await t.call('PUT', `/api/shared/members/${t.users.viewer.id}`, { cookie: t.c.owner, body: { books: { [OTHER_BOOK]: 'viewer' } } });
  assert.equal(limited.status, 200, limited.text);
  for (const url of urls) {
    const r = await t.call('GET', url, { cookie: t.c.viewer });
    assert.equal(r.status, 403, `a viewer limited to another book: ${url}: ${r.text}`);
    assert.ok(!r.text.includes('Arrival') && !r.text.includes('Maren'), 'the refusal leaks nothing');
  }
  assert.equal((await t.call('GET', urls[1], { cookie: t.c.editor })).status, 200, 'an unlimited member is unaffected');
});
