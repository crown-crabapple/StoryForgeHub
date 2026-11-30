// The Write screen's scene header chips, the totals line and the Reference panel.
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
  for (const p of ['/src/writing/reference/model.js', '/src/writing/reference/SceneHeader.jsx', '/src/writing/reference/ReferencePanel.jsx', '/src/writing/FocusContext.jsx', '/src/writing/WritingStrip.jsx', '/src/editor/Toolbar.jsx']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
});
after(async () => {
  await vite?.close();
});

const B = 'book_01S5000000000000000000000A';
const text = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
const scene = (id, words, extra = {}) => ({ id, title: id, status: 'drafting', pov: 'maren', word_count: words, ...extra });
const BOOK = {
  id: B,
  word_count: 1000,
  acts: [
    {
      act: 1,
      chapters: [
        { chapter: 1, label: 'Chapter One', scenes: [scene('s1', 40), scene('s2', 60)] },
        { chapter: 2, label: 'Chapter Two', scenes: [scene('s3', 900)] },
      ],
    },
  ],
};
const POV_OPTIONS = [
  { value: 'maren', label: 'Maren Hollis' },
  { value: 'tobias', label: 'Tobias' },
];

describe('scene header chips', () => {
  const props = { line: 'Chapter One – Scene 2', title: 'The Key', status: 'drafting', pov: 'maren', povOptions: POV_OPTIONS, location: 'The Drowned Rows', words: 1234, canEdit: true, onChange: async () => true };
  test('POV, Status, Location and Words show the scene\'s current values', () => {
    const html = renderToStaticMarkup(h(m.SceneHeader, props));
    assert.match(html, /<h1[^>]*>The Key<\/h1>/);
    assert.match(text(html), /Chapter One – Scene 2/);
    assert.match(html, /<select[^>]*aria-label="POV"[^>]*>[\s\S]*?<option value="maren" selected="">Maren Hollis<\/option>/);
    assert.match(html, /<select[^>]*aria-label="Status"[^>]*>[\s\S]*?<option value="drafting" selected="">drafting<\/option>/);
    assert.match(text(html), /Location: The Drowned Rows/);
    assert.match(text(html), /Words: 1,234/);
  });
  test('Location is a non-interactive chip, and it is left out when the scene has none', () => {
    const html = renderToStaticMarkup(h(m.SceneHeader, props));
    assert.match(html, /<span class="sf-fchip" data-field="location">/);
    assert.equal((html.match(/<select/g) ?? []).length, 2);
    assert.doesNotMatch(text(renderToStaticMarkup(h(m.SceneHeader, { ...props, location: null }))), /Location:/);
  });
  test('without edit rights the chips are plain text, not controls', () => {
    const html = renderToStaticMarkup(h(m.SceneHeader, { ...props, canEdit: false, povName: 'Maren Hollis' }));
    assert.doesNotMatch(html, /<select/);
    assert.match(text(html), /POV: Maren Hollis/);
    assert.match(text(html), /Status: drafting/);
  });
  test("a chip change goes to onChange (the page's existing save path) with the field and the new value; a refusal or a throw is 'not saved'", async () => {
    const calls = [];
    const save = async (field, value) => (calls.push([field, value]), true);
    assert.equal(await m.runFieldChange(save, 'status', 'revised'), true);
    assert.equal(await m.runFieldChange(save, 'pov', 'tobias'), true);
    assert.deepEqual(calls, [['status', 'revised'], ['pov', 'tobias']]);
    assert.equal(await m.runFieldChange(async () => false, 'status', 'final'), false);
    assert.equal(
      await m.runFieldChange(async () => {
        throw new Error('offline');
      }, 'pov', 'x'),
      false,
    );
  });
  test('the chapter editor wires the chips to its one-field write (the scene fields route, after flushing the text)', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/chapter/ChapterEditor.jsx', import.meta.url), 'utf8');
    assert.ok(src.includes('setField: (id, field, value) => writeField(id, { [field]: value }'));
    assert.ok(src.includes('onChange={(field, v) => actions.setField(cursorScene, field, v)}'));
    assert.ok(src.includes("send(fieldsUrl(id), body)"));
  });
});

describe('totals', () => {
  test('wordTotals: the scene, its chapter and the manuscript, with the live count taking the saved one\'s place', () => {
    assert.deepEqual(m.wordTotals(BOOK, 's2'), { scene: 60, chapter: 100, manuscript: 1000 });
    assert.deepEqual(m.wordTotals(BOOK, 's2', 70), { scene: 70, chapter: 110, manuscript: 1010 });
  });
  test('a number that is not available is omitted', () => {
    const noTotal = { ...BOOK, word_count: undefined, acts: [{ act: 1, chapters: [{ chapter: 1, label: 'Chapter One', scenes: [scene('s1', undefined)] }] }] };
    const t = m.wordTotals(noTotal, 's1');
    assert.deepEqual(t, { scene: null, chapter: null, manuscript: null });
    assert.equal(m.totalsText('Scene 1', t), 'Scene 1');
  });
  test('totalsText: "<label> · N words · N (chapter) · N (manuscript)"', () => {
    assert.equal(m.totalsText('Scene 2', m.wordTotals(BOOK, 's2')), 'Scene 2 · 60 words · 100 (chapter) · 1,000 (manuscript)');
    assert.equal(m.totalsText('Scene 1', { scene: 1, chapter: null, manuscript: 5 }), 'Scene 1 · 1 word · 5 (manuscript)');
  });
  test('the writing strip draws the totals line with the save, session and today parts', () => {
    const html = renderToStaticMarkup(h(m.WritingStrip, { bookId: B, totals: m.totalsText('Scene 2', m.wordTotals(BOOK, 's2')) }));
    assert.match(text(html), /Scene 2 · 60 words · 100 \(chapter\) · 1,000 \(manuscript\)/);
    assert.match(html, /Session<\/span> \+0/);
    assert.match(html, /Today<\/span> 0 words/);
  });
  test('sceneWhere: "Chapter N – Scene M"', () => {
    assert.equal(m.sceneWhere(BOOK, 's2').line, 'Chapter One – Scene 2');
    assert.equal(m.sceneWhere(BOOK, 's3').line, 'Chapter Two – Scene 1');
  });
});

describe('Reference panel', () => {
  test('empty state when nothing is pinned', () => {
    const html = renderToStaticMarkup(h(m.ReferencePanel, { bookId: B, pinned: null, onHide() {} }));
    assert.match(text(html), /Pin a Codex entry to keep it here\./);
    assert.match(html, /role="tab"[^>]*>Reference</);
    assert.match(html, /role="tab"[^>]*>Notes</);
    assert.match(html, /aria-label="Hide the Reference panel"/, 'it can be hidden');
  });
  test('a pinned entry is a card: name, type line, summary, typed fields and the link to the Codex', () => {
    const entry = {
      id: 'entry_01S5000000000000000000000C',
      name: 'Maren Hollis',
      type: 'character',
      role: 'Protagonist',
      image_url: '/api/books/x/entries/e/image?v=abcd1234',
      fields: { Age: 34, Hair: 'Salt-grey', Empty: '' },
      sections: [{ heading: 'Overview', text: 'A tide-reader. She distrusts the harbour.' }],
    };
    const html = renderToStaticMarkup(h(m.ReferencePanel, { bookId: B, pinned: { id: entry.id, label: 'Maren' }, entry }));
    assert.match(html, /<h3[^>]*>Maren Hollis<\/h3>/);
    assert.match(html, /<img[^>]*src="\/api\/books\/x\/entries\/e\/image\?v=abcd1234"/);
    assert.match(text(html), /Character · Protagonist/);
    assert.match(text(html), /A tide-reader\./);
    assert.match(html, /<dt>Age<\/dt><dd>34<\/dd>/);
    assert.match(html, /<dt>Hair<\/dt><dd>Salt-grey<\/dd>/);
    assert.doesNotMatch(html, /<dt>Empty<\/dt>/);
    assert.match(html, /<a[^>]*href="\/books\/[^"]*\/codex\?entry=entry_01S5000000000000000000000C"[^>]*>Full entry in Codex →<\/a>/);
  });
  test('the Notes tab lists the scene\'s notes, or says there are none', () => {
    const withNotes = renderToStaticMarkup(h(m.ReferencePanel, { bookId: B, pinned: null, initialTab: 'notes', notes: [{ key: 1, text: 'Check the tide table', label: 'Line 4' }] }));
    assert.match(text(withNotes), /Line 4 Check the tide table/);
    assert.match(text(renderToStaticMarkup(h(m.ReferencePanel, { bookId: B, pinned: null, initialTab: 'notes' }))), /No notes in this scene/);
  });
  test('the focus timer control is at the bottom of the panel', () => {
    const html = renderToStaticMarkup(h(m.ReferencePanel, { bookId: B, pinned: null }));
    assert.match(html, /aria-label="Sprint and timer"/);
    assert.ok(html.indexOf('Sprint and timer') > html.indexOf('role="tabpanel"'));
  });
  test('the first pinned entry is the one shown; a scene pin is skipped', () => {
    const pins = [
      { ref: `scene:scene_01S5000000000000000000000B`, label: 'A scene' },
      { ref: `entry:entry_01S5000000000000000000000C`, label: 'Maren' },
    ];
    assert.deepEqual(m.firstPinnedEntry(pins, B), { id: 'entry_01S5000000000000000000000C', label: 'Maren' });
    assert.equal(m.firstPinnedEntry([], B), null);
  });
  test('the remembered choice survives a broken storage', () => {
    const store = new Map();
    const ok = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    assert.equal(m.readPanelShown(ok), true);
    m.writePanelShown(ok, false);
    assert.equal(m.readPanelShown(ok), false);
    const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
    assert.equal(m.readPanelShown(broken), true);
    assert.doesNotThrow(() => m.writePanelShown(broken, true));
  });
  test('the aside is not drawn in Focus mode', () => {
    const on = { active: true, options: { typewriter: false, dim: false }, toggle() {}, exit() {}, setOption() {}, register: () => () => {} };
    const html = renderToStaticMarkup(h(m.FocusContext.Provider, { value: on }, h(m.ReferenceAside, { bookId: B, forceShown: true })));
    assert.equal(html, '');
    const off = renderToStaticMarkup(h(m.ReferenceAside, { bookId: B, forceShown: true }));
    assert.match(off, /aria-label="Reference panel"/);
  });
});

describe('toolbar', () => {
  const base = { onBold() {}, onItalic() {}, onLink() {}, onNote() {}, onSceneBreak() {}, showMarks: false, onToggleMarks() {} };
  test('the AI actions are one menu button, drawn only with a handler', () => {
    const off = renderToStaticMarkup(h(m.EditorToolbar, base));
    assert.doesNotMatch(off, /AI actions/);
    const on = renderToStaticMarkup(h(m.EditorToolbar, { ...base, onRewrite() {}, onWorkshop() {}, onPrompts() {} }));
    assert.equal((on.match(/aria-haspopup="menu"/g) ?? []).length, 1);
    assert.match(on, /<button[^>]*aria-haspopup="menu"[^>]*aria-expanded="false"[^>]*>AI actions/);
    assert.match(on, /class="ai-actions-menu"/);
  });
});
