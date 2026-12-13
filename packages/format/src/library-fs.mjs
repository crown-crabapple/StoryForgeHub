import path from 'node:path';
import fs from 'node:fs';
// Only explicit database mounts use RAM. Keep paths relative to a synthetic
// POSIX root so Windows drive letters survive realpath round trips.
const mounts = new Map();
export function locate(file) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) return null;
  for (const mount of mounts.values()) {
    const rel = path.relative(mount.root, file);
    if (rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)) {
      return { mount, key: '/' + rel.split(path.sep).join('/') };
    }
  }
  return null;
}

export function registerVolume(mount) {
  const { root } = mount;
  if (locate(root) || [...mounts.keys()].some(p => p.startsWith(root + path.sep))) throw new Error('Overlapping database libraries');
  mounts.set(root, mount);
  return () => mounts.delete(root);
}

// Native SQLite needs a real path for the disposable search index.
export function indexPath(file) {
  const hit = locate(file);
  if (!hit) return file;
  const { indexes, temp } = hit.mount;
  if (!indexes.has(hit.key)) indexes.set(hit.key, path.join(temp, indexes.size + '.sqlite'));
  return indexes.get(hit.key);
}

function route(name, sync = false) {
  return (file, ...args) => {
    const hit = locate(file);
    const backend = hit ? hit.mount.volume : fs;
    return (sync ? backend : backend.promises)[name](hit ? hit.key : file, ...args);
  };
}
export async function realpath(file, ...args) {
  const hit = locate(file);
  if (!hit) return fs.promises.realpath(file, ...args);
  const resolved = await hit.mount.volume.promises.realpath(hit.key);
  return path.join(hit.mount.root, resolved);
}
export const readFile = route('readFile');
export const readdir = route('readdir');
export const stat = route('stat');
export const lstat = route('lstat');
export const readlink = route('readlink');
export const statSync = route('statSync', true);
export const readdirSync = route('readdirSync', true);
export const readFileSync = route('readFileSync', true);
