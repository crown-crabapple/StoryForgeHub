// V3 Phase 4: the Preflight page. Pure helpers (ISBN check digit, language tag, reading the six details from book.md, the patch, the save request, the export checks and the check list)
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
let D; // details.js on its own: it shares the names patchOf and normalised with interior/requests.js
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  D = await vite.ssrLoadModule('/src/publish/details.js');
  for (const p of ['/src/publish/PreflightView.jsx', '/src/publish/checks.js', '/src/interior/requests.js', '/src/platform/StudioShell.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx', '/src/shortcuts/ShortcutsContext.jsx']) {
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

// ------------------------------------------------------------------------------------------------------------------------------------------------ markup

const items = () => [
  ...m.exportItems({ markdown: { state: 'pass', bytes: 2048 }, docx: { state: 'blocking', message: 'The file did not match.', problems: [] }, epub: { state: 'unavailable', message: 'Down.' } }),
  ...m.bookItems({ book: { scene_count: 3, error_count: 0, warning_count: 0 }, details: VALUES }),
  ...m.interiorItems(m.layoutOf(null)),
];
const epub = (over = {}) => ({ check: null, canRun: true, ...over });
const details = (over = {}) => ({ values: VALUES, readOnly: false, phase: 'idle', message: null, dirty: false, ...over });
const screen = (over = {}) => h(m.PreflightScreen, { bookId: BOOK_ID, items: items(), epub: epub(), details: details(), ...over });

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

describe('Preflight in the classic shell', () => {
  test('one main with the h1 Preflight; the Checks list shows icon and word for every state', () => {
    const markup = html(screen());
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.equal(all.find((n) => n.tag === 'main').attrs.id, 'main');
    assert.equal(all.filter((n) => n.tag === 'h1').length, 1);
    assert.ok(markup.includes('<h1>Preflight</h1>'));
    assert.ok(markup.includes('>Checks</h2>'));
    const rows = all.filter((n) => n.tag === 'li' && hasClass(n, 'preflight-item'));
    assert.ok(rows.length >= 8);
    for (const level of ['pass', 'advisory', 'blocking']) assert.ok(rows.some((r) => r.attrs['data-level'] === level), level);
    const blockingRow = markup.slice(markup.indexOf('data-level="blocking"'));
    assert.match(blockingRow, /aria-hidden="true" class="preflight-icon">✕<\/span><span class="preflight-word">Blocking<\/span>/);
    assert.ok(markup.includes('class="preflight-word">Passed<'));
    assert.ok(markup.includes('class="preflight-word">Advisory<'));
    assert.ok(markup.includes('class="preflight-word">Checking<') === false, 'nothing is pending in this render');
    assert.match(plain(markup), /1 blocking, \d+ advisory, \d+ passed\./);
  });
  test('checks still running say Checking and the rerun button is disabled', () => {
    const markup = html(screen({ items: m.exportItems({}), running: true }));
    assert.equal((markup.match(/class="preflight-word">Checking</g) ?? []).length, 3);
    assert.ok(plain(markup).includes('Checking… 3 checks are still running.'));
    assert.match(markup, /<button[^>]*disabled=""[^>]*>Checking…<\/button>/);
  });
  test('links to the Book interior page and its report; the EPUBCheck panel starts only from its button', () => {
    const markup = html(screen());
    assert.ok(markup.includes(`href="/books/${BOOK_ID}/interior"`));
    assert.ok(plain(markup).includes('Report, after you choose Refresh preview'));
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
  test('the Book details form sits after the checks, in place, with all six labelled fields and their help', () => {
    const markup = html(screen());
    const all = nodes(markup);
    assert.ok(!markup.includes('studio-inspector-page'));
    assert.ok(markup.indexOf('Book details &amp; edition') > markup.indexOf('>Checks</h2>'));
    const form = all.find((n) => n.tag === 'form' && n.attrs['aria-label'] === 'Book details and edition');
    assert.ok(form);
    const inputs = [...walk(form)].filter((n) => n.tag === 'input');
    assert.deepEqual(inputs.map((n) => n.attrs.id), ['preflight-subtitle', 'preflight-pen_name', 'preflight-genre', 'preflight-language', 'preflight-edition', 'preflight-isbn']);
    assert.deepEqual(inputs.map((n) => n.attrs.value), [VALUES.subtitle, VALUES.pen_name, VALUES.genre, VALUES.language, VALUES.edition, VALUES.isbn]);
    for (const label of ['Subtitle', 'Pen name', 'Genre', 'Language', 'Edition', 'ISBN']) assert.ok(markup.includes(`>${label}</label>`), label);
    for (const n of inputs) assert.ok(markup.includes(`id="${n.attrs.id}-help"`) && n.attrs['aria-describedby'].includes(`${n.attrs.id}-help`), n.attrs.id);
    assert.match(markup, /<button type="submit"[^>]*disabled=""[^>]*>Save book details<\/button>/, 'nothing to save yet');
    assert.match(markup, /<p role="status" class="secondary preflight-status"><\/p>/, 'the polite status region is always there');
  });
  test('typed values that break a rule show an inline message tied to the field, and Save is off', () => {
    const markup = html(screen({ details: details({ values: { ...VALUES, isbn: '978-0-306-40615-8', language: 'English' }, dirty: true }) }));
    assert.match(markup, /id="preflight-isbn"[^>]*aria-invalid="true"[^>]*aria-describedby="preflight-isbn-help preflight-isbn-error"/);
    assert.ok(markup.includes('id="preflight-isbn-error"') && markup.includes('id="preflight-language-error"'));
    assert.match(markup, /<button type="submit"[^>]*disabled=""[^>]*>Save book details<\/button>/);
    const ok = html(screen({ details: details({ dirty: true }) }));
    assert.match(ok, /<button type="submit" class="btn btn-primary">Save book details<\/button>/);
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
    const dl = all.find((n) => n.tag === 'dl');
    assert.ok(dl);
    const text = plain(markup.slice(markup.indexOf('<dl'), markup.indexOf('</dl>')));
    assert.match(text, /Subtitle Not set/);
    assert.match(text, /ISBN 978-0-306-40615-7/);
    assert.match(text, /Genre literary, coastal gothic/);
  });
  test('the classic page passes the accessibility audit, in every state', () => {
    for (const el of [screen(), screen({ details: details({ readOnly: true }) }), screen({ details: details({ values: { ...VALUES, isbn: 'x' }, dirty: true, phase: 'error', message: 'No.' }) }), screen({ items: m.exportItems({}), running: true }), screen({ epub: epub({ check: { phase: 'done', id: 'v', job: { result: { outcome: 'failed', messages: [{ severity: 'error', code: 'RSC-005', message: 'x' }] } }, cancelling: false } }) })]) {
      assert.deepEqual(audit(html(el), { landmarks: ['main'] }), []);
    }
  });
});

describe('Preflight in the studio', () => {
  test('the checks stay the main content; the form is the inspector aside "Book details"; one main; audit is clean', () => {
    const markup = studio(screen());
    const all = nodes(markup);
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    const main = all.find((n) => n.tag === 'main');
    assert.ok(hasClass(main, 'is-studio'));
    assert.ok([...walk(main)].some((n) => n.tag === 'h2' && n.attrs.id === 'preflight-checks-h'));
    const aside = all.filter((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Book details');
    assert.equal(aside.length, 1);
    assert.ok(hasClass(aside[0], 'studio-inspector-page'));
    const inside = [...walk(aside[0])];
    assert.ok(inside.some((n) => n.tag === 'form' && n.attrs['aria-label'] === 'Book details and edition'));
    assert.equal(inside.filter((n) => n.tag === 'input').length, 6);
    assert.equal(all.filter((n) => n.tag === 'form' && n.attrs['aria-label'] === 'Book details and edition').length, 1);
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
  });
  test('a viewer in the studio sees the read-only list in the inspector', () => {
    const markup = studio(screen({ details: details({ readOnly: true }) }));
    const all = nodes(markup);
    const aside = all.find((n) => n.tag === 'aside' && n.attrs['aria-label'] === 'Book details');
    assert.ok([...walk(aside)].some((n) => n.tag === 'dl'));
    assert.ok(![...walk(aside)].some((n) => n.tag === 'input'));
    assert.deepEqual(audit(markup, { landmarks: ['banner', 'navigation', 'main', 'complementary'], page: true }), []);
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
