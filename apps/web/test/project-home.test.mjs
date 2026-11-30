// v3 Phase 4: Project Home. The pure model (tile data from the API answers) and the server-rendered page with injected data (no network, no DOM).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit, parse, walk } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const B = 'salt-orchard';
let vite;
const m = {};

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/home/model.js', '/src/home/ProjectHome.jsx', '/src/home/HomeInspector.jsx','/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const insights = {
  book: { id: B, title: 'The Salt Orchard', word_target: 1000, words: 250, scenes: 3 },
  manuscript: { chapters: [{}, {}], status: [{ status: 'draft', scenes: 2, words: 200 }, { status: 'final', scenes: 1, words: 50 }, { status: 'idea', scenes: 0, words: 0 }] },
  progress: { goals: [{ id: 'g1', kind: 'words', period: 'day', target: 500, value: 100, percent: 20, met: false, scope_name: null, due: null, on_track: null, projected_finish: null }] },
};
const activity = { goal: 500, today: { date: '2026-11-28', added: 120, removed: 20, net: 100, minutes: 30, sessions: 1, ai_words: 0 }, days: [{ date: '2026-11-27', net: 40 }, { date: '2026-11-28', net: 100 }], streak: 2 };
const task = (id, created) => ({ id, slug: id, title: `Task ${id}`, created });
const doing = { tasks: [task('d1', '2026-01-01'), task('d2', '2026-02-01')] };
const open = { tasks: [task('o1', '2026-03-01'), task('o2', '2026-05-01'), task('o3', '2026-04-01'), task('o4', '2026-06-01')] };
const continuity = { findings: [{ severity: 'error' }, { severity: 'warning' }, { severity: 'warning' }, { severity: 'info' }] };
const suggestions = { suggestions: [{ id: 's1' }, { id: 's2' }] };
const ledger = { promises: [{ id: 'p1', open: true }], questions: Array.from({ length: 7 }, (_, i) => ({ id: `q${i}`, title: `Question ${i}`, open: i !== 0 })) };
const book = { id: B, title: 'The Salt Orchard', status: 'draft', genre: ['literary', 'coastal gothic'], series_title: 'Harbour Lights', series_number: 2, blurb: 'A tide that remembers.', cover_state: 'none', cover_url: null, word_count: 250, scene_count: 3, acts: [{ act: 1, chapters: [{ chapter: 1, scenes: [{ id: 's1', title: 'Low Tide', status: 'draft', word_count: 120 }] }] }] };
const ALL = { book, insights, activity, doing, open, continuity, suggestions, ledger };
const wrap = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { data: v }]));

describe('home model', () => {
  test('manuscript: percent of target, scenes by status without empty rows, no target gives null', () => {
    const r = m.manuscriptModel(insights);
    assert.equal(r.title, 'The Salt Orchard');
    assert.equal(r.percent, 25);
    assert.equal(r.chapters, 2);
    assert.deepEqual(r.status.map((s) => s.status), ['draft', 'final']);
    assert.equal(m.manuscriptModel({ book: { words: 5, word_target: null } }).percent, null);
    assert.equal(m.manuscriptModel({ book: { words: 5000, word_target: 100 } }).percent, 100);
    assert.equal(m.manuscriptModel(null).title, null);
  });
  test('today: net, goal percent, a 7 day week filled with zeros', () => {
    const r = m.todayModel(activity);
    assert.equal(r.net, 100);
    assert.equal(r.percent, 20);
    assert.equal(r.week.length, 7);
    assert.deepEqual(r.week.slice(-2).map((d) => d.net), [40, 100]);
    assert.equal(r.week[0].net, 0);
    assert.equal(r.weekTotal, 140);
    const none = m.todayModel({ goal: null, today: { net: 0 }, days: [] });
    assert.equal(none.goal, null);
    assert.equal(none.percent, null);
    assert.deepEqual(none.week, []);
  });
  test('priorities: doing first, then open, newest first, at most 5', () => {
    const r = m.prioritiesModel(doing, open);
    assert.deepEqual(r.rows.map((t) => t.id), ['d2', 'd1', 'o4', 'o2', 'o3']);
    assert.equal(r.total, 6);
    assert.equal(r.rows[0].status, 'doing');
    assert.deepEqual(m.prioritiesModel(null, null).rows, []);
  });
  test('attention: findings by severity, open suggestions, unread parts are null', () => {
    const r = m.attentionModel(continuity, suggestions);
    assert.deepEqual(r.continuity, { error: 1, warning: 2, info: 1, total: 4 });
    assert.equal(r.suggestions, 2);
    const none = m.attentionModel(null, null);
    assert.equal(none.continuity, null);
    assert.equal(none.suggestions, null);
    assert.equal(m.attentionModel({ findings: [] }, { suggestions: [] }).continuity.total, 0);
  });
  test('questions: only open ones, at most 5, total counted', () => {
    const r = m.questionsModel(ledger);
    assert.equal(r.rows.length, 5);
    assert.equal(r.total, 6);
    assert.ok(!r.rows.some((q) => q.id === 'q0'));
    assert.equal(r.openPromises, 1);
    assert.deepEqual(m.questionsModel(null).rows, []);
  });
  test('goals: rows with a clamped percent', () => {
    const [g] = m.goalsModel({ progress: { goals: [{ id: 'x', kind: 'words', period: 'total', target: 10, value: 30, percent: 300, met: true }] } });
    assert.equal(g.percent, 100);
    assert.equal(g.met, true);
    assert.deepEqual(m.goalsModel(null), []);
  });
  test('resume: a safe remembered Write address, else the manuscript', () => {
    const ws = (url) => ({ books: { [B]: { lastByMode: { write: url } } } });
    assert.deepEqual(m.resumeHref(ws(`/books/${B}?scene=x`), B), { href: `/books/${B}?scene=x`, remembered: true });
    for (const bad of ['https://evil.example/', '//evil.example', 'javascript:alert(1)', '/a\\b', '', null]) {
      assert.deepEqual(m.resumeHref(ws(bad), B), { href: `/books/${B}`, remembered: false }, String(bad));
    }
    assert.equal(m.resumeHref(null, B).remembered, false);
    assert.equal(m.resumeHref({ books: {} }, B).href, `/books/${B}`);
  });
  test('pins: only refs that parse', () => {
    const ws = { books: { [B]: { pins: [{ ref: 'entry:abc', label: 'Opening' }, { ref: 'nonsense', label: 'x' }] } } };
    const r = m.pinsModel(ws, B);
    assert.equal(r.length, 1);
    assert.equal(r[0].label, 'Opening');
    assert.equal(r[0].target.kind, 'entry');
  });
});

const ALL_MODULES = ['ai', 'continuity', 'receipts', 'suggestions', 'timeline', 'board', 'threads', 'insights', 'tasks', 'research', 'planner', 'integrations', 'workspace'];
function render(data, { off = [], workspace } = {}) {
  const prefs = {
    profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
    layers: { library: null, book: null, profile: {} },
    effective: { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} },
    sources: {},
    order: null,
    modules: Object.fromEntries(ALL_MODULES.map((id) => [id, { on: !off.includes(id), source: 'profile', locked: false }])),
    warnings: [],
  };
  const ctx = { workspace: workspace ?? m.emptyWorkspace(), loaded: true, canSave: true, update: () => {} };
  return renderToStaticMarkup(h(m.PrefsProvider, { initial: prefs }, h(m.WorkspaceContext.Provider, { value: ctx }, h(m.ProjectHome, { bookId: B, data }))));
}

describe('home derivations', () => {
  const cont = { error: 1, warning: 2, info: 1, total: 4 };
  test('attention rows: zero and unread areas are omitted, total and sentence from the counts', () => {
    const r = m.attentionRows(B, { continuity: cont, suggestions: 2, tasks: 0, questions: null });
    assert.deepEqual(r.rows.map((x) => x.key), ['continuity', 'suggestions']);
    assert.equal(r.total, 6);
    assert.ok(r.summary.includes('4 continuity findings') && r.summary.includes('2 open suggestions') && !r.summary.includes('task'));
    assert.equal(r.rows[1].href, `/books/${B}/queue`);
    const none = m.attentionRows(B, { continuity: { error: 0, warning: 0, info: 0, total: 0 }, suggestions: 0, tasks: 0, questions: 0 });
    assert.deepEqual(none.rows, []);
    assert.equal(none.total, 0);
    assert.equal(m.attentionRows(B, { continuity: null, suggestions: null, tasks: 1, questions: 1 }).summary, '2 items to look at: 1 open task, 1 open question.');
  });
  test('health: ticks when fine, warnings when not, only from what was read', () => {
    const lines = m.healthLines({ manuscript: m.manuscriptModel(insights), continuity: cont, questions: 3 });
    const by = Object.fromEntries(lines.map((l) => [l.key, l]));
    assert.equal(by.target.ok, true);
    assert.equal(by.target.text, '25% of the word target written');
    assert.equal(by.draft.ok, false);
    assert.equal(by.draft.text, '2 scenes still in draft');
    assert.equal(by.continuity.ok, false);
    assert.equal(by.continuity.text, '1 continuity error, 2 warnings');
    assert.equal(by.questions.ok, false);
    const fine = m.healthLines({ manuscript: m.manuscriptModel({ book: { words: 5, word_target: 10, scenes: 1 }, manuscript: { status: [{ status: 'final', scenes: 1, words: 5 }] } }), continuity: { error: 0, warning: 0, info: 0, total: 0 }, questions: 0 });
    assert.ok(fine.length >= 4 && fine.every((l) => l.ok));
    assert.deepEqual(m.healthLines({ manuscript: null, continuity: null, questions: null }), []);
    assert.equal(m.healthLines({ manuscript: m.manuscriptModel({ book: { words: 1 } }), continuity: null, questions: null })[0].ok, false);
  });
  test('hero: series line only with data, blurb only when present; resume scene found by id', () => {
    const h = m.heroModel(book);
    assert.equal(h.series, 'Harbour Lights — Book 2');
    assert.deepEqual(h.genre, ['literary', 'coastal gothic']);
    assert.equal(h.blurb, 'A tide that remembers.');
    assert.equal(h.coverImage, null);
    const bare = m.heroModel({ title: 'x', series_title: null, blurb: '', genre: [] });
    assert.equal(bare.series, null);
    assert.equal(bare.blurb, null);
    assert.equal(m.heroModel(null), null);
    assert.deepEqual(m.resumeScene(`/books/${B}?scene=s1`, book), { title: 'Low Tide', words: 120, status: 'draft' });
    assert.equal(m.resumeScene(`/books/${B}?scene=nope`, book), null);
    assert.equal(m.resumeScene(`/books/${B}`, book), null);
  });
});

describe('ProjectHome page', () => {
  test('hero and inspector render real data', () => {
    const markup = render(wrap(ALL));
    assert.ok(markup.includes('Harbour Lights — Book 2') && markup.includes('A tide that remembers.') && markup.includes('coastal gothic'));
    assert.ok(markup.includes('18 items to look at'));
    assert.ok(markup.includes('1 continuity error, 2 warnings'));
    assert.ok(markup.includes('2 scenes still in draft'));
    assert.ok(markup.includes('Open the manuscript'));
    const noBook = render({ ...wrap(ALL), book: { error: 'nope' } });
    assert.ok(!noBook.includes('Harbour Lights') && noBook.includes('The Salt Orchard'));
  });
  test('resume card names the last scene when the remembered address has one', () => {
    const ws = { ...m.emptyWorkspace(), books: { [B]: { mode: null, lastByMode: { write: `/books/${B}?scene=s1` }, tabs: [], active: null } } };
    const markup = render(wrap(ALL), { workspace: ws });
    assert.ok(markup.includes('Low Tide') && markup.includes('Resume writing'));
  });
  test('one main, one h1 with the title, every tile a labelled section, clean audit', () => {
    const markup = render(wrap(ALL));
    const all = [...walk(parse(markup))];
    assert.equal(all.filter((n) => n.tag === 'main').length, 1);
    assert.equal(all.filter((n) => n.tag === 'h1').length, 1);
    assert.ok(markup.includes('The Salt Orchard'));
    const sections = all.filter((n) => n.tag === 'section');
    assert.equal(sections.length, 12); // 8 cards (incl. Milestone progress and Activity) + 4 inspector sections
    for (const s of sections) assert.ok(s.attrs['aria-labelledby'], 'section has a label');
    for (const t of ['Resume Workspace', 'Manuscript Progress', 'Milestone progress', 'Today', 'Priorities / Next actions', 'Open Questions', 'Goals', 'Activity', 'Project Inspector']) assert.ok(markup.includes(`>${t}</h2>`), t);
    for (const t of ['Needs attention', 'Project health', 'Key links']) assert.ok(markup.includes(`>${t}</h3>`), t);
    assert.ok(markup.includes('Attention summary'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('shows the data: priorities in order, attention counts, queue link, resume fallback', () => {
    const markup = render(wrap(ALL));
    assert.ok(markup.indexOf('Task d2') < markup.indexOf('Task d1') && markup.indexOf('Task d1') < markup.indexOf('Task o4'));
    assert.ok(!markup.includes('Task o1'));
    assert.ok(markup.includes('1 error, 2 warnings, 1 info'));
    assert.ok(markup.includes(`href="/books/${B}/queue"`));
    assert.ok(markup.includes(`href="/books/${B}"`));
    assert.ok(markup.includes('Question 1') && !markup.includes('Question 6'));
  });
  test('uses a remembered Write address, but not an unsafe one', () => {
    const ws = (url) => ({ ...m.emptyWorkspace(), books: { [B]: { mode: null, lastByMode: { write: url }, tabs: [], active: null } } });
    assert.ok(render(wrap(ALL), { workspace: ws(`/books/${B}?scene=s1`) }).includes('scene=s1'));
    assert.ok(!render(wrap(ALL), { workspace: ws('//evil.example') }).includes('evil.example'));
  });
  test('a tile that cannot be read says so, the others still render; a loading tile says so', () => {
    const markup = render({ ...wrap(ALL), insights: { error: 'Request failed (403)' }, ledger: { loading: true } });
    assert.ok(markup.includes('Not available.'));
    assert.ok(markup.includes('Loading...'));
    assert.ok(markup.includes('Task d2'));
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('empty data gives calm empty states', () => {
    const markup = render(wrap({ insights: { book: {}, manuscript: {}, progress: {} }, activity: { today: {}, days: [] }, doing: { tasks: [] }, open: { tasks: [] }, continuity: { findings: [] }, suggestions: { suggestions: [] }, ledger: { promises: [], questions: [] } }));
    for (const t of ['No open tasks.', 'No open questions.', 'Nothing pinned yet.', 'No goals set.', 'No scenes yet.', 'Nothing needs attention right now.']) assert.ok(markup.includes(t), t);
    assert.deepEqual(audit(markup, { landmarks: ['main'] }), []);
  });
  test('modules off hide their tiles', () => {
    const noTasks = render(wrap(ALL), { off: ['tasks'] });
    assert.ok(!noTasks.includes('>Priorities / Next actions</h2>') && noTasks.includes('>Goals</h2>'));
    const noInsights = render(wrap(ALL), { off: ['insights'] });
    for (const t of ['Manuscript Progress', 'Today', 'Goals']) assert.ok(!noInsights.includes(`>${t}</h2>`), t);
    assert.ok(noInsights.includes('>The Salt Orchard</h1>'));
    const noWs = render(wrap(ALL), { off: ['workspace'] });
    assert.ok(!noWs.includes('>Open Questions</h2>'));
    const noCont = render(wrap(ALL), { off: ['continuity', 'suggestions'] });
    assert.ok(!noCont.includes('>Continuity</a>') && !noCont.includes('>Suggestions</a>'));
    const onlySug = render(wrap(ALL), { off: ['continuity'] });
    assert.ok(onlySug.includes('>Suggestions</a>') && !onlySug.includes('>Continuity</a>'));
    assert.ok(noTasks.includes('>Resume Workspace</h2>') && noTasks.includes('>Key links</h3>'));
  });
});

describe('ProjectHome Phase 9 M1', () => {
  test('priority pill in Priorities, planned totals in Manuscript Progress, the milestone stepper', () => {
    const task = (id, priority) => ({ id, slug: id, title: `Task ${id}`, created: '2026-01-01', priority });
    const planned = { ...book, planned_chapters: 28, planned_scenes: 90, milestones: { outline: { done: true, done_at: '2026-01-05' } } };
    const ins = { ...insights, manuscript: { ...insights.manuscript, chapters: Array.from({ length: 12 }, () => ({})) }, book: { ...insights.book, scenes: 24 } };
    const markup = render(wrap({ ...ALL, book: planned, insights: ins, doing: { tasks: [] }, open: { tasks: [task('t1', 'high')] } }));
    assert.ok(markup.includes('★ High'));
    assert.ok(markup.includes('>Milestone progress</h2>'));
    assert.ok(markup.includes('12 / 28') && markup.includes('24 / 90'));
    assert.ok(markup.includes('data-state="done"') && markup.includes('aria-current="step"'));
    const plain = render(wrap(ALL));
    assert.ok(!plain.includes('★') && !plain.includes('12 / 28'));
  });
});
