// The Series world (/books/:id/shared): the pure model (grouping, bring-in rows, words) and the server-rendered page with injected data.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/series/world-model.js', '/src/series/SeriesWorld.jsx', '/src/series/SeriesNotes.jsx', '/src/platform/mode-registry.js', '/src/routes.js', '/src/library/universes-model.js']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const B = 'book_two';
const ok = (data) => ({ data, error: null, loading: false });
const SERIES = { id: 'series_1', slug: 'remnant', title: 'The Remnant Worlds' };
const UNIVERSE = { id: 'universe_1', slug: 'far-reach', title: 'The Far Reach' };
const shared = (id, name, type, extra = {}) => ({ id, slug: id, name, type, status: 'draft', shared: true, scope: 'series', series: SERIES, archived: false, sections: [], images: [], image_url: null, aliases: [], fields: {}, ...extra });
const own = (id, name, type, extra = {}) => ({ id, slug: id, name, type, status: 'seed', archived: false, sections: [], images: [], image_url: null, aliases: [], fields: {}, ...extra });
const ENTRIES = [
  shared('kethra', 'Kethra Vane', 'character', { image_url: '/api/books/book_two/entries/kethra/image?v=1', images: [{ path: 'assets/x.png', url: '/u' }], sections: [{ heading: null, text: 'A salvage pilot who flies what no one else will touch, and lies about her age.' }] }),
  shared('drift', 'The Drift', 'location'),
  shared('accord', 'The Accord', 'lore', { scope: 'universe', universe: UNIVERSE, series: undefined }),
  own('quarantine-doc', 'Dr. Osei', 'character'),
  shared('old', 'Old Name', 'character', { archived: true }),
];
const TYPES = [{ type: 'character', plural: 'Characters' }, { type: 'location', plural: 'Locations' }, { type: 'lore', plural: 'Lore' }, { type: 'ship', plural: 'Ships' }];
const PLAN = { series: SERIES, books: [{ id: 'book_one', slug: 'kethra', title: 'Kethra', series_number: 1 }, { id: B, slug: 'quarantine', title: 'Quarantine', series_number: 2 }], characters: [], hidden: 0 };
const LIST = { entries: ENTRIES, series: SERIES, universe: UNIVERSE };

describe('model', () => {
  test('the shared world: live series and universe entries, grouped by type in type order; the book\'s own entries are not in it', () => {
    const w = m.sharedWorld(LIST, TYPES);
    assert.deepEqual(w.counts, { series: 2, universe: 1 });
    assert.deepEqual(w.seriesGroups.map((g) => [g.label, g.entries.map((e) => e.name)]), [['Characters', ['Kethra Vane']], ['Locations', ['The Drift']]]);
    assert.deepEqual(w.universeGroups.map((g) => g.label), ['Lore']);
    assert.deepEqual(m.sharedWorld(LIST, TYPES, 'drift').seriesGroups.map((g) => g.label), ['Locations']);
    assert.equal(m.sharedWorld(null, TYPES).series, null);
  });
  test('type labels: the type file\'s plural, else a readable form of the key', () => {
    assert.equal(m.typeLabel('ship', TYPES), 'Ships');
    assert.equal(m.typeLabel('star-system', []), 'Star systems');
    assert.equal(m.typeLabel(null, []), 'Other');
  });
  test('blurb and initials', () => {
    assert.equal(m.entryBlurb({ sections: [{ text: '' }, { text: 'Short.' }] }), 'Short.');
    const long = m.entryBlurb(ENTRIES[0], 40);
    assert.ok(long.endsWith('…') && long.length <= 41, long);
    assert.equal(m.initials('Kethra Vane'), 'KV');
    assert.equal(m.initials('Drift'), 'DR');
    assert.equal(m.initials(''), '?');
  });
  test('bring-in rows: only the book\'s own live entries; a slug the series has is marked taken and cannot be picked', () => {
    const rows = m.bringRows([...ENTRIES, own('drift', 'The Drift (book copy)', 'location')], TYPES);
    assert.deepEqual(rows.map((g) => [g.label, g.entries.map((e) => [e.name, e.taken])]), [['Characters', [['Dr. Osei', false]]], ['Locations', [['The Drift (book copy)', true]]]]);
    assert.deepEqual(m.pickable(rows), ['quarantine-doc']);
  });
  test('the move request and its result in words', () => {
    assert.deepEqual(m.moveRequest('b 1', ['e1']), { method: 'POST', url: '/api/books/b%201/series-world/move', body: { entries: ['e1'] } });
    const r = m.moveResult({ moved: [{ id: 'a' }, { id: 'b' }], skipped: [{ name: 'Drift', code: 'SLUG_TAKEN' }], types: ['x/codex/_types/ship.md'] });
    assert.equal(r.text, 'Moved 2 entries into the series. 1 custom type came along. 1 entry stayed in the book:');
    assert.deepEqual(r.skipped, ['Drift: the series already has an entry with that name']);
    assert.equal(m.moveResult({ moved: [], skipped: [] }).text, 'Nothing was moved.');
    assert.match(m.moveQuestion(1, 'Kethra', 'The Remnant Worlds'), /^Move 1 entry out of Kethra and into The Remnant Worlds\? Every book in the series will see it\./);
  });
  test('refusals in plain words', () => {
    assert.match(m.explainWorldFailure(403, { code: 'SERIES_ACCESS' }, 'x'), /access to all of its books/);
    assert.equal(m.explainWorldFailure(409, { code: 'NOT_IN_SERIES' }, 'x'), 'This book is not in a series.');
    assert.equal(m.explainWorldFailure(500, null, 'fallback'), 'fallback');
  });
  test('the view: in World mode, only for a book in a series, at /books/:id/shared', () => {
    assert.equal(m.modeForView('shared'), 'world');
    assert.equal(m.viewVisible('shared', () => true), false);
    assert.equal(m.viewVisible('shared', () => true, { inSeries: true }), true);
    assert.deepEqual(m.parseRoute('/books/b1/shared'), { name: 'tab', bookId: 'b1', tab: 'shared' });
    assert.equal(m.tabHref('b1', 'shared'), '/books/b1/shared');
  });
  test('a universe\'s series rows carry a book that opens the series world', () => {
    const rows = m.universeRows([{ slug: 'u', series: ['remnant', 'gone'] }], [{ slug: 'remnant', title: 'Remnant', book_ids: ['book_one', B] }]);
    assert.deepEqual(rows[0].members.map((x) => x.bookId), ['book_one', null]);
  });
});

const NOTES = { series: SERIES, problems: [], notes: [
  { id: 'note_1', slug: 'themes', title: 'Themes across the books', category: 'Themes', created: '2026-12-01T10:00:00Z', updated: '2026-12-03T10:00:00Z', body: 'Salvage and **debt**. Kethra is [[kethra]].', sha256: 'a' },
  { id: 'note_2', slug: 'book-four', title: 'Ideas for book four', category: null, created: '2026-12-02T10:00:00Z', updated: '2026-12-02T10:00:00Z', body: '', sha256: 'b' },
] };
const render = ({ injected = {}, ...props } = {}) => renderToStaticMarkup(h(m.SeriesWorld, { bookId: B, readOnly: false, ...props, injected: { entries: ok(LIST), types: ok(TYPES), plan: ok(PLAN), notes: ok(NOTES), ...injected } }));

describe('page', () => {
  test('shows the series, its books, the shared entries by type with portraits, and the universe layer; audit is clean', () => {
    const markup = render();
    const all = [...walk(parse(markup))];
    assert.equal(all.filter((n) => n.tag === 'h1').length, 1);
    assert.ok(markup.includes('>The Remnant Worlds</h1>'));
    assert.ok(markup.indexOf('1. Kethra') < markup.indexOf('2. Quarantine'));
    assert.equal(all.find((n) => n.tag === 'li' && n.attrs['aria-current'] === 'true') !== undefined, true);
    assert.ok(markup.includes('Shared across The Remnant Worlds'));
    assert.ok(markup.includes('From the universe The Far Reach'));
    assert.ok(markup.includes('Kethra Vane') && markup.includes('The Drift') && markup.includes('The Accord'));
    assert.ok(!markup.includes('Dr. Osei'), 'the book\'s own entry is not shared');
    assert.ok(!markup.includes('Old Name'), 'archived entries are left out');
    assert.ok(all.some((n) => n.tag === 'img' && n.attrs.src === '/api/books/book_two/entries/kethra/image?v=1'));
    assert.ok(markup.includes('href="/books/book_two/codex?entry=kethra"'));
    assert.ok(markup.includes('New shared entry') && markup.includes('Bring in from a book'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('a reader sees the world but no buttons that change it', () => {
    const markup = render({ readOnly: true });
    assert.ok(markup.includes('Kethra Vane'));
    assert.ok(!markup.includes('New shared entry'));
    assert.ok(!markup.includes('Bring in from a book'));
  });
  test('the new-entry form offers the universe when there is one; audit is clean', () => {
    const markup = render({ initialPanel: 'new' });
    assert.ok(markup.includes('>New shared entry</h2>'));
    assert.ok(markup.includes('The universe The Far Reach'));
    assert.ok(markup.includes('<option value="ship">Ship</option>'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('the bring-in panel lists the picked book\'s own entries, marks a taken one, and audits clean', () => {
    const bookOne = { entries: [own('pilot', 'Kethra Vane (draft)', 'character'), own('drift', 'The Drift', 'location'), ...ENTRIES.filter((e) => e.shared)] };
    const markup = render({ initialPanel: 'bring', injected: { entries: ok(LIST), types: ok(TYPES), plan: ok(PLAN), bring: ok(bookOne) } });
    assert.ok(markup.includes('>Bring entries into the series</h2>'));
    assert.ok(markup.includes('Kethra Vane (draft)'));
    assert.ok(markup.includes('already shared'));
    const boxes = [...walk(parse(markup))].filter((n) => n.tag === 'input' && n.attrs.type === 'checkbox');
    assert.ok(boxes.some((b) => 'disabled' in b.attrs));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('an empty world invites the first entry; a book in no series says how to join one', () => {
    const empty = render({ injected: { entries: ok({ entries: [], series: SERIES, universe: null }), types: ok(TYPES), plan: ok(PLAN) } });
    assert.ok(empty.includes('Nothing is shared yet.'));
    assert.ok(!empty.includes('From the universe'));
    const alone = render({ injected: { entries: ok({ entries: [], series: null, universe: null }), types: ok([]), plan: ok({ series: null }) } });
    assert.ok(alone.includes('This book is not in a series.'));
    assert.deepEqual(audit(alone, { landmarks: ['main'] }), []);
  });
});

describe('series notes', () => {
  test('model: requests, categories, filtering, form problems and refusals', () => {
    assert.deepEqual(m.noteCreateRequest('b', { title: ' Plan ', category: ' ', body: 'x' }), { method: 'POST', url: '/api/books/b/series-notes', body: { title: 'Plan', body: 'x' } });
    assert.deepEqual(m.noteUpdateRequest('b', { slug: 'plan', sha256: 'h' }, { title: 'Plan', category: '', body: 'y' }).body, { title: 'Plan', category: null, body: 'y', base_sha256: 'h' });
    assert.equal(m.noteDeleteRequest('b', { slug: 'plan' }).url, '/api/books/b/series-notes/plan/delete');
    assert.deepEqual(m.noteCategories(NOTES.notes), { names: ['Themes'], uncategorised: 1 });
    assert.deepEqual(m.filterNotes(NOTES.notes, 'Themes').map((n) => n.slug), ['themes']);
    assert.deepEqual(m.filterNotes(NOTES.notes, '—').map((n) => n.slug), ['book-four']);
    assert.deepEqual(m.filterNotes(NOTES.notes, '', 'DEBT').map((n) => n.slug), ['themes']);
    assert.equal(m.noteFormProblem({ title: ' ', category: '', body: '' }), 'Give the note a title.');
    assert.match(m.noteFormProblem({ title: 'a\nb', category: '', body: '' }), /one line/);
    assert.equal(m.noteFormProblem({ title: 'ok', category: 'Themes', body: '' }), null);
    assert.match(m.explainNoteFailure(409, { current: {} }, 'x'), /changed this note/);
    assert.match(m.updatedText('2026-12-03T10:00:00Z'), /^Updated \d+ Dec 2026$/);
  });
  test('the page opens with the notes: titles, category chips, rendered text with links to shared entries; audit is clean', () => {
    const markup = render();
    assert.ok(markup.indexOf('Series notes') < markup.indexOf('Shared across The Remnant Worlds'), 'notes come first');
    assert.ok(markup.includes('>Themes across the books</h3>'));
    assert.ok(markup.includes('<strong>debt</strong>'));
    assert.ok(markup.includes('href="/books/book_two/codex?entry=kethra"'));
    assert.ok(markup.includes('All (2)') && markup.includes('Themes (1)') && markup.includes('No category (1)'));
    assert.ok(markup.includes('New note') && markup.includes('aria-label="Edit Themes across the books"'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('a reader sees the notes without the buttons; the writing form audits clean', () => {
    const ro = render({ readOnly: true });
    assert.ok(ro.includes('Themes across the books'));
    assert.ok(!ro.includes('New note') && !ro.includes('>Edit<'));
    const form = render({ initialPanel: 'note' });
    assert.ok(form.includes('aria-label="New series note"'));
    assert.ok(form.includes('<option value="Long plan">'));
    assert.deepEqual(audit(form, { landmarks: ['main'] }), []);
  });
  test('no notes yet says so', () => {
    assert.ok(render({ injected: { notes: ok({ series: SERIES, notes: [], problems: [] }) } }).includes('No notes yet.'));
  });
});
