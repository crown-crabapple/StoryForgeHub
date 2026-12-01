import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { bookManifest, isSyncablePath } from '../src/index.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');

async function put(root, rel, text) {
  const abs = path.join(root, ...rel.split('/'));
  await mkdir(path.dirname(abs), { recursive: true });
  await writeFile(abs, text);
}

test('bookManifest lists syncable files sorted, with sha256 and size', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sf-manifest-'));
  try {
    await put(root, 'book.md', 'b');
    await put(root, 'chapters/02.md', 'two');
    await put(root, 'chapters/01.md', 'one');
    await put(root, 'chapters/deep/x.md', 'x');
    await put(root, '.hidden', 'h');
    await put(root, 'chapters/.dot.md', 'h');
    await put(root, '.storyforge/index.db', 'i');
    await put(root, '.storyforge-lock', 'l');
    await put(root, 'provenance/r1.md', 'p');
    await put(root, 'chapters/01.md.sf-tmp', 't');
    await put(root, 'notes/provenance/keep.md', 'k');
    const list = await bookManifest(root);
    assert.deepEqual(list.map((f) => f.path), ['book.md', 'chapters/01.md', 'chapters/02.md', 'chapters/deep/x.md', 'notes/provenance/keep.md']);
    assert.deepEqual(list[1], { path: 'chapters/01.md', sha256: sha('one'), size: 3 });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('bookManifest skips symbolic links', async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'sf-manifest-'));
  try {
    await put(root, 'a.md', 'a');
    try {
      await symlink(path.join(root, 'a.md'), path.join(root, 'link.md'));
    } catch {
      t.skip('cannot create symlinks here');
      return;
    }
    assert.deepEqual((await bookManifest(root)).map((f) => f.path), ['a.md']);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test('isSyncablePath applies the same rules to a path string', () => {
  for (const ok of ['book.md', 'chapters/01.md', 'a/b/c.txt', 'notes/provenance/x.md']) assert.equal(isSyncablePath(ok), true, ok);
  for (const bad of ['', '/a.md', 'a\\b.md', 'C:/x.md', 'c:x', '../a.md', 'a/../b.md', './a.md', 'a//b.md', 'a/', '.storyforge/x', '.storyforge-lock', '.hidden', 'a/.b', 'provenance/r.md', 'provenance', 'a.md.sf-tmp', 'd/a.sf-tmp']) {
    assert.equal(isSyncablePath(bad), false, JSON.stringify(bad));
  }
  assert.equal(isSyncablePath(undefined), false);
});
