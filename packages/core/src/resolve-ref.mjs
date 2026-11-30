// Resolving story references (ADR 0008): what a canvas story card points at, and the compact summaries the web app shows for a StoryRef.
// `storyIndex` is the canvas resolver, moved here unchanged (fs-canvas.mjs uses it for card titles and path refresh). `createRefMethods` extends it to every StoryRef kind
// (scene, entry, thread, event, note, canvas, task, suggestion): one validated read of the book per request, the shared lists (docs) held once, and only the canvas files that were
// asked for are opened. Nothing here writes, and no absolute path ever leaves it.
import { CANVAS_DIR, CANVAS_EXT, canvasTitle, extractDocs, extractShared, parseCanvas } from '@storyforge/format';
import { formatRef } from '@storyforge/format/story-ref';

const str = (v) => (typeof v === 'string' && v.trim() !== '' ? v : null);
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const TARGET_KINDS = ['scene', 'entry', 'thread', 'event', 'research', 'doc', 'source', 'story-plan', 'structure', 'arc', 'relationship', 'synopsis', 'clue'];
const SUMMARY_MAX = 300;
const NOTE_KINDS = ['research', 'doc', 'source'];

/** What a story card may point at, and how to resolve one: { targets, resolve(ref), docFor(ref), titleOf(doc) }. @param {{ result: any, book: any, prefix: string }} ctx */
export function storyIndex(ctx) {
  const docs = extractDocs(ctx.result, ctx.book.path).filter((d) => TARGET_KINDS.includes(d.kind) && typeof d.fm.id === 'string');
  const order = new Map(ctx.book.order.map((s) => [s.id, s]));
  const bookRel = (file) => (ctx.prefix && file.startsWith(ctx.prefix) ? file.slice(ctx.prefix.length) : file);
  const plainTitle = (d) => str(d.fm.title) ?? str(d.fm.name) ?? str(d.fm.slug) ?? d.fm.id;
  const entryName = (id) => {
    const e = typeof id === 'string' ? docs.find((x) => x.kind === 'entry' && x.fm.id === id && !x.archived) ?? docs.find((x) => x.kind === 'entry' && x.fm.id === id) : null;
    return e ? plainTitle(e) : null;
  };
  const titleOf = (d) => {
    if (d.kind === 'clue') return str(d.fm.fact) ?? plainTitle(d);
    if (d.kind === 'arc') return entryName(d.fm.character) ?? str(d.fm.character) ?? plainTitle(d);
    if (d.kind === 'relationship') {
      const a = entryName(d.fm.a);
      const b = entryName(d.fm.b);
      return a && b ? `${a} & ${b}` : plainTitle(d);
    }
    if (d.kind === 'story-plan') return 'Story plan';
    return plainTitle(d);
  };
  const beatsOf = (d) => (Array.isArray(d.fm.beats) ? d.fm.beats : []).filter((b) => b && typeof b === 'object' && !Array.isArray(b) && typeof b.id === 'string');
  const subtitleOf = (d) => {
    if (d.kind === 'scene') {
      const s = order.get(d.fm.id);
      return s ? `${s.chapter_label ?? `Chapter ${s.chapter}`} · scene ${s.position}` : 'Not in the book order';
    }
    if (d.kind === 'entry') return str(d.fm.type) ?? 'entry';
    if (d.kind === 'thread') return str(d.fm.status) ?? 'thread';
    if (d.kind === 'event') return str(d.fm.when) ?? 'event';
    if (d.kind === 'clue') return `${str(d.fm.kind) ?? 'clue'}${d.fm.red_herring === true ? ' · red herring' : ''}`;
    if (d.kind === 'structure') return `${beatsOf(d).length} beat${beatsOf(d).length === 1 ? '' : 's'}`;
    if (d.kind === 'synopsis') return `${str(d.fm.type) ?? 'synopsis'}${Number.isInteger(d.fm.target_words) ? ` · ${d.fm.target_words} words` : ''}`;
    if (d.kind === 'arc') return str(d.fm.arc_type) ?? 'arc';
    if (d.kind === 'relationship') return 'relationship';
    if (d.kind === 'story-plan') return 'plan';
    return d.kind === 'doc' ? 'planning doc' : d.kind;
  };
  const byId = new Map();
  for (const d of docs) {
    const prev = byId.get(d.fm.id);
    if (!prev || (prev.archived && !d.archived)) byId.set(d.fm.id, d);
  }
  /** beat id -> { beat, doc } (the structure that holds it; a live structure beats an archived one) */
  const beatById = new Map();
  for (const d of docs) {
    if (d.kind !== 'structure') continue;
    for (const beat of beatsOf(d)) {
      const prev = beatById.get(beat.id);
      if (!prev || (prev.doc.archived && !d.archived)) beatById.set(beat.id, { beat, doc: d });
    }
  }
  const beatTitle = (beat) => str(beat.name) ?? beat.id;
  const live = docs.filter((d) => !d.archived);
  const rank = (d) => (d.kind === 'scene' ? (order.get(d.fm.id)?.position ?? 1e9) : 0);
  const computeTargets = () =>
    live
      .filter((d) => d.kind !== 'scene' || order.has(d.fm.id))
      .sort((a, b) => TARGET_KINDS.indexOf(a.kind) - TARGET_KINDS.indexOf(b.kind) || rank(a) - rank(b) || titleOf(a).localeCompare(titleOf(b)))
      .flatMap((d) => [
        { ref: d.fm.id, kind: d.kind, title: titleOf(d), subtitle: subtitleOf(d), slug: str(d.fm.slug) },
        ...(d.kind === 'structure'
          ? beatsOf(d).map((beat) => ({ ref: beat.id, kind: 'beat', title: beatTitle(beat), subtitle: titleOf(d), slug: null, structure: d.fm.id }))
          : []),
      ]);
  const resolve = (ref) => {
    const held = beatById.get(ref);
    if (held && !byId.has(ref)) {
      return { state: held.doc.archived ? 'archived' : 'ok', kind: 'beat', id: ref, title: beatTitle(held.beat), summary: str(held.beat.question) ?? titleOf(held.doc), path: bookRel(held.doc.file), slug: null, structure: held.doc.fm.id };
    }
    const d = byId.get(ref) ?? docs.find((x) => x.fm.slug === ref);
    if (!d) return { state: 'broken', kind: null, id: ref, title: null, summary: null, path: null, slug: null };
    return { state: d.archived ? 'archived' : 'ok', kind: d.kind, id: d.fm.id, title: titleOf(d), summary: str(d.fm.summary) ?? subtitleOf(d), path: bookRel(d.file), slug: str(d.fm.slug) };
  };
  /** The document an id or slug names, a live one before an archived one (undefined when none). */
  const docFor = (ref) => byId.get(ref) ?? docs.find((x) => x.fm.slug === ref && !x.archived) ?? docs.find((x) => x.fm.slug === ref);
  let targets;
  return {
    // computed on first use: a refs request never needs the picker list
    get targets() {
      targets ??= computeTargets();
      return targets;
    },
    resolve,
    docFor,
    titleOf,
  };
}

/** Markdown or HTML text as one line of plain text: no tags, no link or emphasis markup. @param {unknown} s */
export function plainText(s) {
  return String(s ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/<[a-zA-Z/!][^>]*$/, ' ')
    .replace(/\[\[([^\]|]*)\|([^\]]*)\]\]/g, '$2')
    .replace(/\[\[([^\]]*)\]\]/g, '$1')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[*`~]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** At most 300 characters, an ellipsis when cut. @param {string} s */
const clip = (s) => (s.length > SUMMARY_MAX ? `${s.slice(0, SUMMARY_MAX - 1).trimEnd()}…` : s);

/** The first paragraph of a Markdown body that is not a heading, as plain text (≤300). @param {unknown} body */
function excerptOf(body) {
  const para = String(body ?? '')
    .replace(/\r\n/g, '\n')
    .split(/\n\s*\n/)
    .map((p) => plainText(p.replace(/^#+\s.*$/gm, '').replace(/^>\s?/gm, '')))
    .find((p) => p !== '');
  return clip(para ?? '');
}

/** Small kind-specific fields: the ones with a value, or undefined when there are none. @param {Record<string, unknown>} f */
function factsOf(f) {
  const out = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== null && v !== undefined && v !== ''));
  return Object.keys(out).length > 0 ? out : undefined;
}

const MISSING = (ref) => ({ ref: formatRef(ref), state: 'missing', kind: ref.kind, id: ref.id, title: null, summary: '' });
const plainOrNull = (v) => {
  const s = str(v);
  return s === null ? null : plainText(s) || null;
};

/**
 * @param {{ readValidate: () => Promise<any>, readFileAt: (libRel: string) => Promise<{ bytes: Buffer, mtimeMs: number } | null> }} deps
 *   readFileAt: a file under the library root (library-relative path), or null; the same function the canvas reads use.
 */
export function createRefMethods({ readValidate, readFileAt }) {
  /** One canvas of the book, live or archived: { state, canvas } with the canvas file's parse, or null when there is none. */
  async function readCanvas(prefix, slug) {
    for (const [folder, state] of [[CANVAS_DIR, 'ok'], [`archive/${CANVAS_DIR}`, 'archived']]) {
      const f = await readFileAt(`${prefix}${folder}/${slug}${CANVAS_EXT}`);
      if (f) return { state, parsed: parseCanvas(f.bytes.toString('utf8')) };
    }
    return null;
  }

  return {
    /**
     * GET /api/books/:b/refs: a compact summary for each StoryRef ({ kind, id } objects, as parseRef returns them), in request order. Null when there is no such book.
     * [{ ref: '<kind>:<id>', state: 'ok' | 'archived' | 'missing', kind, id, title, summary, facts? }]. `id` is the object's own id (a slug in the request resolves to it);
     * `title` is null and `summary` empty for a missing object. A ref that names nothing is `missing`, never an error. Paths are not part of the answer.
     * @param {string} bookId @param {{ kind: string, id: string }[]} refs
     */
    async resolveRefs(bookId, refs) {
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return null;
      const ctx = { result, book, prefix: book.path ? `${book.path}/` : '' };
      const index = storyIndex(ctx);
      const all = extractDocs(result, book.path);
      const sharedEntries = (extractShared(result, book.path)?.docs ?? []).filter((d) => d.kind === 'entry' && typeof d.fm.id === 'string');
      const live = new Map(all.filter((d) => !d.archived && typeof d.fm.id === 'string').map((d) => [d.fm.id, d]));
      const byKind = (kind, id) => {
        const hits = all.filter((d) => d.kind === kind && d.fm.id === id);
        return hits.find((d) => !d.archived) ?? hits[0];
      };
      const targetTitle = (id) => {
        const t = id ? live.get(id) : null;
        return t ? plainOrNull(index.titleOf(t) ?? t.fm.title ?? t.fm.name) : null;
      };

      /** @param {any} d the document @param {string} state */
      const fromDoc = (ref, d, state) => {
        const fm = d.fm;
        const base = { ref: formatRef(ref), state, kind: ref.kind, id: String(fm.id) };
        switch (ref.kind) {
          case 'scene':
            return { ...base, title: plainOrNull(fm.title) ?? base.id, summary: clip(plainText(str(fm.summary) ?? '')) || excerptOf(d.body), facts: factsOf({ status: str(fm.status), pov: str(fm.pov), act: Number.isInteger(fm.act) ? fm.act : null, chapter: Number.isInteger(fm.chapter) ? fm.chapter : null }) };
          case 'entry': {
            const fields = isMap(fm.fields) ? fm.fields : {};
            const given = str(fields.summary) ?? str(fields.Summary) ?? str(fields.description);
            return { ...base, title: plainOrNull(index.titleOf(d)) ?? base.id, summary: given ? clip(plainText(given)) : excerptOf(d.body), facts: factsOf({ type: str(fm.type), status: str(fm.status) }) };
          }
          case 'thread':
            return { ...base, title: plainOrNull(index.titleOf(d)) ?? base.id, summary: clip(plainText(str(fm.summary) ?? '')) || excerptOf(d.body), facts: factsOf({ status: str(fm.status), type: str(fm.kind) }) };
          case 'event':
            return { ...base, title: plainOrNull(index.titleOf(d)) ?? base.id, summary: clip(plainText(str(fm.summary) ?? '')) || excerptOf(d.body), facts: factsOf({ when: plainOrNull(fm.when) }) };
          case 'note':
            return { ...base, title: plainOrNull(fm.title) ?? base.id, summary: clip(plainText(str(fm.summary) ?? '')) || excerptOf(d.body), facts: factsOf({ type: d.kind }) };
          case 'task':
            return { ...base, title: plainOrNull(fm.title) ?? base.id, summary: excerptOf(d.body), facts: factsOf({ status: str(fm.status) ?? 'open', for: fm.for === 'ai' ? 'ai' : 'author' }) };
          default: {
            // suggestion: the target, where it stands, and the start of the rationale (the text before the diff block)
            const target = typeof fm.target === 'string' ? fm.target : '';
            const name = targetTitle(target);
            const rationale = String(d.body ?? '').split(/^```diff/m)[0];
            return {
              ...base,
              title: name ? `Suggestion for ${name}` : target === '' ? 'Suggestion for a new file' : 'Suggestion',
              summary: excerptOf(rationale),
              facts: factsOf({ status: str(fm.status), target: target || null, target_title: name, source: str(fm.source) }),
            };
          }
        }
      };

      const out = [];
      const seen = new Map();
      for (const ref of refs) {
        const key = `${ref.kind}:${ref.id}`;
        if (!seen.has(key)) {
          seen.set(key, await (async () => {
            if (ref.kind === 'canvas') {
              const c = await readCanvas(ctx.prefix, ref.id);
              if (!c) return MISSING(ref);
              const nodes = c.parsed.ok ? c.parsed.canvas.nodes.length : 0;
              return {
                ref: formatRef(ref),
                state: c.state,
                kind: 'canvas',
                id: ref.id,
                title: plainOrNull(c.parsed.ok ? canvasTitle(c.parsed.canvas, ref.id) : ref.id) ?? ref.id,
                summary: c.parsed.ok ? `${nodes} ${nodes === 1 ? 'card' : 'cards'}` : 'This canvas cannot be read.',
                facts: c.parsed.ok ? { nodes, edges: c.parsed.canvas.edges.length } : undefined,
              };
            }
            let d;
            if (ref.kind === 'task' || ref.kind === 'suggestion') d = byKind(ref.kind, ref.id);
            else if (ref.kind === 'note') d = [byKind('research', ref.id), byKind('doc', ref.id), byKind('source', ref.id)].find((x) => x && NOTE_KINDS.includes(x.kind));
            else {
              const found = index.docFor(ref.id);
              d = found && found.kind === ref.kind ? found : undefined;
              if (!d && ref.kind === 'entry') d = sharedEntries.find((x) => x.fm.id === ref.id) ?? sharedEntries.find((x) => x.fm.slug === ref.id);
            }
            if (!d) return MISSING(ref);
            const r = fromDoc(ref, d, d.archived ? 'archived' : 'ok');
            return r.facts === undefined ? Object.fromEntries(Object.entries(r).filter(([k]) => k !== 'facts')) : r;
          })());
        }
        out.push(seen.get(key));
      }
      return out;
    },

    /**
     * v3 Phase 5: the book files behind StoryRefs, for the AI context. Null when there is no such book.
     * [{ ref: '<kind>:<id>', state: 'ok' | 'archived' | 'missing', title: string | null, path: string | null }], in request order.
     * `path` is book-relative, the form getRawFile takes. Supported kinds: scene, entry, thread, event, note, task. Any other kind (and a shared-world entry,
     * whose file lies outside the book) answers `missing` with no path: the caller refuses unsupported kinds before asking.
     * @param {string} bookId @param {{ kind: string, id: string }[]} refs
     */
    async refFiles(bookId, refs) {
      const result = await readValidate();
      const book = result.books.find((/** @type {any} */ b) => b.id === bookId);
      if (!book) return null;
      const prefix = book.path ? `${book.path}/` : '';
      const index = storyIndex({ result, book, prefix });
      const all = extractDocs(result, book.path);
      const byKind = (kind, id) => {
        const hits = all.filter((d) => d.kind === kind && d.fm.id === id);
        return hits.find((d) => !d.archived) ?? hits[0];
      };
      return refs.map((ref) => {
        const key = formatRef(ref);
        let d;
        if (ref.kind === 'task') d = byKind('task', ref.id);
        else if (ref.kind === 'note') d = [byKind('research', ref.id), byKind('doc', ref.id), byKind('source', ref.id)].find((x) => x && NOTE_KINDS.includes(x.kind));
        else if (['scene', 'entry', 'thread', 'event'].includes(ref.kind)) {
          const found = index.docFor(ref.id);
          d = found && found.kind === ref.kind ? found : undefined;
        }
        if (!d || typeof d.file !== 'string' || (prefix && !d.file.startsWith(prefix))) return { ref: key, state: 'missing', title: null, path: null };
        const title = ref.kind === 'task' || ref.kind === 'note' ? plainOrNull(d.fm.title) : plainOrNull(index.titleOf(d));
        return { ref: key, state: d.archived ? 'archived' : 'ok', title: title ?? String(d.fm.id), path: prefix ? d.file.slice(prefix.length) : d.file };
      });
    },
  };
}
