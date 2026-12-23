// FsRepository: the only core module that reads project files. Reads only; caches nothing.
// Every change goes through fs-writes.mjs -> @storyforge/store.
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, realpath, stat } from '@storyforge/format/library-fs';
import path from 'node:path';
import { parse } from 'yaml';
import { checkContinuity, readSettings } from '@storyforge/continuity';
import { aiOwnership } from './ai-owned.mjs';
import { discover, escapesRoot, extractDocs, extractShared, isFile, loadDoc, loadPrompts, validate, walkMarkdown } from '@storyforge/format';
import { bookFacts, buildGraph, subGraph } from '@storyforge/index';
import { MAX_ATTACHMENT_BYTES, applyRepair, fieldLabels, planRepair } from '@storyforge/manuscript';
import { createTree, onWrite } from '@storyforge/store';
import { listTemplates } from '@storyforge/templates';
import { createBookMethod } from './create-book.mjs';
import { moveBookToSeriesMethod } from './move-book.mjs';
import { detachBookFromSeriesMethod } from './detach-book.mjs';
import { createSeriesMethod } from './create-series.mjs';
import { createActivity } from './activity.mjs';
import { createIndexManager } from './index-manager.mjs';
import { createWatcher } from './watcher.mjs';
import { createValidateCache } from './validate-cache.mjs';
import { createWriteMethods } from './fs-writes.mjs';
import { createWorldMethods, fieldDefsOf, labelDefsOf, labelsOfDoc } from './fs-world.mjs';
import { createGoalMethods } from './fs-goals.mjs';
import { createTaskMethods } from './fs-tasks.mjs';
import { createPassMethods } from './passes.mjs';
import { createDecisionMethods } from './decisions.mjs';
import { createEditionMethods } from './editions.mjs';
import { createLedgerMethods } from './fs-ledger.mjs';
import { createContextMethods } from './fs-context.mjs';
import { createInsightReads } from './fs-insights.mjs';
import { registerReceiptEngine } from './provenance.mjs';
import { createReceiptEngine } from './receipts.mjs';
import { createTimelineReads } from './fs-timeline.mjs';
import { createCanvasMethods } from './fs-canvas.mjs';
import { createRefMethods } from './resolve-ref.mjs';
import { createWorkspaceMethods } from './fs-workspace.mjs';
import { createPlannerMethods } from './fs-planner.mjs';
import { createSeriesMethods } from './fs-series.mjs';
import { createUniverseMethods } from './fs-universe.mjs';
import { countWords } from './word-count.mjs';

/** @typedef {import('./repository.mjs').FileRepository} FileRepository */
/** @typedef {import('./repository.mjs').Diagnostic} Diagnostic */
/** @typedef {import('./repository.mjs').BookSummary} BookSummary */
/** @typedef {import('./repository.mjs').BookDetail} BookDetail */
/** @typedef {import('./repository.mjs').SceneSummary} SceneSummary */

/**
 * Split a file into parsed front matter and the raw body that follows it.
 * The body is returned byte-for-byte (no line-ending changes).
 * @param {string} text
 * @returns {{ fm: Record<string, any>, body: string }}
 */
function splitFile(text) {
  const t = text.startsWith('﻿') ? text.slice(1) : text;
  const firstEnd = t.indexOf('\n');
  if (firstEnd < 0 || t.slice(0, firstEnd).replace(/\r$/, '') !== '---') return { fm: {}, body: t };
  let pos = firstEnd + 1;
  while (pos <= t.length) {
    const e = t.indexOf('\n', pos);
    const lineEnd = e < 0 ? t.length : e;
    if (t.slice(pos, lineEnd).replace(/\r$/, '') === '---') {
      const yamlText = t.slice(firstEnd + 1, pos);
      let fm = {};
      try {
        const v = parse(yamlText, { version: '1.2', schema: 'core' });
        if (v && typeof v === 'object' && !Array.isArray(v)) fm = v;
      } catch {
        fm = {};
      }
      return { fm, body: e < 0 ? '' : t.slice(e + 1) };
    }
    if (e < 0) break;
    pos = e + 1;
  }
  return { fm: {}, body: t };
}

/** @param {string} file @returns {Promise<{ fm: Record<string, any>, body: string, sha256: string } | null>} */
async function readParsed(file) {
  try {
    const bytes = await readFile(file);
    const text = bytes.toString('utf8');
    return { ...splitFile(text), text, sha256: createHash('sha256').update(bytes).digest('hex') };
  } catch {
    return null;
  }
}

/** @param {unknown} v @returns {string | null} */
const str = (v) => (typeof v === 'string' ? v : null);
/** @param {unknown} v @returns {number | null} */
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** @param {string} a @param {string} b */
const BUILTIN_TYPES = ['character', 'location', 'faction', 'object', 'lore', 'rule']; // rule: v3 Phase 9 M3 (world rules)
/** v3 Phase 9 M3: typed fields a built-in type has when the book defines no type file for it. */
const BUILTIN_FIELDS = { rule: [{ label: 'Statement', kind: 'text' }, { label: 'Scope', kind: 'text' }] };
const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const noop = () => {};
/** Largest cover image the library will describe or serve. */
export const MAX_COVER_BYTES = 10 * 1024 * 1024;
const COVER_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' };
/** @param {string} dir @param {string} base @returns {boolean} true when dir is base or inside it */
function isInside(dir, base) {
  const rel = path.relative(base, dir);
  return rel === '' || !(rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel));
}

/**
 * Can this folder be opened as the library? Read-only checks, in the order of the M02-J03 contract:
 * an absolute path to an existing folder (not inside a .storyforge/ folder) that is a book, or has a book
 * within two levels. Failures are { ok: false, code: 'NOT_FOUND' | 'NOT_A_FOLDER' | 'NO_BOOKS', message }.
 * @param {unknown} input
 * @returns {Promise<{ ok: true, path: string } | { ok: false, code: 'NOT_FOUND' | 'NOT_A_FOLDER' | 'NO_BOOKS', message: string }>}
 */
export async function checkLibraryFolder(input) {
  const bad = (code, message) => ({ ok: false, code, message });
  const raw = typeof input === 'string' ? input.trim() : '';
  if (raw === '' || !path.isAbsolute(raw)) {
    return bad('NOT_FOUND', 'Type the full path of the folder, for example C:\\Books or /home/me/books.');
  }
  const p = path.resolve(raw);
  if (p.split(path.sep).some((part) => part.toLowerCase() === '.storyforge')) {
    return bad('NOT_A_FOLDER', 'That path is inside a StoryForge working folder. Choose the folder that holds your books.');
  }
  let st;
  try {
    st = await stat(p);
  } catch {
    return bad('NOT_FOUND', 'That folder was not found.');
  }
  if (!st.isDirectory()) return bad('NOT_A_FOLDER', 'That path is a file, not a folder.');
  if (await isFile(path.join(p, 'book.md'))) return { ok: true, path: p };
  try {
    const found = await discover(p, (await isFile(path.join(p, 'series.md'))) ? 'series' : 'library', noop);
    if (found.books.length > 0) return { ok: true, path: p };
  } catch {
    // an unreadable folder has no books we can use
  }
  return bad('NO_BOOKS', 'That folder has no books in it.');
}

/** True if `p` is an existing folder (used to flag recent libraries that have gone). @param {string} p */
export async function folderExists(p) {
  try {
    return (await stat(p)).isDirectory();
  } catch {
    return false;
  }
}

/** True if `p` is an existing regular file (a read-only stat; the tools settings check the paths they save with it). @param {string} p */
export async function fileExists(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

/** Markdown as plain words: links and comments reduced to their text, emphasis marks dropped, whitespace collapsed. @param {string} md */
function plainText(md) {
  return md
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/\[\[([^\]\n|]+)\|([^\]\n]+)\]\]/g, '$2')
    .replace(/\[\[([^\]\n]+)\]\]/g, '$1')
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/[*_`~]+/g, '')
    .replace(/^\s{0,3}(#{1,6}|>|[-+*]|\d+\.)\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The `##` sections of an entry body: [{ heading, text }] with plain text of at most 600 characters (`markdown: true` adds the raw section text as `markdown`, up to 6000). @param {string} body @param {{ markdown?: boolean }} [opts] */
export function entrySections(body, { markdown = false } = {}) {
  /** @type {{ heading: string, text: string, markdown?: string }[]} */
  const out = [];
  /** @type {{ heading: string, lines: string[] } | null} */
  let cur = null;
  let fence = null;
  const section = (c) => ({
    heading: c.heading,
    text: plainText(c.lines.join('\n')).slice(0, 600),
    ...(markdown ? { markdown: c.lines.join('\n').replace(/\r$/gm, '').trim().slice(0, 6000) } : {}),
  });
  for (const line of body.split('\n')) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (fence) {
      if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = null;
      continue;
    }
    if (f) {
      fence = f[1];
      continue;
    }
    const h = /^ {0,3}(#{1,6})[ \t]+(.*?)[ \t#]*\r?$/.exec(line);
    if (h && h[1].length <= 2) {
      if (cur && cur.heading !== null) out.push(section(cur));
      cur = h[1].length === 2 ? { heading: plainText(h[2]), lines: [] } : null;
    } else if (cur) cur.lines.push(line);
  }
  if (cur) out.push(section(cur));
  return out;
}

/** Manuscript-structure errors (E1xx/E2xx under manuscript/), as the manuscript contract's rule 5 defines them. */
const isStructureError = (d) => d.severity === 'error' && /^E[12]\d\d$/.test(d.code) && d.file.startsWith('manuscript/');
const problemOf = (d) => ({ code: d.code, message: d.message });

/** Plain-words explanation of a file the repair cannot fix. */
function explain(d) {
  const what = d.code === 'E100' ? 'its front matter cannot be read' : d.code === 'E101' ? 'it uses a YAML feature StoryForge does not allow' : 'a front-matter field is wrong';
  return `${d.file}: ${what} (${d.message}). StoryForge will not change this file for you; fix this file by hand.`;
}

/**
 * @param {string} libraryRoot
 * @param {import('./watcher.mjs').WatchOptions & { watcher?: import('./watcher.mjs').WatchOptions, onOutsideChange?: (dir: string, rels: string[]) => Promise<void>, inMemory?: boolean }} [options]
 *   Watching is on by default. Tests can pass `{ watch: false | 'fail', pollMs }` (also accepted under `watcher`),
 *   `debounceMs` and `maxWaitMs`. Call `close()` to stop the watchers and timers (and write the pending writing log).
 *   `clock: () => number | Date` is the time used for the writing log's dates, revision stamps and snapshot timing;
 *   `activityFlushMs` (default 60 000) is how often the writing log is flushed.
 *   `onOutsideChange` (database mode, apps/server db-serve.mjs) is called by the watcher for changes made outside the app, before the index sees them (see watcher.mjs).
 *   `inMemory: true` (serve --database-only): the library is held in memory, so the shared validate() result is kept without a live watcher.
 * @returns {FileRepository}
 */
export function createFsRepository(libraryRoot, options = {}) {
  const root = path.resolve(libraryRoot);
  // Reads share one always-fresh validate() result (validate-cache.mjs); writes call validate() themselves so they always see the disk.
  // `inMemory` (serve --database-only): the library lives in this process's memory, so nothing outside the app can change it and every write
  // the app makes reports itself (onWrite below). The cache stays on without a watcher, which that mode does not run.
  const inMemory = options.inMemory === true;
  const vcache = createValidateCache({ root, isLive: () => inMemory || watcher.isLive() });
  const readValidate = () => vcache.get();
  const sameTree = (a, b) => {
    const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));
    const x = norm(a);
    const y = norm(b);
    return x === y || x.startsWith(y + path.sep) || y.startsWith(x + path.sep);
  };
  // every raw watch event (own writes included, before the debounce) and every store write drops the cached result; files under .storyforge/ are never read by validate()
  const unsubscribeWrites = onWrite((written) => {
    if (sameTree(written, root)) vcache.invalidate();
  });
  const manager = createIndexManager(root, { readValidate });
  // M05-J07: the receipt writer of this library (staged into the batches of the changes themselves; the watcher attributes outside changes)
  const receipts = createReceiptEngine({ root, now: options.clock, readValidate });
  const unregisterReceipts = registerReceiptEngine(receipts);
  const watcher = createWatcher({ root, manager, options: { ...options, ...(options.watcher ?? {}) }, onOutsideChange: options.onOutsideChange, onExternalChange: (bookPath, rels) => receipts.externalCheck(bookPath, rels),
    onRawEvent: (e) => {
      if ('rel' in e && typeof e.rel === 'string' && /^\.storyforge(-lock)?(\/|$)/.test(e.rel)) return;
      vcache.invalidate();
    } });
  watcher.start();

  /** The questions createBook asks about the library (reads only). @type {import('./create-book.mjs').CreateProbe} */
  const createProbe = {
    async libraryKind() {
      if (await isFile(path.join(root, 'book.md'))) return 'book';
      return (await isFile(path.join(root, 'series.md'))) ? 'series' : 'library';
    },
    async bookSlugs() {
      return (await validate(root)).books.map((/** @type {any} */ b) => b.slug).filter((/** @type {unknown} */ x) => typeof x === 'string');
    },
    async penNameSlugs() {
      const names = (await readParsed(path.join(root, 'library.md')))?.fm.pen_names;
      return Array.isArray(names) ? names.map((n) => n?.slug).filter((x) => typeof x === 'string') : [];
    },
    async findSeries(seriesSlug) {
      let entries;
      try {
        entries = (await readdir(root, { withFileTypes: true })).sort((a, b) => cmp(a.name, b.name));
      } catch {
        return null;
      }
      for (const e of entries) {
        if (e.name.startsWith('.')) continue;
        const dirAbs = path.join(root, e.name);
        const isDir = e.isDirectory() || (e.isSymbolicLink() && (await stat(dirAbs).then((x) => x.isDirectory(), () => false)));
        if (!isDir || (await readParsed(path.join(dirAbs, 'series.md')))?.fm.slug !== seriesSlug) continue;
        const real = await realpath(dirAbs).then(async (r) => isInside(r, await realpath(root)), () => false);
        const usedNumbers = [];
        for (const b of (await discover(root, 'library', noop)).books) {
          if (b.seriesPath !== e.name) continue;
          const n = num((await readParsed(path.join(root, ...b.path.split('/'), 'book.md')))?.fm.series_number);
          if (n !== null) usedNumbers.push(n);
        }
        return { dir: e.name, usedNumbers, real };
      }
      return null;
    },
    async exists(relDir) {
      return lstat(abs(relDir)).then(() => true, () => false);
    },
  };
  /** @param {string} rel */
  const abs = (rel) => path.join(root, ...rel.split('/').filter(Boolean));

  /** @param {Diagnostic[]} diagnostics @param {string} bookPath */
  function forBook(diagnostics, bookPath) {
    if (bookPath === '') return diagnostics;
    return diagnostics.filter((d) => d.file === bookPath || d.file.startsWith(`${bookPath}/`));
  }

  /**
   * Scene summaries (and file contents) for scenes of a book, in the order given.
   * @param {any[]} order
   */
  async function loadScenes(order) {
    return Promise.all(
      order.map(async (s) => {
        const parsed = await readParsed(abs(s.path));
        const body = parsed ? parsed.body : '';
        const fm = parsed ? parsed.fm : {};
        const sha256 = parsed ? parsed.sha256 : null;
        const ownership = aiOwnership(parsed?.text); // ADR 0017: only an AI-owned scene carries the fields
        /** @type {SceneSummary} */
        const summary = {
          id: s.id,
          title: s.title,
          position: s.position,
          act: s.act,
          chapter: s.chapter,
          sequence: s.sequence,
          status: str(fm.status),
          pov: str(fm.pov),
          word_count: countWords(body),
          path: s.path,
          ...(fm.origin === 'ai' ? { origin: 'ai' } : {}),
          ...(labelsOfDoc(fm).length > 0 ? { labels: labelsOfDoc(fm) } : {}),
          ...(ownership.ai_owned ? ownership : {}),
        };
        return { summary, fm, body, sha256 };
      }),
    );
  }

  /**
   * @param {any} book @param {Diagnostic[]} diagnostics
   * @param {{ summary: SceneSummary }[]} scenes
   * @returns {Promise<BookSummary>}
   */
  async function summarise(book, diagnostics, scenes) {
    const bookFile = book.path ? `${book.path}/book.md` : 'book.md';
    const parsed = await readParsed(abs(bookFile));
    const fm = parsed ? parsed.fm : {};
    const own = forBook(diagnostics, book.path);
    const { seriesFm, libraryFm } = await contextFms(book.path, book.series !== null);
    const facts = bookFacts({ fm, body: parsed ? parsed.body : '', seriesFm, libraryFm });
    return finishSummary({
      facts: true,
      id: book.id,
      slug: book.slug,
      title: book.title,
      series: book.series,
      series_number: num(fm.series_number),
      status: str(fm.status),
      path: book.path,
      scene_count: scenes.length,
      chapter_count: new Set(scenes.map((s) => `${s.summary.act}:${s.summary.chapter}`)).size, // v3 Phase 9 M1: chapters that hold scenes
      word_count: scenes.reduce((n, s) => n + s.summary.word_count, 0),
      error_count: own.filter((d) => d.severity === 'error').length,
      warning_count: own.filter((d) => d.severity === 'warning').length,
      ...facts,
      invalid: own.some((d) => isStructureError({ ...d, file: book.path ? d.file.slice(book.path.length + 1) : d.file })),
    }, book.path);
  }

  /** @param {{ file?: string, contentType?: string }} c */
  async function readCover(c) {
    const bytes = await readFile(/** @type {string} */ (c.file));
    return { bytes, contentType: /** @type {string} */ (c.contentType), sha256: createHash('sha256').update(bytes).digest('hex') };
  }

  /** { error: 'too_large' } when the cover is a contained, supported image over the size cap; else null. */
  async function oversized(bookPath, cover) {
    try {
      const norm = path.posix.normalize(cover.replace(/\\/g, '/'));
      const real = await realpath(path.join(abs(bookPath), ...norm.split('/')));
      if (!isInside(real, await realpath(path.join(abs(bookPath), 'assets')))) return null;
      return (await stat(real)).size > MAX_COVER_BYTES ? { error: 'too_large' } : null;
    } catch {
      return null;
    }
  }

  /** Every series of the library: [{ slug, title, status, book_ids }] by series slug, books by series_number. */
  async function seriesList() {
    let series;
    try {
      if (await readParsed(abs('book.md'))) return [];
      const isSeriesRoot = (await readParsed(abs('series.md'))) !== null;
      series = isSeriesRoot ? [''] : (await discover(root, 'library', noop)).series;
    } catch {
      return [];
    }
    const books = await repository.listBooks();
    const out = [];
    for (const dir of series) {
      const fm = (await readParsed(abs(dir ? `${dir}/series.md` : 'series.md')))?.fm;
      if (!fm || typeof fm.slug !== 'string') continue;
      out.push({
        slug: fm.slug,
        title: str(fm.title),
        status: str(fm.status),
        book_ids: books.filter((b) => b.series === fm.slug).map((b) => b.id),
      });
    }
    return out.sort((a, b) => cmp(a.slug, b.slug));
  }

  /** Front matter of a book's series.md (if it is in a series) and of library.md (when the root is a library). */
  async function contextFms(bookPath, inSeries) {
    const fmOf = async (rel) => (await readParsed(abs(rel)))?.fm ?? null;
    const segs = bookPath === '' ? [] : bookPath.split('/');
    const seriesFm = inSeries && segs.length > 0 ? await fmOf([...segs.slice(0, -1), 'series.md'].join('/')) : null;
    const rootIsLibrary = bookPath !== '' && !(await readParsed(abs('series.md')));
    return { seriesFm, libraryFm: rootIsLibrary ? await fmOf('library.md') : null };
  }

  /** The labels a book and its series define, [{ name, color, scope: 'book' | 'series' }] (the book's first). @param {any} result validate() @param {any} book */
  async function labelDefinitions(result, book) {
    const bookDoc = extractDocs(result, book.path).find((d) => d.kind === 'book');
    const out = labelDefsOf(bookDoc?.fm).map((l) => ({ ...l, scope: 'book' }));
    const series = extractShared(result, book.path)?.series;
    if (series) {
      const { doc } = await loadDoc(abs(series.path === '' ? 'series.md' : `${series.path}/series.md`), 'series.md', 'series.md', noop);
      for (const l of labelDefsOf(doc?.fm)) if (!out.some((o) => o.name.toLowerCase() === l.name.toLowerCase())) out.push({ ...l, scope: 'series' });
    }
    return out;
  }

  /** @type {Map<string, { size: number, mtimeMs: number, sha256: string }>} real image path -> its hash at that size and mtime */
  const coverHashes = new Map();

  /**
   * What a book's `cover` field points at. Containment is checked on the real path (symlinks included).
   * @param {string} bookPath @param {string | null} cover raw field
   * @returns {Promise<{ state: 'image' | 'none' | 'missing' | 'unsupported' | 'outside', file?: string, contentType?: string, size?: number, mtimeMs?: number }>}
   */
  async function resolveCover(bookPath, cover) {
    if (cover === null || cover.trim() === '') return { state: 'none' };
    const slashed = cover.replace(/\\/g, '/');
    const norm = path.posix.normalize(slashed);
    if (escapesRoot(cover) || !norm.startsWith('assets/') || norm === 'assets/' || slashed.split('/').some((x) => x.startsWith('.'))) return { state: 'outside' };
    const contentType = COVER_TYPES[path.posix.extname(norm).toLowerCase()];
    if (!contentType) return { state: 'unsupported' };
    const bookRoot = abs(bookPath);
    const file = path.join(bookRoot, ...norm.split('/'));
    try {
      const real = await realpath(file);
      const assetsReal = await realpath(path.join(bookRoot, 'assets'));
      if (!isInside(real, assetsReal)) return { state: 'outside' };
      const st = await stat(real);
      if (!st.isFile()) return { state: 'missing' };
      if (st.size > MAX_COVER_BYTES) return { state: 'unsupported' };
      return { state: 'image', file: real, contentType, size: st.size, mtimeMs: st.mtimeMs };
    } catch {
      return { state: 'missing' };
    }
  }

  /** sha256 of a resolved cover image (cached by size and mtime). @param {{ file?: string, size?: number, mtimeMs?: number }} c */
  async function coverSha(c) {
    const hit = coverHashes.get(/** @type {string} */ (c.file));
    if (hit && hit.size === c.size && hit.mtimeMs === c.mtimeMs) return hit.sha256;
    const sha256 = createHash('sha256').update(await readFile(/** @type {string} */ (c.file))).digest('hex');
    coverHashes.set(/** @type {string} */ (c.file), { size: /** @type {number} */ (c.size), mtimeMs: /** @type {number} */ (c.mtimeMs), sha256 });
    return sha256;
  }

  /**
   * The summary as the API returns it: the raw `cover` field becomes cover_state / cover_url, and the
   * internal markers (`facts`, `invalid`) become `index_state` ('invalid' or 'ok').
   * @param {any} s @param {string} bookPath
   * @returns {Promise<BookSummary>}
   */
  async function finishSummary(s, bookPath) {
    const { invalid, cover } = s;
    const rest = { ...s };
    for (const k of ['facts', 'invalid', 'cover']) delete rest[k];
    const c = await resolveCover(bookPath, cover ?? null);
    const cover_url = c.state === 'image' ? `/api/books/${encodeURIComponent(s.id)}/cover?v=${(await coverSha(c)).slice(0, 8)}` : null;
    return { ...rest, cover_state: c.state, cover_url, index_state: invalid ? 'invalid' : 'ok' };
  }

  /** Books in a series first (by series slug, number, title); standalone books last. */
  /** @param {BookSummary} a @param {BookSummary} b */
  function compareBooks(a, b) {
    if ((a.series === null) !== (b.series === null)) return a.series === null ? 1 : -1;
    const bySeries = cmp(a.series ?? '', b.series ?? '');
    if (bySeries) return bySeries;
    const na = a.series_number ?? Infinity;
    const nb = b.series_number ?? Infinity;
    if (na !== nb) return na < nb ? -1 : 1;
    return cmp(a.title ?? '', b.title ?? '');
  }

  /** Every book's summary from its fresh index, or null if any book has to be answered from the files. */
  async function listFromIndex() {
    let paths;
    try {
      paths = await manager.bookPaths();
    } catch {
      return null;
    }
    const hits = await Promise.all(paths.map((p) => manager.tryRead(p, (_q, s, inv) => (s.facts ? { ...s, invalid: inv.invalid } : null))));
    paths.forEach((p, i) => {
      if (hits[i] !== null && hits[i]?.value === null) rebuildOldIndex(p);
    });
    if (hits.some((h) => h === null || h.value === null)) return null;
    const out = await Promise.all(hits.map((h, i) => finishSummary(/** @type {any} */ (h).value, paths[i])));
    return out.filter((b) => b.id).sort(compareBooks);
  }

  /** @type {Set<string>} */
  const rebuilding = new Set();
  /** An index built before the display facts existed: rebuild it once, in the background. @param {string} bookPath */
  function rebuildOldIndex(bookPath) {
    if (rebuilding.has(bookPath)) return;
    rebuilding.add(bookPath);
    manager.reconcile(bookPath, 'read', { full: true }).finally(() => rebuilding.delete(bookPath));
  }

  /**
   * @param {any} q index queries @param {BookSummary} summary @param {string} bookPath
   * @param {{ invalid: boolean, invalid_paths: string[] }} [inv] the invalid marker of the projection being read
   */
  function bookDetailFromIndex(q, summary, bookPath, inv) {
    const prefix = bookPath === '' ? '' : `${bookPath}/`;
    const diagnostics = inv?.invalid ? q.diagnostics() : [];
    const problems = new Map();
    for (const d of diagnostics) if (isStructureError(d) && !problems.has(d.file)) problems.set(d.file, problemOf(d));
    /** @type {BookDetail['acts']} */
    const acts = [];
    for (const c of q.chapters()) {
      let act = acts.find((a) => a.act === c.act);
      if (!act) {
        act = { act: c.act, label: c.act_label, chapters: [] };
        acts.push(act);
      }
      act.chapters.push({ chapter: c.chapter, label: c.label, title: c.title, ...(c.id ? { id: c.id } : {}), scenes: [] });
    }
    for (const s of q.scenes()) {
      const act = /** @type {any} */ (acts.find((a) => a.act === s.act));
      act.chapters.find((/** @type {any} */ c) => c.chapter === s.chapter).scenes.push({ ...s, path: prefix + s.path, ...(problems.has(s.path) ? { problem: problems.get(s.path) } : {}) });
    }
    const excluded = q.excluded().map((/** @type {any} */ e) => ({ ...e, path: prefix + e.path }));
    if (!inv?.invalid) return { ...summary, acts, excluded };
    // Last valid structure, plus what is wrong now. Files the structure does not know are "unplaced".
    const placed = new Set([...q.scenes().map((/** @type {any} */ x) => x.path), ...q.excluded().map((/** @type {any} */ x) => x.path)]);
    const unplaced = [...problems]
      .filter(([file]) => !placed.has(file) && !/\/(act|chapter)\.md$/.test(file))
      .map(([file, problem]) => ({ path: prefix + file, problem }));
    return {
      ...summary,
      acts,
      excluded,
      index_state: 'invalid',
      invalid_paths: inv.invalid_paths.map((/** @type {string} */ f) => prefix + f),
      diagnostics: diagnostics.map((/** @type {any} */ d) => ({ ...d, file: prefix + d.file })),
      unplaced,
    };
  }

  /** The book (as validate() sees it) with this id, or null. */
  /** The graph and the scene order of a book: from the index when it is readable, else from the files. Null for an unknown book. */
  async function graphOf(bookId, known) {
    try {
      const hit = await manager.query(bookId, (x) => ({ graph: x.graph(), scenes: x.scenes() }));
      if (hit === null) return null;
      return { graph: hit.graph, scenes: new Map(hit.scenes.map((s) => [s.id, { title: s.title, position: s.position }])) };
    } catch (e) {
      if (/** @type {any} */ (e)?.code !== 'INDEX_NOT_READY') throw e;
    }
    const result = known ?? (await readValidate());
    const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
    if (!book) return null;
    return {
      graph: buildGraph(result, undefined, book.path),
      scenes: new Map(book.order.map((/** @type {any} */ s) => [s.id, { title: s.title, position: s.position }])),
    };
  }

  async function bookById(bookId, fresh = false) {
    return (await (fresh ? validate(root) : readValidate())).books.find((/** @type {any} */ b) => b.id === bookId) ?? null;
  }

  /**
   * A scene the validator no longer lists (its file cannot be parsed) but the last valid projection knows:
   * the current file bytes, raw, with the problem. Null if the index does not know the scene or the file is gone.
   * @param {any} book @param {Diagnostic[]} diagnostics @param {string} sceneId
   */
  async function rawScene(book, diagnostics, sceneId) {
    let row;
    try {
      row = await manager.query(book.id, (q, prefix) => {
        const r = q.scenes().find((/** @type {any} */ x) => x.id === sceneId);
        return r ? { ...r, path: prefix + r.path } : null;
      });
    } catch {
      return null;
    }
    if (!row) return null;
    let bytes;
    try {
      bytes = await readFile(abs(row.path));
    } catch {
      return null;
    }
    const text = bytes.toString('utf8');
    const diag = diagnostics.find((d) => d.file === row.path && isStructureError(d));
    return {
      ...row,
      word_count: countWords(text),
      front_matter: {},
      body: text,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      raw: true,
      ...(diag ? { problem: problemOf(diag) } : {}),
    };
  }

  const activity = createActivity({
    rootOf: (bookPath) => abs(bookPath),
    async readGoal(bookPath) {
      const goal = (await readParsed(abs(bookPath ? `${bookPath}/book.md` : 'book.md')))?.fm.daily_word_goal;
      return Number.isInteger(goal) && goal >= 1 ? goal : null;
    },
    afterWrite: (bookPath) => manager.afterWrite(bookPath),
    now: options.clock,
    flushMs: options.activityFlushMs,
  });

  /** @type {FileRepository} */
  /**
   * The book's own entries, threads and events (from the index, else the files), sorted by kind then title. Null for an unknown book.
   * @param {string} bookId @param {string[]} wanted
   */
  async function ownObjects(bookId, wanted) {
    try {
      const rows = await manager.query(bookId, (x) => x.objects(wanted));
      if (rows === null) return null;
      return rows;
    } catch (e) {
      if (/** @type {any} */ (e)?.code !== 'INDEX_NOT_READY') throw e;
    }
    // no usable index yet: read the files
    const book = await bookById(bookId);
    if (!book) return null;
    const bookRoot = book.path === '' ? root : abs(book.path);
    const out = [];
    for (const rel of await walkMarkdown(bookRoot)) {
      const { doc } = await loadDoc(path.join(bookRoot, ...rel.split('/')), rel, rel, noop);
      if (!doc || doc.archived || !wanted.includes(doc.kind) || typeof doc.fm.id !== 'string') continue;
      out.push({ id: doc.fm.id, kind: doc.kind, slug: str(doc.fm.slug), title: str(doc.fm.title) ?? str(doc.fm.name), type: str(doc.fm.type) });
    }
    const key = (o) => (o.title ?? '').toLowerCase();
    return out.sort((a, b) => cmp(a.kind, b.kind) || cmp(key(a), key(b)) || cmp(a.id, b.id));
  }

  const repository = {
    root,

    async libraryInfo() {
      const result = await readValidate();
      const lib = await readParsed(path.join(root, 'library.md'));
      const penNames = Array.isArray(lib?.fm.pen_names)
        ? lib.fm.pen_names.filter((n) => typeof n?.slug === 'string').map((n) => ({ name: str(n.name) ?? n.slug, slug: n.slug }))
        : [];
      return { root, title: lib ? str(lib.fm.title) : null, diagnostics: result.diagnostics, series: await seriesList(), pen_names: penNames };
    },

    async getCover(bookId) {
      if (typeof bookId !== 'string') return null;
      let bookPath;
      try {
        bookPath = await manager.pathOf(bookId);
      } catch {
        return null;
      }
      if (bookPath === null) return null;
      const fm = (await readParsed(abs(bookPath ? `${bookPath}/book.md` : 'book.md')))?.fm;
      if (!fm || fm.id !== bookId) return null;
      const c = await resolveCover(bookPath, str(fm.cover));
      if (c.state === 'image') return readCover(c);
      // an image over the cap is described as unsupported, but the route still says why
      const big = c.state === 'unsupported' && typeof fm.cover === 'string' && COVER_TYPES[path.posix.extname(fm.cover.replace(/\\/g, '/')).toLowerCase()];
      return big ? await oversized(bookPath, fm.cover) : null;
    },

    async listBooks() {
      const indexed = await listFromIndex();
      if (indexed) return indexed;
      const result = await readValidate();
      const books = result.books.filter((/** @type {any} */ b) => b.id);
      const out = await Promise.all(
        books.map(async (/** @type {any} */ b) => summarise(b, result.diagnostics, await loadScenes(b.order))),
      );
      for (const b of out) manager.warm(b.path, b.id);
      return out.sort(compareBooks);
    },

    async getBook(bookId) {
      const known = manager.knownPath(bookId);
      if (known !== undefined) {
        const hit = await manager.tryRead(known, (q, s, inv) => {
          if (s.id !== bookId) return null;
          return s.facts ? { detail: bookDetailFromIndex(q, s, known, inv), invalid: inv.invalid } : 'old';
        });
        if (hit && hit.value === 'old') rebuildOldIndex(known);
        else if (hit && hit.value) {
          const { detail, invalid } = /** @type {any} */ (hit.value);
          return finishSummary({ ...detail, invalid }, known);
        }
      }
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return null;
      manager.warm(book.path, book.id);
      const scenes = await loadScenes(book.order);
      const summary = await summarise(book, result.diagnostics, scenes);

      /** @type {BookDetail['acts']} */
      const acts = [];
      for (let i = 0; i < book.order.length; i++) {
        const s = book.order[i];
        let act = acts.find((a) => a.act === s.act);
        if (!act) {
          act = { act: s.act, label: s.act_label, chapters: [] };
          acts.push(act);
        }
        let chapter = act.chapters.find((c) => c.chapter === s.chapter);
        if (!chapter) {
          const dir = path.posix.dirname(s.path);
          let title = null;
          let id = null;
          if (path.posix.basename(dir).startsWith('ch-')) {
            const ch = await readParsed(abs(`${dir}/chapter.md`));
            title = ch ? str(ch.fm.title) : null;
            id = ch && typeof ch.fm.id === 'string' ? ch.fm.id : null; // v3 Phase 9 M2
          }
          chapter = { chapter: s.chapter, label: s.chapter_label, title, ...(id ? { id } : {}), scenes: [] };
          act.chapters.push(chapter);
        }
        chapter.scenes.push(scenes[i].summary);
      }
      return { ...summary, acts, excluded: book.excluded };
    },

    async getScene(bookId, sceneId) {
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return null;
      const entry = book.order.find((/** @type {any} */ s) => s.id === sceneId);
      if (!entry) return rawScene(book, result.diagnostics, sceneId);
      const [{ summary, fm, body, sha256 }] = await loadScenes([entry]);
      return { ...summary, front_matter: fm, body, sha256 };
    },

    /**
     * M13-J03: the live scenes (not archived, not excluded) of a book in book order, without reading any file: what a Style checks scan needs to resolve a chapter or
     * manuscript scope. Unknown book: NOT_FOUND.
     */
    async listLiveScenes(bookId) {
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return { ok: false, code: 'NOT_FOUND' };
      return {
        ok: true,
        code: 'OK',
        scenes: book.order.map((/** @type {any} */ s) => ({ id: s.id, title: s.title, act: s.act, chapter: s.chapter, chapterLabel: s.chapter_label, path: s.path })),
      };
    },

    /**
     * M13-J03: the bodies of many live scenes at once, through the same loader getScene uses. Answers in the order requested (a repeated id once); an id that is not a live scene of
     * the book (unknown, archived, excluded, unreadable) is skipped and listed in `missing`. `body` has LF line breaks; `sha256` is the whole-file hash getScene gives.
     * Refusals: BAD_ARGS (sceneIds is not a list of strings), NOT_FOUND (no such book).
     */
    async getSceneBodies(bookId, sceneIds) {
      if (!Array.isArray(sceneIds) || sceneIds.some((i) => typeof i !== 'string')) return { ok: false, code: 'BAD_ARGS', message: 'sceneIds must be a list of scene ids' };
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return { ok: false, code: 'NOT_FOUND' };
      const byId = new Map(book.order.map((/** @type {any} */ s) => [s.id, s]));
      const wanted = [...new Set(sceneIds)];
      const entries = wanted.filter((id) => byId.has(id)).map((id) => byId.get(id));
      const loaded = await loadScenes(entries);
      const found = new Map();
      loaded.forEach((l, i) => {
        if (l.sha256 !== null) found.set(entries[i].id, { entry: entries[i], l });
      });
      const missing = wanted.filter((id) => !found.has(id));
      const scenes = wanted
        .filter((id) => found.has(id))
        .map((id) => {
          const { entry, l } = found.get(id);
          return { id, title: entry.title, act: entry.act, chapter: entry.chapter, chapterLabel: entry.chapter_label, path: entry.path, body: l.body.replace(/\r\n/g, '\n'), sha256: l.sha256 };
        });
      return { ok: true, code: 'OK', scenes, missing };
    },

    async getRawFile(bookId, relPath) {
      const book = await bookById(bookId);
      if (!book || typeof relPath !== 'string') return null;
      const segs = relPath.split('/');
      if (!/\.md$/i.test(relPath) || relPath.includes('\\') || segs.some((x) => x === '' || x === '.' || x === '..' || x.startsWith('.'))) return null;
      const bookRoot = book.path === '' ? root : abs(book.path);
      const file = path.join(bookRoot, ...segs);
      const libRel = book.path ? `${book.path}/${relPath}` : relPath;
      try {
        const [realRoot, real] = await Promise.all([realpath(bookRoot), realpath(file)]);
        const rel = path.relative(realRoot, real);
        if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
        const bytes = await readFile(file);
        const diag = (await readValidate()).diagnostics.find((d) => d.file === libRel && isStructureError(d));
        return {
          path: libRel,
          body: bytes.toString('utf8'),
          sha256: createHash('sha256').update(bytes).digest('hex'),
          ...(diag ? { problem: problemOf(diag) } : {}),
        };
      } catch {
        return null;
      }
    },

    async search(q, { bookId, kinds, limit } = {}) {
      return typeof q === 'string' ? manager.search(q, { bookId, kinds, limit }) : [];
    },

    getBacklinks(bookId, id) {
      return manager.query(bookId, (x, prefix) => x.backlinks(id).map((/** @type {any} */ b) => ({ ...b, src_path: prefix + b.src_path })));
    },

    /** The link rows that start at `id` (its wiki-links and front-matter references): getBacklinks rows plus `target_title`. Null for an unknown book. */
    getOutlinks(bookId, id) {
      return manager.query(bookId, (x, prefix) => x.outlinks(id).map((/** @type {any} */ b) => ({ ...b, src_path: prefix + b.src_path })));
    },

    getMentions(bookId, { entryId, sceneId } = {}) {
      return manager.query(bookId, (x) => x.mentions({ entryId, sceneId }));
    },

    async getObjects(bookId, kinds) {
      const wanted = Array.isArray(kinds) && kinds.length > 0 ? kinds : ['entry', 'thread', 'event'];
      const own = await ownObjects(bookId, wanted);
      if (own === null || !wanted.includes('entry')) return own;
      // the series' shared entries (M07-J01) name things in this book too; a book entry with the same slug shadows the shared one (W309)
      const book = await bookById(bookId);
      const shared = book ? extractShared(await readValidate(), book.path) : null;
      const slugs = new Set(own.filter((o) => o.kind === 'entry').map((o) => o.slug));
      const live = (docs) => docs.filter((doc) => doc.kind === 'entry' && !doc.archived && typeof doc.fm.id === 'string' && !slugs.has(str(doc.fm.slug)));
      const row = (doc, scope) => ({ id: doc.fm.id, kind: 'entry', slug: str(doc.fm.slug), title: str(doc.fm.name) ?? str(doc.fm.title), type: str(doc.fm.type), shared: true, scope });
      const seriesRows = live(shared?.docs ?? []).map((doc) => row(doc, 'series'));
      for (const r of seriesRows) slugs.add(r.slug);
      const extra = [...seriesRows, ...live(shared?.universe?.docs ?? []).map((doc) => row(doc, 'universe'))];
      if (extra.length === 0) return own;
      const key = (o) => (o.title ?? '').toLowerCase();
      return [...own, ...extra].sort((a, b) => cmp(a.kind, b.kind) || cmp(key(a), key(b)) || cmp(a.id, b.id));
    },

    indexStatus: (bookId) => manager.status(bookId),
    rebuildIndex: (bookId) => manager.rebuild(bookId),
    ensureIndexes: () => manager.ensure(),

    async getStatus() {
      const states = /** @type {any[]} */ (await manager.status());
      return {
        watch: watcher.status(),
        books: states.map((st) => ({
          book_id: st.book_id,
          path: st.path,
          title: st.title,
          index: st.state,
          invalid_paths: (st.invalid_paths ?? []).map((/** @type {string} */ f) => (st.path ? `${st.path}/${f}` : f)),
          errors: st.errors,
          warnings: st.warnings,
          last_reconciled_at: st.last_reconciled_at,
        })),
      };
    },

    async planRepair(bookId) {
      const book = await bookById(bookId);
      if (!book) return null;
      const plan = await planRepair(book.path === '' ? root : abs(book.path));
      if (!plan.ok) return { ok: false, code: plan.code, message: plan.message, actions: [], unrepairable: [] };
      return {
        ok: true,
        code: 'OK',
        actions: plan.actions,
        unrepairable: plan.unrepairable.map((/** @type {any} */ d) => ({ ...d, explanation: explain(d) })),
      };
    },

    /** Read-only repair plan of every book (for the CLI): [{ book_id, path, title, ...plan }]. */
    async repairPlans() {
      const out = [];
      for (const book of (await validate(root)).books.filter((/** @type {any} */ b) => b.id)) {
        const plan = await repository.planRepair(book.id);
        if (plan) out.push({ book_id: book.id, path: book.path, title: book.title, ...plan });
      }
      return out;
    },

    async applyRepair(bookId, actions) {
      const book = await bookById(bookId, true);
      if (!book) return { ok: false, code: 'NOT_FOUND' };
      const r = await applyRepair(book.path === '' ? root : abs(book.path), actions);
      if (r.ok) await manager.reconcile(book.path, 'repair', { full: true });
      return r;
    },

    listTemplates: () => listTemplates({ libraryRoot: root }),

    /**
     * M07-J04: the `preferences:` maps the project itself holds: { library, book } (each the raw map, or null when the file has none).
     * With `{ bookId }` the book's book.md is read too (null result for an unknown book); with `{ bookPath }` the same by library-relative folder ('' for a one-book root).
     * @param {{ bookId?: string, bookPath?: string }} [which]
     */
    async getPreferences(which = {}) {
      const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
      const lib = await readParsed(path.join(root, 'library.md'));
      const library = isMap(lib?.fm.preferences) ? lib.fm.preferences : null;
      let bookPath = typeof which.bookPath === 'string' ? which.bookPath : null;
      if (typeof which.bookId === 'string') {
        const book = await bookById(which.bookId);
        if (!book) return null;
        bookPath = book.path;
      }
      if (bookPath === null) return { library, book: null };
      const file = await readParsed(abs(bookPath ? `${bookPath}/book.md` : 'book.md'));
      return { library, book: isMap(file?.fm.preferences) ? file.fm.preferences : null };
    },

    /** M07-J04: the custom prompt components and workflows in `<library>/_prompts/`, with their problems (read-only). */
    listPrompts: () => loadPrompts(root),

    /**
     * M07-J04: tell the repository which modules are on for a book. `fn(moduleId, { bookPath })` answers true or false; today only `receipts` is asked (so a
     * save records no new receipt while it is off). null removes the gate (everything on).
     * @param {((moduleId: string, ctx: { bookPath: string }) => boolean | Promise<boolean>) | null} fn
     */
    setModuleGate(fn) {
      receipts.setGate(fn ? (bookRoot) => fn('receipts', { bookPath: path.relative(root, bookRoot).split(path.sep).join('/') }) : null);
    },

    /** Create a book from a template: see create-book.mjs. Resolves with { ok, bookId, path } or { ok: false, code, field, message }. */
    createBook: createBookMethod({
      root,
      probe: createProbe,
      async afterCreate(bookPath, bookId) {
        if (bookId) manager.learn(bookPath, bookId);
        await manager.reconcile(bookPath, 'create');
        await watcher.rescan();
      },
    }),

    /**
     * ADR 0016: put a whole book that arrived by sync into the library as a new folder `relDir` (library-relative), staged and validated by createTree,
     * then indexed like a created book. `files` maps book-relative paths to bytes. Resolves with { ok, bookId, path } or createTree's refusal.
     * @param {string} relDir @param {Map<string, Buffer>} files
     */
    async createBookFromFiles(relDir, files) {
      // a library whose root folder is itself one book cannot hold a second book (it would be nested inside the first and never listed)
      if ((await repository.listBooks()).some((/** @type {any} */ b) => b.path === '')) return { ok: false, code: 'LIBRARY_IS_BOOK', message: 'this library folder is a single book; open a library folder to add another book' };
      const made = await createTree(root, relDir, files);
      if (!made.ok) return made;
      const bookId = /^id: (book_[0-9A-HJKMNP-TV-Z]{26})$/m.exec(files.get('book.md')?.toString('utf8') ?? '')?.[1];
      if (bookId) manager.learn(relDir, bookId);
      await manager.reconcile(relDir, 'create');
      await watcher.rescan();
      return { ok: true, bookId: bookId ?? null, path: relDir };
    },

    /** Create a series folder with a series.md: see create-series.mjs. Resolves with { ok, seriesId, slug, path } or { ok: false, code, field, message }. */
    createSeries: createSeriesMethod({
      root,
      probe: { ...createProbe, async seriesSlugs() { return (await seriesList()).map((s) => s.slug); } },
      async afterCreate() {
        await watcher.rescan();
      },
    }),

    /**
     * Put a standalone book into an existing series: see move-book.mjs. Resolves with
     * { ok, bookId, path, from, seriesSlug, seriesNumber, warning? } or { ok: false, code, field, message }.
     */
    moveBookToSeries: moveBookToSeriesMethod({
      root,
      probe: createProbe,
      bookById: (id) => bookById(id, true),
      async beforeMove() {
        await watcher.release();
        await manager.drain();
      },
      async afterMove(oldPath, newPath, bookId, moved) {
        if (moved) {
          await manager.forget(oldPath);
          manager.learn(newPath, bookId);
          await manager.reconcile(newPath, 'create');
        }
        await watcher.rescan({ force: true });
      },
    }),

    /**
     * v3 Phase 6: take a book out of its series, back to the library root (detach-book.mjs). { dryRun: true } previews and changes nothing.
     */
    detachBookFromSeries: detachBookFromSeriesMethod({
      root,
      probe: createProbe,
      readValidate: () => validate(root),
      bookById: (id) => bookById(id, true),
      copyEntry: (id, entryId) => repository.copyEntryIntoBook(id, entryId),
      async beforeMove() {
        await watcher.release();
        await manager.drain();
      },
      async afterMove(oldPath, newPath, bookId, moved) {
        if (moved) {
          await manager.forget(oldPath);
          manager.learn(newPath, bookId);
          await manager.reconcile(newPath, 'create');
        }
        await watcher.rescan({ force: true });
      },
    }),

    /** Absolute folder of a book (for export and backup, which read the files directly), or null for an unknown book. @param {string} bookId */
    async bookRoot(bookId) {
      const book = await bookById(bookId);
      return book ? (book.path === '' ? root : abs(book.path)) : null;
    },

    /** Look for books that appeared or went since the last look (after a restore put a new folder into the library). */
    async rescan() {
      await watcher.rescan();
    },

    async close() {
      await activity.close().catch(() => {});
      await receipts.flushPending().catch(() => {}); // M05-J07: unflushed author saves become author.edit receipts before we go
      await watcher.ready;
      watcher.close();
      await manager.drain(); // background index refreshes finish before the library counts as closed (their index files are open)
      unsubscribeWrites();
      unregisterReceipts();
    },

    /**
     * The book graph { nodes, edges } (contract M04-J01 section 3), from the index when it is readable, else from the files.
     * `node` narrows to that node and its neighbours, `kinds` to edge kinds. Null for an unknown book or node.
     * @param {string} bookId @param {{ node?: string, kinds?: string[] }} [opts]
     */
    async getGraph(bookId, opts = {}) {
      const g = await graphOf(bookId);
      return g ? subGraph(g.graph, opts) : null;
    },

    /**
     * Codex types of the book: the five built-in types, every custom type that has entries or a codex/_types file.
     * [{ type, name, plural, fields, description, builtin, defined, count }] or null for an unknown book.
     */
    async getCodexTypes(bookId) {
      const book = await bookById(bookId);
      if (!book) return null;
      const bookRoot = book.path === '' ? root : abs(book.path);
      /** @type {Map<string, any>} */
      const defs = new Map();
      /** @type {Map<string, number>} */
      const counts = new Map();
      /** @type {Set<string>} types whose definition comes from the series */
      const fromSeries = new Set();
      for (const rel of await walkMarkdown(bookRoot)) {
        if (!rel.startsWith('codex/')) continue;
        const { doc } = await loadDoc(path.join(bookRoot, ...rel.split('/')), rel, rel, noop);
        if (!doc || doc.archived) continue;
        if (doc.kind === 'codex-type' && typeof doc.fm.type === 'string' && /^[a-z]+$/.test(doc.fm.type) && !defs.has(doc.fm.type)) defs.set(doc.fm.type, doc);
        else if (doc.kind === 'entry' && typeof doc.fm.type === 'string') counts.set(doc.fm.type, (counts.get(doc.fm.type) ?? 0) + 1);
      }
      // the series' shared world (M07-J01): its type files apply to every book unless the book has a type file of its own; its entries count too
      const shared = extractShared(await readValidate(), book.path);
      for (const doc of [...(shared?.docs ?? []), ...(shared?.universe?.docs ?? [])]) {
        if (doc.archived) continue;
        if (doc.kind === 'codex-type' && typeof doc.fm.type === 'string' && /^[a-z]+$/.test(doc.fm.type) && !defs.has(doc.fm.type)) {
          defs.set(doc.fm.type, doc);
          fromSeries.add(doc.fm.type);
        } else if (doc.kind === 'entry' && typeof doc.fm.type === 'string') counts.set(doc.fm.type, (counts.get(doc.fm.type) ?? 0) + 1);
      }
      const types = [...new Set([...BUILTIN_TYPES, ...[...defs.keys(), ...counts.keys()].sort()])];
      return types.map((type) => {
        const doc = defs.get(type);
        const fallback = type.charAt(0).toUpperCase() + type.slice(1);
        const name = str(doc?.fm.name) ?? fallback;
        return {
          type,
          name,
          plural: str(doc?.fm.plural) ?? (type === 'lore' ? name : `${name}s`),
          fields: fieldLabels(doc?.fm.fields ?? /** @type {any} */ (BUILTIN_FIELDS)[type]),
          field_defs: fieldDefsOf(doc?.fm.fields ?? /** @type {any} */ (BUILTIN_FIELDS)[type]),
          description: doc ? doc.body.trim() : '',
          builtin: BUILTIN_TYPES.includes(type),
          defined: doc !== undefined,
          count: counts.get(type) ?? 0,
          ...(fromSeries.has(type) ? { shared: true } : {}),
        };
      });
    },

    /**
     * An entry for the scene rail's preview: { id, slug, name, type, status, fields, sections: [{ heading, text }],
     * appears_in: [{ scene_id, title, position, rel, kind }], related: [{ id, name, as, direction }] } or null.
     * `ref` is the entry id or slug.
     */
    async getEntry(bookId, ref) {
      const book = await bookById(bookId);
      if (!book || typeof ref !== 'string' || ref === '') return null;
      const bookRoot = book.path === '' ? root : abs(book.path);
      const sharedDocs = extractShared(await readValidate(), book.path);
      /** @type {any[]} the book's own entries first (they win), then the series' shared ones */
      const candidates = [];
      for (const rel of await walkMarkdown(bookRoot)) {
        const { doc } = await loadDoc(path.join(bookRoot, ...rel.split('/')), rel, rel, noop);
        if (doc && doc.kind === 'entry' && !doc.archived && (doc.fm.id === ref || doc.fm.slug === ref)) {
          candidates.push({ doc, abs: path.join(bookRoot, ...rel.split('/')), shared: false });
          break;
        }
      }
      if (candidates.length === 0 && sharedDocs) {
        const isRef = (d) => d.kind === 'entry' && !d.archived && (d.fm.id === ref || d.fm.slug === ref);
        const doc = sharedDocs.docs.find(isRef);
        if (doc) candidates.push({ doc, abs: abs(doc.file), shared: true, scope: 'series' });
        else {
          const up = sharedDocs.universe?.docs.find(isRef);
          if (up) candidates.push({ doc: up, abs: abs(up.file), shared: true, scope: 'universe' });
        }
      }
      for (const { doc, abs: file0, shared, scope } of candidates) {
        const id = str(doc.fm.id);
        const links = id ? await graphOf(bookId) : null;
        const appearsIn = [];
        const related = [];
        if (links) {
          const nameOf = new Map(links.graph.nodes.map((n) => [n.id, n.name]));
          for (const e of links.graph.edges) {
            const scene = links.scenes.get(e.from);
            if (e.to === id && scene) appearsIn.push({ scene_id: e.from, title: scene.title, position: scene.position, rel: e.rel, kind: e.kind });
            if (e.rel !== 'related') continue;
            if (e.from === id) related.push({ id: e.to, name: nameOf.get(e.to) ?? null, as: e.label ?? null, direction: 'out' });
            else if (e.to === id) related.push({ id: e.from, name: nameOf.get(e.from) ?? null, as: e.label ?? null, direction: 'in' });
          }
          appearsIn.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'explicit' ? -1 : 1) || a.position - b.position);
        }
        const file = await readParsed(file0);
        return {
          id,
          slug: str(doc.fm.slug),
          path: doc.file,
          sha256: file?.sha256 ?? null,
          ...aiOwnership(file?.text),
          body: file?.body ?? doc.body,
          name: str(doc.fm.name),
          type: str(doc.fm.type),
          status: str(doc.fm.status),
          fields: doc.fm.fields && typeof doc.fm.fields === 'object' && !Array.isArray(doc.fm.fields) ? doc.fm.fields : {},
          sections: entrySections(doc.body),
          appears_in: appearsIn,
          related,
          ...(shared && sharedDocs && scope === 'universe' && sharedDocs.universe ? { shared: true, scope, universe: { slug: sharedDocs.universe.slug, title: sharedDocs.universe.title, path: sharedDocs.universe.path } } : {}),
          ...(shared && sharedDocs && scope === 'series' ? { shared: true, scope, series: { slug: sharedDocs.series.slug, title: sharedDocs.series.title, path: sharedDocs.series.path } } : {}),
        };
      }
      return null;
    },

    /**
     * Every codex entry of the book (archived ones too, flagged), for the Codex page: cards and inspector in one answer. Read from the
     * files (the graph from the index when it is readable, else from the files), so the answer is the same with or without an index.
     * { entries: [{ id, slug, type, name, status, role, aliases, fields, image, image_url, first_appearance, path, archived, updated_at,
     *   sections: [{ heading, text, markdown }], appears_in: [{ scene_id, title, position, rel, kind }], related: [{ id, name, as, direction }],
     *   problems: [{ code, severity, location, message }] }], chapters: [{ chapter, label, scene_ids }] } or null for an unknown book.
     * `appears_in` has one row per scene (explicit when any explicit edge exists), explicit first, then manuscript order.
     */
    async listCodexEntries(bookId) {
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return null;
      const g = await graphOf(bookId, result);
      const scenes = new Map(book.order.map((/** @type {any} */ s) => [s.id, s]));
      const nameOf = new Map((g?.graph.nodes ?? []).map((n) => [n.id, n.name]));
      const edges = g?.graph.edges ?? [];
      const chapters = [];
      for (const s of book.order) {
        let c = chapters.find((x) => x.chapter === s.chapter);
        if (!c) chapters.push((c = { chapter: s.chapter, label: s.chapter_label, scene_ids: [] }));
        c.scene_ids.push(s.id);
      }
      chapters.sort((a, b) => a.chapter - b.chapter);
      const entries = [];
      const sharedWorld = extractShared(result, book.path);
      const series = sharedWorld ? { id: sharedWorld.series.id, slug: sharedWorld.series.slug, title: sharedWorld.series.title, path: sharedWorld.series.path } : null;
      const seriesDocs = new Set(sharedWorld?.docs ?? []);
      const universe = sharedWorld?.universe ? { id: sharedWorld.universe.id, slug: sharedWorld.universe.slug, title: sharedWorld.universe.title, path: sharedWorld.universe.path } : null;
      const universeDocs = new Set(sharedWorld?.universe?.docs ?? []);
      for (const doc of [...extractDocs(result, book.path), ...(sharedWorld?.docs ?? []), ...(sharedWorld?.universe?.docs ?? [])]) {
        if (doc.kind !== 'entry' || typeof doc.fm.id !== 'string') continue;
        const inUniverse = universeDocs.has(doc);
        const isShared = seriesDocs.has(doc) || inUniverse;
        const id = doc.fm.id;
        /** @type {Map<string, any>} */
        const byScene = new Map();
        const related = [];
        if (!doc.archived) {
          for (const e of edges) {
            const scene = e.to === id ? scenes.get(e.from) : null;
            if (scene) {
              const row = byScene.get(scene.id) ?? { scene_id: scene.id, title: scene.title, position: scene.position, rel: e.rel, kind: e.kind };
              if (e.kind === 'explicit' && row.kind !== 'explicit') Object.assign(row, { rel: e.rel, kind: 'explicit' });
              byScene.set(scene.id, row);
            }
            if (e.rel !== 'related') continue;
            if (e.from === id) related.push({ id: e.to, name: nameOf.get(e.to) ?? null, as: e.label ?? null, direction: 'out' });
            else if (e.to === id) related.push({ id: e.from, name: nameOf.get(e.from) ?? null, as: e.label ?? null, direction: 'in' });
          }
        }
        const appearsIn = [...byScene.values()].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'explicit' ? -1 : 1) || a.position - b.position);
        const image = str(doc.fm.image);
        // a shared entry's images are files of its series (or universe) folder
        const home = inUniverse ? (universe?.path ?? null) : isShared ? (series?.path ?? null) : book.path;
        const c = home === null ? { state: 'none' } : await resolveCover(home, image);
        const st = await stat(abs(doc.file)).catch(() => null);
        const ai = aiOwnership(await readFile(abs(doc.file), 'utf8').catch(() => null));
        entries.push({
          ...(isShared && !inUniverse && series ? { shared: true, scope: 'series', series: { slug: series.slug, title: series.title } } : {}),
          ...(inUniverse && universe ? { shared: true, scope: 'universe', universe: { slug: universe.slug, title: universe.title } } : {}),
          ...(labelsOfDoc(doc.fm).length > 0 ? { labels: labelsOfDoc(doc.fm) } : {}),
          id,
          slug: str(doc.fm.slug),
          type: str(doc.fm.type),
          name: str(doc.fm.name),
          status: str(doc.fm.status),
          role: str(doc.fm.role),
          aliases: Array.isArray(doc.fm.aliases) ? doc.fm.aliases.filter((a) => typeof a === 'string') : [],
          fields: doc.fm.fields && typeof doc.fm.fields === 'object' && !Array.isArray(doc.fm.fields) ? doc.fm.fields : {},
          image,
          image_url: c.state === 'image' ? `/api/books/${encodeURIComponent(bookId)}/entries/${encodeURIComponent(id)}/image?v=${(await coverSha(c)).slice(0, 8)}` : null,
          // the gallery: each image with the address that serves it (a shared entry's files are in its series or universe folder: the entry's image route serves them)
          images: (Array.isArray(doc.fm.images) ? doc.fm.images : [])
            .filter((im) => im && typeof im.path === 'string' && im.path !== '')
            .map((im) => ({
              path: im.path,
              ...(typeof im.caption === 'string' && im.caption !== '' ? { caption: im.caption } : {}),
              url: isShared ? `/api/books/${encodeURIComponent(bookId)}/entries/${encodeURIComponent(id)}/image?path=${encodeURIComponent(im.path)}` : `/api/books/${encodeURIComponent(bookId)}/attachments?path=${encodeURIComponent(im.path)}`,
            })),
          first_appearance: str(doc.fm.first_appearance),
          // v3 Phase 9 M3: canon level, confirmed facts and named states (malformed items are left out; the validator reports them)
          canon_level: ['primary', 'secondary', 'tentative'].includes(doc.fm.canon_level) ? doc.fm.canon_level : null,
          facts: (Array.isArray(doc.fm.facts) ? doc.fm.facts : []).filter((f) => f && typeof f.text === 'string').map((f) => (typeof f.scene === 'string' ? { text: f.text, scene: f.scene } : { text: f.text })),
          states: (Array.isArray(doc.fm.states) ? doc.fm.states : []).filter((st) => st && typeof st.name === 'string').map((st) => ({ name: st.name, ...(typeof st.from === 'string' ? { from: st.from } : {}), ...(typeof st.to === 'string' ? { to: st.to } : {}), ...(typeof st.note === 'string' ? { note: st.note } : {}) })),
          path: doc.file,
          ...ai,
          archived: doc.archived,
          updated_at: st ? new Date(st.mtimeMs).toISOString() : null,
          sections: entrySections(doc.body, { markdown: true }),
          appears_in: appearsIn,
          related,
          problems: result.diagnostics.filter((d) => d.file === doc.file && (d.severity === 'error' || d.severity === 'warning')).map((d) => ({ code: d.code, severity: d.severity, location: d.location, message: d.message })),
        });
      }
      entries.sort((a, b) => cmp((a.name ?? '').toLowerCase(), (b.name ?? '').toLowerCase()) || cmp(a.id, b.id));
      return { entries, chapters, ...(series ? { series } : {}), ...(universe ? { universe } : {}) };
    },

    /**
     * Everything the Board, Outline, Threads and Matrix views draw, read from the files (the same answer with or without an index):
     * { threads: [{ id, slug, title, kind, status, setup, develop, payoff, characters, path, sha256, previous_slugs, problems }],
     *   scenes: [{ id, title, position, act, chapter, sequence, status, pov, summary, plot_threads, word_count, path, sha256 }] }.
     * `setup`, `develop` and `payoff` hold the scene ids that resolve to a live scene, in file order; `plot_threads` of a scene holds the ids of the threads it
     * names (by id, slug or previous slug; a name nothing resolves is left out). Scenes are in book order. Threads are by title. Null for an unknown book.
     */
    async listThreads(bookId) {
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return null;
      const loaded = await loadScenes(book.order);
      const sceneIds = new Set(book.order.map((/** @type {any} */ s) => s.id));
      const docs = extractDocs(result, book.path).filter((d) => d.kind === 'thread' && !d.archived && typeof d.fm.id === 'string');
      const ids = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
      const threads = [];
      for (const doc of docs) {
        const file = await readParsed(abs(doc.file));
        threads.push({
          id: doc.fm.id,
          slug: str(doc.fm.slug),
          title: str(doc.fm.title),
          kind: str(doc.fm.kind),
          status: str(doc.fm.status),
          setup: ids(doc.fm.setup).filter((x) => sceneIds.has(x)),
          develop: ids(doc.fm.develop).filter((x) => sceneIds.has(x)),
          payoff: ids(doc.fm.payoff).filter((x) => sceneIds.has(x)),
          characters: ids(doc.fm.characters),
          previous_slugs: ids(doc.fm.previous_slugs),
          path: doc.file,
          sha256: file?.sha256 ?? null,
          ...aiOwnership(file?.text),
          problems: result.diagnostics.filter((d) => d.file === doc.file && (d.severity === 'error' || d.severity === 'warning')).map((d) => ({ code: d.code, severity: d.severity, location: d.location, message: d.message })),
        });
      }
      threads.sort((a, b) => cmp((a.title ?? '').toLowerCase(), (b.title ?? '').toLowerCase()) || cmp(a.id, b.id));
      const threadOf = (ref) => threads.find((t) => t.id === ref || t.slug === ref) ?? threads.find((t) => t.previous_slugs.includes(ref)) ?? null;
      const scenes = loaded.map(({ summary, fm, sha256 }) => ({
        ...summary,
        summary: str(fm.summary) ?? '',
        plot_threads: [...new Set(ids(fm.plot_threads).map((ref) => threadOf(ref)?.id).filter((x) => typeof x === 'string'))],
        sha256,
      }));
      // the labels the book and its series define (M07-J01): the Board and the Outline draw chips and filter by them
      const defs = await labelDefinitions(result, book);
      return { threads, scenes, ...(defs.length > 0 ? { labels: defs } : {}) };
    },

    /** One thread with its text: the thread of `listThreads` plus `body` (the text after the front matter, exactly as on disk). `ref` is the id or slug. Null if there is none. */
    async getThread(bookId, ref) {
      if (typeof ref !== 'string' || ref === '') return null;
      const all = await repository.listThreads(bookId);
      const thread = all?.threads.find((t) => t.id === ref || t.slug === ref);
      if (!thread) return null;
      const file = await readParsed(abs(thread.path));
      return file ? { ...thread, body: file.body, sha256: file.sha256 } : null;
    },

    /** The image an entry's `image` field points at (only a supported image under assets/ is ever served), like getCover. Null if there is none; `{ error: 'too_large' }` for an image over the size cap (as for covers). */
    async getEntryImage(bookId, ref, { path: wanted = null } = {}) {
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book || typeof ref !== 'string') return null;
      const hit = (/** @type {any} */ d) => d.kind === 'entry' && (d.fm.id === ref || (!d.archived && d.fm.slug === ref));
      // the book's own entry wins; then its series' shared entry; then its universe's (the same order links resolve in). Each serves files of its own folder.
      const shared = extractShared(result, book.path);
      let doc = extractDocs(result, book.path).find(hit);
      let home = book.path;
      if (!doc && shared) {
        doc = shared.docs.find(hit);
        home = shared.series.path;
        if (!doc && shared.universe) {
          doc = shared.universe.docs.find(hit);
          home = shared.universe.path;
        }
      }
      if (!doc) return null;
      // `path`: one of the entry's gallery images (only a path the entry lists is ever served); else its portrait
      const listed = Array.isArray(doc.fm.images) ? doc.fm.images.map((/** @type {any} */ im) => str(im?.path)).filter(Boolean) : [];
      const image = wanted === null ? str(doc.fm.image) : listed.includes(wanted) ? wanted : null;
      if (image === null) return null;
      const c = await resolveCover(home, image);
      if (c.state === 'image') return readCover(c);
      // same rule as the cover: a supported image over the size cap is reported as too_large
      const big = c.state === 'unsupported' && COVER_TYPES[path.posix.extname(image.replace(/\\/g, '/')).toLowerCase()];
      return big ? await oversized(home, image) : null;
    },

    async getContinuity(bookId, opts = {}) {
      const book = await bookById(bookId);
      return book ? checkContinuity(abs(book.path), opts) : null;
    },

    async getContinuitySettings(bookId) {
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return null;
      const doc = extractDocs(result, book.path).find((d) => d.kind === 'continuity-settings' && !d.archived);
      return { exists: Boolean(doc), file: doc ? doc.rel : 'planning/continuity/settings.md', ...readSettings(doc?.fm) };
    },

    async continuityBooks() {
      return (await readValidate()).books.filter((/** @type {any} */ b) => b.id).map((/** @type {any} */ b) => ({ id: b.id, slug: b.slug, path: b.path, title: b.title }));
    },

    async getDiagnostics(bookId) {
      const result = await readValidate();
      if (bookId === undefined) return result.diagnostics;
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return [];
      const own = forBook(result.diagnostics, book.path);
      // the shared entries' own problems (M07-J01): shown in the problems list of every book of the series, badged "Series"
      const world = extractShared(result, book.path);
      const series = world?.series;
      if (!series) return own;
      const at = series.path === '' ? '' : `${series.path}/`;
      const shared = result.diagnostics
        .filter((d) => d.file === `${at}series.md` || d.file.startsWith(`${at}codex/`) || d.file.startsWith(`${at}archive/`))
        .map((d) => ({ ...d, scope: 'series', series: series.slug }));
      // v3 Phase 9 M6: the universe's own problems, badged "Universe", in every book of every member series
      const up = world.universe;
      const uat = up ? `${up.path}/` : null;
      const fromUniverse = uat === null ? [] : result.diagnostics
        .filter((d) => d.file === `${uat}universe.md` || d.file.startsWith(`${uat}codex/`) || d.file.startsWith(`${uat}archive/`))
        .map((d) => ({ ...d, scope: 'universe', universe: up.slug }));
      return [...own, ...shared, ...fromUniverse];
    },
  };
  // Act titles and scene-less acts / chapters come from act.md / chapter.md (FORMAT-v1 4.5: metadata without
  // scenes is shown empty). Added here, after either read path, so the index and the files agree.
  const getBookRaw = repository.getBook;
  repository.getBook = async (bookId) => {
    const detail = await getBookRaw(bookId);
    if (!detail) return detail;
    const manuscript = detail.path ? `${detail.path}/manuscript` : 'manuscript';
    const metaActs = new Map();
    /** @type {{ n: number, act: number | null, label: string | null, title: string | null }[]} */
    const metaChapters = [];
    const dirs = async (rel) => {
      try {
        return (await readdir(abs(rel), { withFileTypes: true })).filter((e) => e.isDirectory() && !e.name.startsWith('.')).map((e) => e.name).sort();
      } catch {
        return [];
      }
    };
    for (const a of await dirs(manuscript)) {
      const actFm = (await readParsed(abs(`${manuscript}/${a}/act.md`)))?.fm;
      const folderAct = /^act-(\d+)(?:-|$)/.exec(a);
      const actNum = Number.isInteger(actFm?.act) && actFm.act >= 0 ? actFm.act : folderAct ? Number(folderAct[1]) : null;
      if (actFm && Number.isInteger(actFm.act) && actFm.act >= 0 && !metaActs.has(actFm.act)) metaActs.set(actFm.act, str(actFm.title));
      for (const c of await dirs(`${manuscript}/${a}`)) {
        const fm = (await readParsed(abs(`${manuscript}/${a}/${c}/chapter.md`)))?.fm;
        if (fm && Number.isInteger(fm.chapter) && fm.chapter >= 0 && !metaChapters.some((m) => m.n === fm.chapter)) {
          metaChapters.push({ n: fm.chapter, act: actNum, label: str(fm.label) || null, title: str(fm.title) });
        }
      }
    }
    const actLabel = (n) => (n === 0 ? 'Front Matter' : `Act ${n}`);
    const chapterLabel = (n) => (n === 0 ? 'Prologue' : `Chapter ${n}`);
    for (const [n, title] of metaActs) {
      if (!detail.acts.some((a) => a.act === n)) detail.acts.push({ act: n, label: actLabel(n), chapters: [], title });
    }
    for (const act of detail.acts) act.title = metaActs.get(act.act) ?? null;
    for (const m of metaChapters) {
      if (detail.acts.some((a) => a.chapters.some((c) => c.chapter === m.n)) || m.act === null) continue;
      let act = detail.acts.find((a) => a.act === m.act);
      if (!act) {
        act = { act: m.act, label: actLabel(m.act), chapters: [], title: metaActs.get(m.act) ?? null };
        detail.acts.push(act);
      }
      act.chapters.push({ chapter: m.n, label: m.label ?? chapterLabel(m.n), title: m.title, scenes: [] });
    }
    detail.acts.sort((a, b) => a.act - b.act);
    for (const act of detail.acts) act.chapters.sort((a, b) => a.chapter - b.chapter);
    return detail;
  };
  Object.assign(repository, createTimelineReads({
    root,
    readValidate,
    bookPathOf: (bookId) => manager.pathOf(bookId),
    async readFileAt(libRel) {
      try {
        const [bytes, st] = await Promise.all([readFile(abs(libRel)), stat(abs(libRel))]);
        return { bytes, mtimeMs: st.mtimeMs };
      } catch {
        return null;
      }
    },
    /** A file under the book's assets/ folder: its real path must stay inside the real assets/ folder (symlinks included), be a regular file, and be at most 25 MB. */
    async readAssetFile(bookPath, segs) {
      try {
        const real = await realpath(path.join(abs(bookPath), ...segs));
        const assets = await realpath(path.join(abs(bookPath), 'assets'));
        const rel = path.relative(assets, real);
        if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
        const st = await stat(real);
        if (!st.isFile()) return null;
        if (st.size > MAX_ATTACHMENT_BYTES) return { error: 'too_large' };
        return { bytes: await readFile(real) };
      } catch {
        return null;
      }
    },
  }));
  // test hook: the cache itself (not enumerable, so it is not part of the repository's surface)
  Object.defineProperty(repository, '__validateCache', { value: vcache, enumerable: false });
  Object.assign(repository, createWriteMethods({ root, getScene: (b, s) => repository.getScene(b, s), afterWrite: (p) => manager.afterWrite(p), reconcile: (p) => manager.reconcile(p, 'write', { full: true }), reconcileChanged: (p) => manager.reconcile(p, 'write'), activity, now: options.clock, receipts, readValidate }));
  // M07-J01b: shared worlds, labels, link targets and templates. Wraps the entry writes (a shared entry is written in the series folder).
  Object.assign(
    repository,
    createWorldMethods({
      root,
      repository,
      readValidate,
      reconcile: (p) => manager.reconcile(p, 'write', { full: true }),
      afterWrite: (p) => manager.afterWrite(p),
      libraryKind: () => createProbe.libraryKind(),
      exists: (rel) => createProbe.exists(rel),
      async readDoc(libRel) {
        const { doc } = await loadDoc(abs(libRel), libRel, libRel, noop);
        return doc ?? null;
      },
    }),
  );
  // v3 Phase 9 M6 (ADR 0014): universes (list, create, retitle, which series belong). Universe entry writes are in the world methods above.
  Object.assign(
    repository,
    createUniverseMethods({
      root,
      readValidate,
      reconcile: (p) => manager.reconcile(p, 'write', { full: true }),
      afterWrite: (p) => manager.afterWrite(p),
      libraryKind: () => createProbe.libraryKind(),
      seriesSlugs: async () => (await seriesList()).map((s) => s.slug),
      rescan: () => watcher.rescan(),
    }),
  );
  // M07-J02: goals and session rows, revision tasks, the Insights numbers
  const reconcileBook = (p) => manager.reconcile(p, 'write', { full: true });
  Object.assign(repository, createGoalMethods({ root, activity, afterWrite: (p) => manager.afterWrite(p), reconcile: reconcileBook }));
  Object.assign(repository, createTaskMethods({ root, afterWrite: (p) => manager.afterWrite(p), reconcile: reconcileBook, now: options.clock, readValidate }));
  Object.assign(repository, createPassMethods({ root, afterWrite: (p) => manager.afterWrite(p), reconcile: reconcileBook, now: options.clock, readValidate })); // v3 Phase 9 M2
  Object.assign(repository, createDecisionMethods({ root, afterWrite: (p) => manager.afterWrite(p), reconcile: reconcileBook, now: options.clock })); // v3 Phase 9 M3
  Object.assign(repository, createEditionMethods({ root, afterWrite: (p) => manager.afterWrite(p), reconcile: reconcileBook, now: options.clock })); // v3 Phase 9 M4 (ADR 0012)
  Object.assign(repository, createLedgerMethods({ repository, readValidate, activity })); // M12 W3: ledgers, chapter cast, knowledge and state events, AI words
  Object.assign(repository, createContextMethods({ repository })); // M12 W6: the chapter context pack (reads only; every repository method it uses is on `repository` by the time it runs)
  Object.assign(repository, createInsightReads({ root, manager, readValidate, activity, now: options.clock }));
  // M09-J01: canvases (planning/canvases/*.canvas). Read from the files on every call; this module lists and reads for them.
  /** A file under the library root (its real path stays inside it, a regular file), or null. */
  const readFileInRoot = async (libRel) => {
    try {
      const real = await realpath(abs(libRel));
      const rel = path.relative(await realpath(root), real);
      if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
      const [bytes, st] = await Promise.all([readFile(real), stat(real)]);
      return st.isFile() ? { bytes, mtimeMs: st.mtimeMs } : null;
    } catch {
      return null;
    }
  };
  Object.assign(
    repository,
    createCanvasMethods({
      root,
      readValidate,
      afterWrite: (p) => manager.afterWrite(p),
      async listDir(libRel) {
        try {
          return (await readdir(abs(libRel), { withFileTypes: true })).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name).sort();
        } catch {
          return [];
        }
      },
      readFileAt: readFileInRoot,
    }),
  );
  // v3 Phase 3: compact summaries for StoryRefs (GET /api/books/:b/refs). Reads only.
  Object.assign(repository, createRefMethods({ readValidate, readFileAt: readFileInRoot }));
  // v3 Phase 9 M5 (ADR 0013): the per-book activity feed, computed from receipts (titles from resolveRefs).
  repository.listActivityFeed = (bookId, opts) => receipts.listActivityFeed(bookId, opts, repository.resolveRefs);
  // M12 W2: workspace docs (planning/workspace, planning/state, planning/development). Read from the validated documents and the files on every call.
  Object.assign(
    repository,
    createWorkspaceMethods({
      root,
      readValidate,
      afterWrite: (p) => manager.afterWrite(p),
      async readFileAt(libRel) {
        try {
          const real = await realpath(abs(libRel));
          const rel = path.relative(await realpath(root), real);
          if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
          const [bytes, st] = await Promise.all([readFile(real), stat(real)]);
          return st.isFile() ? { bytes, mtimeMs: st.mtimeMs } : null;
        } catch {
          return null;
        }
      },
    }),
  );
  // Story Planner M1: links, scene plans and the flow projection (planning/links, planning/scene-plans). Read from the validated documents on every call.
  Object.assign(
    repository,
    createPlannerMethods({
      root,
      readValidate,
      async readSceneSummaries(order) {
        return (await loadScenes(order)).map(({ fm }) => str(fm.summary));
      },
      async readFileAt(libRel) {
        try {
          const real = await realpath(abs(libRel));
          const rel = path.relative(await realpath(root), real);
          if (rel === '' || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) return null;
          const [bytes, st] = await Promise.all([readFile(real), stat(real)]);
          return st.isFile() ? { bytes, mtimeMs: st.mtimeMs } : null;
        } catch {
          return null;
        }
      },
    }),
  );
  // V3 Phase 6: the series timeline, shared entry usage and canon snapshots (series-wide reads; snapshot writes go through the series store)
  Object.assign(
    repository,
    createSeriesMethods({
      root,
      readValidate,
      repository,
      now: options.clock,
      async listDir(libRel) {
        try {
          return (await readdir(abs(libRel), { withFileTypes: true })).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name).sort();
        } catch {
          return [];
        }
      },
      readFileAt: readFileInRoot,
    }),
  );
  return repository;
}
