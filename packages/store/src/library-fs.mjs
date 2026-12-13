import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';
import { locate, registerVolume } from '@storyforge/format/library-fs';
export { readFile, readdir, stat, lstat, realpath, indexPath } from '@storyforge/format/library-fs';

export async function mountLibrary(root) {
  const { Volume } = await import('memfs');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-index-'));
  const release = registerVolume({ root, volume: new Volume(), temp, indexes: new Map() });
  return () => {
    release();
    fs.rmSync(temp, { recursive: true, force: true });
  };
}

function route(name) {
  return (file, ...args) => {
    const hit = locate(file);
    if (name === 'rename' || name === 'copyFile') {
      const dest = locate(args[0]);
      if (dest?.mount !== hit?.mount) throw new Error('Cannot cross a database library boundary');
      if (dest) args[0] = dest.key;
    }
    const backend = hit ? hit.mount.volume : fs;
    return backend.promises[name](hit ? hit.key : file, ...args);
  };
}
export const open = route('open');
export const mkdir = route('mkdir');
export const rename = route('rename');
export const rmdir = route('rmdir');
export const rm = route('rm');
export const copyFile = route('copyFile');
export const unlink = route('unlink');
export const writeFile = route('writeFile');
