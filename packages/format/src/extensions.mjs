// Extension manifests (V3-P7): `<library>/_extensions/<slug>/extension.md`. A manifest is declarative: it can only arrange or restyle what StoryForge
// already has (modes made of built-in views, colour themes, panel layouts). It contributes nothing until the owner approves it (the server's approval store).
// StoryForge never runs extension code. Parsing is pure; loadExtensions reads the folder (read-only). `_extensions/` is not a book: the scanner skips it.
import { createHash } from 'node:crypto';
import { readFile } from './library-fs.mjs';
import path from 'node:path';
import { isDirectory, isFile, listDirs } from './fs.mjs';
import { isValidId, isValidSlug } from './ids.mjs';
import { parseText } from './frontmatter.mjs';
import { customLayoutProblems, customThemeProblems } from './preferences.mjs';

export const EXTENSION_SCHEMA = 'storyforge.extension/v1';
/** The extension API major version this StoryForge reads. A manifest that targets a larger one gets W316 and cannot be loaded. */
export const EXTENSION_API_MAJOR = 1;
/** The view keys of the built-in modes (apps/web/src/platform/mode-registry.js MODES); a test in apps/web keeps this list equal to the registry. */
export const BUILTIN_VIEW_KEYS = Object.freeze([
  'overview', 'insights',
  'studio', 'notes', 'ideas', 'workspace',
  'codex', 'shared', 'places', 'graph',
  'structure', 'plan', 'board', 'outline', 'threads', 'timeline', 'series',
  'manuscript',
  'queue', 'continuity', 'style', 'tasks',
  'preflight', 'interior',
]);
/** The icons a mode may use (the web's MODE_ICONS: the ones the built-in modes and tools already use). */
export const EXTENSION_MODE_ICONS = Object.freeze(['home', 'bulb', 'globe', 'layers', 'pen', 'check', 'upload', 'notes', 'search', 'tasks', 'timeline', 'spark']);
export const MAX_EXTENSION_MODES = 6;
export const MAX_EXTENSION_THEMES = 5;
export const MAX_EXTENSION_LAYOUTS = 5;
export const MAX_MODE_VIEWS = 8;
const MODE_KEYS = ['id', 'label', 'icon', 'views'];
const CONTRIBUTION_KINDS = ['modes', 'themes', 'layouts'];
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const isMap = (/** @type {unknown} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Parse and check one manifest's text.
 * @param {string} text the file as read
 * @param {string} [folder] the folder name the manifest sits in: `extension` must equal it
 * @returns {{ ok: boolean, item: any, problems: { code: string, location: string, message: string }[] }}
 */
export function parseExtensionManifest(text, folder) {
  /** @type {{ code: string, location: string, message: string }[]} */
  const problems = [];
  const bad = (/** @type {string} */ location, /** @type {string} */ message, code = 'E102') => problems.push({ code, location, message });
  const parsed = parseText(text);
  if (parsed.status === 'error') return { ok: false, item: null, problems: [{ code: parsed.error.code, location: '', message: parsed.error.message }] };
  const fm = parsed.fm ?? {};
  if (fm.schema !== EXTENSION_SCHEMA) bad('schema', `schema must be ${EXTENSION_SCHEMA}`);
  if (!isValidId(fm.id, 'note')) bad('id', 'id must be note_ followed by a 26-character ULID');
  if (!isValidSlug(fm.extension)) bad('extension', 'extension must be a valid slug (a-z, 0-9, single hyphens)');
  else if (folder !== undefined && fm.extension !== folder) bad('extension', `extension must equal the folder name (${folder})`);
  if (typeof fm.name !== 'string' || fm.name.trim() === '') bad('name', 'name must be a non-empty string');
  if (typeof fm.version !== 'string' || !SEMVER_RE.test(fm.version)) bad('version', 'version must be a semantic version such as 1.2.0');
  if (!Number.isInteger(fm.api) || fm.api < 1) bad('api', 'api must be a whole number, 1 or more (the extension API major version it targets)');
  if (fm.description !== undefined && (typeof fm.description !== 'string' || fm.description.length > 200)) bad('description', 'description must be a string of at most 200 characters');

  /** @type {{ modes: { id: string, label: string, icon: string, views: string[] }[], themes: Record<string, any>, layouts: Record<string, any> }} */
  const contributes = { modes: [], themes: {}, layouts: {} };
  if (fm.contributes === undefined || fm.contributes === null) {
    /* nothing contributed: valid, if pointless */
  } else if (!isMap(fm.contributes)) bad('contributes', 'contributes must be a mapping (modes, themes, layouts)');
  else {
    for (const k of Object.keys(fm.contributes)) if (!CONTRIBUTION_KINDS.includes(k)) bad(`contributes.${k}`, `unknown contribution ${k} (an extension can contribute: ${CONTRIBUTION_KINDS.join(', ')})`);
    const { modes, themes, layouts } = fm.contributes;
    if (modes !== undefined && modes !== null) {
      if (!Array.isArray(modes)) bad('contributes.modes', 'modes must be a list');
      else {
        if (modes.length > MAX_EXTENSION_MODES) bad('contributes.modes', `at most ${MAX_EXTENSION_MODES} modes`);
        const seen = new Set();
        modes.forEach((m, i) => {
          const at = `contributes.modes[${i}]`;
          if (!isMap(m)) return bad(at, `a mode is a mapping (${MODE_KEYS.join(', ')})`);
          let ok = true;
          for (const k of Object.keys(m)) if (!MODE_KEYS.includes(k)) { bad(`${at}.${k}`, `unknown mode setting ${k}`); ok = false; }
          if (!isValidSlug(m.id)) { bad(`${at}.id`, 'a mode id is a valid slug (a-z, 0-9, single hyphens)'); ok = false; }
          else if (seen.has(m.id)) { bad(`${at}.id`, `mode ${m.id} is listed twice`); ok = false; }
          else seen.add(m.id);
          if (typeof m.label !== 'string' || m.label.trim() === '' || m.label.length > 40) { bad(`${at}.label`, 'a mode label is 1 to 40 characters'); ok = false; }
          if (!EXTENSION_MODE_ICONS.includes(m.icon)) { bad(`${at}.icon`, `icon must be one of ${EXTENSION_MODE_ICONS.join(', ')}`); ok = false; }
          if (!Array.isArray(m.views) || m.views.length < 1 || m.views.length > MAX_MODE_VIEWS) { bad(`${at}.views`, `views is a list of 1 to ${MAX_MODE_VIEWS} built-in view keys`); ok = false; }
          else {
            const keys = new Set();
            m.views.forEach((v, j) => {
              if (!BUILTIN_VIEW_KEYS.includes(v)) { bad(`${at}.views[${j}]`, `unknown view ${JSON.stringify(v)} (views: ${BUILTIN_VIEW_KEYS.join(', ')}); a mode can only use views StoryForge already has`); ok = false; }
              else if (keys.has(v)) { bad(`${at}.views[${j}]`, `view ${v} is listed twice`); ok = false; }
              else keys.add(v);
            });
          }
          if (ok) contributes.modes.push({ id: m.id, label: m.label, icon: m.icon, views: [...m.views] });
        });
      }
    }
    if (themes !== undefined && themes !== null) {
      if (!isMap(themes)) bad('contributes.themes', 'themes must be an object of theme name to colours');
      else {
        if (Object.keys(themes).length > MAX_EXTENSION_THEMES) bad('contributes.themes', `at most ${MAX_EXTENSION_THEMES} themes`);
        for (const [name, tokens] of Object.entries(themes)) {
          const own = customThemeProblems(name, tokens, 'contributes.themes');
          for (const p of own) bad(p.location, p.message);
          if (own.length === 0) contributes.themes[name] = { ...tokens };
        }
      }
    }
    if (layouts !== undefined && layouts !== null) {
      if (!isMap(layouts)) bad('contributes.layouts', 'layouts must be an object of layout name to layout');
      else {
        if (Object.keys(layouts).length > MAX_EXTENSION_LAYOUTS) bad('contributes.layouts', `at most ${MAX_EXTENSION_LAYOUTS} layouts`);
        for (const [name, layout] of Object.entries(layouts)) {
          const own = customLayoutProblems(name, layout, 'contributes.layouts');
          for (const p of own) bad(p.location, p.message);
          if (own.length === 0) contributes.layouts[name] = structuredClone(layout);
        }
      }
    }
  }
  if (Number.isInteger(fm.api) && fm.api > EXTENSION_API_MAJOR) problems.push({ code: 'W316', location: 'api', message: `this extension needs API ${fm.api}; this StoryForge reads API ${EXTENSION_API_MAJOR} (needs a newer StoryForge)` });
  const item = {
    schema: EXTENSION_SCHEMA,
    id: typeof fm.id === 'string' ? fm.id : null,
    extension: typeof fm.extension === 'string' ? fm.extension : null,
    name: typeof fm.name === 'string' ? fm.name : null,
    version: typeof fm.version === 'string' ? fm.version : null,
    api: Number.isInteger(fm.api) ? fm.api : null,
    description: typeof fm.description === 'string' ? fm.description : '',
    contributes,
    body: parsed.body.trim(),
  };
  // W316 is a warning, but an extension that targets a newer API cannot be loaded (contract section 2), so it is not ok
  return { ok: !problems.some((p) => p.code[0] === 'E' || p.code === 'W316'), item, problems };
}

/**
 * Read `<library>/_extensions/`: every manifest with its problems (never an exception). `diagnostics` are shaped like the validator's, `file` library-relative.
 * Each extension has `path`, `folder`, `problems`, `ok` (loadable: no E-problem and no W316) and `manifest_sha256` (of the exact bytes of extension.md; null when there is no file).
 * @param {string} libraryRoot absolute
 * @returns {Promise<{ extensions: any[], diagnostics: { code: string, file: string, location: string, message: string }[] }>}
 */
export async function loadExtensions(libraryRoot) {
  const dir = path.join(libraryRoot, '_extensions');
  /** @type {{ code: string, file: string, location: string, message: string }[]} */
  const diagnostics = [];
  /** @type {any[]} */
  const extensions = [];
  if (!(await isDirectory(dir))) return { extensions, diagnostics };
  /** @type {Map<string, string>} */
  const slugs = new Map();
  /** @type {Map<string, string>} */
  const ids = new Map();
  for (const name of await listDirs(dir)) {
    const rel = `_extensions/${name}/extension.md`;
    const abs = path.join(dir, name, 'extension.md');
    if (!(await isFile(abs))) {
      diagnostics.push({ code: 'E102', file: rel, location: '', message: 'an extension folder needs an extension.md' });
      continue;
    }
    const bytes = await readFile(abs);
    const r = parseExtensionManifest(bytes.toString('utf8'), name);
    const mine = r.problems.map((p) => ({ ...p }));
    if (r.item?.extension && slugs.has(r.item.extension)) mine.push({ code: 'E102', location: 'extension', message: `extension ${r.item.extension} is also named by ${slugs.get(r.item.extension)}` });
    else if (r.item?.extension) slugs.set(r.item.extension, rel);
    if (r.item?.id && ids.has(r.item.id)) mine.push({ code: 'E102', location: 'id', message: `id ${r.item.id} is also used by ${ids.get(r.item.id)}` });
    else if (r.item?.id) ids.set(r.item.id, rel);
    for (const p of mine) diagnostics.push({ code: p.code, file: rel, location: p.location, message: p.message });
    // a file that cannot be parsed at all is still listed (as invalid, named by its folder) so the owner can see what is wrong
    const item = r.item ?? { schema: null, id: null, extension: null, name: null, version: null, api: null, description: '', contributes: { modes: [], themes: {}, layouts: {} }, body: '' };
    extensions.push({ ...item, path: rel, folder: name, problems: mine, ok: !mine.some((p) => p.code[0] === 'E' || p.code === 'W316'), manifest_sha256: createHash('sha256').update(bytes).digest('hex') });
  }
  return { extensions, diagnostics };
}

/**
 * The validator's hook for a library root: the shape of every manifest in `_extensions/` (E102, W316).
 * @param {string} libraryRoot @param {(code: string, file: string, loc: string, msg: string) => void} add
 */
export async function checkExtensions(libraryRoot, add) {
  for (const d of (await loadExtensions(libraryRoot)).diagnostics) add(d.code, d.file, d.location, d.message);
}
