// v3 Phase 9 M4 (ADR 0012): exporting, previewing and validating by edition.
//   GET  /api/books/:b/export?format=&edition=&excludeStatuses=     the primary edition when none is named; unknown -> 404 NO_EDITION; bad slug -> 400
//   GET  /api/books/:b/exports/log[?limit=1..200]                   the export history (export-log.json), newest first; members only, never a share link
//   GET  /api/books/:b/interior/fingerprint?edition=  and  POST interior/snapshots { layout?, edition? }
//   POST /api/books/:b/export/validations { edition? }              unknown -> 404 NO_EDITION; bad slug -> 400 (only the refusals are run: no EPUBCheck here)
// Personal mode runs over a copy of salt-orchard with a fresh user config folder (plugin-helpers bootPersonal), shared mode through shared-helpers.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { after, afterEach, test } from 'node:test';
import { userConfigDir } from '@storyforge/store';
import { readEpub } from '../../../packages/export/test/helpers.mjs';
import { allowed, classifyRead } from '../src/policy.mjs';
import { setInteriorHooks } from '../src/interior-routes.mjs';
import { BOOK, SLUG, bootPersonal, closeAll } from './plugin-helpers.mjs';
import * as shared from './shared-helpers.mjs';

after(async () => {
  await closeAll();
  await shared.closeAll();
});
afterEach(() => setInteriorHooks({}));

const B = `/api/books/${BOOK}`;
const ISBN_A = '978-0-306-40615-7';
const ISBN_B = '0-306-40615-2';
const REVISED = 'Ilse counted the rows'; // a scene with status revised
const OUTLINE = 'At the breach she finally'; // a scene with status outline

const get = (t, p) => t.member('GET', p);
const exportOf = (t, q) => get(t, `${B}/export?${q}`);
const logOf = async (t, q = '') => {
  const r = await get(t, `${B}/exports/log${q}`);
  assert.equal(r.status, 200, r.text);
  return r.json.rows;
};
const createEdition = async (t, body) => {
  const r = await t.member('POST', `${B}/editions`, body);
  assert.equal(r.status, 201, r.text);
  return r.json;
};
const identifier = (bytes) => /<dc:identifier id="bookid">([^<]*)<\/dc:identifier>/.exec(readEpub(bytes).opf)?.[1];
const filenameOf = (r) => /filename="([^"]+)"/.exec(r.headers['content-disposition'])?.[1];

/** A personal-mode server with two editions: paperback (primary, ISBN A) and ebook (ISBN B, leaves out outline scenes). */
async function bootEditions() {
  const t = await bootPersonal({ fixture: 'valid/salt-orchard' });
  await createEdition(t, { name: 'Ebook', format: 'ebook', isbn: ISBN_B, include: { exclude_statuses: ['outline'] } });
  const set = await t.member('POST', `${B}/editions/paperback`, { isbn: ISBN_A });
  assert.equal(set.status, 200, set.text);
  return t;
}

// ------------------------------------------------------------------------------------------------------------------------------ export by edition

test('export without edition uses the primary edition: its ISBN is the EPUB identifier', async () => {
  const t = await bootEditions();
  const r = await exportOf(t, 'format=epub');
  assert.equal(r.status, 200, r.text);
  assert.equal(identifier(r.bytes), 'urn:isbn:9780306406157');
});

test('export ?edition=<other> uses that edition (its ISBN); ?edition=<primary> equals the default', async () => {
  const t = await bootEditions();
  const other = await exportOf(t, 'format=epub&edition=ebook');
  assert.equal(other.status, 200, other.text);
  assert.equal(identifier(other.bytes), 'urn:isbn:0306406152');
  const primary = await exportOf(t, 'format=epub&edition=paperback');
  assert.equal(identifier(primary.bytes), 'urn:isbn:9780306406157');
  assert.equal(primary.status, 200);
});

test('export: an unknown edition is 404 NO_EDITION (also for a book with no edition files); a bad slug is 400; nothing is downloaded', async () => {
  const t = await bootEditions();
  const unknown = await exportOf(t, 'format=markdown&edition=nope');
  assert.equal(unknown.status, 404, unknown.text);
  assert.equal(unknown.json.code, 'NO_EDITION');
  assert.ok(!unknown.headers['content-disposition']);
  for (const slug of ['Bad', 'a_b', '-a', 'a-', 'a--b', 'a%20b', 'x'.repeat(65), '..%2Fetc']) {
    const r = await exportOf(t, `format=markdown&edition=${slug}`);
    assert.equal(r.status, 400, `${slug}: ${r.status} ${r.text.slice(0, 120)}`);
    assert.equal(r.json.error, 'bad_request');
  }
  assert.equal((await exportOf(t, `format=markdown&edition=${'x'.repeat(64)}`)).status, 404, 'a 64 character slug is well formed (just unknown)');
  assert.equal((await exportOf(t, 'format=markdown&edition=')).status, 200, 'an empty edition means the default');

  const plain = await bootPersonal({ fixture: 'valid/salt-orchard' });
  const none = await exportOf(plain, 'format=markdown&edition=paperback');
  assert.equal(none.status, 404, none.text);
  assert.equal(none.json.code, 'NO_EDITION');
  assert.equal((await exportOf(plain, 'format=markdown')).status, 200, 'control: a book with no editions exports as before');
});

test('export: an edition\'s exclude_statuses apply when excludeStatuses is absent; excludeStatuses= (empty) applies none; a list overrides', async () => {
  const t = await bootEditions();
  const byEdition = await exportOf(t, 'format=markdown&edition=ebook');
  assert.equal(byEdition.status, 200, byEdition.text);
  assert.ok(!byEdition.text.includes(OUTLINE), 'the ebook leaves out outline scenes');
  assert.ok(byEdition.text.includes(REVISED));

  const none = await exportOf(t, 'format=markdown&edition=ebook&excludeStatuses=');
  assert.ok(none.text.includes(OUTLINE), 'an empty list overrides the edition: nothing excluded');
  assert.ok(none.text.includes(REVISED));

  const other = await exportOf(t, 'format=markdown&edition=ebook&excludeStatuses=revised');
  assert.ok(!other.text.includes(REVISED), 'an explicit list replaces the edition\'s');
  assert.ok(other.text.includes(OUTLINE));

  const primary = await exportOf(t, 'format=markdown');
  assert.ok(primary.text.includes(OUTLINE), 'the primary has no exclusions');
});

// ------------------------------------------------------------------------------------------------------------------------------ the export log

test('log: one completed row per export with the book slug, the edition asked for, the format, the filename and the body length', async () => {
  const t = await bootEditions();
  assert.deepEqual(await logOf(t), [], 'control: nothing exported yet');
  const md = await exportOf(t, 'format=markdown&edition=ebook');
  const epub = await exportOf(t, 'format=epub');
  assert.equal(md.status, 200);
  assert.equal(epub.status, 200);
  const rows = await logOf(t);
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0], { ...rows[0], owner: 'local', book: SLUG, edition: 'paperback', format: 'epub', include: 'manuscript', filename: filenameOf(epub), bytes: epub.bytes.length, outcome: 'completed' });
  assert.deepEqual(rows[1], { ...rows[1], owner: 'local', book: SLUG, edition: 'ebook', format: 'markdown', include: 'manuscript', filename: filenameOf(md), bytes: md.bytes.length, outcome: 'completed' });
  assert.match(rows[0].id, /^exp_[0-9a-f]{12}$/);
  assert.ok(!Number.isNaN(Date.parse(rows[0].at)));
  assert.ok(!JSON.stringify(rows).includes('Ilse counted'), 'a row never holds content');
});

test('log: a book with no edition files logs edition null; a refused export (bad edition, bad format) logs nothing', async () => {
  const t = await bootPersonal({ fixture: 'valid/salt-orchard' });
  const r = await exportOf(t, 'format=markdown');
  assert.equal(r.status, 200);
  const rows = await logOf(t);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].edition, null);
  assert.equal(rows[0].book, SLUG);
  assert.equal(rows[0].bytes, r.bytes.length);
  assert.equal((await exportOf(t, 'format=markdown&edition=nope')).status, 404);
  assert.equal((await exportOf(t, 'format=markdown&edition=BAD')).status, 400);
  assert.equal((await exportOf(t, 'format=rtf')).status, 400);
  assert.equal((await logOf(t)).length, 1, 'only the completed export is recorded');
});

test('log endpoint: newest first, limit 1..200, 400 for a bad limit, 404 for an unknown book', async () => {
  const t = await bootEditions();
  for (const q of ['format=markdown', 'format=markdown&edition=ebook', 'format=epub']) assert.equal((await exportOf(t, q)).status, 200);
  const all = await logOf(t);
  assert.deepEqual(all.map((x) => x.format), ['epub', 'markdown', 'markdown']);
  assert.deepEqual(all.map((x) => x.edition), ['paperback', 'ebook', 'paperback']);
  const ats = all.map((x) => x.at);
  assert.deepEqual([...ats].sort().reverse(), ats, 'newest first');
  assert.deepEqual((await logOf(t, '?limit=1')).map((x) => x.id), [all[0].id]);
  assert.equal((await logOf(t, '?limit=200')).length, 3);
  for (const bad of ['0', '201', '-1', 'abc', '1.5', '', '1e2']) {
    const r = await get(t, `${B}/exports/log?limit=${bad}`);
    assert.equal(r.status, 400, `limit=${bad}: ${r.status} ${r.text.slice(0, 100)}`);
    assert.equal(r.json.error, 'bad_request');
  }
  assert.equal((await get(t, '/api/books/book_01S5ZZZZZZZZZZZZZZZZZZZZZZ/exports/log')).status, 404);
});

test('log: a damaged export-log.json is 503 on the endpoint (and left as it is) but never fails an export', async () => {
  const t = await bootPersonal({ fixture: 'valid/salt-orchard' });
  const dir = userConfigDir();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, 'export-log.json');
  await fs.writeFile(file, '{ not json');
  const r = await exportOf(t, 'format=markdown');
  assert.equal(r.status, 200, r.text);
  assert.ok(r.text.includes('The key was colder'), 'the export itself is intact');
  const log = await get(t, `${B}/exports/log`);
  assert.equal(log.status, 503, log.text);
  assert.equal(log.json.error, 'unavailable');
  assert.equal(log.json.code, 'EXPORT_LOG_DAMAGED');
  assert.equal(await fs.readFile(file, 'utf8'), '{ not json', 'the damaged file was left alone');
});

test('log: shared mode: the owner sees every row, an editor only their own, a viewer none of the others; a share link is refused and its exports are not logged', async () => {
  const t = await shared.boot();
  const ask = (who, p) => t.call('GET', p, { cookie: t.c[who] });
  for (const who of ['owner', 'editor', 'editor2']) {
    const r = await ask(who, `${B}/export?format=markdown`);
    assert.equal(r.status, 200, `${who}: ${r.text.slice(0, 100)}`);
  }
  const viaShare = await ask('exportShare', `${B}/export?format=markdown`);
  assert.equal(viaShare.status, 200, 'control: an export-scope share link may export');

  const ownerRows = (await ask('owner', `${B}/exports/log`)).json.rows;
  assert.deepEqual(ownerRows.map((x) => x.owner).sort(), [t.users.owner.id, t.users.editor.id, t.users.editor2.id].sort(), 'one row each, none for the share link');
  const editorRows = (await ask('editor', `${B}/exports/log`)).json.rows;
  assert.deepEqual(editorRows.map((x) => x.owner), [t.users.editor.id]);
  const viewer = await ask('viewer', `${B}/exports/log`);
  assert.equal(viewer.status, 200, viewer.text);
  assert.deepEqual(viewer.json.rows, [], 'a viewer has exported nothing and sees nobody else\'s rows');
  for (const who of ['share', 'exportShare']) {
    const r = await ask(who, `${B}/exports/log`);
    assert.equal(r.status, 403, `${who}: ${r.text}`);
    assert.ok(!r.text.includes('salt-orchard'));
  }
  assert.equal((await t.call('GET', `${B}/exports/log`)).status, 401, 'anonymous');
});

test('policy: exports/log is a read that a share link can never reach (even with the export scope)', () => {
  const c = classifyRead(`${B}/exports/log`);
  assert.equal(c.cls, 'read');
  assert.equal(c.book, BOOK);
  assert.equal(c.shareable, false);
  const share = (scope) => ({ kind: 'share', book: BOOK, scope });
  assert.equal(allowed(share(['read']), c.cls, c), false);
  assert.equal(allowed(share(['read', 'export']), c.cls, c), false);
  assert.equal(allowed({ kind: 'user', role: 'viewer', books: null }, c.cls, c), true, 'control: a member reads it');
  // the export itself stays the share link's to use with the export scope
  const exp = classifyRead(`${B}/export`);
  assert.equal(exp.cls, 'export');
  assert.equal(allowed(share(['read', 'export']), exp.cls, exp), true);
  assert.equal(allowed(share(['read']), exp.cls, exp), false);
});

// ------------------------------------------------------------------------------------------------------------------------------ interior preview by edition

/** A renderer that is a pure function of the manuscript and the layout (like the real one), so a different layout means a different fingerprint. */
function fakeRenderer() {
  const calls = [];
  const fn = (manuscript, layout) => {
    calls.push(layout);
    const scenes = manuscript.parts.flatMap((p) => p.chapters.flatMap((c) => c.scenes));
    return {
      html: `<section>${scenes.map((s) => `<p id="${s.id}">${s.markdown.length}</p>`).join('')}</section>`,
      css: `body { font-size: ${layout.fontSize}pt }`,
      report: { words: 1, scenes: scenes.length, chapters: 1, unsupported: [], missingGlyphs: [] },
    };
  };
  fn.calls = calls;
  return fn;
}

async function bootInterior() {
  const render = fakeRenderer();
  setInteriorHooks({ renderInterior: render, coverage: { literata: [[0, 255]], inter: [[0, 255]] } });
  const t = await bootPersonal({ fixture: 'valid/salt-orchard' });
  await createEdition(t, { name: 'Large print', format: 'print', interior: { fontSize: 13 } });
  return { t, render };
}
const fingerprint = async (t, q = '') => {
  const r = await get(t, `${B}/interior/fingerprint${q}`);
  assert.equal(r.status, 200, r.text);
  assert.match(r.json.fingerprint, /^[0-9a-f]{64}$/);
  return r.json.fingerprint;
};

test('interior fingerprint: the edition\'s interior over the book\'s: a different font size is a different fingerprint; the default is the primary', async () => {
  const { t, render } = await bootInterior();
  const base = await fingerprint(t);
  assert.equal(await fingerprint(t, '?edition=paperback'), base, 'the primary has the book\'s own layout, and is what no edition means');
  const large = await fingerprint(t, '?edition=large-print');
  assert.notEqual(large, base);
  assert.equal(render.calls.at(-1).fontSize, 13);
  assert.notEqual(render.calls.at(0).fontSize, 13, 'the book\'s own size is not the edition\'s');
  assert.equal(await fingerprint(t, '?edition='), base, 'an empty edition means the primary');
  assert.equal(await fingerprint(t, '?edition=large-print'), large, 'stable for the same input');
});

test('interior fingerprint: unknown edition is 404 NO_EDITION, a malformed slug is 400', async () => {
  const { t } = await bootInterior();
  const unknown = await get(t, `${B}/interior/fingerprint?edition=nope`);
  assert.equal(unknown.status, 404, unknown.text);
  assert.equal(unknown.json.code, 'NO_EDITION');
  for (const slug of ['Bad', 'a_b', '-a', 'a--b', 'x'.repeat(65)]) {
    const r = await get(t, `${B}/interior/fingerprint?edition=${slug}`);
    assert.equal(r.status, 400, `${slug}: ${r.text.slice(0, 100)}`);
    assert.equal(r.json.code, 'BAD_ARGS');
  }
});

test('interior snapshots: { edition } renders that edition\'s layout and returns its fingerprint; layout still wins over the edition; unknown 404, bad slug 400', async () => {
  const { t, render } = await bootInterior();
  const plain = await t.member('POST', `${B}/interior/snapshots`, {});
  assert.equal(plain.status, 201, plain.text);
  assert.equal(plain.json.fingerprint, await fingerprint(t), 'a snapshot of the default carries the default fingerprint');
  const large = await t.member('POST', `${B}/interior/snapshots`, { edition: 'large-print' });
  assert.equal(large.status, 201, large.text);
  assert.equal(large.json.fingerprint, await fingerprint(t, '?edition=large-print'));
  assert.notEqual(large.json.fingerprint, plain.json.fingerprint);
  assert.equal(render.calls.at(-2).fontSize, 13, 'the snapshot used the edition\'s size');
  const over = await t.member('POST', `${B}/interior/snapshots`, { edition: 'large-print', layout: { fontSize: 10 } });
  assert.equal(over.status, 201, over.text);
  assert.equal(render.calls.at(-1).fontSize, 10, 'an explicit layout is applied over the edition');

  const unknown = await t.member('POST', `${B}/interior/snapshots`, { edition: 'nope' });
  assert.equal(unknown.status, 404, unknown.text);
  assert.equal(unknown.json.code, 'NO_EDITION');
  for (const edition of ['Bad Slug', 'a_b', 'x'.repeat(65), 5]) {
    const r = await t.member('POST', `${B}/interior/snapshots`, { edition });
    assert.equal(r.status, 400, `${edition}: ${r.text.slice(0, 100)}`);
  }
});

// ------------------------------------------------------------------------------------------------------------------------------ EPUB validation by edition

test('validation start: an unknown edition is 404 NO_EDITION, a malformed one is 400, and no check is started', async () => {
  const t = await bootEditions();
  const unknown = await t.member('POST', `${B}/export/validations`, { edition: 'nope' });
  assert.equal(unknown.status, 404, unknown.text);
  assert.equal(unknown.json.code, 'NO_EDITION');
  for (const edition of ['Bad', 'a_b', '-a', 'x'.repeat(65), 7, ['ebook']]) {
    const r = await t.member('POST', `${B}/export/validations`, { edition });
    assert.equal(r.status, 400, `${JSON.stringify(edition)}: ${r.text.slice(0, 100)}`);
    assert.equal(r.json.code, 'BAD_ARGS');
  }
  const plain = await bootPersonal({ fixture: 'valid/salt-orchard' });
  const none = await plain.member('POST', `${B}/export/validations`, { edition: 'paperback' });
  assert.equal(none.status, 404, 'a book with no editions has no edition to check');
  assert.equal(none.json.code, 'NO_EDITION');
});
