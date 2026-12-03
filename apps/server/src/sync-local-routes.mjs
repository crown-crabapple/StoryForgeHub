// ADR 0016: library sync, client side (personal mode only). These routes talk to a hosted StoryForge through @storyforge/sync and write the library only through the store.
// The device sync key lives in the key store (id `sync.key`); the address, the signed-in member and the per-book base live in the user config file sync.json (never in a book).
// No request leaves this computer unless the author pressed Connect, Check (plan) or Sync now (or opened a conflict compare), and a server is configured.
import { createHash } from 'node:crypto';
import { createSyncClient, nextBase, planBook, planId, resolveItem, runBookSync, SyncError, SyncTransportError, vetSyncUrl } from '@storyforge/sync';
import { bookManifest, isSyncablePath, openStore, readUserConfig, runAsActor, writeUserConfig } from '@storyforge/store';

const CONFIG_FILE = 'sync.json';
const KEY_ID = 'sync.key';
const TEXT_EXTENSIONS = new Set(['md', 'txt', 'json', 'yaml', 'yml', 'canvas', 'csv']);
const MAX_FOLDER_TRIES = 20;
const SHA_RE = /^[0-9a-f]{64}$/;

const NOT_SHARED = { status: 404, body: { error: 'not_found', message: 'sync is a personal-mode feature' } };
/** @param {number} status @param {string} code @param {string} message */
const refuse = (status, code, message) => ({ status, body: { error: code, code, message } });
const isObj = (/** @type {unknown} */ v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isRole = (/** @type {string | null} */ role) => role === 'editor' || role === 'owner';
const shaOf = (/** @type {Buffer} */ b) => createHash('sha256').update(b).digest('hex');

// ------------------------------------------------------------------ the config file

/** @typedef {{ version: 1, url: string | null, user: { id: string, username: string, display_name: string } | null, key_name: string | null, key_id: string | null, books: Record<string, { last_sync: string, base: Record<string, string> }> }} SyncConfig */

/** @returns {SyncConfig} */
const emptyConfig = () => ({ version: 1, url: null, user: null, key_name: null, key_id: null, books: {} });

const strOrNull = (/** @type {unknown} */ v) => v === null || typeof v === 'string';

/** @param {any} j @returns {SyncConfig | null} */
function validConfig(j) {
  if (!isObj(j) || j.version !== 1 || !strOrNull(j.url) || !strOrNull(j.key_name) || !strOrNull(j.key_id) || !isObj(j.books)) return null;
  if (j.user !== null && !(isObj(j.user) && typeof j.user.id === 'string' && typeof j.user.username === 'string' && typeof j.user.display_name === 'string')) return null;
  for (const entry of Object.values(j.books)) {
    if (!isObj(entry) || typeof entry.last_sync !== 'string' || !isObj(entry.base)) return null;
    if (!Object.values(entry.base).every((s) => typeof s === 'string' && SHA_RE.test(s))) return null;
  }
  return j;
}

/** @returns {Promise<{ state: 'none' } | { state: 'damaged' } | { state: 'ok', config: SyncConfig }>} */
async function loadConfig() {
  const raw = await readUserConfig(CONFIG_FILE);
  if (raw === null) return { state: 'none' };
  const config = validConfig(raw);
  return config ? { state: 'ok', config } : { state: 'damaged' };
}

/** @param {SyncConfig} config */
async function saveConfig(config) {
  const r = await writeUserConfig(CONFIG_FILE, config);
  if (!r.ok) throw new Error(r.message);
}

const damaged = () => refuse(503, 'SYNC_CONFIG_DAMAGED', 'the sync settings file is damaged; it was left as it is');

/** The connected server, or a refusal. @param {any} state */
async function connection(state) {
  const loaded = await loadConfig();
  if (loaded.state !== 'ok' || loaded.config.url === null || loaded.config.user === null) return { refusal: refuse(409, 'NOT_CONNECTED', 'no server is connected') };
  let key;
  try {
    key = await state.sync.keystore.get(KEY_ID);
  } catch (e) {
    return { refusal: keystoreRefusal(e) };
  }
  if (key === null) return { refusal: refuse(409, 'NOT_CONNECTED', 'no server is connected') };
  return { config: loaded.config, url: loaded.config.url, client: createSyncClient({ url: loaded.config.url, key }) };
}

/** @param {any} e */
function keystoreRefusal(e) {
  if (e?.code === 'LOCKED') return refuse(503, 'KEY_LOCKED', e.message ?? 'the stored keys cannot be unlocked');
  return refuse(503, 'KEY_FAILED', e?.message ?? 'the key store failed');
}

/** The host's reason for a refusal, for the result line: its first validation finding, else its message. @param {unknown} e */
function hostReason(e) {
  if (!(e instanceof SyncError)) return null;
  const d = /** @type {any[]} */ (/** @type {any} */ (e).diagnostics ?? []).find((x) => x && typeof x.message === 'string');
  const text = d ? `${d.code ? `${d.code} ` : ''}${d.file ? `${d.file}: ` : ''}${d.message}` : e.message;
  return typeof text === 'string' && text !== '' ? text.slice(0, 300) : null;
}

/** Map a host or transport failure to a reply; anything else is rethrown. @param {any} e */
function hostRefusal(e) {
  if (e instanceof SyncError) {
    if (e.code === 'TOKEN') return refuse(401, 'TOKEN', 'the server refused this key');
    return refuse(502, e.code, e.message);
  }
  if (e instanceof SyncTransportError) return refuse(502, 'UNREACHABLE', e.message);
  throw e;
}

// ------------------------------------------------------------------ reads

/** @param {any} _repository @param {any} state @param {string} what @param {URLSearchParams} params */
export async function handleSyncLocalRead(_repository, state, what, params) {
  if (state?.sync?.shared) return NOT_SHARED;
  if (what === 'config') return readConfig();
  if (what === 'conflict') return readConflict(_repository, state, params);
  return { status: 404, body: { error: 'not_found' } };
}

async function readConfig() {
  const loaded = await loadConfig();
  const c = loaded.state === 'ok' && loaded.config.url !== null && loaded.config.user !== null ? loaded.config : null;
  /** @type {Record<string, { last_sync: string }>} */
  const books = {};
  if (c) for (const [id, b] of Object.entries(c.books)) books[id] = { last_sync: b.last_sync };
  return {
    status: 200,
    body: {
      connected: c !== null,
      url: c?.url ?? null,
      user: c?.user ? { username: c.user.username, display_name: c.user.display_name } : null,
      key_name: c?.key_name ?? null,
      books,
    },
  };
}

/** @param {any} repository @param {any} state @param {URLSearchParams} params */
async function readConflict(repository, state, params) {
  const bookId = params.get('book');
  const rel = params.get('path');
  if (bookId === null || bookId === '' || !isSyncablePath(rel)) return refuse(400, 'BAD_ARGS', 'book and a syncable path are required');
  const conn = await connection(state);
  if (conn.refusal) return conn.refusal;
  const root = await repository.bookRoot(bookId);
  if (!root) return { status: 404, body: { error: 'not_found', message: 'no such book here' } };
  const path = /** @type {string} */ (rel);
  const mine = (await (await openStore(root)).read(path))?.bytes ?? null;
  /** @type {Buffer | null} */
  let server = null;
  try {
    try {
      server = (await conn.client.file(bookId, path)).bytes;
    } catch (e) {
      if (!(e instanceof SyncError && e.code === 'NOT_FOUND')) throw e;
    }
  } catch (e) {
    return hostRefusal(e);
  }
  const ext = path.includes('.') ? /** @type {string} */ (path.split('.').pop()).toLowerCase() : '';
  const decode = (/** @type {Buffer} */ b) => {
    const s = new TextDecoder('utf-8').decode(b);
    return s.includes('�') ? null : s;
  };
  const mineText = mine === null ? null : decode(mine);
  const serverText = server === null ? null : decode(server);
  const text = TEXT_EXTENSIONS.has(ext) && (mine === null || mineText !== null) && (server === null || serverText !== null);
  return { status: 200, body: { path, text, mine: text ? mineText : null, server: text ? serverText : null } };
}

// ------------------------------------------------------------------ writes

/** @param {any} repository @param {{ route: string }} match @param {Record<string, any>} body @param {any} state */
export async function handleSyncLocalWrite(repository, match, body, state) {
  if (state?.sync?.shared) return NOT_SHARED;
  switch (match.route) {
    case 'sync-connect':
      return connect(body, state);
    case 'sync-disconnect':
      return disconnect(state);
    case 'sync-plan': {
      const ids = idList(body.books);
      if (ids === false) return refuse(400, 'BAD_ARGS', 'books must be a list of book ids');
      const conn = await connection(state);
      if (conn.refusal) return conn.refusal;
      try {
        const plan = await computePlan(repository, conn, ids);
        return { status: 200, body: { server: { url: conn.url, user: conn.config.user }, books: plan.map(publicEntry) } };
      } catch (e) {
        return hostRefusal(e);
      }
    }
    case 'sync-run':
      return run(repository, body, state);
    default:
      return { status: 404, body: { error: 'not_found' } };
  }
}

/** @param {unknown} v @returns {string[] | null | false} null = every book, false = invalid */
function idList(v) {
  if (v === undefined) return null;
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string' && x !== '')) return false;
  return v;
}

/** @param {Record<string, any>} body @param {any} state */
async function connect(body, state) {
  const loaded = await loadConfig();
  if (loaded.state === 'damaged') return damaged();
  const previous = loaded.state === 'ok' ? loaded.config : emptyConfig();
  let url;
  try {
    url = vetSyncUrl(typeof body.url === 'string' ? body.url.trim() : '');
  } catch (e) {
    if (e instanceof SyncTransportError) return refuse(400, 'BAD_URL', e.message);
    throw e;
  }
  const key = body.key;
  if (typeof key !== 'string' || !key.startsWith('sfs_') || key.length < 5 || key.length > 8192) return refuse(400, 'BAD_KEY', 'the key must start with sfs_');
  /** @type {any} */
  let me;
  try {
    me = await createSyncClient({ url, key }).me();
  } catch (e) {
    return hostRefusal(e);
  }
  const user = me?.user;
  if (!isObj(user) || typeof user.id !== 'string') return refuse(502, 'BAD_ANSWER', 'the server did not say who this key belongs to');
  const who = { id: user.id, username: typeof user.username === 'string' ? user.username : '', display_name: typeof user.display_name === 'string' ? user.display_name : '' };
  try {
    await state.sync.keystore.set(KEY_ID, key);
  } catch (e) {
    return keystoreRefusal(e);
  }
  const same = previous.url === url && previous.user?.id === who.id;
  /** @type {SyncConfig} */
  const config = {
    version: 1,
    url,
    user: who,
    key_name: typeof me?.key?.name === 'string' ? me.key.name : null,
    key_id: typeof me?.key?.id === 'string' ? me.key.id : null,
    books: same ? previous.books : {},
  };
  await saveConfig(config);
  return { status: 200, body: { ok: true, url, user: { username: who.username, display_name: who.display_name }, key_name: config.key_name } };
}

/** @param {any} state */
async function disconnect(state) {
  const loaded = await loadConfig();
  if (loaded.state === 'damaged') return damaged();
  try {
    await state.sync.keystore.remove(KEY_ID);
  } catch (e) {
    return keystoreRefusal(e);
  }
  await saveConfig(emptyConfig());
  return { status: 200, body: { ok: true } };
}

// ------------------------------------------------------------------ the plan

/**
 * @typedef {{ id: string, title: string, slug: string, role: string | null, where: 'both' | 'local-only' | 'server-only', can_push: boolean,
 *   plan: ReturnType<typeof planBook> | null, plan_id: string | null, counts: Record<string, number>, root: string | null, folder: string | null,
 *   localManifest: { path: string, sha256: string }[], remoteManifest: { path: string, sha256: string }[], base: Record<string, string>, extra: Record<string, boolean> }} Entry
 */

/**
 * The fresh plan of every wanted book (null = all), merged by book id across this library and the host.
 * @param {any} repository @param {{ client: any, config: SyncConfig }} conn @param {string[] | null} wanted
 * @returns {Promise<Entry[]>}
 */
async function computePlan(repository, conn, wanted) {
  const want = wanted === null ? null : new Set(wanted);
  const local = new Map((await repository.listBooks()).filter((/** @type {any} */ b) => typeof b.id === 'string').map((/** @type {any} */ b) => [b.id, b]));
  const hostBooks = new Map(((await conn.client.books())?.books ?? []).map((/** @type {any} */ b) => [b.id, b]));
  const ids = [...new Set([...local.keys(), ...hostBooks.keys()])].filter((id) => want === null || want.has(id));
  /** @type {Entry[]} */
  const out = [];
  for (const id of ids) {
    const l = /** @type {any} */ (local.get(id));
    const h = /** @type {any} */ (hostBooks.get(id));
    const title = l?.title ?? h?.title ?? id;
    const slug = l?.slug ?? h?.slug ?? '';
    const zero = { push: 0, pull: 0, delete_local: 0, delete_remote: 0, conflict: 0, blocked: 0 };
    /** @type {Entry} */
    const entry = { id, title, slug, role: h?.role ?? null, where: 'both', can_push: false, plan: null, plan_id: null, counts: zero, root: null, folder: null, localManifest: [], remoteManifest: [], base: {}, extra: {} };
    if (l && h) {
      const root = await repository.bookRoot(id);
      if (!root) continue;
      const manifest = await conn.client.manifest(id);
      const role = typeof manifest?.role === 'string' ? manifest.role : (h.role ?? null);
      const base = conn.config.books[id]?.base ?? {};
      const localManifest = await bookManifest(root);
      const remoteManifest = Array.isArray(manifest?.files) ? manifest.files : [];
      const canPush = isRole(role);
      const plan = planBook({ local: localManifest, remote: remoteManifest, base, canPush });
      Object.assign(entry, { role, can_push: canPush, plan, plan_id: planId({ id, items: plan.items }), counts: plan.counts, root, localManifest, remoteManifest, base });
    } else if (l) {
      const root = await repository.bookRoot(id);
      if (!root) continue;
      const localManifest = await bookManifest(root);
      const segments = String(l.path ?? '').split('/').filter(Boolean);
      Object.assign(entry, { where: 'local-only', root, localManifest, counts: { ...zero, push: localManifest.length }, folder: segments.length > 0 ? segments[segments.length - 1] : slug, extra: { can_upload: true } });
    } else {
      Object.assign(entry, { where: 'server-only', extra: { can_pull_new: true } });
    }
    out.push(entry);
  }
  return out.sort((a, b) => (a.title < b.title ? -1 : a.title > b.title ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** @param {Entry} e */
function publicEntry(e) {
  return {
    id: e.id,
    title: e.title,
    slug: e.slug,
    role: e.role,
    where: e.where,
    can_push: e.can_push,
    ...e.extra,
    plan_id: e.plan_id,
    counts: e.counts,
    items: (e.plan?.items ?? []).map((i) => ({ path: i.path, action: i.action, ...(i.conflict !== undefined ? { conflict: i.conflict } : {}), ...(i.wanted !== undefined ? { wanted: i.wanted } : {}) })),
  };
}

// ------------------------------------------------------------------ run

/** @param {string} root @param {string} hostName */
function localAdapter(root, hostName) {
  const opened = openStore(root);
  return {
    /** @param {string} p */
    async read(p) {
      return (await (await opened).read(p))?.bytes ?? null;
    },
    /** @param {{ path: string, base_sha256: string | null, bytes: Buffer | null }[]} files @returns {Promise<{ ok: true } | { ok: false, code: string, path?: string }>} */
    async apply(files) {
      /** @type {string | null} */
      let failedPath = null;
      const store = await opened;
      const result = await runAsActor({ kind: 'sync', id: 'server', name: hostName }, () =>
        store.batch('syncApply', { files: files.map((f) => f.path) }, async (/** @type {any} */ tx) => {
          for (const f of files) {
            const r = f.bytes === null ? await tx.remove(f.path, { baseSha256: f.base_sha256 }) : f.base_sha256 === null ? await tx.create(f.path, f.bytes) : await tx.write(f.path, f.bytes, { baseSha256: f.base_sha256 });
            if (!r?.ok) {
              failedPath = f.path;
              return r;
            }
          }
          return null;
        }),
      );
      if (result.ok) return { ok: true };
      const code = ['CONFLICT', 'NOT_FOUND', 'EXISTS'].includes(result.code) ? 'LOCAL_CHANGED' : result.code;
      return { ok: false, code, ...(failedPath !== null ? { path: failedPath } : {}) };
    },
  };
}

/** @param {unknown} v @returns {string[] | false} */
function plainIds(v) {
  if (v === undefined) return [];
  if (!Array.isArray(v) || !v.every((x) => typeof x === 'string' && x !== '')) return false;
  return [...new Set(v)];
}

/** @param {any} repository @param {Record<string, any>} body @param {any} state */
async function run(repository, body, state) {
  const sent = body.books === undefined ? [] : body.books;
  if (!Array.isArray(sent) || !sent.every((b) => isObj(b) && typeof b.id === 'string' && typeof b.plan_id === 'string')) return refuse(400, 'BAD_ARGS', 'books must be a list of { id, plan_id }');
  const pullNew = plainIds(body.pull_new);
  const pushNew = plainIds(body.push_new);
  if (pullNew === false || pushNew === false) return refuse(400, 'BAD_ARGS', 'pull_new and push_new must be lists of book ids');
  const resolutions = body.resolutions ?? {};
  if (!isObj(resolutions)) return refuse(400, 'BAD_ARGS', 'resolutions must be an object');
  for (const per of Object.values(resolutions)) {
    if (!isObj(per) || !Object.values(per).every((c) => c === 'mine' || c === 'server')) return refuse(400, 'BAD_ARGS', 'a resolution must be "mine" or "server"');
  }
  const loaded = await loadConfig();
  if (loaded.state === 'damaged') return damaged();
  const conn = await connection(state);
  if (conn.refusal) return conn.refusal;
  const hostName = new URL(conn.url).host;

  /** @type {Entry[]} */
  let entries;
  try {
    entries = await computePlan(repository, conn, [...new Set([...sent.map((b) => b.id), ...pullNew, ...pushNew])]);
  } catch (e) {
    return hostRefusal(e);
  }
  const byId = new Map(entries.map((e) => [e.id, e]));
  for (const b of sent) {
    const e = byId.get(b.id);
    if (!e || e.where !== 'both' || e.plan_id !== b.plan_id) return refuse(409, 'PLAN_CHANGED', 'something changed since the preview; check again');
  }

  const config = conn.config;
  const results = [];
  /** @type {{ code: string, message: string } | null} */
  let fatal = null;
  for (const b of sent) {
    const e = /** @type {Entry} */ (byId.get(b.id));
    if (fatal) {
      results.push({ id: e.id, title: e.title, ok: false, code: fatal.code, pushed: 0, pulled: 0, conflicts_left: e.counts.conflict });
      continue;
    }
    const plan = /** @type {ReturnType<typeof planBook>} */ (e.plan);
    const chosen = isObj(resolutions[e.id]) ? resolutions[e.id] : {};
    /** @type {any[]} */
    const steps = [];
    let left = 0;
    for (const item of plan.items) {
      if (item.action === 'push' || item.action === 'pull' || item.action === 'delete-local' || item.action === 'delete-remote') steps.push({ path: item.path, action: item.action, local: item.local, remote: item.remote });
      else if (item.action === 'conflict') {
        const choice = Object.hasOwn(chosen, item.path) ? chosen[item.path] : undefined;
        if (choice === 'server' || (choice === 'mine' && e.can_push)) steps.push(resolveItem(item, choice));
        else left++;
      }
    }
    try {
      const r = await runBookSync({ bookId: e.id, steps, client: conn.client, local: localAdapter(/** @type {string} */ (e.root), hostName) });
      config.books[e.id] = { last_sync: new Date().toISOString(), base: nextBase({ base: e.base, same: plan.same, agreed: r.agreed, localNow: e.localManifest, remoteNow: e.remoteManifest }) };
      await saveConfig(config);
      results.push({ id: e.id, title: e.title, ok: r.ok, ...(r.code !== undefined ? { code: r.code } : {}), ...(r.path !== undefined ? { path: r.path } : {}), pushed: r.pushed.length, pulled: r.pulled.length, conflicts_left: left });
    } catch (err) {
      const refusal = hostRefusal(err);
      const code = refusal.body.code;
      if (code === 'TOKEN' || code === 'UNREACHABLE') fatal = { code, message: refusal.body.message };
      results.push({ id: e.id, title: e.title, ok: false, code, pushed: 0, pulled: 0, conflicts_left: left });
    }
  }

  for (const id of pullNew) {
    const e = byId.get(id);
    if (fatal) {
      results.push({ id, title: e?.title ?? id, ok: false, code: fatal.code, pushed: 0, pulled: 0, conflicts_left: 0 });
      continue;
    }
    if (!e || e.where !== 'server-only') {
      results.push({ id, title: e?.title ?? id, ok: false, code: e ? 'EXISTS' : 'NOT_FOUND', pushed: 0, pulled: 0, conflicts_left: 0 });
      continue;
    }
    try {
      const r = await pullNewBook(repository, conn, e, hostName);
      if (r.ok) {
        config.books[id] = { last_sync: new Date().toISOString(), base: r.base };
        await saveConfig(config);
      }
      results.push({ id, title: e.title, ok: r.ok, ...(r.code !== undefined ? { code: r.code } : {}), ...(r.path !== undefined ? { path: r.path } : {}), pushed: 0, pulled: r.pulled, conflicts_left: 0, ...(r.ok ? { created: 'local' } : {}) });
    } catch (err) {
      const refusal = hostRefusal(err);
      if (refusal.body.code === 'TOKEN' || refusal.body.code === 'UNREACHABLE') fatal = { code: refusal.body.code, message: refusal.body.message };
      results.push({ id, title: e.title, ok: false, code: refusal.body.code, pushed: 0, pulled: 0, conflicts_left: 0 });
    }
  }

  for (const id of pushNew) {
    const e = byId.get(id);
    if (fatal) {
      results.push({ id, title: e?.title ?? id, ok: false, code: fatal.code, pushed: 0, pulled: 0, conflicts_left: 0 });
      continue;
    }
    if (!e || e.where !== 'local-only') {
      results.push({ id, title: e?.title ?? id, ok: false, code: e ? 'EXISTS' : 'NOT_FOUND', pushed: 0, pulled: 0, conflicts_left: 0 });
      continue;
    }
    try {
      const r = await pushNewBook(conn, e);
      if (r.ok) {
        config.books[id] = { last_sync: new Date().toISOString(), base: r.base };
        await saveConfig(config);
      }
      results.push({ id, title: e.title, ok: r.ok, ...(r.code !== undefined ? { code: r.code } : {}), pushed: r.pushed, pulled: 0, conflicts_left: 0, ...(r.ok ? { created: 'server' } : {}) });
    } catch (err) {
      const refusal = hostRefusal(err);
      if (refusal.body.code === 'TOKEN' || refusal.body.code === 'UNREACHABLE') fatal = { code: refusal.body.code, message: refusal.body.message };
      results.push({ id, title: e.title, ok: false, code: refusal.body.code, ...(hostReason(err) ? { message: hostReason(err) } : {}), pushed: 0, pulled: 0, conflicts_left: 0 });
    }
  }

  return { status: 200, body: { ok: results.every((r) => r.ok), results } };
}

/**
 * Download a host-only book and create it as a new folder of this library.
 * @param {any} repository @param {{ client: any }} conn @param {Entry} entry @param {string} hostName
 * @returns {Promise<{ ok: boolean, code?: string, path?: string, pulled: number, base: Record<string, string> }>}
 */
async function pullNewBook(repository, conn, entry, hostName) {
  if (await repository.bookRoot(entry.id)) return { ok: false, code: 'EXISTS', pulled: 0, base: {} };
  const manifest = await conn.client.manifest(entry.id);
  const list = Array.isArray(manifest?.files) ? manifest.files : [];
  /** @type {Map<string, Buffer>} */
  const files = new Map();
  /** @type {Record<string, string>} */
  const base = {};
  for (const f of list) {
    let got;
    try {
      got = await conn.client.file(entry.id, f.path);
    } catch (e) {
      if (e instanceof SyncError && e.code === 'NOT_FOUND') return { ok: false, code: 'SERVER_CHANGED', path: f.path, pulled: 0, base: {} };
      throw e;
    }
    if (got.sha256 !== f.sha256) return { ok: false, code: 'SERVER_CHANGED', path: f.path, pulled: 0, base: {} };
    files.set(f.path, got.bytes);
    base[f.path] = f.sha256;
  }
  const stem = String(entry.slug || manifest?.book?.slug || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90) || 'book';
  for (let n = 1; n <= MAX_FOLDER_TRIES; n++) {
    const folder = n === 1 ? stem : `${stem}-${n}`;
    const made = await runAsActor({ kind: 'sync', id: 'server', name: hostName }, () => repository.createBookFromFiles(folder, files));
    if (made.ok) return { ok: true, path: made.path, pulled: files.size, base };
    if (made.code !== 'FOLDER_EXISTS') return { ok: false, code: made.code, pulled: 0, base: {} };
  }
  return { ok: false, code: 'FOLDER_EXISTS', pulled: 0, base: {} };
}

/**
 * Upload a local-only book to the host.
 * @param {{ client: any }} conn @param {Entry} entry
 * @returns {Promise<{ ok: boolean, code?: string, pushed: number, base: Record<string, string> }>}
 */
async function pushNewBook(conn, entry) {
  const store = await openStore(/** @type {string} */ (entry.root));
  /** @type {{ path: string, bytes: Buffer }[]} */
  const files = [];
  /** @type {Record<string, string>} */
  const base = {};
  for (const f of await bookManifest(/** @type {string} */ (entry.root))) {
    const got = await store.read(f.path);
    if (!got) return { ok: false, code: 'LOCAL_CHANGED', pushed: 0, base: {} };
    files.push({ path: f.path, bytes: got.bytes });
    base[f.path] = shaOf(got.bytes);
  }
  // the host may already have another book in this folder: try `<folder>-2`, `-3`, ... (the book id, not the folder, is what sync matches on)
  const folder = entry.folder || entry.slug;
  for (let n = 1; n <= MAX_FOLDER_TRIES; n++) {
    try {
      await conn.client.createBook(n === 1 ? folder : `${folder}-${n}`, files);
      return { ok: true, pushed: files.length, base };
    } catch (e) {
      if (e instanceof SyncError && (e.code === 'FORBIDDEN' || e.code === 'ROLE')) return { ok: false, code: 'ROLE', pushed: 0, base: {} };
      if (e instanceof SyncError && e.code === 'FOLDER_EXISTS') continue;
      throw e;
    }
  }
  return { ok: false, code: 'FOLDER_EXISTS', pushed: 0, base: {} };
}
