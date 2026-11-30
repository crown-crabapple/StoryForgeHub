// V3-P7 section 2: the extension manifest kind (E102, W316), the scanner skipping _extensions/, the theme and layout rules shared with profiles, and the
// exported lists (BUILTIN_VIEW_KEYS, EXTENSION_MODE_ICONS). Each case edits a temp copy of valid/library and compares with the untouched copy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BUILTIN_VIEW_KEYS, EXTENSION_API_MAJOR, EXTENSION_MODE_ICONS, discover, loadExtensions, parseExtensionManifest, profileProblems, validate } from '../src/index.mjs';
import { VALID } from './helpers.mjs';

function copy(name = 'library') {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fmt-p7-'));
  const dest = path.join(base, name);
  fs.cpSync(path.join(VALID, name), dest, { recursive: true });
  return dest;
}
const keys = (r) => r.diagnostics.map((d) => `${d.code} | ${d.file} | ${d.location}`).sort();
const put = (root, rel, text) => {
  const f = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, text);
};
async function added(edit, name) {
  const root = copy(name);
  const base = keys(await validate(root));
  await edit(root);
  return keys(await validate(root)).filter((k) => !base.includes(k));
}

const CONTRIBUTES = {
  modes: [{ id: 'desk', label: 'Revision desk', icon: 'check', views: ['manuscript', 'continuity', 'tasks'] }],
  themes: { harbour: { '--bg': '#1B1D1F', '--text': '#ECE6DA', '--accent': '#5FA8D3' } },
  layouts: { Editing: { name: 'Editing', rail: { shown: false }, inspector: { shown: true, width: 320 }, pinned: ['goal', 'notes'] } },
};
/** A manifest as text; `over` replaces top-level keys (a value of undefined leaves the key out). `contributes` is written as a JSON flow mapping. */
const manifest = (over = {}) => {
  const fm = { schema: 'storyforge.extension/v1', id: 'note_01S8000000000000000000EX01', extension: 'revision-pack', name: 'Revision pack', version: '1.2.0', api: 1, description: 'One line.', contributes: CONTRIBUTES, ...over };
  return `---\n${Object.entries(fm).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}: ${typeof v === 'object' && v !== null ? JSON.stringify(v) : v}`).join('\n')}\n---\nA longer description.\n`;
};
const PATH = '_extensions/revision-pack/extension.md';
const withContributes = (c) => manifest({ contributes: c });
const codes = (r) => r.problems.map((p) => `${p.code} ${p.location}`);

test('a well-formed manifest is valid and adds no diagnostic', async () => {
  assert.deepEqual(await added((root) => put(root, PATH, manifest())), []);
  assert.deepEqual(await added((root) => put(root, PATH, manifest({ contributes: undefined, description: undefined }))), []);
  const r = parseExtensionManifest(manifest(), 'revision-pack');
  assert.equal(r.ok, true);
  assert.deepEqual(r.problems, []);
  assert.equal(r.item.extension, 'revision-pack');
  assert.equal(r.item.description, 'One line.');
  assert.equal(r.item.body, 'A longer description.');
  assert.deepEqual(r.item.contributes.modes, CONTRIBUTES.modes);
  assert.deepEqual(r.item.contributes.themes, CONTRIBUTES.themes);
  assert.deepEqual(r.item.contributes.layouts, CONTRIBUTES.layouts);
  const bare = parseExtensionManifest(manifest({ contributes: undefined }));
  assert.equal(bare.ok, true);
  assert.deepEqual(bare.item.contributes, { modes: [], themes: {}, layouts: {} });
});

test('E102: every bad top-level shape names its field', () => {
  const cases = [
    [{ schema: 'storyforge.extension/v2' }, 'schema'],
    [{ id: 'extension_1' }, 'id'],
    [{ extension: 'Revision Pack' }, 'extension'],
    [{ name: '""' }, 'name'],
    [{ version: 'one' }, 'version'],
    [{ api: 'one' }, 'api'],
    [{ api: 0 }, 'api'],
    [{ description: 'x'.repeat(201) }, 'description'],
    [{ description: '[a]' }, 'description'],
    [{ contributes: '[a]' }, 'contributes'],
    [{ contributes: { widgets: [] } }, 'contributes.widgets'],
  ];
  for (const [over, loc] of cases) {
    const r = parseExtensionManifest(manifest(over));
    assert.equal(r.ok, false, JSON.stringify(over));
    assert.ok(r.problems.some((p) => p.code === 'E102' && p.location === loc), `${JSON.stringify(over).slice(0, 60)} -> ${codes(r)}`);
  }
  assert.equal(parseExtensionManifest('no front matter').ok, false);
  assert.equal(parseExtensionManifest('---\n: : bad\n  - [\n---\nx').ok, false);
});

test('the extension must equal its folder name', () => {
  const r = parseExtensionManifest(manifest(), 'other-name');
  assert.equal(r.ok, false);
  assert.ok(r.problems.some((p) => p.code === 'E102' && p.location === 'extension'));
  assert.equal(parseExtensionManifest(manifest(), 'revision-pack').ok, true);
  assert.equal(parseExtensionManifest(manifest()).ok, true, 'without a folder the name is not compared');
});

test('modes: ids, labels, icons and view keys are checked at their own place', () => {
  const mode = (over = {}) => ({ id: 'desk', label: 'Desk', icon: 'check', views: ['manuscript'], ...over });
  const bad = (m, loc, strict = true) => {
    const r = parseExtensionManifest(withContributes({ modes: m }));
    assert.equal(r.ok, false, loc);
    assert.ok(r.problems.some((p) => p.code === 'E102' && p.location === loc), `${loc} <- ${codes(r)}`);
    if (strict) assert.ok(r.item.contributes.modes.length < (Array.isArray(m) ? m.length : 1), `a bad mode contributes nothing (${loc})`);
  };
  bad('nope', 'contributes.modes');
  bad(['x'], 'contributes.modes[0]');
  bad([mode({ id: 'Bad Id' })], 'contributes.modes[0].id');
  bad([mode({ label: '' })], 'contributes.modes[0].label');
  bad([mode({ label: 'x'.repeat(41) })], 'contributes.modes[0].label');
  bad([mode({ icon: 'rocket' })], 'contributes.modes[0].icon');
  bad([mode({ views: [] })], 'contributes.modes[0].views');
  bad([mode({ views: 'manuscript' })], 'contributes.modes[0].views');
  bad([mode({ views: Array.from({ length: 9 }, (_, i) => BUILTIN_VIEW_KEYS[i]) })], 'contributes.modes[0].views');
  bad([mode({ views: ['manuscript', 'secret-admin-panel'] })], 'contributes.modes[0].views[1]');
  bad([mode({ views: ['manuscript', 'manuscript'] })], 'contributes.modes[0].views[1]');
  bad([mode({ script: 'alert(1)' })], 'contributes.modes[0].script');
  bad([mode(), mode()], 'contributes.modes[1].id');
  bad(Array.from({ length: 7 }, (_, i) => mode({ id: `m${i}` })), 'contributes.modes', false); // too many: the whole manifest is invalid
  // every built-in view key and every icon is accepted
  const ok = parseExtensionManifest(withContributes({ modes: EXTENSION_MODE_ICONS.map((icon, i) => mode({ id: `m${i}`, icon, views: [BUILTIN_VIEW_KEYS[i % BUILTIN_VIEW_KEYS.length]] })).slice(0, 6) }));
  assert.equal(ok.ok, true, codes(ok).join(', '));
});

test('themes and layouts reuse the profile rules (same problems, same limits)', () => {
  const themeCases = [
    [{ 'bad/name': { '--bg': '#000000' } }, 'contributes.themes.bad/name'],
    [{ ok: '#000000' }, 'contributes.themes.ok'],
    [{ ok: { '--nope': '#000000' } }, 'contributes.themes.ok.--nope'],
    [{ ok: { '--bg': 'red' } }, 'contributes.themes.ok.--bg'],
    [['a'], 'contributes.themes'],
  ];
  for (const [themes, loc] of themeCases) {
    const r = parseExtensionManifest(withContributes({ themes }));
    assert.equal(r.ok, false, loc);
    assert.ok(r.problems.some((p) => p.code === 'E102' && p.location === loc), `${loc} <- ${codes(r)}`);
    assert.deepEqual(r.item.contributes.themes, {}, `a bad theme contributes nothing (${loc})`);
  }
  const layoutCases = [
    [{ 'bad/name': { name: 'x' } }, 'contributes.layouts.bad/name'],
    [{ Ok: { rail: { width: 10 } } }, 'contributes.layouts.Ok.rail.width'],
    [{ Ok: { pinned: ['nope'] } }, 'contributes.layouts.Ok.pinned'],
    [{ Ok: { sidebar: {} } }, 'contributes.layouts.Ok.sidebar'],
    [{ Ok: 'wide' }, 'contributes.layouts.Ok'],
  ];
  for (const [layouts, loc] of layoutCases) {
    const r = parseExtensionManifest(withContributes({ layouts }));
    assert.equal(r.ok, false, loc);
    assert.ok(r.problems.some((p) => p.code === 'E102' && p.location === loc), `${loc} <- ${codes(r)}`);
    assert.deepEqual(r.item.contributes.layouts, {}, `a bad layout contributes nothing (${loc})`);
  }
  // the manifest and a profile agree on every case above: the same messages, with the location prefix swapped
  const profileOf = (k, v) => profileProblems({ [k]: v });
  for (const [themes] of themeCases) {
    const mine = parseExtensionManifest(withContributes({ themes })).problems.filter((p) => p.location.startsWith('contributes.themes.')).map((p) => [p.location.replace('contributes.themes', 'customThemes'), p.message]);
    const theirs = profileOf('customThemes', themes).filter((p) => p.location.startsWith('customThemes.')).map((p) => [p.location, p.message]);
    assert.deepEqual(mine, theirs);
  }
  for (const [layouts] of layoutCases) {
    const mine = parseExtensionManifest(withContributes({ layouts })).problems.filter((p) => p.location.startsWith('contributes.layouts.')).map((p) => [p.location.replace('contributes.layouts', 'layouts'), p.message]);
    const theirs = profileOf('layouts', layouts).filter((p) => p.location.startsWith('layouts.')).map((p) => [p.location, p.message]);
    assert.deepEqual(mine, theirs);
  }
  // the counts are the extension's own (5 each), not the profile's 20
  const many = (n, v) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`n${i}`, v]));
  assert.ok(parseExtensionManifest(withContributes({ themes: many(6, { '--bg': '#000000' }) })).problems.some((p) => p.location === 'contributes.themes'));
  assert.ok(parseExtensionManifest(withContributes({ layouts: many(6, { name: 'x' }) })).problems.some((p) => p.location === 'contributes.layouts'));
  assert.equal(parseExtensionManifest(withContributes({ themes: many(5, { '--bg': '#000000' }), layouts: many(5, { name: 'x' }) })).ok, true);
});

test('W316: an API from the future is a warning and is not loadable; the validator reports it', async () => {
  const r = parseExtensionManifest(manifest({ api: EXTENSION_API_MAJOR + 1 }));
  assert.deepEqual(codes(r), ['W316 api']);
  assert.equal(r.ok, false, 'not loadable');
  assert.deepEqual(await added((root) => put(root, PATH, manifest({ api: 3 }))), ['W316 | _extensions/revision-pack/extension.md | api']);
});

test('E102 reaches the validator at the file and the key; a folder without extension.md is E102 too', async () => {
  assert.deepEqual(await added((root) => put(root, PATH, manifest({ version: 'one' }))), ['E102 | _extensions/revision-pack/extension.md | version']);
  assert.deepEqual(await added((root) => put(root, PATH, withContributes({ modes: [{ id: 'd', label: 'D', icon: 'check', views: ['nope'] }] }))), ['E102 | _extensions/revision-pack/extension.md | contributes.modes[0].views[0]']);
  assert.deepEqual(await added((root) => fs.mkdirSync(path.join(root, '_extensions', 'empty'), { recursive: true })), ['E102 | _extensions/empty/extension.md | ']);
});

test('a duplicate extension slug or id is E102 on the second manifest', async () => {
  // a duplicate slug cannot sit in two folders of one name, so the second folder's `extension` is also wrong against its folder: it is named twice
  const dupSlug = await added((root) => {
    put(root, '_extensions/a-pack/extension.md', manifest({ extension: 'a-pack' }));
    put(root, '_extensions/b-pack/extension.md', manifest({ extension: 'a-pack', id: 'note_01S8000000000000000000EX02' }));
  });
  assert.ok(dupSlug.includes('E102 | _extensions/b-pack/extension.md | extension'), dupSlug.join('\n'));
  const dupId = await added((root) => {
    put(root, '_extensions/a-pack/extension.md', manifest({ extension: 'a-pack' }));
    put(root, '_extensions/b-pack/extension.md', manifest({ extension: 'b-pack' }));
  });
  assert.deepEqual(dupId, ['E102 | _extensions/b-pack/extension.md | id']);
});

test('the scanner skips _extensions/: its folders are never books or series, with or without a book.md inside', async () => {
  const root = copy();
  const before = await discover(root, 'library', () => {});
  const sneaky = '---\nschema: storyforge.book/v1\nid: book_01S8000000000000000000EX99\nslug: sneaky\ntitle: Sneaky\nprofile: fiction\nstatus: drafting\n---\n';
  put(root, '_extensions/sneaky/book.md', sneaky);
  put(root, '_extensions/sneaky/extension.md', manifest({ extension: 'sneaky', id: 'note_01S8000000000000000000EX05' }));
  const found = await discover(root, 'library', () => {});
  assert.deepEqual(found.books.map((b) => b.path).sort(), before.books.map((b) => b.path).sort());
  assert.deepEqual((await validate(root)).books.map((b) => b.path), (await validate(copy())).books.map((b) => b.path));
  assert.ok(found.books.every((b) => !b.path.startsWith('_extensions')));
  assert.ok(found.series.every((s) => !s.startsWith('_extensions')));
});

test('loadExtensions lists manifests with problems and the sha256 of the exact bytes, and never throws', async () => {
  const root = copy();
  assert.deepEqual(await loadExtensions(root), { extensions: [], diagnostics: [] });
  put(root, '_extensions/revision-pack/extension.md', manifest());
  put(root, '_extensions/bad-one/extension.md', manifest({ extension: 'bad-one', id: 'note_01S8000000000000000000EX03', version: 'x' }));
  put(root, '_extensions/newer/extension.md', manifest({ extension: 'newer', id: 'note_01S8000000000000000000EX04', api: 3 }));
  put(root, '_extensions/broken/extension.md', '---\n: : bad\n  - [\n---\nx');
  fs.mkdirSync(path.join(root, '_extensions', 'empty'));
  const { extensions, diagnostics } = await loadExtensions(root);
  assert.deepEqual(extensions.map((e) => e.folder), ['bad-one', 'broken', 'newer', 'revision-pack'], 'every manifest file is listed, even one that cannot be parsed');
  const by = Object.fromEntries(extensions.map((e) => [e.folder, e]));
  assert.equal(by['revision-pack'].ok, true);
  assert.equal(by['bad-one'].ok, false);
  assert.equal(by.newer.ok, false);
  assert.equal(by.broken.ok, false);
  assert.equal(by['revision-pack'].path, PATH);
  assert.equal(by['revision-pack'].manifest_sha256, crypto.createHash('sha256').update(fs.readFileSync(path.join(root, ...PATH.split('/')))).digest('hex'));
  assert.ok(diagnostics.some((d) => d.code === 'E102' && d.file === '_extensions/empty/extension.md'));
  assert.ok(diagnostics.some((d) => d.code === 'W316' && d.file === '_extensions/newer/extension.md'));
  // one changed byte, a different sha256
  const sha = by['revision-pack'].manifest_sha256;
  put(root, PATH, `${manifest()} `);
  assert.notEqual((await loadExtensions(root)).extensions.find((e) => e.folder === 'revision-pack').manifest_sha256, sha);
});

test('BUILTIN_VIEW_KEYS and EXTENSION_MODE_ICONS are frozen, unique lists of plain keys (the web test compares them with the registry)', () => {
  for (const list of [BUILTIN_VIEW_KEYS, EXTENSION_MODE_ICONS]) {
    assert.equal(Object.isFrozen(list), true);
    assert.ok(list.length > 0);
    assert.equal(new Set(list).size, list.length, 'no duplicates');
    for (const k of list) assert.match(k, /^[a-z]+$/);
  }
  assert.equal(EXTENSION_API_MAJOR, 1);
});

test('profileProblems still reports exactly what it did (theme and layout rules were extracted, not changed)', () => {
  const p = profileProblems({ customThemes: { 'bad/name': {}, ok: { '--nope': '#000000', '--bg': 'red' } }, layouts: { 'bad/name': {}, Ok: { rail: { width: 10 }, pinned: ['x'], extra: 1 } } });
  assert.deepEqual(p.map((x) => x.location).sort(), [
    'customThemes.bad/name', 'customThemes.ok.--bg', 'customThemes.ok.--nope',
    'layouts.Ok.extra', 'layouts.Ok.pinned', 'layouts.Ok.rail.width', 'layouts.bad/name',
  ].sort());
});
