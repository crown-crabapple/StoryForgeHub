// v3 Phase 9 M1 in the web app: book plan fields (details form, project card, Project Home milestones), task priority and idea stage/priority. Pure models and server-rendered markup.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
const B = 'salt-orchard';
let vite;
const m = {};
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/home/plan-model.js', '/src/home/model.js', '/src/home/MilestoneCard.jsx', '/src/home/ProjectHome.jsx', '/src/platform/ProjectCard.jsx', '/src/publish/details.js', '/src/publish/PreflightView.jsx', '/src/tasks/model.js', '/src/tasks/TasksPage.jsx', '/src/notes/ideas-model.js', '/src/notes/ideas-page.jsx', '/src/develop/StudioParts.jsx', '/src/develop/StudioView.jsx', '/src/platform/WorkspaceContext.jsx', '/src/platform/workspace-state.js', '/src/prefs/PrefsContext.jsx']) {
    const mod = await vite.ssrLoadModule(p);
    // details.js shares names (patchOf, normalised) with other modules: keep it apart
    if (p === '/src/publish/details.js') m.D = mod;
    else Object.assign(m, mod);
  }
});
after(async () => {
  await vite?.close();
});
const html = (el) => renderToStaticMarkup(el);

describe('plannedText', () => {
  test('x of y with a planned total, plain x without, null when x is unknown', () => {
    assert.equal(m.plannedText(24, 28), '24 of 28');
    assert.equal(m.plannedText(24, 28, ' / '), '24 / 28');
    assert.equal(m.plannedText(24, null), '24');
    assert.equal(m.plannedText(1200, 3000), '1,200 of 3,000');
    assert.equal(m.plannedText(undefined, 28), null);
    assert.equal(m.plannedText(3, 0), '3');
  });
});

describe('milestone stepper', () => {
  test('done stages, the first not-done stage is current, the rest are todo; dates under each', () => {
    const steps = m.stepperModel({ outline: { done: true, done_at: '2026-01-05', target: '2026-01-01' }, first_draft: { done: false, target: '2026-06-01' }, revision: { done: false }, publish: { done: true } });
    assert.deepEqual(steps.map((s) => [s.key, s.state]), [['outline', 'done'], ['first_draft', 'current'], ['revision', 'todo'], ['beta_read', 'todo'], ['final_edit', 'todo'], ['publish', 'done']]);
    assert.equal(steps[0].date, '2026-01-05');
    assert.equal(steps[0].dateKind, 'done');
    assert.equal(steps[1].date, '2026-06-01');
    assert.equal(steps[1].dateKind, 'target');
    assert.equal(steps[2].date, null);
  });
  test('no milestones: the first stage is current', () => {
    const steps = m.stepperModel(null);
    assert.equal(steps.length, 6);
    assert.equal(steps[0].state, 'current');
    assert.ok(steps.slice(1).every((s) => s.state === 'todo'));
  });
  test('ticking Done defaults the date to today, unticking clears it, an existing date is kept', () => {
    const d = m.stageDraft(null, 'outline');
    assert.deepEqual(d, { done: false, done_at: '', target: '' });
    assert.deepEqual(m.toggleDone(d, true, '2026-11-29'), { done: true, done_at: '2026-11-29', target: '' });
    assert.equal(m.toggleDone({ done: false, done_at: '2026-02-02', target: '' }, true, '2026-11-29').done_at, '2026-02-02');
    assert.equal(m.toggleDone({ done: true, done_at: '2026-02-02', target: '' }, false, '2026-11-29').done_at, '');
  });
  test('withStage sends the whole map: other stages kept, an empty stage dropped', () => {
    const all = { outline: { done: true, done_at: '2026-01-05' }, revision: { done: false, target: '2026-09-01' } };
    const next = m.withStage(all, 'first_draft', { done: true, done_at: '2026-03-03', target: '' });
    assert.deepEqual(next, { outline: { done: true, done_at: '2026-01-05' }, first_draft: { done: true, done_at: '2026-03-03' }, revision: { done: false, target: '2026-09-01' } });
    assert.deepEqual(m.withStage(all, 'outline', { done: false, done_at: '', target: '' }), { revision: { done: false, target: '2026-09-01' } });
    assert.deepEqual(m.withStage(null, 'publish', { done: false, done_at: '', target: '' }), {});
  });
  test('dates must be real days', () => {
    assert.deepEqual(m.draftProblems({ done: true, done_at: '2026-02-30', target: '' }), { done_at: 'Use a date as YYYY-MM-DD.' });
    assert.deepEqual(m.draftProblems({ done: false, done_at: 'nonsense', target: '2026-13-01' }), { target: 'Use a date as YYYY-MM-DD.' });
    assert.deepEqual(m.draftProblems({ done: true, done_at: '2026-02-28', target: '2026-03-01' }), {});
    assert.equal(m.todayIso(new Date(2026, 10, 9)), '2026-11-09');
  });
  test('the card renders the stepper in order with states, dates and an editor', () => {
    const milestones = { outline: { done: true, done_at: '2026-01-05' }, first_draft: { done: false, target: '2026-06-01' } };
    const out = html(h(m.MilestoneCard, { milestones, state: { data: {} } }));
    assert.match(out, /Milestone progress/);
    const labels = [...out.matchAll(/home-step-label">([^<]+)</g)].map((x) => x[1]);
    assert.deepEqual(labels, ['Outline', 'First draft', 'Revision', 'Beta read', 'Final edit', 'Publish']);
    assert.match(out, /data-state="done"/);
    assert.match(out, /data-state="current"[^>]*aria-current="step"|aria-current="step"[^>]*data-state="current"/);
    assert.match(out, /Target 2026-06-01/);
    assert.match(out, /<button[^>]*home-step-button/);
    const editing = html(h(m.MilestoneCard, { milestones, state: { data: {} }, initialOpen: 'outline' }));
    assert.match(editing, /aria-label="Edit Outline"/);
    assert.match(editing, /type="checkbox" checked=""/);
    assert.match(editing, /Done on/);
    assert.match(editing, /Target date/);
    const readOnly = html(h(m.MilestoneCard, { milestones, state: { data: {} }, readOnly: true, initialOpen: 'outline' }));
    assert.ok(!/<button/.test(readOnly));
    assert.ok(!/<form/.test(readOnly));
  });
});

describe('book plan fields in the details form', () => {
  const EMPTY6 = { subtitle: '', pen_name: '', genre: '', language: '', edition: '', isbn: '' };
  const PLAN = { draft_version: '', word_target: '', planned_chapters: '', planned_scenes: '' };
  test('parseDetails reads the plan keys on request, and the default result is still the six', () => {
    const md = '---\ntitle: x\ndraft_version: "Draft 2"\nword_target: 90000\nplanned_chapters: 28\n---\nbody';
    assert.deepEqual(m.D.parseDetails(md, m.D.PLAN_KEYS), { draft_version: 'Draft 2', word_target: '90000', planned_chapters: '28', planned_scenes: '' });
    assert.deepEqual(Object.keys(m.D.parseDetails(md)), Object.keys(EMPTY6));
  });
  test('validation mirrors the server: 32 characters, one line, whole numbers, planned totals from 1, word target from 0', () => {
    assert.deepEqual(m.D.detailProblems({ ...EMPTY6, ...PLAN, word_target: '0', planned_chapters: '1' }), {});
    assert.deepEqual(Object.keys(m.D.detailProblems({ ...EMPTY6, ...PLAN, draft_version: 'x'.repeat(33) })), ['draft_version']);
    assert.deepEqual(Object.keys(m.D.detailProblems({ ...EMPTY6, ...PLAN, draft_version: 'a\nb' })), ['draft_version']);
    assert.deepEqual(Object.keys(m.D.detailProblems({ ...EMPTY6, ...PLAN, word_target: '-5', planned_chapters: '0', planned_scenes: '2.5' })).sort(), ['planned_chapters', 'planned_scenes', 'word_target']);
    assert.deepEqual(Object.keys(m.D.detailProblems({ ...EMPTY6, ...PLAN, word_target: '10000001' })), ['word_target']);
  });
  test('patchOf sends numbers as numbers and an emptied field as null, only what changed', () => {
    const saved = { ...EMPTY6, ...PLAN, draft_version: 'Draft 1', word_target: '80000' };
    assert.deepEqual(m.D.patchOf(saved, saved), {});
    assert.deepEqual(m.D.patchOf(saved, { ...saved, draft_version: ' Draft 2 ', word_target: '', planned_chapters: '28', planned_scenes: '300' }), { draft_version: 'Draft 2', word_target: null, planned_chapters: 28, planned_scenes: 300 });
  });
  test('the form shows the four inputs; a viewer sees them as a list', () => {
    const values = { ...EMPTY6, ...PLAN, draft_version: 'Draft 2', planned_chapters: '28' };
    const form = html(h(m.DetailsPanel, { values }));
    for (const label of ['Draft version', 'Word target', 'Planned chapters', 'Planned scenes']) assert.match(form, new RegExp(`>${label}</label>`));
    assert.match(form, /id="preflight-planned_chapters"[^>]*value="28"/);
    const bad = html(h(m.DetailsPanel, { values: { ...values, planned_scenes: '0' } }));
    assert.match(bad, /Planned scenes must be a whole number of 1 or more/);
    const ro = html(h(m.DetailsPanel, { values, readOnly: true }));
    assert.match(ro, /<dt>Draft version<\/dt><dd>Draft 2<\/dd>/);
    assert.match(ro, /<dt>Planned scenes<\/dt><dd><span class="secondary">Not set<\/span><\/dd>/);
  });
});

describe('project card', () => {
  const BOOK = { id: 'b1', slug: 's', title: 'The Salt Orchard', status: 'drafting', genre: ['Fantasy'], word_count: 1000, word_target: 4000, scene_count: 24, planned_scenes: 28, cover_state: 'none', cover_url: null };
  test('shows Draft (version) instead of the status, and x of y tiles for the planned totals', () => {
    const out = html(h(m.ProjectCard, { book: { ...BOOK, draft_version: 'v2', chapter_count: 9, planned_chapters: 12 } }));
    assert.match(out, /Draft \(v2\)/);
    assert.ok(!/Drafting/.test(out));
    assert.match(out, /<dd>9 of 12<\/dd><dt>Chapters<\/dt>/);
    assert.match(out, /<dd>24 of 28<\/dd><dt>Scenes<\/dt>/);
  });
  test('without them the card is as before', () => {
    const out = html(h(m.ProjectCard, { book: BOOK }));
    assert.match(out, /Drafting/);
    assert.ok(!/Draft \(/.test(out));
    assert.ok(!/Chapters/.test(out));
    const noPlan = html(h(m.ProjectCard, { book: { ...BOOK, planned_scenes: null } }));
    assert.match(noPlan, /<dd>24<\/dd><dt>Scenes<\/dt>/);
  });
});

describe('task priority', () => {
  test('sortByPriority: high, medium, low, none, keeping the order within one priority', () => {
    const t = (id, priority) => ({ id, priority });
    const sorted = m.sortByPriority([t('a', null), t('b', 'low'), t('c', 'high'), t('d', undefined), t('e', 'medium'), t('f', 'high')]);
    assert.deepEqual(sorted.map((x) => x.id), ['c', 'f', 'e', 'b', 'a', 'd']);
  });
  test('sortOpenByPriority sorts only open and doing tasks, closed ones stay put', () => {
    const t = (id, status, priority = null) => ({ id, status, priority });
    const rows = [t('a', 'open'), t('x', 'done', 'high'), t('b', 'doing', 'low'), t('y', 'dropped'), t('c', 'open', 'high')];
    assert.deepEqual(m.sortOpenByPriority(rows).map((r) => r.id), ['c', 'x', 'b', 'y', 'a']);
  });
  test('labels, pills and the request', () => {
    assert.equal(m.priorityPill('high'), '★ High');
    assert.equal(m.priorityPill(null), null);
    assert.equal(m.priorityLabel(undefined), 'None');
    assert.deepEqual(m.priorityRequest('b1', 't 1', 'medium'), { method: 'POST', url: '/api/books/b1/tasks/t%201/priority', body: { priority: 'medium' } });
    assert.deepEqual(m.priorityRequest('b1', 't1', null).body, { priority: null });
  });
  test('Project Home priorities: priority carried, sorted inside the doing and open groups', () => {
    const task = (id, created, priority) => ({ id, slug: id, title: `Task ${id}`, created, priority });
    const r = m.prioritiesModel({ tasks: [task('d1', '2026-01-01', null), task('d2', '2026-02-01', 'low')] }, { tasks: [task('o1', '2026-03-01', null), task('o2', '2026-05-01', 'high'), task('o3', '2026-04-01', 'bogus')] });
    assert.deepEqual(r.rows.map((x) => x.id), ['d2', 'd1', 'o2', 'o3', 'o1']);
    assert.deepEqual(r.rows.map((x) => x.priority), ['low', null, 'high', null, null]);
  });
  test('the Tasks page shows a priority select per row, open tasks in priority order', () => {
    const task = (id, priority) => ({ id, slug: id, title: `Task ${id}`, status: 'open', source: { kind: 'manual' }, labels: [], priority });
    const data = { tasks: [task('a', null), task('b', 'high'), task('c', 'low')], counts: { total: 3, open: 3, doing: 0, done: 0, dropped: 0 }, labels: [] };
    const out = html(h(m.TasksPage, { bookId: B, data, handlers: { onPriority: () => {} } }));
    assert.deepEqual([...out.matchAll(/nt-card-title">([^<]+)</g)].map((x) => x[1]), ['Task b', 'Task c', 'Task a']);
    assert.match(out, /aria-label="Priority of Task b"/);
    assert.match(out, /<option value="high" selected="">High<\/option>/);
    assert.ok(!/tk-priority/.test(html(h(m.TasksPage, { bookId: B, data }))));
  });
});

describe('idea stage and priority', () => {
  const note = (id, over = {}) => ({ id, kind: 'research', title: `Idea ${id}`, tags: ['idea'], links: [], excerpt: `About ${id}`, archived: false, sha256: `sha-${id}`, updated_at: '2026-11-01T00:00:00Z', ...over });
  test('chips only for what is set; a click on the current stage clears it', () => {
    assert.deepEqual(m.ideaChips(note('a')), []);
    assert.deepEqual(m.ideaChips(note('a', { stage: 'refine', priority: 'high' })), [{ key: 'stage', text: 'Refine' }, { key: 'priority', text: '★ High' }]);
    assert.deepEqual(m.ideaChips(note('a', { stage: 'nonsense' })), []);
    assert.equal(m.stageAfterClick('explore', 'refine'), 'refine');
    assert.equal(m.stageAfterClick('explore', 'explore'), null);
    assert.equal(m.stageAfterClick(null, 'idea'), 'idea');
    assert.deepEqual(m.IDEA_STAGES.map((s) => s.key), ['idea', 'explore', 'refine', 'decide']);
  });
  test('the writes are the note-fields write with only the one field and the base hash', () => {
    const n = note('a');
    assert.deepEqual(m.stageRequest('b1', n, 'decide'), { method: 'POST', url: '/api/books/b1/notes/a/fields', body: { stage: 'decide', base_sha256: 'sha-a' } });
    assert.deepEqual(m.stageRequest('b1', n, null).body, { stage: null, base_sha256: 'sha-a' });
    assert.deepEqual(m.ideaPriorityRequest('b1', n, 'low').body, { priority: 'low', base_sha256: 'sha-a' });
    assert.deepEqual(m.ideaPriorityRequest('b1', n, null).body, { priority: null, base_sha256: 'sha-a' });
  });
  test('Ideas page cards: chips and the two selects', () => {
    const handlers = { onCapture: async () => true, onPark: () => {}, onPromote: () => {}, onArchive: () => {}, onStage: () => {}, onPriority: () => {} };
    const out = html(h(m.IdeasPage, { bookId: B, ideas: [note('a', { stage: 'explore', priority: 'medium' }), note('b')], show: 'all', busy: false, error: null, flash: null, captureError: null, handlers }));
    assert.match(out, /sf-chip" data-kind="stage">Explore</);
    assert.match(out, /sf-chip" data-kind="priority">◆ Medium</);
    assert.match(out, /aria-label="Stage of Idea a"/);
    assert.match(out, /<option value="explore" selected="">Explore<\/option>/);
    assert.match(out, /aria-label="Priority of Idea b"/);
    assert.equal([...out.matchAll(/data-kind="stage"/g)].length, 1);
  });
  test('Studio inspector: a stage track with the current one pressed, a priority select; sticky notes carry the chips', () => {
    const idea = note('a', { stage: 'refine', priority: 'low' });
    const out = html(h(m.IdeaInspector, { bookId: B, idea, full: null, busy: false, handlers: { onPark: () => {}, onPromote: () => {}, onArchive: () => {}, onStage: () => {}, onPriority: () => {} } }));
    assert.match(out, /role="group" aria-label="Stage of Idea a"/);
    const pressed = [...out.matchAll(/<button[^>]*aria-pressed="(true|false)"[^>]*>([^<]+)</g)].map((x) => [x[2], x[1]]);
    assert.deepEqual(pressed, [['Idea', 'false'], ['Explore', 'false'], ['Refine', 'true'], ['Decide', 'false']]);
    assert.match(out, /aria-label="Priority of Idea a"/);
    assert.match(out, /<option value="low" selected="">Low<\/option>/);
    const inbox = html(h(m.IdeaInbox, { bookId: B, ideas: [idea], total: 1, selectedId: null, busy: false, error: null, flash: null, captureError: null, onCapture: async () => true }));
    assert.match(inbox, /data-kind="stage">Refine</);
    assert.match(inbox, /data-kind="priority">▽ Low</);
  });
});
