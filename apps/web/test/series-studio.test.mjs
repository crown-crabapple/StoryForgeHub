// v3 Phase 6: the Series studio and the "Used across the series" section. The pure model and the server-rendered pages with injected data (no network, no DOM).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const B = 'book_two';
let vite;
const m = {};

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/series/model.js', '/src/series/SeriesStudio.jsx', '/src/series/SeriesUsage.jsx', '/src/codex/EntryInspector.jsx', '/src/platform/mode-registry.js', '/src/platform/mode-view.js', '/src/platform/core-commands.js', '/src/routes.js']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const SERIES = { id: 'series_1', slug: 'salt-road', title: 'The Salt Road' };
const plan = {
  series: SERIES,
  books: [
    { id: 'book_two', slug: 'two', title: 'Brine', series_number: 2, logline: 'The fleet turns back.', arcs: [{ character: { id: 'entry_maren' }, start: 'Proud', end: 'Humbled' }] },
    { id: 'book_one', slug: 'one', title: 'Salt', series_number: 1, logline: 'A harbour burns.', arcs: [] },
  ],
  characters: [{ id: 'entry_maren', name: 'Maren Hollis', books: [{ id: 'book_one', title: 'Salt' }, { id: 'book_two', title: 'Brine' }] }],
  hidden: 0,
};
const timeline = {
  series: SERIES,
  books: [
    { id: 'book_two', slug: 'two', title: 'Brine', series_number: 2, events: [{ id: 'event_3', title: 'The turning', when: 'Year 3' }] },
    { id: 'book_one', slug: 'one', title: 'Salt', series_number: 1, events: [{ id: 'event_1', title: 'The fire', when: 'Year 1' }, { id: 'event_2', title: 'The exodus', when: null }] },
  ],
  hidden: 0,
};
const canon = {
  series: SERIES,
  snapshots: [{ id: 'note_1', slug: 'book-one-published', title: 'Book One published', taken: '2026-11-29T14:00:00Z', book: 'book_one', entries: 3 }],
  problems: [],
};
const drift = [
  { id: 'entry_a', slug: 'maren-hollis', state: 'changed' },
  { id: 'entry_b', slug: 'old-fort', state: 'same' },
  { id: 'entry_c', slug: 'brass-key', state: 'removed' },
  { id: 'entry_d', slug: 'new-port', state: 'added' },
];
const snapshot = { id: 'note_1', slug: 'book-one-published', title: 'Book One published', taken: '2026-11-29T14:00:00Z', note: 'Before the edit pass.', entries: [], drift };
const ok = (data) => ({ data });
const DATA = { plan: ok(plan), timeline: ok(timeline), canon: ok(canon) };

const usage = {
  shared: true,
  series: SERIES,
  books: [
    { id: 'book_two', slug: 'two', title: 'Brine', series_number: 2, links: 0, mentions: 0, scenes: [], shadowed: true },
    { id: 'book_one', slug: 'one', title: 'Salt', series_number: 1, links: 4, mentions: 1, scenes: [1, 2, 3, 4, 5].map((n) => ({ id: `scene_${n}`, title: `Scene ${n}` })), shadowed: false },
    { id: 'book_three', slug: 'three', title: 'Tide', series_number: 3, links: 0, mentions: 0, scenes: [], shadowed: false },
  ],
  hidden: 0,
};

describe('series model', () => {
  test('drift wording and summary', () => {
    assert.equal(m.driftWords('same'), 'Unchanged since the snapshot');
    assert.equal(m.driftWords('changed'), 'Changed since the snapshot');
    assert.equal(m.driftWords('archived'), 'Archived since the snapshot');
    assert.equal(m.driftWords('removed'), 'Removed since the snapshot');
    assert.equal(m.driftWords('added'), 'Added since the snapshot');
    assert.equal(m.driftWords('weird'), 'Unknown');
    assert.equal(m.driftSummary(drift), '1 changed, 1 removed, 1 added');
    assert.equal(m.driftSummary([{ state: 'same' }]), 'Nothing has changed since this snapshot.');
    const rows = m.driftRows(drift);
    assert.deepEqual(rows.map((r) => r.slug), ['brass-key', 'maren-hollis', 'new-port', 'old-fort']); // what differs first
    assert.deepEqual(rows.filter((r) => r.canDiff).map((r) => r.slug), ['maren-hollis']);
  });
  test('timeline columns: series order, events kept in the order given', () => {
    const cols = m.timelineColumns(timeline);
    assert.deepEqual(cols.map((c) => c.title), ['Salt', 'Brine']);
    assert.deepEqual(cols[0].events.map((e) => e.title), ['The fire', 'The exodus']);
    assert.equal(cols[0].events[1].when, null);
    assert.deepEqual(m.timelineColumns(null), []);
  });
  test('impact: books that do not have their own version', () => {
    const r = m.impactOf(usage);
    assert.equal(r.count, 2);
    assert.equal(r.text, 'This changes 2 books: Salt, Tide.');
    assert.equal(m.impactOf({ ...usage, books: [usage.books[1]] }).text, 'This changes 1 book: Salt.');
    assert.equal(m.impactOf({ shared: false, books: [] }).text, null);
    assert.equal(m.impactOf({ shared: true, books: [usage.books[0]] }).text, null);
    assert.equal(m.impactOf(null).count, 0);
  });
  test('usage rows: links, mentions, a few scenes, own version', () => {
    const rows = m.usageRows(usage);
    assert.deepEqual(rows.map((r) => r.title), ['Salt', 'Brine', 'Tide']);
    assert.equal(rows[0].summary, '4 links, 1 mention');
    assert.equal(rows[0].scenes.length, m.SCENES_SHOWN);
    assert.equal(rows[0].moreScenes, 2);
    assert.equal(rows[1].summary, 'Uses its own version');
    assert.equal(rows[2].summary, 'Not used');
  });
  test('hidden text, owner check, snapshot href, detach wording', () => {
    assert.equal(m.hiddenText(0), '');
    assert.equal(m.hiddenText(1), '1 book is not shown');
    assert.equal(m.hiddenText(3), '3 books are not shown');
    assert.equal(m.isOwner({ mode: 'personal', user: null }), true);
    assert.equal(m.isOwner({ mode: 'shared', user: { role: 'owner' } }), true);
    assert.equal(m.isOwner({ mode: 'shared', user: { role: 'editor' } }), false);
    assert.equal(m.seriesHref('a b', 'x'), '/books/a%20b/series?snapshot=x');
    assert.equal(m.snapshotOfSearch('?snapshot=x'), 'x');
    assert.deepEqual(m.canonBody(' T ', '  '), { title: 'T' });
    assert.deepEqual(m.canonBody('T', ' n '), { title: 'T', note: 'n' });
    const preview = { ok: true, series: SERIES, folder: 'brine', used: [{ id: 'entry_a', slug: 'maren-hollis', name: 'Maren Hollis', links: 2 }], unresolved: [{ id: 'entry_a', slug: 'maren-hollis', links: 2 }], conflicts: [] };
    const on = m.detachModel(preview, true);
    assert.match(on.copyConsequence, /copied into the book/);
    assert.deepEqual(on.used.map((u) => u.label), ['Maren Hollis (2 links)']);
    assert.equal(on.conflict, null);
    assert.match(m.detachModel(preview, false).copyConsequence, /will break/);
    assert.ok(m.detachModel({ ...preview, conflicts: ['x'] }, true).conflict);
    assert.match(m.detachModel({ ...preview, used: [] }, true).usedNote, /does not use any shared entries/);
  });
  test('failure words', () => {
    assert.match(m.explainSeriesFailure(409, { code: 'FOLDER_TAKEN' }, 'x'), /already exists/);
    assert.match(m.explainSeriesFailure(409, { code: 'SERIES_CHANGED' }, 'x'), /different series/);
    assert.equal(m.explainSeriesFailure(500, null, 'fallback'), 'fallback');
  });
});

describe('Series view in the modes', () => {
  test('only for a book in a series', () => {
    assert.equal(m.viewVisible('series', () => true), false);
    assert.equal(m.viewVisible('series', () => true, { inSeries: false }), false);
    assert.equal(m.viewVisible('series', () => true, { inSeries: true }), true);
    assert.ok(!m.visibleViews('plan', () => true).some((v) => v.key === 'series'));
    assert.ok(m.visibleViews('plan', () => true, { inSeries: true }).some((v) => v.key === 'series'));
    assert.equal(m.modeForView('series'), 'plan');
    assert.deepEqual(m.parseRoute('/books/b1/series'), { name: 'tab', bookId: 'b1', tab: 'series' });
    assert.equal(m.tabHref('b1', 'series'), '/books/b1/series');
    assert.equal(m.viewHref('b1', 'series'), '/books/b1/series');
  });
  test('the palette lists it only in a series', () => {
    const env = (inSeries) => ({ navigate: () => {}, bookId: 'b1', inSeries, moduleOn: () => true, focus: { active: false, toggle: () => {} }, workspace: { books: {}, explorer: {}, density: 'standard', shell: 'studio' }, update: () => {}, showCheatSheet: () => {}, currentUrl: '/' });
    assert.ok(m.coreCommands(env(true)).some((c) => c.id === 'core.view.series'));
    assert.ok(!m.coreCommands(env(false)).some((c) => c.id === 'core.view.series'));
  });
});

const render = (props) => renderToStaticMarkup(h(m.SeriesStudio, { bookId: B, ...props }));

describe('SeriesStudio page', () => {
  test('owner sees every section, the take-snapshot form and the leave button; audit is clean', () => {
    const markup = render({ data: DATA, owner: true });
    const all = [...walk(parse(markup))];
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.equal(all.filter((n) => n.tag === 'h1').length, 1);
    for (const t of ['Books', 'Characters across books', 'Timeline', 'Canon snapshots', 'Leave the series']) assert.ok(markup.includes(`>${t}</h2>`), t);
    assert.ok(markup.includes('The Salt Road'));
    assert.ok(markup.includes('Maren Hollis'));
    assert.ok(markup.includes('Book One published'));
    assert.ok(markup.includes('Take snapshot'));
    assert.ok(markup.includes('Leave the series...'));
    // books in order, each linking to its Project Home
    assert.ok(markup.indexOf('1. Salt') < markup.indexOf('2. Brine'));
    assert.ok(markup.includes('href="/books/book_one/overview"'));
    // one column per book
    assert.equal(all.filter((n) => n.tag === 'section' && (n.attrs.class ?? '').includes('ss-column')).length, 2);
    assert.ok(markup.indexOf('The fire') < markup.indexOf('The turning'));
    assert.ok(!markup.includes('not shown'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('a member who is not the owner has no write buttons', () => {
    const markup = render({ data: DATA, owner: false });
    assert.ok(!markup.includes('Take snapshot'));
    assert.ok(!markup.includes('Leave the series...'));
    assert.ok(!markup.includes('>Leave the series</h2>'));
    assert.ok(markup.includes('Book One published'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('hidden books are counted', () => {
    const markup = render({ data: { ...DATA, plan: ok({ ...plan, hidden: 2 }) }, owner: false });
    assert.ok(markup.includes('2 books are not shown.'));
    assert.ok(render({ data: { ...DATA, timeline: ok({ ...timeline, hidden: 1 }), plan: ok({ ...plan, hidden: 0 }) } }).includes('1 book is not shown.'));
  });
  test('a standalone book says so and has no write buttons', () => {
    const markup = render({ data: { plan: ok({ series: null, books: [], characters: [] }), timeline: ok({ series: null, books: [], hidden: 0 }), canon: ok({ series: null, snapshots: [] }) }, owner: true });
    assert.ok(markup.includes('This book is not in a series.'));
    assert.ok(!markup.includes('Take snapshot'));
    assert.ok(!markup.includes('Leave the series'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('empty and failed sections are calm', () => {
    const markup = render({
      data: { plan: ok({ ...plan, characters: [] }), timeline: ok({ ...timeline, books: [{ ...timeline.books[1], events: [] }] }), canon: { error: 'Request failed (500)' } },
      owner: true,
    });
    assert.ok(markup.includes('No shared characters yet.'));
    assert.ok(markup.includes('No events.'));
    assert.ok(markup.includes('Not available.'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
    assert.ok(render({ data: { ...DATA, canon: ok({ ...canon, snapshots: [] }) } }).includes('No snapshots yet.'));
  });
  test('a snapshot shows its drift in words, a Show changes button per changed entry, and the owner can delete', () => {
    const markup = render({ data: { ...DATA, snapshot: ok(snapshot) }, search: '?snapshot=book-one-published', owner: true });
    assert.ok(markup.includes('Changed since the snapshot'));
    assert.ok(markup.includes('Removed since the snapshot'));
    assert.ok(markup.includes('Added since the snapshot'));
    assert.ok(markup.includes('Unchanged since the snapshot'));
    assert.ok(markup.includes('1 changed, 1 removed, 1 added'));
    assert.ok(markup.includes('Before the edit pass.'));
    assert.equal(markup.split('Show changes').length - 1, 1);
    assert.ok(markup.includes('Delete snapshot'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
    const reader = render({ data: { ...DATA, snapshot: ok(snapshot) }, search: '?snapshot=book-one-published', owner: false });
    assert.ok(!reader.includes('Delete snapshot'));
  });
  test('Show changes draws the word diff when open', () => {
    const markup = renderToStaticMarkup(
      h(m.SnapshotView, { bookId: B, slug: 'book-one-published', owner: true, data: ok(snapshot), diffs: { entry_a: ok({ before: 'Maren is proud.', after: 'Maren is humbled.' }) }, open: ['entry_a'] }),
    );
    assert.ok(markup.includes('<del>proud.</del>'));
    assert.ok(markup.includes('<ins>humbled.</ins>'));
    assert.deepEqual(audit(`<main id="main">${markup}</main>`, { landmarks: ['main'] }), []);
  });
});

describe('Leave the series dialog', () => {
  const preview = { ok: true, dryRun: true, series: SERIES, folder: 'brine', used: [{ id: 'entry_a', slug: 'maren-hollis', name: 'Maren Hollis', links: 3 }], unresolved: [], conflicts: [] };
  const dialog = (p) => renderToStaticMarkup(h(m.LeaveSeriesDialog, { bookId: B, bookTitle: 'Brine', series: SERIES, onClose: () => {}, onDone: () => {}, preview: p }));
  test('explains what moves, the shared entries used, and the copy choice (on by default)', () => {
    const markup = dialog(preview);
    assert.ok(markup.includes('moves out of The Salt Road'));
    assert.ok(markup.includes('Maren Hollis (3 links)'));
    assert.ok(/<input[^>]*type="checkbox"[^>]*checked/.test(markup));
    assert.ok(markup.includes('copied into the book first'));
    assert.ok(markup.includes('>Leave the series</button>'));
    assert.deepEqual(audit(markup), []);
  });
  test('a folder conflict says so and disables the button', () => {
    const markup = dialog({ ...preview, conflicts: ['brine'] });
    assert.ok(markup.includes('already exists in your library'));
    assert.ok(/<button[^>]*disabled[^>]*>Leave the series<\/button>/.test(markup));
  });
});

describe('Entry inspector: Used across the series', () => {
  const entry = { id: 'entry_a', slug: 'maren-hollis', name: 'Maren Hollis', type: 'character', shared: true, series: SERIES.slug, path: 'codex/maren-hollis.md', fields: {}, appears_in: [], sections: [] };
  const inspect = (e, extra) => renderToStaticMarkup(h(m.EntryInspector, { bookId: B, entry: e, ...extra }));
  test('a shared entry lists one row per book with links, mentions, scenes and its own version', () => {
    const markup = inspect(entry, { seriesUsage: usage });
    assert.ok(markup.includes('>Used across the series</h3>'));
    assert.ok(markup.includes('4 links, 1 mention'));
    assert.ok(markup.includes('Uses its own version'));
    assert.ok(markup.includes('Scene 1'));
    assert.ok(!markup.includes('Scene 4'));
    assert.ok(markup.includes('and 2 more'));
    assert.ok(markup.includes('A change to this entry reaches 2 books.'));
    assert.ok(markup.includes('href="/books/book_one?scene=scene_1"'));
  });
  test('limited member: hidden count; own entry: no section', () => {
    assert.ok(inspect(entry, { seriesUsage: { ...usage, hidden: 2 } }).includes('2 books are not shown.'));
    assert.ok(!inspect({ ...entry, shared: false }, { seriesUsage: { shared: false, books: [] } }).includes('Used across the series'));
    assert.ok(!inspect({ ...entry, shared: false }).includes('Used across the series'));
  });
  test('while loading it says so', () => {
    assert.ok(inspect(entry, { seriesUsage: null }).includes('Loading'));
  });
});
