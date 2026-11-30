// v3 Phase 9 M1: removeFrontMatterLine (shared, returns `changed`), setNoteFields stage / priority, uploadAttachment image purposes (cover, inspiration, chapter, entry),
// setEntryFields `image`. Each case edits a temp copy of valid/salt-orchard.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import * as M from '../src/index.mjs';
import { ATTACHMENT_DIRS, IMAGE_PURPOSES, IMAGE_UPLOAD_MAX_BYTES, looksLikeImage } from '../src/research.mjs';
import { NO_DIFF, cleanup, copyFixture, diffSnap, errorsOf, exists, read, snapshot, write } from './helpers.mjs';

after(cleanup);

const TIDES = 'note_01S50000000000000000000011';
const PLAN = 'note_01S50000000000000000000010';
const SOURCE = 'note_01S50000000000000000000012';
const SALT_ENTRY = 'entry_01S5000000000000000000000M';
const SALT_ENTRY_FILE = 'codex/locations/salt-orchard.md';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]);
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46]);
const GIF = Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1');
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const fm = (rel, root) => YAML.parse(/^---\r?\n([\s\S]*?)\r?\n---/.exec(read(root, rel))[1]);
const B = (s) => Buffer.from(s, 'utf8');

// ------------------------------------------------------------------------------------------------ removeFrontMatterLine

test('removeFrontMatterLine is exported from the package and returns changed', () => {
  assert.equal(typeof M.removeFrontMatterLine, 'function');
  const r = M.removeFrontMatterLine(B('---\ntitle: T\nimage: assets/a.png\nrole: x\n---\nBody\n'), 'image');
  assert.equal(r.ok, true);
  assert.equal(r.changed, true);
  assert.equal(r.buf.toString('utf8'), '---\ntitle: T\nrole: x\n---\nBody\n');
});

test('removeFrontMatterLine: an absent key is ok, unchanged, and the very same bytes', () => {
  const src = B('---\ntitle: T\n---\nimage: in the body is not front matter\n');
  const r = M.removeFrontMatterLine(src, 'image');
  assert.equal(r.ok, true);
  assert.equal(r.changed, false);
  assert.ok(r.buf.equals(src));
});

test('removeFrontMatterLine: CRLF files stay CRLF; the last front-matter line can be removed; a key that is a prefix of another is not matched', () => {
  const crlf = B('---\r\ntitle: T\r\nimage: a.png\r\n---\r\nBody\r\n');
  assert.equal(M.removeFrontMatterLine(crlf, 'image').buf.toString('utf8'), '---\r\ntitle: T\r\n---\r\nBody\r\n');
  const prefix = B('---\ntitle: T\nimages: x\n---\n');
  const r = M.removeFrontMatterLine(prefix, 'image');
  assert.equal(r.changed, false);
  assert.ok(r.buf.equals(prefix));
});

test('removeFrontMatterLine: a repeated, block, commented, anchored or tagged key is REFUSED_UNSIMPLE_FIELD', () => {
  const cases = {
    repeated: '---\nimage: a.png\nimage: b.png\n---\n',
    'block list': '---\nimage:\n  - a.png\n---\n',
    'block scalar': '---\nimage: |\n  a.png\n---\n',
    commented: '---\nimage: a.png # note\n---\n',
    anchored: '---\nimage: &a a.png\n---\n',
    tagged: '---\nimage: !!str a.png\n---\n',
  };
  for (const [name, src] of Object.entries(cases)) {
    const r = M.removeFrontMatterLine(B(src), 'image');
    assert.equal(r.ok, false, name);
    assert.equal(r.code, 'REFUSED_UNSIMPLE_FIELD', name);
    assert.equal(r.field, 'image', name);
  }
});

test('removeFrontMatterLine: a file with no closed front matter is refused', () => {
  const r = M.removeFrontMatterLine(B('just text\nimage: a.png\n'), 'image');
  assert.deepEqual([r.ok, r.code], [false, 'REFUSED_UNSIMPLE_FIELD']);
});

// ------------------------------------------------------------------------------------------------ setNoteFields stage / priority

test('setNoteFields: stage and priority are inserted on a research note, validate, and change nothing else', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const original = read(root, 'research/tidal-ranges.md');
  const r = await M.setNoteFields(root, TIDES, { stage: 'explore', priority: 'high' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(diffSnap(before, snapshot(root)).changed.filter((p) => !p.startsWith('.storyforge/')), ['research/tidal-ranges.md']);
  const f = fm('research/tidal-ranges.md', root);
  assert.equal(f.stage, 'explore');
  assert.equal(f.priority, 'high');
  const now = read(root, 'research/tidal-ranges.md');
  assert.equal(now.replace(/^(stage|priority): .*\n/gm, ''), original, 'removing the two new lines gives back the original file');
  assert.deepEqual(await errorsOf(root), []);
});

test('setNoteFields: every stage and priority value is accepted, and a value can be replaced', async () => {
  const root = copyFixture('valid/salt-orchard');
  for (const stage of ['idea', 'explore', 'refine', 'decide']) {
    assert.equal((await M.setNoteFields(root, TIDES, { stage })).ok, true, stage);
    assert.equal(fm('research/tidal-ranges.md', root).stage, stage);
  }
  for (const priority of ['high', 'medium', 'low']) {
    assert.equal((await M.setNoteFields(root, TIDES, { priority })).ok, true, priority);
    assert.equal(fm('research/tidal-ranges.md', root).priority, priority);
  }
  assert.equal(read(root, 'research/tidal-ranges.md').match(/^stage:/gm).length, 1, 'replaced, not duplicated');
  assert.deepEqual(await errorsOf(root), []);
});

test('setNoteFields: null removes stage / priority; removing an absent one changes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, 'research/tidal-ranges.md');
  const none = await M.setNoteFields(root, TIDES, { stage: null, priority: null });
  assert.equal(none.ok, true, JSON.stringify(none));
  assert.equal(read(root, 'research/tidal-ranges.md'), original);
  await M.setNoteFields(root, TIDES, { stage: 'refine', priority: 'low' });
  assert.equal((await M.setNoteFields(root, TIDES, { stage: null })).ok, true);
  const f = fm('research/tidal-ranges.md', root);
  assert.equal(f.stage, undefined);
  assert.equal(f.priority, 'low');
  assert.equal((await M.setNoteFields(root, TIDES, { priority: null })).ok, true);
  assert.equal(read(root, 'research/tidal-ranges.md'), original);
});

test('setNoteFields: a wrong stage or priority is REFUSED_BAD_ARGS and writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  for (const args of [{ stage: 'done' }, { stage: 'Idea' }, { stage: '' }, { stage: 3 }, { priority: 'urgent' }, { priority: '' }, { priority: true }, { stage: 'idea', priority: 'nope' }]) {
    const r = await M.setNoteFields(root, TIDES, args);
    assert.deepEqual([r.ok, r.code], [false, 'REFUSED_BAD_ARGS'], JSON.stringify(args));
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setNoteFields: a doc or a source has no stage / priority (refused, nothing written)', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  for (const id of [PLAN, SOURCE]) {
    for (const args of [{ stage: 'idea' }, { priority: 'high' }]) {
      const r = await M.setNoteFields(root, id, args);
      assert.deepEqual([r.ok, r.code], [false, 'REFUSED_BAD_ARGS'], `${id} ${JSON.stringify(args)}`);
      assert.match(r.message, /has no (stage|priority)/);
    }
  }
  const doc = await M.setNoteFields(root, PLAN, { stage: 'idea' });
  assert.match(doc.message, /a doc has no stage/);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setNoteFields: a dry run reports the change and writes nothing; a stale base is a conflict', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const dry = await M.setNoteFields(root, TIDES, { stage: 'decide', dryRun: true });
  assert.equal(dry.ok, true);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
  const stale = await M.setNoteFields(root, TIDES, { stage: 'decide', baseSha256: '0'.repeat(64) });
  assert.equal(stale.ok, false);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setNoteFields: a priority line with a comment cannot be removed (REFUSED_UNSIMPLE_FIELD) and the file stays', async () => {
  const root = copyFixture('valid/salt-orchard');
  write(root, 'research/tidal-ranges.md', read(root, 'research/tidal-ranges.md').replace('canon: false\n', 'canon: false\npriority: high # chosen\n'));
  const before = snapshot(root);
  const r = await M.setNoteFields(root, TIDES, { priority: null });
  assert.deepEqual([r.ok, r.code], [false, 'REFUSED_UNSIMPLE_FIELD']);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

// ------------------------------------------------------------------------------------------------ uploadAttachment image purposes

test('constants: the four image purposes each have their own folder; research and canvas are unchanged', () => {
  assert.deepEqual([...IMAGE_PURPOSES], ['cover', 'inspiration', 'chapter', 'entry']);
  assert.equal(ATTACHMENT_DIRS.research, 'assets/research');
  assert.equal(ATTACHMENT_DIRS.canvas, 'assets/canvas');
  assert.deepEqual([ATTACHMENT_DIRS.cover, ATTACHMENT_DIRS.inspiration, ATTACHMENT_DIRS.chapter, ATTACHMENT_DIRS.entry], ['assets/covers', 'assets/inspiration', 'assets/chapters', 'assets/entries']);
  assert.equal(IMAGE_UPLOAD_MAX_BYTES, 10 * 1024 * 1024);
});

test('looksLikeImage: each extension needs its own signature', () => {
  assert.equal(looksLikeImage(PNG, '.png'), true);
  assert.equal(looksLikeImage(JPG, '.jpg'), true);
  assert.equal(looksLikeImage(JPG, '.jpeg'), true);
  assert.equal(looksLikeImage(GIF, '.gif'), true);
  assert.equal(looksLikeImage(WEBP, '.webp'), true);
  assert.equal(looksLikeImage(PNG, '.jpg'), false, 'a png renamed .jpg');
  assert.equal(looksLikeImage(JPG, '.png'), false);
  assert.equal(looksLikeImage(Buffer.concat([Buffer.from('RIFF'), Buffer.from([4, 0, 0, 0]), Buffer.from('WAVEfmt ')]), '.webp'), false, 'RIFF but not WEBP');
  assert.equal(looksLikeImage(Buffer.alloc(0), '.png'), false, 'empty');
  assert.equal(looksLikeImage(PNG.subarray(0, 4), '.png'), false, 'truncated signature');
  assert.equal(looksLikeImage(PNG, '.svg'), false);
  assert.equal(looksLikeImage(PNG, '.pdf'), false);
});

test('upload: a good image is stored under its purpose folder, one new file, a taken name gets -2', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const r = await M.uploadAttachment(root, { name: 'Front Cover.png', bytes: PNG, purpose: 'cover' });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(r.path, /^assets\/covers\/[^/]+\.png$/);
  assert.ok(fs.readFileSync(path.join(root, ...r.path.split('/'))).equals(PNG));
  assert.deepEqual(diffSnap(before, snapshot(root)).added, [r.path]);
  const again = await M.uploadAttachment(root, { name: 'Front Cover.png', bytes: PNG, purpose: 'cover' });
  assert.equal(again.ok, true);
  assert.notEqual(again.path, r.path);
  assert.match(again.path, /-2\.png$/);
  assert.ok(exists(root, r.path), 'the first one is still there');
});

test('upload: each purpose and image type lands in the right folder', async () => {
  const root = copyFixture('valid/salt-orchard');
  const cases = [['cover', 'a.png', PNG, 'assets/covers/'], ['inspiration', 'b.jpg', JPG, 'assets/inspiration/'], ['chapter', 'c.jpeg', JPG, 'assets/chapters/'], ['entry', 'd.gif', GIF, 'assets/entries/'], ['cover', 'e.webp', WEBP, 'assets/covers/']];
  for (const [purpose, name, bytes, dir] of cases) {
    const r = await M.uploadAttachment(root, { name, bytes, purpose });
    assert.equal(r.ok, true, `${purpose} ${name}: ${JSON.stringify(r)}`);
    assert.equal(r.path, `${dir}${name}`);
  }
});

test('upload: a pdf, text, svg or no extension is refused UNSUPPORTED_TYPE for an image purpose; nothing is written', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  for (const purpose of IMAGE_PURPOSES) {
    for (const [name, bytes] of [['cover.pdf', B('%PDF-1.4\n')], ['notes.txt', B('hello')], ['logo.svg', B('<svg/>')], ['noext', PNG]]) {
      const r = await M.uploadAttachment(root, { name, bytes, purpose });
      assert.deepEqual([r.ok, r.code], [false, 'UNSUPPORTED_TYPE'], `${purpose} ${name}`);
    }
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('upload: a text file renamed .png (or a png renamed .jpg) is refused UNSUPPORTED_TYPE', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  for (const [name, bytes] of [['fake.png', B('this is not an image')], ['wrong.jpg', PNG], ['wrong.png', JPG], ['fake.webp', B('RIFF....WAVE')]]) {
    const r = await M.uploadAttachment(root, { name, bytes, purpose: 'cover' });
    assert.deepEqual([r.ok, r.code], [false, 'UNSUPPORTED_TYPE'], name);
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('upload: more than 10 MB is refused TOO_LARGE for an image purpose; exactly 10 MB is stored', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const big = Buffer.concat([PNG, Buffer.alloc(IMAGE_UPLOAD_MAX_BYTES + 1 - PNG.length)]);
  const r = await M.uploadAttachment(root, { name: 'big.png', bytes: big, purpose: 'cover' });
  assert.deepEqual([r.ok, r.code], [false, 'TOO_LARGE']);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
  const exact = Buffer.concat([PNG, Buffer.alloc(IMAGE_UPLOAD_MAX_BYTES - PNG.length)]);
  const ok = await M.uploadAttachment(root, { name: 'exact.png', bytes: exact, purpose: 'cover' });
  assert.equal(ok.ok, true, JSON.stringify(ok));
});

test('upload: the research purpose is unchanged (no signature check, pdf allowed, assets/research/, 25 MB limit)', async () => {
  const root = copyFixture('valid/salt-orchard');
  const pdf = await M.uploadAttachment(root, { name: 'tides.pdf', bytes: B('%PDF-1.4\n') });
  assert.equal(pdf.ok, true, JSON.stringify(pdf));
  assert.equal(pdf.path, 'assets/research/tides.pdf');
  const fake = await M.uploadAttachment(root, { name: 'not-really.png', bytes: B('plain text'), purpose: 'research' });
  assert.equal(fake.ok, true, 'research never checked signatures');
  assert.equal(fake.path, 'assets/research/not-really.png');
  const canvas = await M.uploadAttachment(root, { name: 'board.png', bytes: PNG, purpose: 'canvas' });
  assert.equal(canvas.path, 'assets/canvas/board.png');
  const mid = Buffer.alloc(IMAGE_UPLOAD_MAX_BYTES + 1024, 1);
  assert.equal((await M.uploadAttachment(root, { name: 'scan.pdf', bytes: mid })).ok, true, 'between 10 and 25 MB still fine for research');
  const huge = await M.uploadAttachment(root, { name: 'huge.pdf', bytes: Buffer.alloc(25 * 1024 * 1024 + 1) });
  assert.deepEqual([huge.ok, huge.code], [false, 'TOO_LARGE']);
});

// ------------------------------------------------------------------------------------------------ setEntryFields image

const withImage = (root, rel = 'assets/entries/salt.png') => {
  const f = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, PNG);
  return rel;
};

test('setEntryFields: image set inserts one line, validates, and changes nothing else; replace and remove work', async () => {
  const root = copyFixture('valid/salt-orchard');
  const original = read(root, SALT_ENTRY_FILE);
  const rel = withImage(root);
  const before = snapshot(root);
  const r = await M.setEntryFields(root, SALT_ENTRY, { image: rel });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(diffSnap(before, snapshot(root)).changed.filter((p) => !p.startsWith('.storyforge/')), [SALT_ENTRY_FILE]);
  assert.equal(fm(SALT_ENTRY_FILE, root).image, rel);
  assert.equal(read(root, SALT_ENTRY_FILE).replace(/^image: .*\n/m, ''), original);
  assert.deepEqual(await errorsOf(root), []);
  const second = withImage(root, 'assets/entries/other.jpg');
  assert.equal((await M.setEntryFields(root, SALT_ENTRY, { image: second })).ok, true);
  assert.equal(fm(SALT_ENTRY_FILE, root).image, second);
  assert.equal(read(root, SALT_ENTRY_FILE).match(/^image:/gm).length, 1);
  for (const gone of [null, '']) {
    await M.setEntryFields(root, SALT_ENTRY, { image: rel });
    assert.equal((await M.setEntryFields(root, SALT_ENTRY, { image: gone })).ok, true, JSON.stringify(gone));
    assert.equal(read(root, SALT_ENTRY_FILE), original);
  }
});

test('setEntryFields: image that is not in the book is refused REFUSED_BAD_ARGS (field image) and writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const r = await M.setEntryFields(root, SALT_ENTRY, { image: 'assets/entries/missing.png' });
  assert.deepEqual([r.ok, r.code, r.field], [false, 'REFUSED_BAD_ARGS', 'image']);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setEntryFields: image outside assets/, not an image type, or with dot segments is refused even if the file exists', async () => {
  const root = copyFixture('valid/salt-orchard');
  fs.mkdirSync(path.join(root, 'elsewhere'));
  fs.writeFileSync(path.join(root, 'elsewhere', 'pic.png'), PNG);
  fs.writeFileSync(path.join(root, 'assets-notes.txt'), 'x');
  withImage(root);
  fs.writeFileSync(path.join(root, 'assets', 'entries', 'notes.txt'), 'x');
  const before = snapshot(root);
  for (const image of ['elsewhere/pic.png', '/assets/entries/salt.png', 'assets/entries/notes.txt', 'assets/../elsewhere/pic.png', 'assets/entries/../entries/salt.png', 'assets\\entries\\salt.png', 'book.md', '../outside.png', 'assets/', 5, ['assets/entries/salt.png']]) {
    const r = await M.setEntryFields(root, SALT_ENTRY, { image });
    assert.deepEqual([r.ok, r.code], [false, 'REFUSED_BAD_ARGS'], JSON.stringify(image));
  }
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('setEntryFields: image can be combined with another field in one call; a dry run writes nothing', async () => {
  const root = copyFixture('valid/salt-orchard');
  const rel = withImage(root);
  const before = snapshot(root);
  const dry = await M.setEntryFields(root, SALT_ENTRY, { image: rel, role: 'The setting', dryRun: true });
  assert.equal(dry.ok, true);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
  const r = await M.setEntryFields(root, SALT_ENTRY, { image: rel, role: 'The setting' });
  assert.equal(r.ok, true, JSON.stringify(r));
  const f = fm(SALT_ENTRY_FILE, root);
  assert.equal(f.image, rel);
  assert.equal(f.role, 'The setting');
});

test('setEntryFields: removing an image line that has a comment is refused REFUSED_UNSIMPLE_FIELD', async () => {
  const root = copyFixture('valid/salt-orchard');
  const rel = withImage(root);
  write(root, SALT_ENTRY_FILE, read(root, SALT_ENTRY_FILE).replace('status: canon\n', `status: canon\nimage: ${rel} # hero shot\n`));
  const before = snapshot(root);
  const r = await M.setEntryFields(root, SALT_ENTRY, { image: null });
  assert.deepEqual([r.ok, r.code], [false, 'REFUSED_UNSIMPLE_FIELD']);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});

test('isAssetImagePath: accepts images under assets/, refuses everything else', () => {
  for (const ok of ['assets/a.png', 'assets/covers/a.JPG', 'assets/x/y/z.webp', 'assets/a.gif', 'assets/a.jpeg']) assert.equal(M.isAssetImagePath(ok), true, ok);
  for (const bad of ['', 'a.png', 'assets', 'assets/', 'assets/a.pdf', 'assets/a.svg', 'assets//a.png', 'assets/./a.png', 'assets/../a.png', 'assets/.a.png', 'assets\\a.png', 'assets/a\0.png', 'assets/a\n.png', `assets/${'x'.repeat(300)}.png`, null, undefined, 3]) assert.equal(M.isAssetImagePath(bad), false, JSON.stringify(bad));
});

test('upload: an empty file is refused for an image purpose (BAD_ARGS, as for every upload) and nothing is written', async () => {
  const root = copyFixture('valid/salt-orchard');
  const before = snapshot(root);
  const r = await M.uploadAttachment(root, { name: 'empty.png', bytes: Buffer.alloc(0), purpose: 'cover' });
  assert.equal(r.ok, false);
  assert.deepEqual(diffSnap(before, snapshot(root)), NO_DIFF);
});
