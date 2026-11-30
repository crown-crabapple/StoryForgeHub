// V3 Publishing studio (the Preflight page of Publish mode). Pure helpers (ISBN check digit, language tag, reading the six details from book.md, the patch, the save request, the export checks and the check list)
// and server-rendered markup (renderToStaticMarkup, no browser, no network) in the classic shell and in StudioShell (`inlineRegions`): the checks, the form, the read-only view, the audit.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const BOOK_ID = 'book_01S5000000000000000000000A';
let vite;
const m = {};
let S; // publish/studio/model.js
let P; // publish/studio/Parts.jsx
let D; // details.js on its own: it shares the names patchOf and normalised with interior/requests.js
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  D = await vite.ssrLoadModule('/src/publish/details.js');
  S = await vite.ssrLoadModule('/src/publish/studio/model.js');
  P = await vite.ssrLoadModule('/src/publish/studio/Parts.jsx');
  for (const p of ['/src/publish/PreflightView.jsx', '/src/publish/studio/Parts.jsx', '/src/publish/checks.js', '/src/interior/requests.js', '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const html = (el) => renderToStaticMarkup(el);
const nodes = (markup) => [...walk(parse(markup))];
const hasClass = (n, c) => (n.attrs.class ?? '').split(/\s+/).includes(c);
const plain = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

const VALUES = { subtitle: 'A Novel of the Tide', pen_name: 'r-fenwick', genre: 'literary, coastal gothic', language: 'en-GB', edition: 'First edition', isbn: '978-0-306-40615-7' };
const EMPTY = { subtitle: '', pen_name: '', genre: '', language: '', edition: '', isbn: '' };

// ------------------------------------------------------------------------------------------------------------------------------------------------ helpers

describe('isbn and language rules', () => {
  test('ISBN-13 and ISBN-10, with and without hyphens; the check digit decides', () => {
    for (const ok of ['9780306406157', '978-0-306-40615-7', ' 978 0 306 40615 7 ', '0306406152', '0-306-40615-2', '080442957X', '0-8044-2957-x']) assert.equal(D.isValidIsbn(ok), true, ok);
    for (const bad of ['9780306406158', '0306406153', '080442957Y', '978030640615', '97803064061577', '', 'abc', '978--0306406157', 42, null, undefined]) assert.equal(D.isValidIsbn(bad), false, String(bad));
  });
  test('language tags: 2 or 3 letters, then parts of 2 to 8 letters or digits', () => {
    for (const ok of ['en', 'fr', 'fil', 'en-GB', 'zh-Hant', 'zh-Hant-TW', 'de-1996', ' en ']) assert.equal(D.isValidLanguage(ok), true, ok);
    for (const bad of ['', 'e', 'English', 'EN', 'en_GB', 'en-', 'en--GB', 'en-G', 'en GB', 'x'.repeat(40)]) assert.equal(D.isValidLanguage(bad), false, bad);
  });
  test('the page rule is the server rule (the same pattern)', () => {
    assert.equal(String(D.LANGUAGE_RE), String(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/));
  });
});

describe('reading the details from book.md', () => {
  const book = (lines, eol = '\n') => ['---', 'schema: storyforge.book/v1', 'id: book_X', 'title: The Salt Orchard', ...lines, 'profile: fiction', '---', 'Body: with a colon', 'isbn: 0000'].join(eol);
  test('plain, quoted and flow-list values; the body is never read', () => {
    const v = D.parseDetails(book(['subtitle: "A Novel: of the Tide"', "pen_name: 'O''Neil'", 'genre: [literary, "coastal, gothic"]', 'language: en-GB', 'edition: First edition # note', 'isbn: "0306406152"']));
    assert.deepEqual(v, { subtitle: 'A Novel: of the Tide', pen_name: "O'Neil", genre: 'literary, coastal, gothic', language: 'en-GB', edition: 'First edition', isbn: '0306406152' });
  });
  test('a block list for genre, absent keys as empty text, CRLF files', () => {
    const v = D.parseDetails(book(['genre:', '  - literary', '  - "coastal gothic"', 'language: en'], '\r\n'));
    assert.equal(v.genre, 'literary, coastal gothic');
    assert.equal(v.language, 'en');
    assert.equal(v.subtitle, '');
    assert.equal(v.isbn, '', 'the isbn in the body is not the book\'s');
    assert.deepEqual(D.parseDetails('no front matter'), EMPTY);
    assert.deepEqual(D.parseDetails(''), EMPTY);
    assert.equal(D.parseDetails(book(['subtitle: ""'])).subtitle, '');
  });
});

describe('inline validation mirrors the server', () => {
  test('valid values and empty ones have no problems', () => {
    assert.deepEqual(D.detailProblems(VALUES), {});
    assert.deepEqual(D.detailProblems(EMPTY), {});
  });
  test('each rule names its field', () => {
    const p = D.detailProblems({ ...EMPTY, isbn: '978-0-306-40615-8', language: 'English', edition: 'e'.repeat(81), subtitle: 's'.repeat(201), pen_name: 'p'.repeat(81), genre: 'a,b,c,d,e,f,g,h,i,j,k' });
    assert.deepEqual(Object.keys(p).sort(), ['edition', 'genre', 'isbn', 'language', 'pen_name', 'subtitle']);
    assert.match(p.isbn, /check digit/);
    assert.match(p.language, /language tag/);
    assert.match(p.edition, /at most 80/);
    assert.deepEqual(Object.keys(D.detailProblems({ ...EMPTY, genre: 'x'.repeat(41) })), ['genre']);
    assert.deepEqual(Object.keys(D.detailProblems({ ...EMPTY, subtitle: 'two\nlines' })), ['subtitle']);
  });
});

describe('the patch', () => {
  test('only changed fields; an emptied field is null; genre is a list', () => {
    assert.deepEqual(D.patchOf(VALUES, VALUES), {});
    assert.deepEqual(D.patchOf(VALUES, { ...VALUES, edition: ' Second edition ', subtitle: '' }), { edition: 'Second edition', subtitle: null });
    assert.deepEqual(D.patchOf(EMPTY, { ...EMPTY, genre: ' literary , gothic,, ' }), { genre: ['literary', 'gothic'] });
    assert.deepEqual(D.patchOf(VALUES, { ...VALUES, genre: '' }), { genre: null });
    assert.deepEqual(D.patchOf({ ...EMPTY, edition: 'x' }, { ...EMPTY, edition: '  x ' }), {}, 'trimming alone is not a change');
  });
});

const response = (status, json, extra = {}) => ({ ok: status >= 200 && status < 300, status, json: async () => json, arrayBuffer: async () => new ArrayBuffer(extra.bytes ?? 0), headers: { get: (k) => extra.headers?.[k] ?? null } });

describe('saving', () => {
  test('PUT /metadata with the patch and the base sha256', async () => {
    const calls = [];
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      return response(200, { ok: true, changed: ['edition'], sha256: 'b'.repeat(64) });
    };
    const r = await D.saveDetails(BOOK_ID, { edition: 'Second edition', isbn: null }, 'a'.repeat(64), fetchImpl);
    assert.deepEqual(r, { ok: true, sha256: 'b'.repeat(64), changed: ['edition'] });
    assert.equal(calls[0].url, `/api/books/${BOOK_ID}/metadata`);
    assert.equal(calls[0].init.method, 'PUT');
    assert.equal(calls[0].init.headers['x-storyforge'], '1');
    assert.deepEqual(JSON.parse(calls[0].init.body), { edition: 'Second edition', isbn: null, base_sha256: 'a'.repeat(64) });
  });
  test('a conflict, a refusal, a bad value and no network are each said in plain words', async () => {
    const run = (status, json) => D.saveDetails(BOOK_ID, { edition: 'x' }, 'a', async () => response(status, json));
    const conflict = await run(409, { error: 'conflict', code: 'CONFLICT' });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.conflict, true);
    assert.match(conflict.message, /changed somewhere else/);
    assert.match((await run(403, {})).message, /not allowed/);
    const bad = await run(400, { code: 'BAD_ARGS', message: 'isbn must be a valid ISBN-10 or ISBN-13.' });
    assert.equal(bad.conflict, false);
    assert.match(bad.message, /isbn must be a valid ISBN-10 or ISBN-13\. Nothing was saved\./);
    assert.match((await run(500, null)).message, /could not be saved \(500\)/);
    const offline = await D.saveDetails(BOOK_ID, { edition: 'x' }, 'a', async () => {
      throw new Error('down');
    });
    assert.equal(offline.ok, false);
    assert.match(offline.message, /could not be reached/);
  });
});

describe('the export checks', () => {
  test('a built file passes; a file that does not match the manuscript blocks; a failure to ask is only advisory', async () => {
    const pass = await m.runExportCheck(BOOK_ID, 'epub', async (url) => {
      assert.equal(url, `/api/books/${BOOK_ID}/export?format=epub&sceneTitles=0`);
      return response(200, null, { bytes: 4096, headers: { 'content-disposition': 'attachment; filename="salt-orchard.epub"' } });
    });
    assert.deepEqual(pass, { format: 'epub', state: 'pass', bytes: 4096, filename: 'salt-orchard.epub' });
    const blocked = await m.runExportCheck(BOOK_ID, 'docx', async () => response(500, { error: 'export_failed', problems: ['scene X is missing'] }));
    assert.equal(blocked.state, 'blocking');
    assert.deepEqual(blocked.problems, ['scene X is missing']);
    assert.match(blocked.message, /did not match your manuscript/);
    assert.equal((await m.runExportCheck(BOOK_ID, 'markdown', async () => response(404, null))).state, 'unavailable');
    assert.equal((await m.runExportCheck(BOOK_ID, 'markdown', async () => {
      throw new Error('down');
    })).state, 'unavailable');
  });
  test('they run one after another, in order, and stop when told to', async () => {
    const asked = [];
    const results = [];
    await m.runExportChecks(BOOK_ID, { fetchImpl: async (url) => (asked.push(/format=(\w+)/.exec(url)[1]), response(200, null, { bytes: 10 })), onResult: (r) => results.push(r.format) });
    assert.deepEqual(asked, ['markdown', 'docx', 'epub']);
    assert.deepEqual(results, ['markdown', 'docx', 'epub']);
    const signal = { aborted: false };
    const seen = [];
    await m.runExportChecks(BOOK_ID, { signal, fetchImpl: async (url) => (seen.push(url), (signal.aborted = true), response(200, null)), onResult: () => {} });
    assert.equal(seen.length, 1);
  });
  test('it never reaches the EPUBCheck routes', async () => {
    const urls = [];
    await m.runExportChecks(BOOK_ID, { fetchImpl: async (url) => (urls.push(url), response(200, null)) });
    assert.ok(urls.every((u) => u.includes('/export?format=') && !u.includes('validations')));
  });
});

describe('the check list', () => {
  test('exports: Checking until the answer is in, then pass, blocking or advisory', () => {
    const items = m.exportItems({ markdown: { state: 'pass', bytes: 2048 }, docx: { state: 'blocking', message: 'The file did not match.', problems: ['a', 'b'] } });
    assert.deepEqual(items.map((i) => i.level), ['pass', 'blocking', 'pending']);
    assert.match(items[0].text, /Markdown export is built and matches your manuscript \(2 KB\)/);
    assert.equal(items[1].detail, 'a b');
    assert.equal(m.exportItems({ epub: { state: 'unavailable', message: 'Down.' } })[2].level, 'advisory');
  });
  test('book: structure problems block or warn, missing details are advisory, a valid ISBN passes', () => {
    const book = { scene_count: 10, error_count: 0, warning_count: 2 };
    const levels = (input) => Object.fromEntries(m.bookItems(input).map((i) => [i.id, i.level]));
    assert.deepEqual(levels({ book, details: EMPTY }), { 'book-warnings': 'advisory', 'book-author': 'advisory', 'book-language': 'advisory', 'book-isbn': 'advisory' });
    assert.deepEqual(levels({ book: { ...book, error_count: 3 }, details: VALUES }), { 'book-errors': 'blocking', 'book-author': 'pass', 'book-language': 'pass', 'book-isbn': 'pass' });
    assert.equal(levels({ book: { ...book, scene_count: 0, warning_count: 0 }, details: null })['book-scenes'], 'blocking');
    assert.equal(levels({ book: { ...book, warning_count: 0 }, details: null })['book-structure'], 'pass');
    assert.equal(levels({ book: null, details: { ...VALUES, isbn: '978-0-306-40615-8' } })['book-isbn'], 'advisory');
  });
  test('interior: a default copyright and no about-the-author text are advisory', () => {
    const items = m.interiorItems(m.layoutOf(null));
    assert.deepEqual(items.map((i) => i.level), ['pass', 'advisory', 'advisory']);
    assert.match(items[0].text, /6 x 9 inches/);
    const set = m.interiorItems(m.layoutOf({ effective: { interior: { frontMatter: { copyright: 'All rights reserved.' }, backMatter: { aboutAuthor: 'Bio.' } } } }));
    assert.deepEqual(set.map((i) => i.level), ['pass', 'pass']);
    assert.deepEqual(m.interiorItems(null), []);
  });
  test('the summary sentence', () => {
    assert.equal(m.summaryText([{ level: 'pass' }, { level: 'pending' }]), 'Checking… 1 check is still running.');
    assert.equal(m.summaryText([{ level: 'pass' }, { level: 'pass' }, { level: 'advisory' }, { level: 'blocking' }]), '1 blocking, 1 advisory, 2 passed.');
    assert.equal(m.summaryText([{ level: 'pass' }]), '1 passed.');
  });
});

// ------------------------------------------------------------------------------------------------------------------------------------------------ studio model

const BOOK = { id: BOOK_ID, title: 'The Salt Orchard', cover_state: 'none', word_count: 52340, scene_count: 3, error_count: 0, warning_count: 0, acts: [{ chapters: [{ scenes: [] }, { scenes: [] }] }, { chapters: [{ scenes: [] }] }] };
const RUN = { checked: true, running: false };
const PASSING = () => [...m.exportItems({ markdown: { state: 'pass', bytes: 1 }, docx: { state: 'pass', bytes: 1 }, epub: { state: 'pass', bytes: 1 } })];

describe('studio model', () => {
  test('metadata completeness counts the filled fields of the details list', () => {
    assert.equal(S.metadataCompleteness(null), null);
    const full = S.metadataCompleteness(VALUES);
    assert.deepEqual([full.filled, full.total, full.percent], [6, 6, 100]);
    const half = S.metadataCompleteness({ ...EMPTY, pen_name: 'x', isbn: '  ', language: 'en', genre: 'a' });
    assert.deepEqual([half.filled, half.total, half.percent], [3, 6, 50]);
    assert.deepEqual(half.rows.filter((r) => r.filled).map((r) => r.key), ['pen_name', 'genre', 'language']);
  });
  test('check summary: not run, running, passed, passed with advisories, errors', () => {
    assert.deepEqual(S.checkSummary([], { checked: false, running: false }), { state: 'not-run', errors: 0, advisories: 0, passed: 0, text: 'Not run yet' });
    assert.equal(S.checkSummary(m.exportItems({}), { checked: true, running: true }).state, 'running');
    assert.equal(S.checkSummary(PASSING(), RUN).text, 'Passed');
    const adv = [...PASSING(), { id: 'a', group: 'book', level: 'advisory', text: 'x' }];
    assert.equal(S.checkSummary(adv, RUN).text, 'Passed with 1 advisory');
    const bad = [...adv, { id: 'b', group: 'book', level: 'blocking', text: 'y' }, { id: 'c', group: 'book', level: 'blocking', text: 'z' }];
    const s = S.checkSummary(bad, RUN);
    assert.deepEqual([s.state, s.errors, s.advisories, s.text], ['issues', 2, 1, '2 errors, 1 advisory']);
    assert.equal(S.checksPassed(PASSING(), RUN), true);
    assert.equal(S.checksPassed(bad, RUN), false);
    assert.equal(S.checksPassed(PASSING(), { checked: false, running: false }), false);
  });
  test('validation notes: errors then advisories, none before a finished run', () => {
    const items = [{ id: 'a', level: 'advisory' }, { id: 'p', level: 'pass' }, { id: 'e', level: 'blocking' }];
    assert.deepEqual(S.validationNotes(items, RUN).map((i) => i.id), ['e', 'a']);
    assert.deepEqual(S.validationNotes(items, { checked: false, running: false }), []);
    assert.deepEqual(S.validationNotes(items, { checked: true, running: true }), []);
  });
  test('included content lists only what is set; chapters come from the book', () => {
    const none = S.includedContent({ layout: m.layoutOf(null), book: null });
    assert.deepEqual(none, { front: [], chapters: null, back: [] });
    const layout = m.layoutOf({ effective: { interior: { frontMatter: { copyright: 'All rights reserved.', dedication: ' ' }, backMatter: { aboutAuthor: 'Bio.' } } } });
    assert.deepEqual(S.includedContent({ layout, book: BOOK }), { front: ['Copyright page'], chapters: 3, back: ['About the author'] });
  });
  test('configuration rows read the interior settings, none without them', () => {
    assert.deepEqual(S.configurationRows(null), []);
    const rows = S.configurationRows(m.layoutOf(null));
    assert.deepEqual(rows.map((r) => r.label), ['Trim size', 'Font', 'Size', 'Line height', 'Chapter start', 'Scene break']);
    assert.equal(rows[0].value, '6 x 9 inches');
    assert.equal(rows[2].value, '11 pt');
  });
  test('readiness is derived from real state and leaves out rows without data', () => {
    const base = { items: PASSING(), run: RUN, book: { ...BOOK, cover_state: 'image' }, details: VALUES, layout: m.layoutOf(null) };
    assert.deepEqual(S.readinessList(base).map((r) => [r.id, r.ok]), [['checks', true], ['cover', true], ['metadata', true], ['interior', true]]);
    const weak = S.readinessList({ ...base, run: { checked: false, running: false }, book: BOOK, details: { ...VALUES, pen_name: '' }, layout: { ...m.layoutOf(null), fontSize: 2 } });
    assert.deepEqual(weak.map((r) => [r.id, r.ok]), [['checks', null], ['cover', false], ['metadata', false], ['interior', false]]);
    assert.deepEqual(S.readinessList({ items: [], run: { checked: false, running: false }, book: null, details: null, layout: null }).map((r) => r.id), ['checks']);
  });
  test('explorer links: a check mark on Preflight only when the last run passed', () => {
    const links = S.explorerLinks({ interiorTo: '/i', checksPassed: true });
    assert.deepEqual(links.map((l) => l.label), ['Edition', 'Book details', 'Typography & layout', 'Preview', 'Cover', 'Preflight']);
    assert.deepEqual(links.filter((l) => l.done).map((l) => l.key), ['preflight']);
    assert.equal(S.explorerLinks({ interiorTo: '/i', checksPassed: false }).some((l) => l.done), false);
  });
  test('one export button per format the Export dialog offers', () => {
    assert.deepEqual(S.EXPORT_BUTTONS.map((b) => b.key), ['markdown', 'docx', 'epub', 'pdf']);
  });
  test('time text', () => {
    assert.equal(S.timeText(null), '');
    assert.equal(S.timeText('nope'), '');
    assert.match(S.timeText(Date.now()), /^\d\d:\d\d$/);
  });
});

// ------------------------------------------------------------------------------------------------------------------------------------------------ markup

const items = () => [
  ...m.exportItems({ markdown: { state: 'pass', bytes: 2048 }, docx: { state: 'blocking', message: 'The file did not match.', problems: [] }, epub: { state: 'unavailable', message: 'Down.' } }),
  ...m.bookItems({ book: { scene_count: 3, error_count: 0, warning_count: 0 }, details: VALUES }),
  ...m.interiorItems(m.layoutOf(null)),
];
const epub = (over = {}) => ({ check: null, canRun: true, ...over });
const details = (over = {}) => ({ values: VALUES, readOnly: false, phase: 'idle', message: null, dirty: false, ...over });
const screen = (over = {}) => h(m.PreflightScreen, { bookId: BOOK_ID, book: BOOK, layout: m.layoutOf(null), items: items(), checked: true, epub: epub(), details: details(), ...over });

/** Every element in a React element tree that has `type` 'button' (components that use no hooks can be called directly). */
const buttonsOf = (el, out = []) => {
  if (Array.isArray(el)) el.forEach((x) => buttonsOf(x, out));
  else if (el && typeof el === 'object' && el.props) {
    if (el.type === 'button') out.push(el);
    buttonsOf(el.props.children, out);
  }
  return out;
};
const textOf = (el) => (Array.isArray(el) ? el.map(textOf).join('') : typeof el === 'string' ? el : el?.props ? textOf(el.props.children) : '');

const PREFS = (() => {
  const ALL = ['ai', 'continuity', 'receipts', 'suggestions', 'timeline', 'board', 'threads', 'insights', 'tasks', 'research', 'planner', 'integrations', 'workspace'];
  return {
    profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
    layers: { library: null, book: null, profile: {} },
    effective: { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} },
    sources: {},
    order: null,
    modules: Object.fromEntries(ALL.map((id) => [id, { on: true, source: 'profile', locked: false }])),
    warnings: [],
  };
})();
const studio = (page) => {
  const ctx = { workspace: m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
  return html(
    h(m.PrefsProvider, { initial: PREFS }, h(m.ShortcutsProvider, null, h(m.WorkspaceContext.Provider, { value: ctx }, h(m.StudioShell, { books: [{ id: BOOK_ID, title: 'The Salt Orchard' }], bookId: BOOK_ID, tab: 'publish', location: { pathname: `/books/${BOOK_ID}/preflight`, search: '', hash: '' }, inlineRegions: true }, page)))),
  );
};
const textFrom = (n) => (n.children ?? []).map((c) => (c.text !== undefined ? c.text : textFrom(c))).join(' ').replace(/\s+/g, ' ').trim();

describe('the Publishing studio page', () => {
  test('one main; the h1 names the book; the subline; the Export… button', () => {
    const markup = html(screen());
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.equal(all.find((n) => n.tag === 'main').attrs.id, 'main');
    const h1 = all.filter((n) => n.tag === 'h1');
    assert.equal(h1.length, 1);
    assert.equal(textFrom(h1[0]), 'Publishing studio — The Salt Orchard');
    assert.ok(plain(markup).includes('Prepare, validate and export your book.'));
    assert.ok(markup.includes('>Export…</button>'));
    assert.equal(textFrom(nodes(html(screen({ book: null }))).find((n) => n.tag === 'h1')), 'Publishing studio');
  });
  test('the edition bar shows the edition value or says none is set', () => {
    assert.match(plain(html(screen())), /Edition: First edition/);
    assert.match(plain(html(screen({ details: details({ values: { ...VALUES, edition: '' } }) }))), /Edition: No edition set/);
  });
  test('the cards, in order, each an h2', () => {
    const markup = html(screen());
    const h2 = nodes(markup).filter((n) => n.tag === 'h2').map(textFrom);
    assert.deepEqual(h2, ['Edition configuration', 'Book details', 'Included content', 'Live preview', 'Cover', 'Preflight & export']);
  });
  test('configuration is a read-out with a link to Typography & layout; included content lists what is set', () => {
    const markup = html(screen({ layout: m.layoutOf({ effective: { interior: { frontMatter: { dedication: 'For M.' } } } }) }));
    const text = plain(markup);
    for (const s of ['Trim size 6 x 9 inches', 'Font Literata (serif)', 'Size 11 pt', 'Line height 1.35', 'Chapter start On a right-hand page', 'Scene break Asterisks']) assert.ok(text.includes(s), s);
    assert.ok(markup.includes(`href="/books/${BOOK_ID}/interior"`));
    assert.ok(text.includes('Change in Typography & layout →'));
    assert.ok(text.includes('Front matter Dedication'));
    assert.ok(text.includes('Chapters 3 chapters'));
    assert.ok(!text.includes('Back matter'), 'nothing is set for the back matter');
  });
  test('the live preview is the interior frame made on request; before that an empty frame and a link to the full preview', () => {
    const markup = html(screen());
    assert.ok(markup.includes('>Show preview</button>'));
    assert.ok(markup.includes('>Open full preview</a>'));
    assert.ok(!markup.includes('<iframe'));
    const withFrame = html(h(P.PreviewCard, { bookId: BOOK_ID, interiorTo: '/x', initialSnapshotId: 'snap_1' }));
    assert.match(withFrame, /<iframe[^>]*title="Book interior preview"[^>]*src="\/api\/books\/book_01S5000000000000000000000A\/interior\/snapshots\/snap_1\/preview\.html"[^>]*sandbox="allow-scripts allow-same-origin"/);
    assert.ok(withFrame.includes('>Refresh preview</button>'));
  });
  test('the cover card says whether there is a cover image; none without a book', () => {
    assert.ok(plain(html(screen())).includes('No cover image yet.'));
    assert.ok(plain(html(screen({ book: { ...BOOK, cover_state: 'image', cover_url: '/c.png' } }))).includes('A cover image is set.'));
    assert.ok(!html(screen({ book: null })).includes('studio-cover'));
  });
  test('before a run: Not run yet, no rows, the run button; after: the summary and a row per check with icon and word', () => {
    const before = html(screen({ checked: false, items: m.exportItems({}) }));
    assert.ok(plain(before).includes('Not run yet'));
    assert.ok(before.includes('>Run the export checks</button>'));
    assert.ok(!before.includes('preflight-item'));
    const after = html(screen());
    const rows = nodes(after).filter((n) => n.tag === 'li' && hasClass(n, 'preflight-item'));
    assert.ok(rows.length >= 8);
    for (const level of ['pass', 'advisory', 'blocking']) assert.ok(rows.some((r) => r.attrs['data-level'] === level), level);
    assert.match(after.slice(after.indexOf('data-level="blocking"')), /aria-hidden="true" class="preflight-icon">✕<\/span><span class="preflight-word">Blocking<\/span>/);
    assert.match(plain(after), /1 error, \d+ advisor(y|ies)/);
    assert.ok(after.includes('>Run the export checks again</button>'));
  });
  test('checks still running say Checking and the run button is disabled', () => {
    const markup = html(screen({ items: m.exportItems({}), running: true }));
    assert.equal((markup.match(/class="preflight-word">Checking</g) ?? []).length, 3);
    assert.match(markup, /<button[^>]*disabled=""[^>]*>Checking…<\/button>/);
  });
  test('the EPUBCheck panel starts only from its button', () => {
    const markup = html(screen());
    assert.ok(markup.includes('>Check the EPUB with EPUBCheck</button>'));
    assert.ok(!markup.includes('validation-panel'), 'no check is running or shown before the button is pressed');
    const running = html(screen({ epub: epub({ check: { phase: 'running', id: 'val_1', job: null, cancelling: false } }) }));
    assert.ok(running.includes('Checking the EPUB'));
    assert.match(running, /<button[^>]*disabled=""[^>]*>Check the EPUB with EPUBCheck<\/button>/);
    const done = html(screen({ epub: epub({ check: { phase: 'done', id: 'val_1', job: { state: 'done', result: { outcome: 'passed', messages: [] } }, cancelling: false } }) }));
    assert.ok(done.includes('data-outcome="passed"'));
    assert.ok(done.includes('>Check the EPUB again</button>'));
    assert.ok(done.includes('>Download EPUB<'));
  });
  test('a viewer cannot start the EPUB check', () => {
    const markup = html(screen({ epub: epub({ canRun: false }) }));
    assert.match(markup, /<button[^>]*disabled=""[^>]*>Check the EPUB with EPUBCheck<\/button>/);
    assert.ok(plain(markup).includes('can read this book but not start a check'));
  });
  test('Export… and one button per format ask for the dialog (null for the default, the format key for a preset)', () => {
    const asked = [];
    const onExport = (f) => asked.push(f);
    const header = buttonsOf(m.StudioHeader({ book: BOOK, onExport }));
    assert.equal(textOf(header[0]), 'Export…');
    header[0].props.onClick();
    const card = buttonsOf(m.PreflightExportCard({ items: PASSING(), running: false, checked: true, onRerun: () => {}, onExport, children: null }));
    const exportButtons = card.filter((b) => /^Export /.test(textOf(b)));
    assert.deepEqual(exportButtons.map(textOf), ['Export Markdown…', 'Export Word…', 'Export EPUB…', 'Export PDF…']);
    for (const b of exportButtons) b.props.onClick();
    assert.deepEqual(asked, [null, 'markdown', 'docx', 'epub', 'pdf']);
    let reran = 0;
    buttonsOf(m.PreflightExportCard({ items: [], running: false, checked: false, onRerun: () => reran++, onExport, children: null })).find((b) => textOf(b) === 'Run the export checks').props.onClick();
    assert.equal(reran, 1);
  });
  test('the view wires the dialog: Export… opens ExportDialog preset to the chosen format', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../src/publish/PreflightView.jsx', import.meta.url), 'utf8');
    assert.match(src, /onExport=\{setExportFormat\}/);
    assert.match(src, /<ExportDialog book=\{book\.data\}.*initialFormat: exportFormat/);
  });
});

describe('the Book details card', () => {
  test('the form is the same: six labelled fields with their help, Save off until something changes', () => {
    const markup = html(screen());
    const all = nodes(markup);
    const form = all.find((n) => n.tag === 'form' && n.attrs['aria-label'] === 'Book details and edition');
    assert.ok(form);
    const inputs = [...walk(form)].filter((n) => n.tag === 'input');
    assert.deepEqual(inputs.map((n) => n.attrs.id), ['preflight-subtitle', 'preflight-pen_name', 'preflight-genre', 'preflight-language', 'preflight-edition', 'preflight-isbn', 'preflight-draft_version', 'preflight-word_target', 'preflight-planned_chapters', 'preflight-planned_scenes']);
    assert.deepEqual(inputs.slice(0, 6).map((n) => n.attrs.value), [VALUES.subtitle, VALUES.pen_name, VALUES.genre, VALUES.language, VALUES.edition, VALUES.isbn]);
    for (const label of ['Subtitle', 'Pen name', 'Genre', 'Language', 'Edition', 'ISBN']) assert.ok(markup.includes(`>${label}</label>`), label);
    for (const n of inputs) assert.ok(markup.includes(`id="${n.attrs.id}-help"`) && n.attrs['aria-describedby'].includes(`${n.attrs.id}-help`), n.attrs.id);
    assert.match(markup, /<button type="submit"[^>]*disabled=""[^>]*>Save book details<\/button>/, 'nothing to save yet');
    assert.match(markup, /<p role="status" class="secondary preflight-status"><\/p>/, 'the polite status region is always there');
    assert.ok(markup.includes('id="studio-details"'), 'the explorer link scrolls here');
  });
  test('submitting the form calls the page\'s save, which makes the existing PUT /metadata request', () => {
    let saved = 0;
    const el = m.DetailsPanel(details({ dirty: true, onSave: () => saved++ }));
    const find = (x) => (Array.isArray(x) ? x.map(find).find(Boolean) : x && x.props ? (x.type === 'form' ? x : find(x.props.children)) : null);
    const form = find(el);
    let prevented = false;
    form.props.onSubmit({ preventDefault: () => (prevented = true) });
    assert.equal(saved, 1);
    assert.ok(prevented);
  });
  test('typed values that break a rule show an inline message tied to the field, and Save is off', () => {
    const markup = html(screen({ details: details({ values: { ...VALUES, isbn: '978-0-306-40615-8', language: 'English' }, dirty: true }) }));
    assert.match(markup, /id="preflight-isbn"[^>]*aria-invalid="true"[^>]*aria-describedby="preflight-isbn-help preflight-isbn-error"/);
    assert.ok(markup.includes('id="preflight-isbn-error"') && markup.includes('id="preflight-language-error"'));
    assert.match(markup, /<button type="submit"[^>]*disabled=""[^>]*>Save book details<\/button>/);
    assert.match(html(screen({ details: details({ dirty: true }) })), /<button type="submit" class="btn btn-primary">Save book details<\/button>/);
  });
  test('saved, saving, error and conflict states', () => {
    assert.ok(html(screen({ details: details({ phase: 'saved' }) })).includes('<p role="status" class="secondary preflight-status">Saved</p>'));
    assert.ok(html(screen({ details: details({ phase: 'saving', dirty: true }) })).includes('Saving…'));
    const err = html(screen({ details: details({ phase: 'error', message: 'The details could not be saved (500). Nothing was changed.' }) }));
    assert.ok(err.includes('<p role="alert" class="field-error">The details could not be saved (500). Nothing was changed.</p>'));
    const conflict = html(screen({ details: details({ phase: 'conflict', message: 'The book details were changed somewhere else since you opened this page. Nothing was saved.', dirty: true }) }));
    assert.ok(conflict.includes('changed somewhere else'));
    assert.ok(conflict.includes('>Load the latest details</button>'));
  });
  test('loading and a book that cannot be read', () => {
    assert.ok(plain(html(screen({ details: details({ values: null }) }))).includes('Loading'));
    const failed = html(screen({ details: details({ values: null, loadError: 'This book was not found in the library.' }) }));
    assert.ok(failed.includes('<p role="alert" class="field-error">This book was not found in the library.</p>'));
    assert.ok(!failed.includes('<form'));
  });
  test('a viewer sees the values read-only: a list, no inputs, no Save', () => {
    const markup = html(screen({ details: details({ readOnly: true, values: { ...VALUES, subtitle: '' } }) }));
    const all = nodes(markup);
    assert.ok(!all.some((n) => n.tag === 'input' || n.tag === 'textarea' || n.tag === 'select'));
    assert.ok(!markup.includes('Save book details'));
    assert.ok(plain(markup).includes('You can read these details but not change them.'));
    const text = plain(markup.slice(markup.indexOf('<dl class="preflight-readonly"'), markup.indexOf('</dl>', markup.indexOf('<dl class="preflight-readonly"'))));
    assert.match(text, /Subtitle Not set/);
    assert.match(text, /ISBN 978-0-306-40615-7/);
    assert.match(text, /Genre literary, coastal gothic/);
  });
});

describe('the classic shell', () => {
  test('no explorer and no inspector aside; the page passes the accessibility audit in every state', () => {
    const markup = html(screen());
    assert.ok(!markup.includes('studio-inspector-page') && !markup.includes('studio-explorer-page') && !markup.includes('is-studio'));
    for (const el of [screen(), screen({ book: null, layout: null, details: details({ values: null }) }), screen({ details: details({ readOnly: true }) }), screen({ details: details({ values: { ...VALUES, isbn: 'x' }, dirty: true, phase: 'error', message: 'No.' }) }), screen({ checked: false, items: m.exportItems({}) }), screen({ items: m.exportItems({}), running: true }), screen({ epub: epub({ check: { phase: 'done', id: 'v', job: { result: { outcome: 'failed', messages: [{ severity: 'error', code: 'RSC-005', message: 'x' }] } }, cancelling: false } }) })]) {
      assert.deepEqual(audit(html(el), { landmarks: ['main'] }), []);
    }
  });
});

describe('the studio shell', () => {
  const asideOf = (markup, label) => nodes(markup).find((n) => n.tag === 'aside' && n.attrs['aria-label'] === label);
  const A11Y = { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true };
  test('explorer "Publish studio" with the mapped links; a check mark on Preflight only after a passing run', () => {
    const markup = studio(screen({ items: PASSING() }));
    const section = nodes(markup).find((n) => n.tag === 'section' && n.attrs['aria-label'] === 'Publish studio');
    assert.ok(section);
    assert.ok(hasClass(section, 'studio-explorer-page'));
    const text = textFrom(section);
    for (const label of ['Edition', 'Book details', 'Typography & layout', 'Preview', 'Cover', 'Preflight']) assert.ok(text.includes(label), label);
    assert.ok(!/Export history|Templates/.test(text));
    assert.equal([...walk(section)].filter((n) => hasClass(n, 'studio-nav-done')).length, 1);
    assert.ok(markup.includes(`href="/books/${BOOK_ID}/interior"`));
    const fresh = nodes(studio(screen({ checked: false, items: m.exportItems({}) }))).find((n) => n.tag === 'section' && n.attrs['aria-label'] === 'Publish studio');
    assert.equal([...walk(fresh)].filter((n) => hasClass(n, 'studio-nav-done')).length, 0);
  });
  test('the Publication inspector: mini header, status, metadata completeness, readiness; one main; audit is clean', () => {
    const markup = studio(screen({ items: PASSING(), lastRunAt: Date.now(), book: { ...BOOK, cover_state: 'image', cover_url: '/c.png' } }));
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.ok(hasClass(all.find((n) => n.tag === 'main'), 'is-studio'));
    const aside = asideOf(markup, 'Publication inspector');
    assert.ok(aside);
    assert.ok(hasClass(aside, 'studio-inspector-page'));
    const text = textFrom(aside);
    assert.ok(text.includes('The Salt Orchard') && text.includes('First edition') && text.includes('ISBN 978-0-306-40615-7') && text.includes('52,340 words'));
    assert.match(text, /Status Checks run this session Last result at \d\d:\d\d/);
    assert.match(text, /Metadata completeness 100%/);
    assert.match(text, /Export readiness/);
    assert.ok(text.includes('Export checks passed') && text.includes('Cover image present') && text.includes('Title and author set') && text.includes('Interior settings valid'));
    assert.ok(!text.includes('Validation notes'), 'nothing to note after a clean run');
    assert.equal(all.filter((n) => n.tag === 'form' && n.attrs['aria-label'] === 'Book details and edition').length, 1, 'the form is in the page only');
    assert.deepEqual(audit(markup, A11Y), []);
  });
  test('sections without data are left out: before a run no validation notes, no last-result line; without details no completeness; without a book no mini header', () => {
    const markup = studio(screen({ checked: false, items: m.exportItems({}), book: null, layout: null, details: details({ values: null }) }));
    const text = textFrom(asideOf(markup, 'Publication inspector'));
    assert.ok(text.includes('Checks not run this session'));
    for (const s of ['Last result', 'Validation notes', 'Metadata completeness', 'words']) assert.ok(!text.includes(s), s);
    assert.ok(text.includes('Export readiness') && text.includes('Export checks passed'));
    assert.ok(!text.includes('Cover image present') && !text.includes('Interior settings valid'));
    assert.deepEqual(audit(markup, A11Y), []);
  });
  test('validation notes list the errors and advisories of the last run', () => {
    const text = textFrom(asideOf(studio(screen()), 'Publication inspector'));
    assert.match(text, /Validation notes Blocking: Word export: The file did not match\./);
    assert.ok(text.includes('Advisory:'));
  });
  test('metadata completeness shows ✓ for filled fields and ○ for empty ones', () => {
    const text = textFrom(asideOf(studio(screen({ details: details({ values: { ...EMPTY, pen_name: 'x' } }) })), 'Publication inspector'));
    assert.match(text, /Metadata completeness 17%/);
    assert.match(text, /○ Not yet Subtitle .*✓ Done Pen name/);
  });
  test('a viewer in the studio sees the read-only list in the page; audit is clean', () => {
    const markup = studio(screen({ details: details({ readOnly: true }) }));
    assert.ok(nodes(markup).some((n) => n.tag === 'dl' && hasClass(n, 'preflight-readonly')));
    assert.ok(![...walk(nodes(markup).find((n) => n.tag === 'main'))].some((n) => n.tag === 'input'));
    assert.deepEqual(audit(markup, A11Y), []);
  });
});

describe('house rules', () => {
  test('the page makes no network call on its own at render time, and no new canonical types: only the book.md route is written', async () => {
    const { readFile } = await import('node:fs/promises');
    const src = await readFile(new URL('../src/publish/PreflightView.jsx', import.meta.url), 'utf8');
    const checks = await readFile(new URL('../src/publish/checks.js', import.meta.url), 'utf8');
    assert.ok(!/validations|startValidation\(/.test(checks), 'the checks module never starts EPUBCheck');
    assert.ok((src.match(/startValidation\(/g) ?? []).length === 1, 'EPUBCheck is started from one place: the button handler');
    assert.ok(!/https?:\/\//.test(src + checks), 'no absolute URLs');
  });
});
