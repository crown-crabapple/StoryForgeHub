// The Structure view's chapter art and scene dependencies: the pure helpers, the upload request and the rendered sections.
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
  for (const p of ['/src/planning/structure/model.js', '/src/planning/structure/requests.js', '/src/planning/structure/StructureParts.jsx', '/src/planning/structure/StructureView.jsx', '/src/planning/model.js', '/src/prefs/PrefsContext.jsx']) Object.assign(m, await vite.ssrLoadModule(p));
});
after(async () => {
  await vite?.close();
});

const B = 'book_01S5000000000000000000000A';
const scene = (id, chapter, extra = {}) => ({ id, title: `Scene ${id}`, status: 'draft', pov: null, word_count: 100, path: `${id}.md`, act: 1, chapter, ...extra });
const BOOK = {
  id: B,
  title: 'The Salt Orchard',
  acts: [{ act: 1, label: 'Act 1', title: null, chapters: [
    { chapter: 1, label: 'Chapter 1', title: 'The Key', scenes: [scene('S1', 1), scene('S2', 1)] },
    { chapter: 2, label: 'Chapter 2', title: null, scenes: [scene('S3', 2)] },
    { chapter: 3, label: 'Chapter 3', title: 'The Ferry', scenes: [scene('S4', 3)] },
  ] }],
};
// S3 enables S1 (S1 requires S3, which comes later: a warning); S1 enables S4 (S4 requires S1, which comes earlier: met); a beat enables S2; a branch link is ignored.
const LINKS = { links: [
  { from: 'S3', to: 'S1', relation: 'enables' },
  { from: 'S1', to: 'S4', relation: 'enables' },
  { from: 'BEAT1', to: 'S2', relation: 'enables', from_title: 'The inciting beat' },
  { from: 'S4', to: 'S2', relation: 'enables', branch: 'what-if' },
  { from: 'S2', to: 'S3', relation: 'therefore' },
  { from: 'S2', to: 'S2', relation: 'enables' },
] };
const model = () => m.buildModel(BOOK, { threads: [], scenes: [] });
const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');

describe('helpers', () => {
  test('chapterImageMap keys the art by chapter number and skips rows without a url', () => {
    const map = m.chapterImageMap({ images: [{ id: 'a', chapter: 2, image: 'assets/a.png', url: '/img/a' }, { id: 'b', chapter: 3, image: 'x', url: '' }] });
    assert.deepEqual([...map], [[2, { image: 'assets/a.png', url: '/img/a' }]]);
    assert.equal(m.chapterImageMap(null).size, 0);
  });

  test('dependencyEdges keeps the main-plan enables links only', () => {
    const edges = m.dependencyEdges(LINKS);
    assert.deepEqual(edges.map((e) => `${e.from}>${e.to}`), ['S3>S1', 'S1>S4', 'BEAT1>S2']);
  });

  test('chapterDependencies: requires with a met mark, and enables', () => {
    const edges = m.dependencyEdges(LINKS);
    const [c1, , c3] = model().chapters;
    const one = m.chapterDependencies(c1, model(), edges);
    assert.deepEqual(one.requires.map((r) => [r.id, r.title, r.met, r.inBook]), [['S3', 'Scene S3', false, true], ['BEAT1', 'The inciting beat', null, false]]);
    assert.deepEqual(one.enables.map((r) => [r.id, r.title]), [['S4', 'Scene S4']]);
    const three = m.chapterDependencies(c3, model(), edges);
    assert.deepEqual(three.requires.map((r) => [r.id, r.met]), [['S1', true]]);
    assert.deepEqual(three.enables, []);
  });

  test('orderWarnings: a scene before a scene it requires, counted on both chapters', () => {
    const mdl = model();
    const warnings = m.orderWarnings(mdl, m.dependencyEdges(LINKS));
    assert.equal(warnings.length, 1);
    assert.equal(warnings[0].text, 'Scene Scene S1 comes before Scene Scene S3, which it requires');
    assert.deepEqual([...m.warningCounts(warnings)], [['1:1', 1], ['1:2', 1]]);
    assert.equal(m.chapterWarnings(warnings, mdl.chapters[2]).length, 0);
    assert.equal(m.chapterWarnings(warnings, mdl.chapters[1]).length, 1);
  });

  test('orderWarnings: a pair inside one chapter counts once, and no links mean no warnings', () => {
    const mdl = model();
    const fine = m.orderWarnings(mdl, [{ from: 'S1', to: 'S2', fromTitle: null, toTitle: null }]);
    assert.equal(fine.length, 0, 'S1 enables S2, which comes later');
    const bad = m.orderWarnings(mdl, [{ from: 'S2', to: 'S1', fromTitle: null, toTitle: null }]);
    assert.equal(bad.length, 1);
    assert.deepEqual([...m.warningCounts(bad)], [['1:1', 1]]);
    assert.deepEqual(m.orderWarnings(mdl, []), []);
  });
});

describe('requests', () => {
  test('uploadChapterImage posts the raw file to the assets route for chapter art', async () => {
    const calls = [];
    const file = { name: 'cover art.png', type: 'image/png', size: 10 };
    const fetchImpl = async (url, init) => {
      calls.push({ url, init });
      return { status: 201, json: async () => ({ path: 'assets/cover-art.png' }) };
    };
    const r = await m.uploadChapterImage(B, file, fetchImpl);
    assert.deepEqual(r, { ok: true, path: 'assets/cover-art.png' });
    assert.equal(calls[0].url, `/api/books/${B}/assets?for=chapter&name=cover%20art.png`);
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.headers['x-storyforge'], '1');
    assert.equal(calls[0].init.headers['content-type'], 'image/png');
    assert.equal(calls[0].init.body, file);
  });

  test('uploadChapterImage explains a refusal and a missing answer in words', async () => {
    const file = { name: 'a.bmp', type: 'image/bmp', size: 10 };
    const refused = await m.uploadChapterImage(B, file, async () => ({ status: 415, json: async () => null }));
    assert.equal(refused.ok, false);
    assert.match(refused.message, /not an image/);
    const down = await m.uploadChapterImage(B, file, async () => {
      throw new Error('offline');
    });
    assert.match(down.message, /could not be reached/);
    const big = await m.uploadChapterImage(B, { ...file, size: 11 * 1024 * 1024 }, async () => assert.fail('must not call'));
    assert.match(big.message, /too large/);
  });

  test('chapterImageRequest sets or removes the image through chapter-fields', () => {
    assert.deepEqual(m.chapterImageRequest(B, 2, 'assets/a.png'), { url: `/api/books/${B}/chapters/2/fields`, body: { image: 'assets/a.png' } });
    assert.deepEqual(m.chapterImageRequest(B, 0, null).body, { image: null });
    assert.equal(m.chapterImagesUrl(B), `/api/books/${B}/chapters/images`);
  });
});

describe('render', () => {
  let mdl;
  let edges;
  let warnings;
  before(() => {
    mdl = model();
    edges = m.dependencyEdges(LINKS);
    warnings = m.orderWarnings(mdl, edges);
  });
  const inspector = (chapter, props = {}) => {
    const deps = { ...m.chapterDependencies(chapter, mdl, edges), warnings: m.chapterWarnings(warnings, chapter), scenes: mdl.scenes.map((s) => ({ id: s.id, label: s.title })) };
    return renderToStaticMarkup(h(m.NarrativeInspector, { bookId: B, chapter, stats: { statuses: [] }, purpose: null, characters: [], clues: [], placement: null, threads: [], deps, ...props }));
  };

  test('the chapter art section: image, upload and remove for a writer', () => {
    const html = inspector(mdl.chapters[0], { art: { url: '/img/one.png' }, edit: { busy: false, error: null, setImage() {}, removeImage() {}, addDependency() {} } });
    assert.match(html, /<img[^>]*src="\/img\/one\.png"/);
    const t = text(html);
    assert.match(t, /Chapter art/);
    assert.match(t, /Upload image…/);
    assert.match(t, /Remove image/);
    assert.match(html, /type="file"[^>]*accept="image\/png,image\/jpeg,image\/webp,image\/gif"|accept="image\/png,image\/jpeg,image\/webp,image\/gif"[^>]*type="file"/);
  });

  test('without art there is no Remove image, with an error it is shown, and a reader sees no controls', () => {
    const edit = { busy: false, error: 'The server could not be reached. The image was not uploaded.', setImage() {}, removeImage() {}, addDependency() {} };
    const t = text(inspector(mdl.chapters[0], { edit }));
    assert.match(t, /Upload image…/);
    assert.ok(!t.includes('Remove image'));
    assert.match(t, /could not be reached/);
    const reader = inspector(mdl.chapters[0], { art: { url: '/img/one.png' } });
    assert.match(reader, /<img/);
    assert.ok(!text(reader).includes('Upload image'));
    assert.ok(!text(reader).includes('Add dependency'));
    assert.ok(!text(inspector(mdl.chapters[1])).includes('Chapter art'));
  });

  test('the dependency lists, the check mark, the warnings and the add button', () => {
    const edit = { busy: false, error: null, setImage() {}, removeImage() {}, addDependency() {} };
    const one = inspector(mdl.chapters[0], { edit });
    const t = text(one);
    assert.match(t, /Requires/);
    assert.match(t, /Scene S3 \(Scene S1\)/);
    assert.match(t, /The inciting beat/);
    assert.match(t, /Enables Scene S4 \(Scene S1\)/);
    assert.match(t, /Scene Scene S1 comes before Scene Scene S3, which it requires/);
    assert.match(t, /\+ Add dependency/);
    assert.ok(!t.includes('✓'), 'nothing in chapter 1 is met');
    assert.match(one, new RegExp(`href="/books/${B}\\?scene=S3"`));
    const three = text(inspector(mdl.chapters[2]));
    assert.match(three, /✓/);
    assert.ok(!three.includes('Add dependency'), 'a reader cannot add');
    assert.match(three, /Nothing is enabled/);
  });

  test('chapter cards show the art band and the warning count', () => {
    const html = renderToStaticMarkup(
      h(m.ChapterRow, {
        bookId: B,
        chapters: mdl.chapters,
        selected: mdl.chapters[0],
        stats: m.chapterStats,
        badges: () => ({ beats: [], arcs: [], threads: [] }),
        art: (c) => (c.chapter === 2 ? { url: '/img/two.png' } : null),
        warnings: (c) => m.warningCounts(warnings).get(`${c.act}:${c.chapter}`) ?? 0,
      }),
    );
    assert.equal((html.match(/class="st-chapter-art"/g) ?? []).length, 1);
    assert.match(html, /src="\/img\/two\.png"/);
    assert.equal((html.match(/⚠ 1/g) ?? []).length, 2);
  });

  test('the whole view: art, warnings and dependencies from injected reads (read-only, no writes offered)', () => {
    const prefs = { profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} }, layers: { library: null, book: null, profile: {} }, effective: { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} }, sources: {}, order: null, modules: {}, warnings: [] };
    const data = { book: BOOK, planning: { threads: [], scenes: [] }, chapterImages: { images: [{ id: 'i', chapter: 1, image: 'assets/i.png', url: '/img/i.png' }] }, links: LINKS };
    const html = renderToStaticMarkup(h(m.PrefsProvider, { initial: prefs }, h(m.StructureView, { bookId: B, search: '?ch=1', data })));
    assert.match(html, /class="st-chapter-art"/);
    assert.match(html, /class="st-insp-art"/);
    const t = text(html);
    assert.match(t, /⚠ 1/);
    assert.match(t, /Scene Scene S1 comes before Scene Scene S3, which it requires/);
    assert.ok(!t.includes('Upload image'));
  });
});
