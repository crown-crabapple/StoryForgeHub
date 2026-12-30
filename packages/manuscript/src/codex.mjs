// Codex commands (M04-J02): new entry, entry fields, change slug, archive / restore, new type. Every one has a dry run,
// goes through the store (one batch, one opId), is refused when it would add a validation error, and never deletes.
// Front matter is edited by lines: a scalar line through editFrontMatterLine, a list / map key by replacing only that
// key's own lines. YAML is never re-serialised.
import path from 'node:path';
import { openStore } from '@storyforge/store';
import { loadBook, loadSeries, loadUniverse } from './book.mjs';
import { editFrontMatterLine, formatYamlText, frontMatterRange, removeFrontMatterLine } from './frontmatter.mjs';
import { fail, finish, guarded, readBytes } from './ops.mjs';
import { sha256, SLUG_RE, slugify, ulid } from './util.mjs';

export const ENTRY_STATUSES = ['seed', 'sketch', 'canon'];
const BUILTIN_FOLDERS = { character: 'characters', location: 'locations', faction: 'factions', object: 'objects', lore: 'lore', rule: 'rules' };
const TYPE_RE = /^[a-z]+$/;
const CONTROL_RE = new RegExp(`[\x00-\x1f\x7f\x85${String.fromCharCode(0x2028, 0x2029)}]`);
const isText = (v) => typeof v === 'string' && !CONTROL_RE.test(v);
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const SCENE_REF_RE = /^scene_[0-9A-HJKMNP-TV-Z]{26}$/;
const RESERVED = new Set(['true', 'false', 'null', 'yes', 'no', 'on', 'off', 'y', 'n']);
/** UTF-8 text as the latin1 string form used for byte-exact splicing. */
const l1 = (t) => Buffer.from(t, 'utf8').toString('latin1');

/** The folder under codex/ for a type: the built-in folder, else "<type>s". @param {string} type */
export const entryFolder = (type) => BUILTIN_FOLDERS[type] ?? `${type}s`;

// ------------------------------------------------------------------ YAML text for the blocks we write

/** A field label as a YAML key: plain when it is a simple phrase, else double-quoted. */
function formatKey(label) {
  if (/^[A-Za-z][A-Za-z0-9 _-]*$/.test(label) && label === label.trim() && !RESERVED.has(label.toLowerCase())) return label;
  return `"${label.replace(/[\\"]/g, (c) => `\\${c}`)}"`;
}

/**
 * A field value: a number or boolean plain, a string through formatYamlText, a list of strings (a `list` field) as a flow list. Null for an unwritable value.
 */
function formatScalar(v) {
  if (Array.isArray(v)) return v.length <= 100 && v.every((i) => isText(i) && i.trim() !== '' && i.length <= 300) ? `[${v.map((i) => formatYamlText(i, { flow: true })).join(', ')}]` : null;
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'number') return Number.isFinite(v) && /^-?\d+(\.\d+)?$/.test(String(v)) ? String(v) : null;
  if (typeof v === 'string' && isText(v)) return v === '' ? '""' : formatYamlText(v);
  return null;
}

export const flowList = (key, items) => [`${key}: [${items.map((i) => formatYamlText(i, { flow: true })).join(', ')}]`];

/** Lines of `fields:` for [{ label, value }]. */
const fieldsLines = (pairs) => (pairs.length === 0 ? ['fields: {}'] : ['fields:', ...pairs.map((p) => `  ${formatKey(p.label)}: ${formatScalar(p.value)}`)]);

/** Lines of `related:` for [{ to, as? }]. */
function relatedLines(items) {
  if (items.length === 0) return ['related: []'];
  const out = ['related:'];
  for (const r of items) {
    out.push(`  - to: ${formatYamlText(r.to)}`);
    if (r.as !== undefined && r.as !== '') out.push(`    as: ${formatYamlText(r.as)}`);
  }
  return out;
}

// ------------------------------------------------------------------ block replacement

/** Lines of a latin1 region as { start, end, text, eol }. */
function splitRegion(region) {
  const out = [];
  let pos = 0;
  while (pos < region.length) {
    const nl = region.indexOf('\n', pos);
    const end = nl < 0 ? region.length : nl + 1;
    const raw = region.slice(pos, end);
    const eol = raw.endsWith('\r\n') ? '\r\n' : raw.endsWith('\n') ? '\n' : '';
    out.push({ start: pos, end, text: raw.slice(0, raw.length - eol.length), eol });
    pos = end;
  }
  return out;
}

const isContinuation = (text) => text === '' || /^[ \t]/.test(text) || text === '-' || text.startsWith('- ');
const withoutQuoted = (s) => s.replace(/"(?:[^"\\]|\\.)*"/g, '""').replace(/'(?:[^']|'')*'/g, "''");

/**
 * Replace (or insert) the whole block of one top-level key with `newLines` (text lines, no terminators). Only that key's own
 * lines change. A block with a comment, anchor, alias, tag or block scalar is refused: REFUSED_UNSIMPLE_FIELD.
 * Absent key: inserted after the block of the first existing `after` key, else at the end of the front matter.
 * @param {Buffer} bytes @param {string} key @param {string[]} newLines @param {{ after?: string[] }} [opts]
 * @returns {{ ok: true, buf: Buffer, changed: boolean } | { ok: false, code: string, field: string, message: string }}
 */
export function replaceFrontMatterBlock(bytes, key, newLines, { after = [] } = {}) {
  const refuse = (message) => ({ ok: false, code: 'REFUSED_UNSIMPLE_FIELD', field: key, message });
  const s = bytes.toString('latin1');
  const range = frontMatterRange(s);
  if (!range) return refuse('the file has no closed front matter');
  const region = s.slice(range.start, range.end);
  const lines = splitRegion(region);
  const eol = region.includes('\r\n') ? '\r\n' : '\n';
  const blockEnd = (i) => {
    let j = i + 1;
    while (j < lines.length && isContinuation(lines[j].text)) j++;
    while (j > i + 1 && lines[j - 1].text.trim() === '') j--;
    return j;
  };
  const text = newLines.map((l) => `${l1(l)}${eol}`).join('');
  const rebuild = (nextRegion) => {
    const out = Buffer.from(s.slice(0, range.start) + nextRegion + s.slice(range.end), 'latin1');
    return { ok: true, buf: out, changed: !out.equals(bytes) };
  };

  const hits = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.text.startsWith(`${key}:`));
  if (hits.length > 1) return refuse(`"${key}" appears more than once`);
  if (hits.length === 1) {
    const i = hits[0].i;
    const j = blockEnd(i);
    const rest = lines[i].text.slice(key.length + 1).trim();
    if (/^[|>&*!]/.test(rest)) return refuse(`"${key}" uses a block scalar, anchor, alias or tag`);
    for (let k = i; k < j; k++) {
      const plain = withoutQuoted(lines[k].text);
      if (/(^|[ \t])#/.test(plain) || /(^|[\s[{,])[&*!]/.test(plain.replace(`${key}:`, ''))) {
        return refuse(`"${key}" has a comment, anchor, alias or tag; edit it in your own editor`);
      }
    }
    const from = lines[i].start;
    const to = lines[j - 1].end;
    const lastHadEol = lines[j - 1].eol !== '';
    return rebuild(region.slice(0, from) + (lastHadEol ? text : text.replace(/(\r?\n)$/, '')) + region.slice(to));
  }
  for (const a of after) {
    const at = lines.findIndex((l) => l.text.startsWith(`${a}:`));
    if (at < 0) continue;
    const j = blockEnd(at);
    const end = lines[j - 1].end;
    const lead = lines[j - 1].eol === '' ? eol : '';
    return rebuild(region.slice(0, end) + lead + text + region.slice(end));
  }
  const lead = region === '' || region.endsWith('\n') ? '' : eol;
  return rebuild(region + lead + text);
}

// ------------------------------------------------------------------ shared

/**
 * Open the store, validate the book. Codex commands do not need a clean manuscript: the post-write check refuses *new* errors.
 * `scope: 'series'` (M07-J01): `bookRoot` is a series folder and the documents are its shared entries and type files (paths relative to the series folder);
 * the check then covers every book of the series, since a shared entry can break a book's link. A book in a series is read together with its series.
 * `scope: 'universe'` (v3 Phase 9 M6): `bookRoot` is a universe folder (<library>/_universes/<slug>); the check covers the whole library.
 * @param {string} bookRoot @param {'book' | 'series' | 'universe'} [scope]
 */
export async function prepareCodex(bookRoot, scope = 'book') {
  if (typeof bookRoot !== 'string' || bookRoot === '') return { result: fail(scope === 'series' ? 'REFUSED_NOT_A_SERIES' : scope === 'universe' ? 'REFUSED_NOT_A_UNIVERSE' : 'REFUSED_NOT_A_BOOK', 'bookRoot must be a path') };
  const root = path.resolve(bookRoot);
  const store = await openStore(root);
  if (scope === 'universe') {
    const u = await loadUniverse(root);
    if ('error' in u) return { result: fail(u.error.code, u.error.message) };
    return { lb: { root, diagnostics: u.diagnostics, book: null, reload: () => loadUniverse(root) }, store, docs: u.docs, links: u.links, shared: null };
  }
  if (scope === 'series') {
    const s = await loadSeries(root);
    if ('error' in s) return { result: fail(s.error.code, s.error.message) };
    return { lb: { root, diagnostics: s.diagnostics, book: null, reload: () => loadSeries(root) }, store, docs: s.docs, links: s.links, shared: null };
  }
  const lb = await loadBook(root);
  if ('error' in lb) return { result: fail(lb.error.code, lb.error.message) };
  return { lb, store, docs: lb.docs, links: lb.links, shared: lb.shared };
}

/** The labels of a type's `fields` list: a plain string is its own label, a typed `{ label, kind, choices? }` item gives its `label`. @param {any} fields */
export const fieldLabels = (fields) => (Array.isArray(fields) ? fields.map((f) => (typeof f === 'string' ? f : isMap(f) && typeof f.label === 'string' ? f.label : '')).filter((f) => f.trim() !== '' && isText(f)) : []);

/** The live (or archived) entry document for an id or slug. */
const findEntry = (docs, ref, archived) => docs.find((d) => d.kind === 'entry' && d.archived === archived && (d.fm.id === ref || d.fm.slug === ref || (archived && d.rel === ref))) ?? null;
/** The author saw another version of the file than the one on disk: nothing is written. */
export const stale = (before, baseSha256, rel) => (typeof baseSha256 === 'string' && sha256(before) !== baseSha256 ? fail('CONFLICT', `${rel} changed on disk since it was read`, { file: rel }) : null);
/** Is this slug used by a live entry, thread or event (other than `except`)? */
export const slugTaken = (docs, slug, except) => docs.some((d) => !d.archived && d !== except && ['entry', 'thread', 'event'].includes(d.kind) && d.fm.slug === slug);

/** Fields as [{ label, value }] from an object or an ordered array of { label, value }; or an error string. */
function normaliseFields(fields) {
  /** @type {{ label: string, value: any }[]} */
  let pairs;
  if (Array.isArray(fields)) {
    if (fields.some((f) => !isMap(f) || typeof f.label !== 'string')) return 'fields must be an object, or a list of { label, value }';
    pairs = fields.map((f) => ({ label: f.label, value: f.value }));
  } else if (isMap(fields)) pairs = Object.entries(fields).map(([label, value]) => ({ label, value }));
  else return 'fields must be an object, or a list of { label, value }';
  if (pairs.length > 200) return 'too many fields (max 200)';
  const seen = new Set();
  for (const p of pairs) {
    if (!isText(p.label) || p.label.trim() === '' || p.label.length > 100) return 'a field label must be 1 to 100 characters without control characters';
    if (seen.has(p.label)) return `the field label "${p.label}" is used twice`;
    seen.add(p.label);
    if (formatScalar(p.value) === null) return `the value of "${p.label}" must be text, a number or true / false`;
  }
  return pairs;
}

/**
 * An entry file the validator cannot read (E100 / E101: an anchor, a tag, broken YAML) is not in the document list. Is there one with this
 * id or slug under codex/? Then the edit is refused as REFUSED_UNSIMPLE_FIELD instead of "no such entry".
 */
async function unreadableEntry(store, ref) {
  const escaped = ref.replace(/[^A-Za-z0-9_-]/g, (ch) => `\${ch}`);
  const wanted = new RegExp(`^(id|slug):[ \t]*["']?${escaped}["']?[ \t]*\r?$`, 'm');
  const walk = async (dir, depth) => {
    for (const e of await store.list(dir)) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory && depth < 3 && !e.name.startsWith('.')) {
        const hit = await walk(rel, depth + 1);
        if (hit) return hit;
      } else if (!e.isDirectory && e.name.endsWith('.md')) {
        const r = await store.read(rel);
        const s = r ? r.bytes.toString('latin1') : '';
        const range = r ? frontMatterRange(s) : null;
        if (range && wanted.test(s.slice(range.start, range.end))) return rel;
      }
    }
    return null;
  };
  return walk('codex', 0);
}

const notUsable = (rel) => fail('REFUSED_UNSIMPLE_FIELD', `${rel}: its front matter cannot be read as plain YAML (a comment, anchor, tag or syntax problem); fix the file in your own editor first`, { file: rel });

// ------------------------------------------------------------------ createEntry

const MAX_ENTRY_BODY = 1024 * 1024;
/** The body of a new entry: the given Markdown (LF line ends, a final newline, no front matter fence at the start), else "## Overview". @param {unknown} body */
function entryBody(body) {
  const text = typeof body === 'string' ? body.replace(/\r\n?/g, '\n').replace(/^\n+/, '') : '';
  if (text.trim() === '') return '## Overview\n\n';
  // a body that starts with "---" would read as a second front matter block
  const safe = text.startsWith('---') ? `\n${text}` : text;
  return safe.endsWith('\n') ? safe : `${safe}\n`;
}

/**
 * New entry file codex/<folder>/<slug>.md: schema, id, slug, type, name, status, fields (the type's default labels with empty
 * values, overridden by `fields`), body "## Overview" (or `body`, Markdown, when given). A slug used by another entry, thread or event: SLUG_TAKEN.
 * @param {string} bookRoot
 * @param {{ type: string, name: string, slug?: string, status?: string, fields?: Record<string, any> | { label: string, value: any }[], body?: string, dryRun?: boolean }} args
 */
export function createEntry(bookRoot, args = {}) {
  return guarded(async () => {
    const { type, name, slug: given, status = 'seed', fields, body, dryRun = false, scope = 'book' } = args ?? {};
    if (typeof type !== 'string' || !TYPE_RE.test(type) || type.length > 40) return fail('REFUSED_BAD_ARGS', 'type must be a lower-case word (a-z)');
    if (!isText(name) || name.trim() === '' || name.length > 300) return fail('REFUSED_BAD_ARGS', 'name must be a non-empty string without control characters (max 300)');
    if (!ENTRY_STATUSES.includes(status)) return fail('REFUSED_BAD_ARGS', `status must be one of ${ENTRY_STATUSES.join(', ')}`);
    if (body !== undefined && body !== null && (typeof body !== 'string' || body.includes('\0') || body.length > MAX_ENTRY_BODY)) return fail('REFUSED_BAD_ARGS', `body must be Markdown text (max ${MAX_ENTRY_BODY} characters)`);
    const slug = given !== undefined && given !== null && given !== '' ? given : slugify(name);
    if (typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.length > 60) {
      return fail('REFUSED_BAD_ARGS', given ? 'slug must be lower-case letters, digits and single hyphens (1-60 characters)' : 'the name has no letters or digits to make a slug from; give a slug');
    }
    let override = [];
    if (fields !== undefined && fields !== null) {
      const n = normaliseFields(fields);
      if (typeof n === 'string') return fail('REFUSED_BAD_ARGS', n);
      override = n;
    }
    const prep = await prepareCodex(bookRoot, scope);
    if (prep.result) return prep.result;
    const { lb, store, docs, shared } = prep;
    if (slugTaken(docs, slug)) return fail('SLUG_TAKEN', `the slug "${slug}" is already used by another entry, thread or event`, { slug });

    // a book's own type file wins; a book in a series falls back to the series' type
    const def = docs.find((d) => d.kind === 'codex-type' && !d.archived && d.fm.type === type) ?? (shared?.docs ?? []).find((d) => d.kind === 'codex-type' && !d.archived && d.fm.type === type);
    const defaults = fieldLabels(def?.fm.fields);
    const merged = new Map(defaults.map((label) => [label, '']));
    for (const p of override) merged.set(p.label, p.value);
    const pairs = [...merged].map(([label, value]) => ({ label, value }));

    const id = `entry_${ulid()}`;
    const to = `codex/${entryFolder(type)}/${slug}.md`;
    const text =
      `---\nschema: storyforge.entry/v1\nid: ${id}\nslug: ${formatYamlText(slug)}\ntype: ${type}\nname: ${formatYamlText(name)}\nstatus: ${status}\n` +
      `${pairs.length > 0 ? `${fieldsLines(pairs).join('\n')}\n` : ''}---\n${entryBody(body)}`;
    const changes = [{ from: null, to, content: Buffer.from(text, 'utf8'), before: null }];
    return finish({ bookRoot, store, lb, op: 'createEntry', args: { type, name, slug, status, ...(scope === 'series' ? { scope } : {}) }, changes, dryRun, withDiff: true, extra: { id, slug, type, path: to } });
  });
}

// ------------------------------------------------------------------ setEntryFields

/**
 * Edit an entry's front matter. `name`, `status`, `role`: their own line. `aliases` (flow list), `fields` (block map) and `related`
 * (block list of { to, as }): that key's block is replaced, nothing else. A block with a comment, anchor or tag: REFUSED_UNSIMPLE_FIELD.
 * `slug` is never touched here (see changeEntrySlug).
 * `firstAppearance`: a live (not archived) scene id of the book written to the `first_appearance` line (inserted when absent); null or '' removes the line.
 * @param {string} bookRoot @param {string} ref entry id or slug
 * @param {{ name?: string, status?: string, role?: string, aliases?: string[], fields?: Record<string, any> | { label: string, value: any }[], related?: { to: string, as?: string }[], firstAppearance?: string | null, dryRun?: boolean, baseSha256?: string }} args
 */
export function setEntryFields(bookRoot, ref, args = {}) {
  return guarded(async () => {
    const { name, status, role, aliases, fields, related, labels, firstAppearance, image, images, canonLevel, facts, states, dryRun = false, baseSha256, scope = 'book' } = args ?? {};
    if (typeof ref !== 'string' || ref === '') return fail('REFUSED_BAD_ARGS', 'the entry must be an id or slug');
    if ([name, status, role, aliases, fields, related, labels, firstAppearance, image, images, canonLevel, facts, states].every((v) => v === undefined)) return fail('REFUSED_BAD_ARGS', 'nothing to change');
    // v3 Phase 9 M3: canon level (null removes), facts [{ text, scene? }] and states [{ name, from?, to?, note? }] (an empty list removes the key)
    if (canonLevel !== undefined && canonLevel !== null && !CANON_LEVELS.includes(canonLevel)) return fail('REFUSED_BAD_ARGS', `canon_level must be one of ${CANON_LEVELS.join(', ')}, or null`);
    const factList = facts === undefined ? undefined : normaliseFacts(facts);
    if (typeof factList === 'string') return fail('REFUSED_BAD_ARGS', factList);
    const stateList = states === undefined ? undefined : normaliseStates(states);
    if (typeof stateList === 'string') return fail('REFUSED_BAD_ARGS', stateList);
    // the gallery: images [{ path (under assets/), caption? }] (an empty list removes the key)
    const imageList = images === undefined ? undefined : normaliseImages(images);
    if (typeof imageList === 'string') return fail('REFUSED_BAD_ARGS', imageList);
    // v3 Phase 9 M1: `image` is a book-relative image path under assets/ (an upload from POST /assets?for=entry), or null / '' to remove it
    if (image !== undefined && image !== null && image !== '' && !isAssetImagePath(image)) return fail('REFUSED_BAD_ARGS', 'image must be a path to a png, jpg, jpeg, webp or gif under assets/, or null to remove it');
    if (name !== undefined && (!isText(name) || name.trim() === '' || name.length > 300)) return fail('REFUSED_BAD_ARGS', 'name must be a non-empty string without control characters (max 300)');
    if (status !== undefined && !ENTRY_STATUSES.includes(status)) return fail('REFUSED_BAD_ARGS', `status must be one of ${ENTRY_STATUSES.join(', ')}`);
    if (role !== undefined && (!isText(role) || role.length > 300)) return fail('REFUSED_BAD_ARGS', 'role must be a string without control characters (max 300)');
    if (aliases !== undefined && (!Array.isArray(aliases) || aliases.length > 100 || aliases.some((a) => !isText(a) || a.trim() === '' || a.length > 300))) {
      return fail('REFUSED_BAD_ARGS', 'aliases must be a list of up to 100 non-empty strings without control characters');
    }
    if (labels !== undefined && (!Array.isArray(labels) || labels.length > 50 || labels.some((l) => !isText(l) || l.trim() === '' || l.length > 100))) {
      return fail('REFUSED_BAD_ARGS', 'labels must be a list of up to 50 label names');
    }
    if (firstAppearance !== undefined && firstAppearance !== null && firstAppearance !== '' && !(typeof firstAppearance === 'string' && SCENE_REF_RE.test(firstAppearance))) {
      return fail('REFUSED_BAD_ARGS', 'first_appearance must be a scene id, or null to remove it');
    }
    let pairs;
    if (fields !== undefined) {
      const n = normaliseFields(fields);
      if (typeof n === 'string') return fail('REFUSED_BAD_ARGS', n);
      pairs = n;
    }
    if (related !== undefined) {
      const ok = Array.isArray(related) && related.length <= 200 && related.every((r) => isMap(r) && typeof r.to === 'string' && SLUG_RE.test(r.to) && r.to.length <= 60 && (r.as === undefined || (isText(r.as) && r.as.length <= 300)));
      if (!ok) return fail('REFUSED_BAD_ARGS', 'related must be a list of { to: slug, as?: text }');
    }
    const prep = await prepareCodex(bookRoot, scope);
    if (prep.result) return prep.result;
    const { lb, store, docs } = prep;
    const doc = findEntry(docs, ref, false);
    if (!doc) {
      const raw = await unreadableEntry(store, ref);
      return raw ? notUsable(raw) : fail('REFUSED_UNKNOWN_ENTRY', `no entry ${ref}`);
    }

    if (typeof firstAppearance === 'string' && firstAppearance !== '' && !docs.some((d) => d.kind === 'scene' && !d.archived && d.fm.id === firstAppearance)) {
      return fail('REFUSED_UNKNOWN_SCENE', `no scene ${firstAppearance} in the book`, { scene: firstAppearance });
    }

    const before = await readBytes(store, doc.rel);
    const changed = stale(before, baseSha256, doc.rel);
    if (changed) return changed;
    let buf = before;
    const line = (key, value, anchors) => {
      if (value === undefined) return null;
      if (key === 'role' && value === '' && !/^role:/m.test(frontOf(buf))) return null;
      const r = editFrontMatterLine(buf, key, value, { anchors, plain: true });
      if (!r.ok) return fail(r.code, `${doc.rel}: ${r.message}`, { file: doc.rel, field: r.field });
      buf = r.buf;
      return null;
    };
    for (const bad of [line('name', name, ['slug', 'type']), line('status', status, ['name']), line('role', role, ['status', 'name'])]) if (bad) return bad;

    if (image === null || image === '') {
      const r = removeFrontMatterLine(buf, 'image');
      if (!r.ok) return fail(r.code, `${doc.rel}: ${r.message}`, { file: doc.rel, field: r.field });
      buf = r.buf;
    } else if (image !== undefined) {
      if (!(await store.exists(image))) return fail('REFUSED_BAD_ARGS', `no file ${image} in the book`, { field: 'image' });
      const bad = line('image', image, ['role', 'status', 'name']);
      if (bad) return bad;
    }

    if (canonLevel === null) {
      const r = removeFrontMatterLine(buf, 'canon_level');
      if (!r.ok) return fail(r.code, `${doc.rel}: ${r.message}`, { file: doc.rel, field: r.field });
      buf = r.buf;
    } else if (canonLevel !== undefined) {
      const bad = line('canon_level', canonLevel, ['status', 'name']);
      if (bad) return bad;
    }

    if (firstAppearance === null || firstAppearance === '') {
      const r = removeFrontMatterLine(buf, 'first_appearance');
      if (!r.ok) return fail(r.code, `${doc.rel}: ${r.message}`, { file: doc.rel, field: r.field });
      buf = r.buf;
    } else {
      const bad = line('first_appearance', firstAppearance, ['role', 'status', 'name']);
      if (bad) return bad;
    }

    const block = (key, newLines, after) => {
      const r = replaceFrontMatterBlock(buf, key, newLines, { after });
      if (!r.ok) return fail(r.code, `${doc.rel}: ${r.message}`, { file: doc.rel, field: key });
      buf = r.buf;
      return null;
    };
    const has = (key) => new RegExp(`^${key}:`, 'm').test(frontOf(buf));
    // an empty list for a key the file does not have changes nothing
    if (aliases !== undefined && (aliases.length > 0 || has('aliases'))) {
      const bad = block('aliases', flowList('aliases', aliases), ['name']);
      if (bad) return bad;
    }
    if (pairs !== undefined && (pairs.length > 0 || has('fields'))) {
      const bad = block('fields', fieldsLines(pairs), []);
      if (bad) return bad;
    }
    if (related !== undefined && (related.length > 0 || has('related'))) {
      const bad = block('related', relatedLines(related), []);
      if (bad) return bad;
    }
    if (labels !== undefined && (labels.length > 0 || has('labels'))) {
      const bad = block('labels', flowList('labels', labels), ['aliases', 'role', 'status', 'name']);
      if (bad) return bad;
    }
    // facts and states are one JSON line each (valid YAML flow); an empty list removes the key
    // a gallery image must be a file of the book; one that is already listed may stay even if its file has gone (removing it must always work)
    const listed = new Set((Array.isArray(doc.fm.images) ? doc.fm.images : []).map((i) => i?.path));
    for (const im of imageList ?? []) {
      if (!listed.has(im.path) && !(await store.exists(im.path))) return fail('REFUSED_BAD_ARGS', `no file ${im.path} in the book`, { field: 'images' });
    }
    for (const [key, list] of [['facts', factList], ['states', stateList], ['images', imageList]]) {
      if (list === undefined) continue;
      if (list.length === 0) {
        if (!has(key)) continue;
        const r = removeFrontMatterLine(buf, key);
        if (!r.ok) return fail('REFUSED_UNSIMPLE_FIELD', `${doc.rel}: ${key} is not a single line; edit it by hand`, { file: doc.rel, field: key });
        buf = r.buf;
        continue;
      }
      const bad = block(key, [`${key}: ${JSON.stringify(list)}`], []);
      if (bad) return bad;
    }
    const changes = buf.equals(before) ? [] : [{ from: doc.rel, to: doc.rel, content: buf, before }];
    return finish({ bookRoot, store, lb, op: 'setEntryFields', args: { ref, name, status, role, aliases: aliases?.length, fields: pairs?.length, related: related?.length, labels: labels?.length, firstAppearance, image, canonLevel, facts: factList?.length, states: stateList?.length, images: imageList?.length, ...(scope === 'series' ? { scope } : {}) }, changes, dryRun, withDiff: true, extra: { id: doc.fm.id, path: doc.rel } });
  });
}

/** v3 Phase 9 M3: an entry's canon level (separate from its status). */
export const CANON_LEVELS = ['primary', 'secondary', 'tentative'];
const CHAPTER_ID_RE = /^chap_[0-9A-HJKMNP-TV-Z]{26}$/;
const SCENE_ID_RE = /^scene_[0-9A-HJKMNP-TV-Z]{26}$/;
const oneLine = (v, max) => typeof v === 'string' && v.trim() !== '' && v.length <= max && isText(v);

/** v3 Phase 9 M3: facts [{ text (one line, 1..500), scene? (scene id) }], at most 100. A problem is a string. @param {unknown} v */
function normaliseFacts(v) {
  if (!Array.isArray(v) || v.length > 100) return 'facts must be a list of at most 100 { text, scene? }';
  const out = [];
  for (const f of v) {
    if (!f || typeof f !== 'object' || !oneLine(f.text, 500)) return 'each fact needs a one-line text of 1 to 500 characters';
    if (f.scene !== undefined && f.scene !== null && f.scene !== '' && !(typeof f.scene === 'string' && SCENE_ID_RE.test(f.scene))) return 'a fact scene must be a scene id';
    out.push(typeof f.scene === 'string' && f.scene !== '' ? { text: f.text.trim(), scene: f.scene } : { text: f.text.trim() });
  }
  return out;
}

/** The gallery of an entry: images [{ path (a supported image under assets/), caption? (one line, at most 200) }], at most 50, each path once. A problem is a string. @param {unknown} v */
function normaliseImages(v) {
  if (!Array.isArray(v) || v.length > 50) return 'images must be a list of at most 50 { path, caption? }';
  const out = [];
  const seen = new Set();
  for (const im of v) {
    if (!im || typeof im !== 'object' || !isAssetImagePath(im.path)) return 'each image needs a path to a png, jpg, jpeg, webp or gif under assets/';
    if (seen.has(im.path)) return `the image ${im.path} is listed twice`;
    seen.add(im.path);
    if (im.caption === undefined || im.caption === null || (typeof im.caption === 'string' && im.caption.trim() === '')) {
      out.push({ path: im.path });
      continue;
    }
    if (!oneLine(im.caption, 200)) return 'an image caption must be one line of at most 200 characters';
    out.push({ path: im.path, caption: im.caption.trim() });
  }
  return out;
}

/** v3 Phase 9 M3: states [{ name (one line, 1..80), from?, to? (chapter ids), note? (≤500) }], at most 50. A problem is a string. @param {unknown} v */
function normaliseStates(v) {
  if (!Array.isArray(v) || v.length > 50) return 'states must be a list of at most 50 { name, from?, to?, note? }';
  const out = [];
  for (const st of v) {
    if (!st || typeof st !== 'object' || !oneLine(st.name, 80)) return 'each state needs a one-line name of 1 to 80 characters';
    /** @type {Record<string, string>} */
    const s = { name: st.name.trim() };
    for (const k of ['from', 'to']) {
      if (st[k] === undefined || st[k] === null || st[k] === '') continue;
      if (!(typeof st[k] === 'string' && CHAPTER_ID_RE.test(st[k]))) return `a state ${k} must be a chapter id`;
      s[k] = st[k];
    }
    if (st.note !== undefined && st.note !== null && st.note !== '') {
      if (typeof st.note !== 'string' || st.note.length > 500) return 'a state note must be text of at most 500 characters';
      s.note = st.note;
    }
    out.push(s);
  }
  return out;
}

/**
 * v3 Phase 9 M1: a book-relative path under assets/ to a supported image (png, jpg, jpeg, webp, gif): no empty, dot or dot-dot segment, no backslash, at most 300 characters.
 * @param {unknown} p
 */
export function isAssetImagePath(p) {
  if (typeof p !== 'string' || p.length > 300 || p.includes('\\') || p.includes('\0')) return false;
  const segs = p.split('/');
  if (segs[0] !== 'assets' || segs.length < 2 || segs.some((s) => s === '' || s === '.' || s === '..' || s.startsWith('.'))) return false;
  return /\.(png|jpe?g|webp|gif)$/i.test(p) && !CONTROL_CHARS.test(p);
}
const CONTROL_CHARS = /[\x00-\x1f\x7f]/;

/** The front-matter interior of a document, latin1. */
export function frontOf(buf) {
  const s = buf.toString('latin1');
  const range = frontMatterRange(s);
  return range ? s.slice(range.start, range.end) : '';
}

// ------------------------------------------------------------------ changeEntrySlug

/**
 * New slug for an entry; the old one goes into `previous_slugs` so old links still resolve (W301 tells where they remain). Nothing else changes.
 * @param {string} bookRoot @param {string} ref @param {{ slug: string, dryRun?: boolean }} args
 */
export function changeEntrySlug(bookRoot, ref, args = {}) {
  return guarded(async () => {
    const { slug, dryRun = false, baseSha256, scope = 'book' } = args ?? {};
    if (typeof ref !== 'string' || ref === '') return fail('REFUSED_BAD_ARGS', 'the entry must be an id or slug');
    if (typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.length > 60) return fail('REFUSED_BAD_ARGS', 'slug must be lower-case letters, digits and single hyphens (1-60 characters)');
    const prep = await prepareCodex(bookRoot, scope);
    if (prep.result) return prep.result;
    const { lb, store, docs } = prep;
    const doc = findEntry(docs, ref, false);
    if (!doc) {
      const raw = await unreadableEntry(store, ref);
      return raw ? notUsable(raw) : fail('REFUSED_UNKNOWN_ENTRY', `no entry ${ref}`);
    }
    const old = doc.fm.slug;
    if (typeof old !== 'string') return fail('REFUSED_BAD_ARGS', 'the entry has no slug');
    if (slug === old) return fail('REFUSED_BAD_ARGS', 'the slug is unchanged');
    if (slugTaken(docs, slug, doc)) return fail('SLUG_TAKEN', `the slug "${slug}" is already used by another entry, thread or event`, { slug });

    const before = await readBytes(store, doc.rel);
    const changed = stale(before, baseSha256, doc.rel);
    if (changed) return changed;
    const edit = editFrontMatterLine(before, 'slug', slug, { plain: true });
    if (!edit.ok) return fail(edit.code, `${doc.rel}: ${edit.message}`, { file: doc.rel, field: edit.field });
    const previous = [...(Array.isArray(doc.fm.previous_slugs) ? doc.fm.previous_slugs.filter((p) => typeof p === 'string') : []).filter((p) => p !== slug), old].filter((p, i, a) => a.indexOf(p) === i);
    const r = replaceFrontMatterBlock(edit.buf, 'previous_slugs', flowList('previous_slugs', previous), { after: ['slug'] });
    if (!r.ok) return fail(r.code, `${doc.rel}: ${r.message}`, { file: doc.rel, field: 'previous_slugs' });
    return finish({
      bookRoot,
      store,
      lb,
      op: 'changeEntrySlug',
      args: { ref, slug, ...(scope === 'series' ? { scope } : {}) },
      changes: [{ from: doc.rel, to: doc.rel, content: r.buf, before }],
      dryRun,
      withDiff: true,
      extra: { id: doc.fm.id, slug, previous_slug: old, path: doc.rel },
    });
  });
}

// ------------------------------------------------------------------ archive / restore

/** Every scene / entry that links to the entry: [{ id, kind, name, path, location }]. */
function linkSources(docs, links, id) {
  const seen = new Set();
  const out = [];
  for (const l of links) {
    if (l.target_id !== id || l.src_id === id) continue;
    const key = `${l.src_path}\0${l.location}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const src = docs.find((d) => d.fm.id === l.src_id);
    out.push({ id: l.src_id, kind: src?.kind ?? null, name: src ? (src.fm.title ?? src.fm.name ?? null) : null, path: l.src_path, location: l.location });
  }
  return out;
}

/**
 * Move an entry to archive/ (never deleted). The result lists everything that links to it (`linked_from`): those links will show W303.
 * @param {string} bookRoot @param {string} ref @param {{ dryRun?: boolean }} args
 */
export function archiveEntry(bookRoot, ref, args = {}) {
  return guarded(async () => {
    const { dryRun = false, baseSha256, scope = 'book' } = args ?? {};
    if (typeof ref !== 'string' || ref === '') return fail('REFUSED_BAD_ARGS', 'the entry must be an id or slug');
    const prep = await prepareCodex(bookRoot, scope);
    if (prep.result) return prep.result;
    const { lb, store, docs, links } = prep;
    const doc = findEntry(docs, ref, false);
    if (!doc) return fail('REFUSED_UNKNOWN_ENTRY', `no entry ${ref}`);
    const before = await readBytes(store, doc.rel);
    const changed = stale(before, baseSha256, doc.rel);
    if (changed) return changed;
    return finish({
      bookRoot,
      store,
      lb,
      op: 'archiveEntry',
      args: { ref },
      changes: [{ from: doc.rel, to: `archive/${doc.rel}`, content: before, before }],
      dryRun,
      withDiff: true,
      extra: { id: doc.fm.id, path: `archive/${doc.rel}`, linked_from: linkSources(docs, links, doc.fm.id) },
    });
  });
}

/**
 * Move an archived entry back to where it came from. A slug now used by a live entry, thread or event: SLUG_TAKEN.
 * @param {string} bookRoot @param {string} ref archived entry id or slug @param {{ dryRun?: boolean }} args
 */
export function restoreEntry(bookRoot, ref, args = {}) {
  return guarded(async () => {
    const { dryRun = false, baseSha256, scope = 'book' } = args ?? {};
    if (typeof ref !== 'string' || ref === '') return fail('REFUSED_BAD_ARGS', 'the entry must be an id or slug');
    const prep = await prepareCodex(bookRoot, scope);
    if (prep.result) return prep.result;
    const { lb, store, docs } = prep;
    const doc = findEntry(docs, ref, true);
    if (!doc) return fail('REFUSED_UNKNOWN_ENTRY', `no archived entry ${ref}`);
    if (typeof doc.fm.slug === 'string' && slugTaken(docs, doc.fm.slug, doc)) {
      return fail('SLUG_TAKEN', `the slug "${doc.fm.slug}" is used by another entry, thread or event now; change that one first`, { slug: doc.fm.slug });
    }
    const before = await readBytes(store, doc.rel);
    const changed = stale(before, baseSha256, doc.rel);
    if (changed) return changed;
    return finish({
      bookRoot,
      store,
      lb,
      op: 'restoreEntry',
      args: { ref },
      changes: [{ from: doc.rel, to: doc.rel.slice('archive/'.length), content: before, before }],
      dryRun,
      withDiff: true,
      extra: { id: doc.fm.id, path: doc.rel.slice('archive/'.length) },
    });
  });
}

// ------------------------------------------------------------------ createCodexType

/** The field kinds a type can declare (FORMAT 5.1). */
export const FIELD_KINDS = ['text', 'number', 'date', 'link', 'choice', 'list'];

/** Lines of a type's `fields:`: a flow list when every field is a plain label, else a block list with the typed items spelled out. @param {(string | { label: string, kind: string, choices?: string[] })[]} fields */
function typeFieldLines(fields) {
  if (fields.every((f) => typeof f === 'string')) return flowList('fields', fields);
  return [
    'fields:',
    ...fields.flatMap((f) =>
      typeof f === 'string'
        ? [`  - ${formatYamlText(f)}`]
        : [`  - label: ${formatYamlText(f.label)}`, `    kind: ${f.kind}`, ...(f.kind === 'choice' ? [`    choices: [${(f.choices ?? []).map((c) => formatYamlText(c, { flow: true })).join(', ')}]`] : [])],
    ),
  ];
}

/**
 * New type definition codex/_types/<type>.md (FORMAT-v1 5.1). A type that already has a definition file: TYPE_EXISTS.
 * `fields` are labels, or typed items `{ label, kind, choices? }` (kind: text, number, date, link, choice, list; `choices` for a choice). `scope: 'series'`
 * writes the type file in a series folder (shared by every book of the series).
 * @param {string} bookRoot @param {{ type: string, name: string, plural?: string, fields?: (string | { label: string, kind: string, choices?: string[] })[], dryRun?: boolean, scope?: 'book' | 'series' }} args
 */
export function createCodexType(bookRoot, args = {}) {
  return guarded(async () => {
    const { type, name, plural, fields = [], dryRun = false, scope = 'book' } = args ?? {};
    if (typeof type !== 'string' || !TYPE_RE.test(type) || type.length > 40) return fail('REFUSED_BAD_ARGS', 'type must be a lower-case word (a-z)');
    if (!isText(name) || name.trim() === '' || name.length > 100) return fail('REFUSED_BAD_ARGS', 'name must be 1 to 100 characters without control characters');
    if (plural !== undefined && (!isText(plural) || plural.trim() === '' || plural.length > 100)) return fail('REFUSED_BAD_ARGS', 'plural must be 1 to 100 characters without control characters');
    const labelOk = (l) => isText(l) && l.trim() !== '' && l.length <= 100;
    const itemOk = (f) =>
      labelOk(f) ||
      (isMap(f) && labelOk(f.label) && FIELD_KINDS.includes(f.kind) && (f.kind === 'choice' ? Array.isArray(f.choices) && f.choices.length > 0 && f.choices.length <= 50 && f.choices.every(labelOk) : f.choices === undefined));
    if (!Array.isArray(fields) || fields.length > 50 || !fields.every(itemOk)) {
      return fail('REFUSED_BAD_ARGS', 'fields must be a list of up to 50 labels (1 to 100 characters), or { label, kind, choices } items (a choice needs its choices)');
    }
    const prep = await prepareCodex(bookRoot, scope);
    if (prep.result) return prep.result;
    const { lb, store, docs } = prep;
    if (docs.some((d) => d.kind === 'codex-type' && !d.archived && d.fm.type === type)) return fail('TYPE_EXISTS', `the type "${type}" already has a definition`, { type });
    const to = `codex/_types/${type}.md`;
    const text =
      `---\nschema: storyforge.codex-type/v1\nid: note_${ulid()}\ntype: ${type}\nname: ${formatYamlText(name)}\nplural: ${formatYamlText(plural ?? (type === 'lore' ? name : `${name}s`))}\n` +
      `${fields.length > 0 ? `${typeFieldLines(fields).join('\n')}\n` : ''}---\n`;
    return finish({ bookRoot, store, lb, op: 'createCodexType', args: { type, name, ...(scope === 'series' ? { scope } : {}) }, changes: [{ from: null, to, content: Buffer.from(text, 'utf8'), before: null }], dryRun, withDiff: true, extra: { type, path: to } });
  });
}
