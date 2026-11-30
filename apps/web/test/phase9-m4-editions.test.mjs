// v3 Phase 9 M4 in the web app: editions in the Publishing studio. Pure helpers (ISBN, BISAC, price, date, keywords, the form and its patch), the requests (with a fake fetch), the
// export address with an edition, and server-rendered markup of the switcher, the editor, the export history and the studio page.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const BOOK_ID = 'book_01S5000000000000000000000A';
let vite;
let M; // editions/model.js
let R; // editions/requests.js
let X; // export/requests.js
let C; // components
let P; // PreflightScreen
let L; // interior/requests.js
let V; // export/validation.js
let I; // interior/InteriorView.jsx
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  M = await vite.ssrLoadModule('/src/publish/editions/model.js');
  R = await vite.ssrLoadModule('/src/publish/editions/requests.js');
  X = await vite.ssrLoadModule('/src/export/requests.js');
  V = await vite.ssrLoadModule('/src/export/validation.js');
  I = await vite.ssrLoadModule('/src/interior/InteriorView.jsx');
  L = await vite.ssrLoadModule('/src/interior/requests.js');
  C = {
    ...(await vite.ssrLoadModule('/src/publish/editions/EditionSwitcher.jsx')),
    ...(await vite.ssrLoadModule('/src/publish/editions/EditionEditor.jsx')),
    ...(await vite.ssrLoadModule('/src/publish/editions/ExportHistoryCard.jsx')),
  };
  P = await vite.ssrLoadModule('/src/publish/PreflightView.jsx');
});
after(async () => {
  await vite?.close();
});

const html = (el) => renderToStaticMarkup(el);
const plain = (markup) => markup.replace(/<[^>]+>/g, ' ').replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&rsquo;/g, "'").replace(/\s+/g, ' ').trim();

const PAPERBACK = {
  slug: 'paperback',
  name: 'Paperback',
  format: 'print',
  primary: true,
  virtual: false,
  isbn: '978-0-306-40615-7',
  version: 'First edition',
  interior: { trim: '5.5x8.5', fontSize: 10.5 },
  include: { front: ['title', 'copyright'], back: ['about-author'], exclude_statuses: ['outline'] },
  cover: 'assets/cover.png',
  distribution: { bisac: ['FIC019000'], keywords: ['coastal', 'gothic'], price: { amount: 12.99, currency: 'USD' }, publication_date: '2027-03-01', publisher: 'Salt Press' },
  id: 'ed1',
  file: 'publish/editions/paperback.md',
  notes: 'Main edition',
  created: '2026-11-30',
  sha256: 'sha-1',
};
const EBOOK = { ...PAPERBACK, slug: 'ebook', name: 'Ebook', format: 'ebook', primary: false, isbn: null, version: null, interior: {}, include: { front: [], back: [], exclude_statuses: [] }, cover: null, distribution: {}, id: 'ed2', sha256: 'sha-2', notes: '' };
const VIRTUAL = { ...EBOOK, slug: null, name: 'Primary edition', primary: true, virtual: true, id: 'virtual', file: '' };

describe('labels and the address', () => {
  test('editionLabel: name, format, primary', () => {
    assert.equal(M.editionLabel({ name: 'Paperback', format: 'print', primary: true }), 'Paperback · print · primary');
    assert.equal(M.editionLabel({ name: 'Ebook', format: 'ebook', primary: false }), 'Ebook · ebook');
  });
  test('?edition= is read, set and removed, other parameters kept', () => {
    assert.equal(M.parseEditionSearch('?edition=ebook&x=1'), 'ebook');
    assert.equal(M.parseEditionSearch(''), null);
    assert.equal(M.editionHref('/books/b/preflight', '?x=1', '#a', 'ebook'), '/books/b/preflight?x=1&edition=ebook#a');
    assert.equal(M.editionHref('/books/b/preflight', '?edition=ebook', '', null), '/books/b/preflight');
  });
  test('selectedEdition: the named one, else the primary, else the first', () => {
    assert.equal(M.selectedEdition([EBOOK, PAPERBACK], 'ebook').slug, 'ebook');
    assert.equal(M.selectedEdition([EBOOK, PAPERBACK], 'nope').slug, 'paperback');
    assert.equal(M.selectedEdition([EBOOK], null).slug, 'ebook');
    assert.equal(M.selectedEdition([], null), null);
  });
});

describe('field checks', () => {
  test('ISBN-10 and ISBN-13 check digits', () => {
    assert.equal(M.isValidIsbn('978-0-306-40615-7'), true);
    assert.equal(M.isValidIsbn('9780306406157'), true);
    assert.equal(M.isValidIsbn('0-306-40615-2'), true);
    assert.equal(M.isValidIsbn('080442957X'), true);
    assert.equal(M.isValidIsbn('978-0-306-40615-8'), false);
    assert.equal(M.isValidIsbn('0306406153'), false);
    assert.equal(M.isValidIsbn('12345'), false);
    assert.equal(M.isValidIsbn('978--0306406157'), false);
    assert.equal(M.isValidIsbn(null), false);
  });
  test('BISAC codes: three capitals and six digits; text is split and upper-cased', () => {
    assert.equal(M.isBisac('FIC019000'), true);
    assert.equal(M.isBisac('fic019000'), false);
    assert.equal(M.isBisac('FIC01900'), false);
    assert.deepEqual(M.parseBisac('fic019000, FIC031000  fic019000'), ['FIC019000', 'FIC031000']);
  });
  test('price: at most 2 decimals', () => {
    assert.equal(M.parsePrice('12.99'), 12.99);
    assert.equal(M.parsePrice('12'), 12);
    assert.equal(M.parsePrice('12.5'), 12.5);
    assert.equal(M.parsePrice('12.999'), null);
    assert.equal(M.parsePrice('-1'), null);
    assert.equal(M.parsePrice('abc'), null);
    assert.equal(M.parsePrice(''), null);
  });
  test('date: a real YYYY-MM-DD', () => {
    assert.equal(M.isDate('2027-03-01'), true);
    assert.equal(M.isDate('2027-02-30'), false);
    assert.equal(M.isDate('03/01/2027'), false);
  });
  test('keywords: comma text, trimmed, no empties, no repeats', () => {
    assert.deepEqual(M.parseKeywords(' coastal, gothic ,, coastal ,  sea  '), ['coastal', 'gothic', 'sea']);
    assert.deepEqual(M.parseKeywords(''), []);
  });
  test('validateForm names each bad field and passes a good one', () => {
    assert.deepEqual(M.validateForm(M.formFromEdition(PAPERBACK)), {});
    const f = { ...M.formFromEdition(PAPERBACK), name: ' ', isbn: '123', bisac: 'FIC019000, nope', price: '1.234', publicationDate: '2027-13-01', interior: { fontSize: 30 } };
    const p = M.validateForm(f);
    assert.deepEqual(Object.keys(p).sort(), ['bisac', 'interior.fontSize', 'isbn', 'name', 'price', 'publicationDate']);
  });
});

describe('the form and its patch', () => {
  test('an untouched form gives an empty patch', () => {
    assert.deepEqual(M.patchOf(PAPERBACK, M.formFromEdition(PAPERBACK)), {});
    assert.deepEqual(M.patchOf(EBOOK, M.formFromEdition(EBOOK)), {});
  });
  test('only the changed keys are sent', () => {
    const f = { ...M.formFromEdition(PAPERBACK), name: 'Trade paperback', version: 'Second edition' };
    assert.deepEqual(M.patchOf(PAPERBACK, f), { name: 'Trade paperback', version: 'Second edition' });
  });
  test('emptied fields are removed with null', () => {
    const f = { ...M.formFromEdition(PAPERBACK), isbn: '', version: ' ', cover: null, interior: {}, front: [], back: [], excludeStatuses: [], bisac: '', keywords: '', price: '', publicationDate: '', publisher: '' };
    assert.deepEqual(M.patchOf(PAPERBACK, f), { isbn: null, version: null, cover: null, interior: null, include: null, distribution: null });
  });
  test('include and distribution are sent whole; the price keeps its currency', () => {
    const f = { ...M.formFromEdition(EBOOK), back: ['about-author'], excludeStatuses: ['final', 'outline'], price: '4.5', currency: 'GBP', bisac: 'fic019000' };
    assert.deepEqual(M.patchOf(EBOOK, f), {
      include: { front: [], back: ['about-author'], exclude_statuses: ['outline', 'final'] },
      distribution: { bisac: ['FIC019000'], price: { amount: 4.5, currency: 'GBP' } },
    });
  });
  test('a use-book-setting interior key is removed from the map', () => {
    const f = M.formFromEdition(PAPERBACK);
    delete f.interior.fontSize;
    assert.deepEqual(M.patchOf(PAPERBACK, f), { interior: { trim: '5.5x8.5' } });
  });
});

describe('what the studio cards show', () => {
  const layoutOf = () => L.layoutOf(null);
  test('effectiveLayout puts the edition overrides over the book settings', () => {
    const layout = layoutOf();
    const l = M.effectiveLayout(layout, PAPERBACK);
    assert.equal(l.trim, '5.5x8.5');
    assert.equal(l.fontSize, 10.5);
    assert.equal(l.font, layout.font);
    assert.equal(M.effectiveLayout(layout, VIRTUAL), layout);
    assert.equal(M.effectiveLayout(null, PAPERBACK), null);
  });
  test('editionContent lists the edition front and back matter', () => {
    const layout = layoutOf();
    const c = M.editionContent({ layout, book: null, edition: PAPERBACK });
    assert.deepEqual(c.front, ['Title page', 'Copyright page']);
    assert.deepEqual(c.back, ['About the author']);
  });
  test('exportEditionOf: slug, name and the statuses the edition leaves out; the virtual edition has no slug', () => {
    assert.deepEqual(M.exportEditionOf(PAPERBACK), { slug: 'paperback', name: 'Paperback', excludeStatuses: ['outline'] });
    assert.equal(M.exportEditionOf(VIRTUAL).slug, null);
    assert.equal(M.exportEditionOf(null), null);
  });
  test('historyRows: edition names, Primary, sizes, outcomes, at most the limit', () => {
    const rows = [
      { id: '1', at: '2026-11-30T10:05:00', owner: 'u', book: 'b', edition: 'paperback', format: 'epub', include: 'manuscript', filename: 'x.epub', bytes: 2048, outcome: 'completed' },
      { id: '2', at: '2026-11-30T09:00:00', owner: 'u', book: 'b', edition: null, format: 'pdf', include: 'manuscript', filename: 'x.pdf', bytes: null, outcome: 'failed' },
    ];
    const out = M.historyRows(rows, [PAPERBACK, EBOOK]);
    assert.deepEqual(out.map((r) => [r.edition, r.format, r.size, r.outcome]), [['Paperback', 'EPUB', '2.0 KB', 'Completed'], ['Primary', 'PDF', '—', 'Failed']]);
    assert.equal(M.historyRows(Array.from({ length: 30 }, (_, i) => ({ id: String(i) })), []).length, 20);
    assert.equal(M.sizeText(5 * 1024 * 1024), '5.0 MB');
  });
});

describe('requests', () => {
  const reply = (status, json) => async () => ({ status, ok: status >= 200 && status < 300, json: async () => json });
  test('the export address adds &edition= only when a slug is given', () => {
    assert.equal(X.exportUrl('b1', { format: 'epub', edition: 'ebook' }), '/api/books/b1/export?format=epub&sceneTitles=0&edition=ebook');
    assert.equal(X.exportUrl('b1', { format: 'epub' }), '/api/books/b1/export?format=epub&sceneTitles=0');
    assert.equal(X.exportUrl('b1', { format: 'epub', edition: null }), '/api/books/b1/export?format=epub&sceneTitles=0');
    assert.equal(X.exportUrl('b1', { format: 'pdf', excludeStatuses: ['outline'], edition: 'a b' }), '/api/books/b1/export?format=pdf&sceneTitles=0&excludeStatuses=outline&page=letter&edition=a%20b');
  });
  test('addresses', () => {
    const u = R.editionUrls('b1');
    assert.equal(u.list, '/api/books/b1/editions');
    assert.equal(u.init, '/api/books/b1/editions/init');
    assert.equal(u.edition('e/1'), '/api/books/b1/editions/e%2F1');
    assert.equal(u.primary('ebook'), '/api/books/b1/editions/ebook/primary');
    assert.equal(u.archive('ebook'), '/api/books/b1/editions/ebook/archive');
    assert.equal(u.log(20), '/api/books/b1/exports/log?limit=20');
  });
  test('fetchEditions reads the list and the virtual flag', async () => {
    const r = await R.fetchEditions('b1', reply(200, { editions: [VIRTUAL], virtual: true }));
    assert.equal(r.ok, true);
    assert.equal(r.virtual, true);
    assert.equal(r.editions.length, 1);
    const bad = await R.fetchEditions('b1', reply(500, null));
    assert.equal(bad.ok, false);
  });
  test('updateEdition posts the patch with base_sha256 and the write header', async () => {
    let seen;
    const r = await R.updateEdition('b1', 'ebook', { name: 'E' }, 'sha-2', async (url, init) => {
      seen = { url, init };
      return { status: 200, json: async () => ({ ok: true, slug: 'ebook', sha256: 'sha-3' }) };
    });
    assert.equal(r.ok, true);
    assert.equal(seen.url, '/api/books/b1/editions/ebook');
    assert.equal(seen.init.method, 'POST');
    assert.equal(seen.init.headers['x-storyforge'], '1');
    assert.deepEqual(JSON.parse(seen.init.body), { name: 'E', base_sha256: 'sha-2' });
  });
  test('a 409 is a conflict with the reload message; REFUSED_PRIMARY is explained; a network failure is status 0', async () => {
    const c = await R.updateEdition('b1', 'ebook', {}, 'x', reply(409, { code: 'CONFLICT' }));
    assert.equal(c.conflict, true);
    assert.equal(c.message, 'Someone else changed this edition; reloaded');
    const a = await R.archiveEdition('b1', 'paperback', reply(409, { code: 'REFUSED_PRIMARY', message: 'The primary edition cannot be archived while others exist.' }));
    assert.equal(a.ok, false);
    assert.match(a.message, /primary edition cannot be archived/);
    const a2 = await R.archiveEdition('b1', 'paperback', reply(400, { code: 'REFUSED_PRIMARY' }));
    assert.match(a2.message, /Make another edition primary first/);
    const n = await R.makePrimary('b1', 'ebook', async () => {
      throw new Error('down');
    });
    assert.equal(n.status, 0);
    assert.equal(n.ok, false);
  });
  test('fetchExportLog: rows, 503 as damaged, other failures', async () => {
    const ok = await R.fetchExportLog('b1', 20, reply(200, { rows: [{ id: '1' }] }));
    assert.deepEqual(ok, { ok: true, rows: [{ id: '1' }] });
    const damaged = await R.fetchExportLog('b1', 20, reply(503, { code: 'LOG_DAMAGED' }));
    assert.equal(damaged.damaged, true);
    assert.equal(damaged.message, 'Export history cannot be read');
    const other = await R.fetchExportLog('b1', 20, reply(500, null));
    assert.equal(other.damaged, false);
  });
});

describe('rendered cards', () => {
  test('the switcher: a chip per edition with the primary marked, the selected one pressed, New edition', () => {
    const markup = html(h(C.EditionSwitcher, { editions: [PAPERBACK, EBOOK], selectedSlug: 'ebook' }));
    const text = plain(markup);
    assert.ok(text.includes('Paperback · print · primary'));
    assert.ok(text.includes('Ebook · ebook'));
    assert.ok(text.includes('New edition'));
    assert.equal((markup.match(/aria-pressed="true"/g) ?? []).length, 1);
    assert.ok(/aria-pressed="true"[^>]*>Ebook/.test(markup));
  });
  test('a virtual edition: its name and Create editions; a reader without write rights gets neither button', () => {
    const text = plain(html(h(C.EditionSwitcher, { editions: [VIRTUAL], virtual: true })));
    assert.ok(text.includes('Primary edition (from book details)'));
    assert.ok(text.includes('Create editions'));
    const ro = plain(html(h(C.EditionSwitcher, { editions: [VIRTUAL], virtual: true, readOnly: true })));
    assert.ok(!ro.includes('Create editions') && !ro.includes('New edition'));
  });
  test('loading and a failed read', () => {
    assert.ok(plain(html(h(C.EditionSwitcher, { editions: [], loading: true }))).includes('Loading editions'));
    assert.ok(plain(html(h(C.EditionSwitcher, { editions: [], loadError: 'The editions could not be read.' }))).includes('The editions could not be read.'));
  });
  test('the editor shows the edition values, Use book setting, Apply preset, Make primary only for a non-primary edition', () => {
    const main = html(h(C.EditionEditor, { bookId: BOOK_ID, edition: PAPERBACK }));
    assert.ok(main.includes('value="978-0-306-40615-7"'));
    assert.ok(main.includes('value="Salt Press"'));
    assert.ok(main.includes('value="FIC019000"'));
    assert.ok(main.includes('value="coastal, gothic"'));
    assert.ok(main.includes('value="12.99"'));
    assert.ok(main.includes('assets/cover.png'));
    assert.ok(main.includes('Use book setting'));
    assert.ok(main.includes('Apply preset'));
    assert.ok(main.includes('Archive'));
    assert.ok(!main.includes('Make primary'));
    assert.equal((main.match(/name="edition-front"[^>]*checked/g) ?? []).length, 2);
    const other = plain(html(h(C.EditionEditor, { bookId: BOOK_ID, edition: EBOOK })));
    assert.ok(other.includes('Make primary'));
    assert.ok(other.includes('No cover for this edition'));
  });
  test('the editor of the virtual edition points to Book details and offers Create editions', () => {
    const text = plain(html(h(C.EditionEditor, { bookId: BOOK_ID, edition: VIRTUAL, virtual: true })));
    assert.ok(text.includes('Book details'));
    assert.ok(text.includes('Create editions'));
    assert.ok(!text.includes('Save edition'));
  });
  test('a read-only editor has no save, upload or archive', () => {
    const text = plain(html(h(C.EditionEditor, { bookId: BOOK_ID, edition: PAPERBACK, readOnly: true })));
    assert.ok(!text.includes('Save edition') && !text.includes('Upload cover') && !text.includes('Archive'));
  });
  test('the export history: rows, the empty state, the damaged state', () => {
    const rows = [{ id: '1', at: '2026-11-30T10:05:00', edition: 'paperback', format: 'docx', filename: 'salt.docx', bytes: 1536, outcome: 'completed' }];
    const text = plain(html(h(C.ExportHistoryCard, { state: 'ready', rows, editions: [PAPERBACK] })));
    assert.ok(text.includes('Paperback') && text.includes('Word') && text.includes('salt.docx') && text.includes('1.5 KB') && text.includes('Completed'));
    assert.ok(plain(html(h(C.ExportHistoryCard, { state: 'ready', rows: [] }))).includes('No exports yet'));
    assert.ok(plain(html(h(C.ExportHistoryCard, { state: 'damaged', rows: [] }))).includes('Export history cannot be read'));
  });
});

describe('the studio page with editions', () => {
  const noop = () => {};
  const base = () => ({ bookId: BOOK_ID, book: { id: BOOK_ID, title: 'The Salt Orchard', cover_state: 'none' }, layout: L.layoutOf(null), items: [], checked: false, epub: { check: null, canRun: true }, details: { values: { subtitle: '', pen_name: 'r', genre: '', language: 'en', edition: 'Book edition', isbn: '' }, readOnly: false, phase: 'idle', message: null, dirty: false } });
  const eds = (over) => ({ editions: [PAPERBACK, EBOOK], virtual: false, selected: EBOOK, selectedSlug: 'ebook', busy: false, error: null, flash: null, onSelect: noop, onCreate: noop, onInit: noop, onSave: noop, onPrimary: noop, onArchive: noop, ...over });
  test('the selected edition drives the configuration and the included content', () => {
    const text = plain(html(h(P.PreflightScreen, { ...base(), editions: eds({ selected: PAPERBACK, selectedSlug: 'paperback' }), exportLog: { state: 'ready', rows: [] } })));
    assert.ok(text.includes('5.5 x 8.5 inches'));
    assert.ok(text.includes('10.5 pt'));
    assert.ok(text.includes('Title page, Copyright page'));
    assert.ok(text.includes('No exports yet'));
  });
  test('a book without edition files still shows the book edition text through the switcher', () => {
    const text = plain(html(h(P.PreflightScreen, { ...base(), editions: eds({ editions: [VIRTUAL], virtual: true, selected: VIRTUAL, selectedSlug: null }) })));
    assert.ok(text.includes('Primary edition (from book details)'));
    assert.ok(text.includes('Create editions'));
  });
});

describe('round 2: validation, interior and the ISBN notice', () => {
  const fake = (calls) => async (url, init) => {
    calls.push({ url, init });
    return { status: 202, json: async () => ({ validationId: 'v1' }) };
  };
  test('startValidation sends the edition slug only when there is one', async () => {
    const calls = [];
    await V.startValidation('b1', { excludeStatuses: ['outline'], edition: 'ebook' }, fake(calls));
    assert.deepEqual(JSON.parse(calls[0].init.body), { sceneTitles: false, excludeStatuses: ['outline'], include: 'manuscript', edition: 'ebook' });
    await V.startValidation('b1', {}, fake(calls));
    assert.equal('edition' in JSON.parse(calls[1].init.body), false);
    await V.startValidation('b1', { edition: null }, fake(calls));
    assert.equal('edition' in JSON.parse(calls[2].init.body), false);
  });
  test('the interior requests carry the edition', async () => {
    assert.equal(L.fingerprintUrl('b1'), '/api/books/b1/interior/fingerprint');
    assert.equal(L.fingerprintUrl('b1', 'ebook'), '/api/books/b1/interior/fingerprint?edition=ebook');
    assert.deepEqual(L.snapshotBody(null), {});
    assert.deepEqual(L.snapshotBody('ebook'), { edition: 'ebook' });
    const calls = [];
    const f = async (url, init) => {
      calls.push({ url, init });
      return { status: 201, json: async () => ({ snapshotId: 's1', fingerprint: 'f', report: {} }) };
    };
    await L.createSnapshot('b1', f, 'ebook');
    assert.deepEqual(JSON.parse(calls[0].init.body), { edition: 'ebook' });
    await L.createSnapshot('b1', f);
    assert.equal(calls[1].init.body, '{}');
    await L.readFingerprint('b1', async (url) => {
      calls.push({ url });
      return { status: 200, json: async () => ({ fingerprint: 'x' }) };
    }, 'ebook');
    assert.equal(calls[2].url, '/api/books/b1/interior/fingerprint?edition=ebook');
  });
  test('the studio links to the interior page with the edition of a real edition only', () => {
    assert.equal(M.interiorEditionHref('/books/b/interior', PAPERBACK), '/books/b/interior?edition=paperback');
    assert.equal(M.interiorEditionHref('/books/b/interior', VIRTUAL), '/books/b/interior');
    assert.equal(M.interiorEditionHref('/books/b/interior', null), '/books/b/interior');
  });
  test('the save target: a real edition, else the book; the note and the chip say which', () => {
    assert.deepEqual(M.interiorSaveTarget(PAPERBACK), { kind: 'edition', slug: 'paperback', name: 'Paperback' });
    assert.deepEqual(M.interiorSaveTarget(VIRTUAL), { kind: 'book' });
    assert.deepEqual(M.interiorSaveTarget(null), { kind: 'book' });
    assert.equal(M.savedNote(M.interiorSaveTarget(PAPERBACK)), 'Saved to Paperback');
    assert.equal(M.savedNote({ kind: 'book' }), 'Saved to the book');
    assert.equal(M.previewingText(PAPERBACK), 'Previewing: Paperback');
    assert.equal(M.previewingText(null), 'Previewing: Primary edition');
  });
  test('the edition save body merges the changed keys over its interior; null removes it all', () => {
    assert.deepEqual(M.interiorSaveBody(PAPERBACK, { fontSize: 12, font: 'inter' }), { interior: { trim: '5.5x8.5', fontSize: 12, font: 'inter' } });
    assert.deepEqual(M.interiorSaveBody(EBOOK, { trim: '6x9' }), { interior: { trim: '6x9' } });
    assert.deepEqual(M.interiorSaveBody(PAPERBACK, null), { interior: null });
  });
  test('the ISBN notice: only with edition files, a primary ISBN, and a difference', () => {
    const eds = [PAPERBACK, EBOOK];
    assert.deepEqual(M.isbnNotice({ editions: eds, bookIsbn: '0306406152' }), { primaryIsbn: '978-0-306-40615-7', bookIsbn: '0306406152' });
    assert.equal(M.isbnNotice({ editions: eds, bookIsbn: '9780306406157' }), null);
    assert.equal(M.isbnNotice({ editions: eds, bookIsbn: '978 0 306 40615 7' }), null);
    assert.equal(M.isbnNotice({ editions: [VIRTUAL], virtual: true, bookIsbn: '1' }), null);
    assert.equal(M.isbnNotice({ editions: [{ ...PAPERBACK, isbn: null }, EBOOK], bookIsbn: '1' }), null);
    assert.equal(M.isbnNotice({ editions: eds, bookIsbn: null }), null);
    assert.equal(M.isbnNotice({ editions: [EBOOK], bookIsbn: '1' }), null);
    const n = M.isbnNotice({ editions: eds, bookIsbn: '0306406152' });
    assert.equal(M.isbnNoticeText(n), "The primary edition's ISBN (978-0-306-40615-7) is used for exports. Book details still say 0306406152.");
    assert.match(M.isbnNoticeText({ primaryIsbn: 'X', bookIsbn: '' }), /Book details have no ISBN/);
  });
  test('the notice renders with its button; the interior page names the edition and offers Use book settings only for one', () => {
    const n = { primaryIsbn: '978-0-306-40615-7', bookIsbn: '0306406152' };
    const text = plain(html(h(C.IsbnNotice, { notice: n })));
    assert.ok(text.includes('Update book details') && text.includes('is used for exports'));
    assert.ok(!plain(html(h(C.IsbnNotice, { notice: n, readOnly: true }))).includes('Update book details'));
    assert.equal(html(h(C.IsbnNotice, { notice: null })), '');
    const screen = (over) => html(h(I.InteriorScreen, { bookId: BOOK_ID, layout: L.layoutOf(null), phase: 'idle', ...over }));
    assert.ok(plain(screen({ previewing: 'Previewing: Paperback', onUseBookSettings: () => {} })).includes('Previewing: Paperback'));
    assert.ok(plain(screen({ previewing: 'Previewing: Paperback', onUseBookSettings: () => {} })).includes('Use book settings'));
    assert.ok(plain(screen({})).includes('Previewing: Primary edition'));
    assert.ok(!plain(screen({})).includes('Use book settings'));
  });
});
