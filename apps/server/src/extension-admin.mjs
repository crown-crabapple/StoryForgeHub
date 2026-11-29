// Declarative extensions (V3-P7 contract sections 2 and 3), on the member API that the web app uses:
//   GET  /api/extensions                  { safeMode, extensions: [{ extension, name, version, description, status, problems, contributes, ... }] }
//   GET  /api/extensions/active           { safeMode, modes, themes, layouts }: only what `active` extensions contribute, ids already namespaced
//   POST /api/extensions/:slug/approve    { manifest_sha256 } -> records exactly what was approved (409 MANIFEST_CHANGED, 409 INVALID)
//   POST /api/extensions/:slug/revoke     removes the approval
// The manifests are read from `<library>/_extensions/` (packages/format); the approvals live in extensions.json (packages/shared) in the shared-data folder
// (shared mode) or the user config folder (personal mode). An extension contributes nothing until approved, and nothing again once its manifest bytes change.
import { loadExtensions } from '@storyforge/format';

const NOT_FOUND = { status: 404, body: { error: 'not_found' } };
const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SHA_RE = /^[0-9a-f]{64}$/;

const badRequest = (/** @type {string} */ message, code = 'BAD_ARGS') => ({ status: 400, body: { error: 'bad_request', code, message } });
const unavailable = (/** @type {string} */ message) => ({ status: 503, body: { error: 'unavailable', code: 'EXTENSIONS_DAMAGED', message } });

/** The approvals now in force. A damaged or unavailable store means nothing is approved (it can never widen what an extension contributes). @param {any} state */
async function approvalsOf(state) {
  try {
    const store = state?.extensions ? await state.extensions() : null;
    const r = store?.list();
    return r?.ok ? /** @type {Record<string, any>} */ (r.approved) : {};
  } catch {
    return {};
  }
}

/** The names of what an extension contributes: { modes: [ids], themes: [names], layouts: [names] }. @param {any} c */
const namesOf = (c) => ({ modes: (c?.modes ?? []).map((/** @type {any} */ m) => m.id), themes: Object.keys(c?.themes ?? {}), layouts: Object.keys(c?.layouts ?? {}) });

/** What `now` has that `then` has not (both are { modes, themes, layouts } name lists). @param {any} now @param {any} then */
const minus = (now, then) => ({
  modes: now.modes.filter((/** @type {string} */ x) => !then.modes.includes(x)),
  themes: now.themes.filter((/** @type {string} */ x) => !then.themes.includes(x)),
  layouts: now.layouts.filter((/** @type {string} */ x) => !then.layouts.includes(x)),
});

/**
 * Every extension folder with its status.
 * @param {any} repository @param {any} state
 */
async function listAll(repository, state) {
  const info = await repository.libraryInfo();
  const found = await loadExtensions(info.root);
  const approvals = await approvalsOf(state);
  const safeMode = state?.safeMode === true;
  return found.extensions.map((/** @type {any} */ e) => {
    const approval = Object.hasOwn(approvals, e.folder) ? approvals[e.folder] : null;
    /** @type {'invalid' | 'unapproved' | 'active' | 'changed' | 'safe-mode'} */
    let status;
    if (safeMode) status = 'safe-mode';
    else if (!e.ok) status = 'invalid';
    else if (!approval) status = 'unapproved';
    else status = approval.manifest_sha256 === e.manifest_sha256 ? 'active' : 'changed';
    // a manifest that fails validation contributes nothing and shows nothing it would have contributed
    const contributes = e.ok ? e.contributes : { modes: [], themes: {}, layouts: {} };
    const item = {
      extension: e.folder,
      name: e.name ?? e.folder,
      version: e.version,
      description: e.description,
      status,
      problems: e.problems.map((/** @type {any} */ p) => ({ code: p.code, location: p.location, message: p.message })),
      contributes,
      manifest_sha256: e.manifest_sha256,
      body: e.body,
      ...(approval ? { approved: approval } : {}),
      ...(approval && status === 'changed' ? { added: minus(namesOf(contributes), approval.contributes), removed: minus(approval.contributes, namesOf(contributes)) } : {}),
    };
    return { item, loaded: e };
  });
}

/**
 * GET /api/extensions and GET /api/extensions/active.
 * @param {any} repository @param {any} state @param {'list' | 'active'} which
 */
export async function handleExtensionsRead(repository, state, which) {
  const safeMode = state?.safeMode === true;
  const all = await listAll(repository, state);
  if (which === 'list') return { status: 200, body: { safeMode, extensions: all.map((x) => x.item) } };
  /** @type {any[]} */
  const modes = [];
  /** @type {Record<string, any>} */
  const themes = {};
  /** @type {Record<string, any>} */
  const layouts = {};
  if (!safeMode) {
    for (const { item } of all) {
      if (item.status !== 'active') continue;
      const slug = item.extension;
      const label = (/** @type {string} */ n) => `${item.name}: ${n}`;
      for (const m of item.contributes.modes) modes.push({ id: `ext:${slug}:${m.id}`, extension: slug, label: m.label, icon: m.icon, views: [...m.views] });
      for (const [n, tokens] of Object.entries(item.contributes.themes)) themes[`ext:${slug}:${n}`] = { extension: slug, label: label(n), tokens: structuredClone(tokens) };
      for (const [n, layout] of Object.entries(item.contributes.layouts)) layouts[`ext:${slug}:${n}`] = { extension: slug, label: label(n), layout: structuredClone(layout) };
    }
  }
  return { status: 200, body: { safeMode, modes, themes, layouts } };
}

/**
 * The write routes: extension-approve, extension-revoke (owner only in shared mode; policy.mjs).
 * @param {any} repository @param {{ route: string, slug?: string }} match @param {Record<string, any>} body @param {any} state
 * @param {{ principal?: { id?: string } | null }} [ctx] who is asking (shared mode); personal mode records "local"
 */
export async function handleExtensionsWrite(repository, match, body, state, ctx = {}) {
  const slug = match.slug;
  if (typeof slug !== 'string' || !SLUG_RE.test(slug) || slug.length > 60) return badRequest('not a valid extension slug');
  let store;
  try {
    store = state?.extensions ? await state.extensions() : null;
  } catch {
    store = null;
  }
  if (!store) return unavailable('extension approvals cannot be used here (their file is damaged, or this server has no folder for it)');
  try {
    if (match.route === 'extension-revoke') {
      const r = await store.revoke(slug);
      return r.ok ? { status: 200, body: { ok: true } } : r.code === 'BAD_ARGS' ? badRequest(r.message) : unavailable(r.message);
    }
    if (match.route !== 'extension-approve') return NOT_FOUND;
    const sha = body.manifest_sha256;
    if (typeof sha !== 'string' || !SHA_RE.test(sha)) return badRequest('manifest_sha256 must be the sha256 of the extension.md you reviewed (64 lowercase hex characters)');
    const found = (await listAll(repository, state)).find((x) => x.item.extension === slug);
    if (!found) return NOT_FOUND;
    if (!found.loaded.ok) return { status: 409, body: { error: 'conflict', code: 'INVALID', message: 'this extension has problems and cannot be approved', problems: found.item.problems } };
    if (sha !== found.loaded.manifest_sha256) return { status: 409, body: { error: 'conflict', code: 'MANIFEST_CHANGED', message: 'the manifest changed since you reviewed it; review it again', manifest_sha256: found.loaded.manifest_sha256 } };
    const record = { version: found.loaded.version, manifest_sha256: sha, contributes: namesOf(found.loaded.contributes), at: new Date().toISOString(), by: ctx.principal?.id ?? 'local' };
    const r = await store.approve(slug, record);
    if (!r.ok) return r.code === 'BAD_ARGS' ? badRequest(r.message) : unavailable(r.message);
    return { status: 200, body: { ok: true, approved: record } };
  } catch {
    return unavailable('extension approvals could not be saved');
  }
}
