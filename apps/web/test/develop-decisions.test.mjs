// Studio: Decisions, the Inspiration board and Development threads. The pure helpers, the requests they make, and the rendered cards and inspectors.
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/develop/model.js', '/src/develop/StudioView.jsx', '/src/develop/DecisionParts.jsx', '/src/develop/InspirationParts.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
  Object.assign(m, { upload: await vite.ssrLoadModule('/src/notes/upload.js') });
});
after(async () => {
  await vite?.close();
});

const B = 'book_01S5000000000000000000000A';
const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const idea = (id, tags = [], extra = {}) => ({ id, kind: 'research', title: `Idea ${id}`, tags: ['idea', ...tags], archived: false, updated_at: '2026-11-01T10:00:00Z', ...extra });
const DECIDED = {
  id: 'dec1',
  slug: 'who-lives',
  title: 'Who lives',
  question: 'Does the keeper survive?',
  status: 'decided',
  alternatives: [{ key: 'a', text: 'She lives' }, { key: 'b', text: 'She dies', note: 'Bleak' }],
  chosen: 'b',
  implications: ['The sequel needs a new keeper'],
  links: ['i1'],
  rationale: 'It earns the ending.',
  sha256: 'abc',
};
const OPEN = { ...DECIDED, id: 'dec2', slug: 'which-tide', title: 'Which tide', question: 'Spring or neap?', status: 'open', chosen: null, links: [], sha256: 'def' };

describe('decision helpers', () => {
  test('orderedDecisions puts open first; chosenAlternative finds the chosen one', () => {
    assert.deepEqual(m.orderedDecisions([DECIDED, OPEN]).map((d) => d.slug), ['which-tide', 'who-lives']);
    assert.equal(m.chosenAlternative(DECIDED).text, 'She dies');
    assert.equal(m.chosenAlternative(OPEN), null);
    assert.deepEqual(m.orderedDecisions(null), []);
  });
  test('choosing sets chosen and decided; choosing the current one or reopening an open one is no edit', () => {
    assert.deepEqual(m.chooseEdit(OPEN, 'a'), { chosen: 'a', status: 'decided' });
    assert.deepEqual(m.chooseEdit(DECIDED, 'a'), { chosen: 'a', status: 'decided' });
    assert.equal(m.chooseEdit(DECIDED, 'b'), null);
    assert.deepEqual(m.reopenEdit(DECIDED), { status: 'open' });
    assert.equal(m.reopenEdit(OPEN), null);
  });
  test('alternatives: add (no key), edit, remove', () => {
    const list = DECIDED.alternatives;
    assert.deepEqual(m.addAlternative(list, '  She leaves ', ' n '), [{ key: 'a', text: 'She lives' }, { key: 'b', text: 'She dies', note: 'Bleak' }, { text: 'She leaves', note: 'n' }]);
    assert.equal(m.addAlternative(list, '   '), null);
    assert.deepEqual(m.editAlternative(list, 'a', { text: 'She survives', note: '' }), [{ key: 'a', text: 'She survives' }, { key: 'b', text: 'She dies', note: 'Bleak' }]);
    assert.equal(m.editAlternative(list, 'a', { text: 'She lives' }), null);
    assert.equal(m.editAlternative(list, 'a', { text: ' ' }), null);
    assert.deepEqual(m.removeAlternative(list, 'b'), [{ key: 'a', text: 'She lives' }]);
  });
  test('implications and links', () => {
    assert.deepEqual(m.addImplication(['x'], ' y '), ['x', 'y']);
    assert.equal(m.addImplication(['x'], 'x'), null);
    assert.equal(m.addImplication([], ''), null);
    assert.deepEqual(m.removeImplication(['x', 'y'], 0), ['y']);
    assert.deepEqual(m.withLink(['a'], 'b', true), ['a', 'b']);
    assert.deepEqual(m.withLink(['a'], 'a', false), []);
    assert.equal(m.withLink(['a'], 'a', true), null);
  });
  test('link options are live entries and ideas; labels fall back to the reference', () => {
    const o = m.linkOptions([{ id: 'e1', name: 'Mara' }, { id: 'e2', name: 'Gone', archived: true }], [idea('i1')]);
    assert.deepEqual(o.map((x) => [x.kind, x.id, x.label]), [['entry', 'e1', 'Mara'], ['idea', 'i1', 'Idea i1']]);
    assert.equal(m.linkLabel(o, 'e1'), 'Mara');
    assert.equal(m.linkLabel(o, 'zzz'), 'zzz');
  });
  test('decisionsForIdea and the title made from an idea', () => {
    assert.deepEqual(m.decisionsForIdea([DECIDED, OPEN], 'i1').map((d) => d.slug), ['who-lives']);
    assert.equal(m.decisionTitleFromIdea({ title: ' The lamp ' }), 'Decide: The lamp');
    assert.equal(m.selectedDecision([DECIDED], 'who-lives').id, 'dec1');
    assert.equal(m.selectedDecision([DECIDED], 'nope'), null);
  });
  test('requests carry only what changed and the base hash', () => {
    assert.deepEqual(m.newDecisionRequest(B, { title: ' T ', links: ['i1'] }), { url: `/api/books/${B}/decisions`, body: { title: 'T', links: ['i1'] } });
    assert.deepEqual(m.decisionRequest(B, DECIDED, { status: 'open' }), { url: `/api/books/${B}/decisions/who-lives`, body: { status: 'open', base_sha256: 'abc' } });
    assert.deepEqual(m.decisionArchiveRequest(B, DECIDED), { url: `/api/books/${B}/decisions/who-lives/archive`, body: { base_sha256: 'abc' } });
    assert.match(m.explainDecisionFailure(409, null), /reloaded/);
    assert.match(m.explainDecisionFailure(0, null), /could not be reached/);
  });
});

describe('threads, tags and board', () => {
  const notes = [idea('1', ['plot', 'sea']), idea('2', ['plot']), idea('3', ['plot', 'parked']), idea('4', ['sea']), idea('5', ['sea'], { archived: true }), { id: 'r', kind: 'research', title: 'R', tags: ['plot'] }];
  test('a thread is a tag two or more ideas use, with the questions that carry it', () => {
    const t = m.tagThreads(notes, [{ id: 'q', tags: ['plot'] }, { id: 'q2', title: 'no tags' }]);
    assert.deepEqual(t, [{ tag: 'plot', ideas: 3, questions: 1 }, { tag: 'sea', ideas: 2, questions: 0 }]);
    assert.equal(m.threadLabel(t[0]), '3 ideas · 1 question');
    assert.equal(m.threadLabel({ ideas: 2, questions: 0 }), '2 ideas · 0 questions');
    assert.deepEqual(m.tagThreads([idea('1', ['solo'])]), []);
  });
  test('the inbox filter and the Studio address keep the tag', () => {
    assert.deepEqual(m.ideasWithTag(notes.slice(0, 4), 'sea').map((n) => n.id), ['1', '4']);
    assert.equal(m.ideasWithTag(notes, null), notes);
    assert.equal(m.studioHref('b', { tag: 'a b' }), '/books/b/studio?tag=a%20b');
    assert.equal(m.studioHref('b', { decision: 'x' }), '/books/b/studio?decision=x');
    assert.deepEqual(m.parseStudioSearch('?decision=x&tag=plot'), { idea: null, decision: 'x', tag: 'plot' });
  });
  test('parseTags, board tags and the board filter', () => {
    assert.deepEqual(m.parseTags(' mood, sea ,, mood'), ['mood', 'sea']);
    const images = [{ asset: 'a', tags: ['sea'] }, { asset: 'b', tags: ['mood', 'sea'] }, { asset: 'c' }];
    assert.deepEqual(m.boardTags(images), ['mood', 'sea']);
    assert.deepEqual(m.filterBoard(images, 'mood').map((i) => i.asset), ['b']);
    assert.equal(m.filterBoard(images, null).length, 3);
  });
  test('inspiration requests replace the whole note', () => {
    assert.deepEqual(m.inspirationNoteRequest(B, { asset: 'assets/a.png', caption: ' c ', tags: ['t'] }), { url: `/api/books/${B}/inspiration/note`, body: { asset: 'assets/a.png', caption: 'c', tags: ['t'], links: [] } });
    assert.deepEqual(m.inspirationArchiveRequest(B, 'assets/a.png').body, { asset: 'assets/a.png' });
  });
  test('uploadAsset sends for=inspiration and explains a refusal in words', async () => {
    let url = '';
    const ok = await m.upload.uploadAsset(B, { name: 'a b.png', size: 10, type: 'image/png' }, 'inspiration', async (u) => {
      url = u;
      return { status: 201, json: async () => ({ path: 'assets/inspiration/a-b.png' }) };
    });
    assert.deepEqual(ok, { ok: true, path: 'assets/inspiration/a-b.png' });
    assert.match(url, /\/assets\?for=inspiration&name=a%20b\.png$/);
    const bad = await m.upload.uploadAsset(B, { name: 'a.txt', size: 10, type: 'text/plain' }, 'inspiration', async () => ({ status: 415, json: async () => ({}) }));
    assert.equal(bad.ok, false);
    assert.match(bad.message, /not an image/);
  });
});

describe('render', () => {
  const view = (data, search = '') => renderToStaticMarkup(h(m.StudioView, { bookId: B, search, data: { book: { title: 'T' }, notes: { notes: [] }, ...data } }));
  const notes = { notes: [idea('i1', ['plot']), idea('i2', ['plot']), idea('i3', ['sea'])] };
  const decisions = { decisions: [OPEN, DECIDED] };
  const inspiration = { images: [{ asset: 'assets/a.png', url: '/f/a.png', caption: 'Harbour fog', tags: ['mood'], links: [], created: '', note_path: 'n' }, { asset: 'assets/b.png', url: '/f/b.png', caption: '', tags: [], links: [] }] };

  test('the Decisions card lists open first with the chosen chip', () => {
    const html = view({ notes, decisions });
    const t = text(html);
    assert.ok(t.includes('Decisions') && t.includes('+ New decision'));
    assert.ok(t.indexOf('Which tide') < t.indexOf('Who lives'));
    assert.ok(t.includes('Spring or neap?') && t.includes('2 alternatives') && t.includes('Chosen: She dies'));
    assert.match(html, /href="\/books\/[^"]+\/studio\?decision=who-lives"/);
    assert.ok(text(view({ notes, decisions: { decisions: [] } })).includes('No decisions yet'));
  });
  test('the Decision inspector shows the radio list, Current, implications, rationale and Archive', () => {
    const html = view({ notes, decisions, entries: { entries: [{ id: 'e1', name: 'Mara' }] } }, '?decision=who-lives');
    const t = text(html);
    for (const s of ['Alternatives', 'She lives', 'She dies', 'Current', 'Bleak', 'Reopen', 'Implications', 'The sequel needs a new keeper', 'Rationale', 'It earns the ending.', 'Archive', 'Idea i1', 'Add a link', 'Add alternative']) assert.ok(t.includes(s), s);
    assert.match(html, /type="radio"[^>]*checked/);
    assert.match(html, /data-decision="who-lives"/);
    assert.ok(!text(view({ notes, decisions: { decisions: [OPEN] } }, '?decision=which-tide')).includes('Reopen'));
  });
  test('the Idea inspector lists decisions that link the idea and offers a new one', () => {
    const t = text(view({ notes, decisions }, '?idea=i1'));
    assert.ok(t.includes('Who lives') && t.includes('+ New decision from this idea') && t.includes('Promote to Codex'));
    const none = text(view({ notes, decisions }, '?idea=i3'));
    assert.ok(none.includes('No decision links this idea') && none.includes('+ New decision from this idea'));
  });
  test('the Inspiration board shows the count, thumbnails, captions and tag chips', () => {
    const html = view({ notes, inspiration });
    const t = text(html);
    assert.ok(t.includes('Inspiration board (2)') && t.includes('+ Add') && t.includes('Harbour fog'));
    assert.ok(t.includes('All') && t.includes('mood'));
    assert.match(html, /<img src="\/f\/a\.png"/);
    assert.ok(text(view({ notes, inspiration: { images: [] } })).includes('Inspiration board (0)'));
  });
  test('the threads row shows tags used by two or more ideas, and the inbox is filtered by ?tag=', () => {
    const t = text(view({ notes }));
    assert.ok(t.includes('Development threads') && t.includes('plot') && t.includes('2 ideas · 0 questions'));
    assert.ok(!t.includes('sea 1 idea'));
    const filtered = text(view({ notes }, '?tag=sea'));
    assert.ok(filtered.includes('Showing ideas tagged') && filtered.includes('Idea i3') && !filtered.includes('Idea i1'));
    assert.ok(!text(view({ notes: { notes: [idea('x', ['a'])] } })).includes('Development threads'));
  });
  test('InspirationEditor is a labelled dialog with the picture, caption, tags and Archive', () => {
    const html = renderToStaticMarkup(
      h(m.InspirationEditor, { asset: 'assets/a.png', image: inspiration.images[0], options: [], busy: false, error: 'The image note was not saved (x).', onSave() {}, onArchive() {}, onClose() {} }),
    );
    assert.match(html, /role="dialog"[^>]*aria-label="Inspiration image"/);
    for (const s of ['Caption', 'Tags', 'Archive', 'Save', 'Close', 'The image note was not saved']) assert.ok(text(html).includes(s), s);
    assert.match(html, /value="Harbour fog"/);
  });
});
