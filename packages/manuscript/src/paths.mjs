// Canonical scene paths (contract: act-<NN>-<slug>/ch-<NNN>-<slug>/<NNNN>-<slug>.md).
import path from 'node:path';
import { readSimpleLine } from './frontmatter.mjs';
import { pad, slugify } from './util.mjs';

const ACT_DIR_RE = /^act-(\d+)(?:-|$)/;
const CHAP_DIR_RE = /^ch-(\d+)(?:-|$)/;

async function subdirs(store, rel) {
  return (await store.list(rel))
    .filter((e) => e.isDirectory && !e.name.startsWith('.'))
    .map((e) => e.name)
    .sort();
}

/** Scene filename slug: the current filename minus its numeric prefix and `.md`. */
export function sceneSlugOf(relPath) {
  return path.posix.basename(relPath).replace(/\.md$/, '').replace(/^\d+-/, '');
}

export const sceneFileName = (sequence, slug) => `${pad(sequence, 4)}-${slug}.md`;

/**
 * Scan manuscript/ once and return a resolver for folder names.
 * @param {{ read(rel:string):Promise<{bytes:Buffer}|null>, list(rel:string):Promise<{name:string,isDirectory:boolean}[]> }} store
 */
export async function makePathResolver(store) {
  /** @type {Map<number,string>} titles from act.md / chapter.md, by number */
  const actTitles = new Map();
  const chapTitles = new Map();
  const actDirs = await subdirs(store, 'manuscript');
  /** @type {Map<string,string[]>} act dir name -> chapter dir names */
  const chapDirsByAct = new Map();
  /** @type {Map<number, number | null>} chapter number (from chapter.md) -> the act of its folder; null when two folders disagree */
  const chapterActs = new Map();

  async function readMeta(rel, key, table) {
    const read = await store.read(rel);
    if (!read) return;
    const buf = read.bytes;
    const n = readSimpleLine(buf, key);
    const title = readSimpleLine(buf, 'title');
    if (n !== null && /^\d+$/.test(n) && title !== null && !table.has(Number(n))) table.set(Number(n), title);
  }

  for (const a of actDirs) {
    const chaps = await subdirs(store, `manuscript/${a}`);
    chapDirsByAct.set(a, chaps);
    await readMeta(`manuscript/${a}/act.md`, 'act', actTitles);
    const am = ACT_DIR_RE.exec(a);
    for (const c of chaps) {
      await readMeta(`manuscript/${a}/${c}/chapter.md`, 'chapter', chapTitles);
      const read = am ? await store.read(`manuscript/${a}/${c}/chapter.md`) : null;
      const n = read ? readSimpleLine(read.bytes, 'chapter') : null;
      if (n === null || !/^\d+$/.test(n)) continue;
      const act = Number(/** @type {RegExpExecArray} */ (am)[1]);
      chapterActs.set(Number(n), chapterActs.has(Number(n)) && chapterActs.get(Number(n)) !== act ? null : act);
    }
  }

  const unique = (names, re, n) => {
    const hits = names.filter((x) => {
      const m = re.exec(x);
      return m && Number(m[1]) === n;
    });
    return hits.length === 1 ? hits[0] : null;
  };

  return {
    /** The act a chapter's chapter.md sits in (by its act folder), for a chapter with no scenes yet; undefined when unknown or ambiguous. @param {number} chapter */
    actOf(chapter) {
      return chapterActs.get(chapter) ?? undefined;
    },
    /** Folder (relative, forward slashes) for a scene with this act/chapter. */
    dir(act, chapter) {
      let actName = unique(actDirs, ACT_DIR_RE, act);
      if (!actName) {
        const s = slugify(actTitles.get(act) ?? '');
        actName = `act-${pad(act, 2)}${s ? `-${s}` : ''}`;
      }
      let chapName = unique(chapDirsByAct.get(actName) ?? [], CHAP_DIR_RE, chapter);
      if (!chapName) {
        const s = slugify(chapTitles.get(chapter) ?? '');
        chapName = `ch-${pad(chapter, 3)}${s ? `-${s}` : ''}`;
      }
      return `manuscript/${actName}/${chapName}`;
    },
    /** Full canonical path. */
    scenePath(act, chapter, sequence, slug) {
      return `${this.dir(act, chapter)}/${sceneFileName(sequence, slug)}`;
    },
  };
}
