// HTTP server: loopback guard, JSON API (reads, plus guarded writes), static web app.
import http from 'node:http';
import { createKeystore } from '@storyforge/ai';
import { createLibraryHost, runAs } from '@storyforge/core';
import { isAccessToken, openAgentRuns, openAiRuns, openExportLog, openExtensionApprovals, openNotifications, openSyncKeys, openWorkspaces } from '@storyforge/shared';
import { userConfigDir } from '@storyforge/store';
import { handlePluginRequest } from './api-v1.mjs';
import { createAgentService } from './agent-routes.mjs';
import { createAiService } from './ai-routes.mjs';
import { bearerOf } from './plugin-policy.mjs';
import { handleMcpRequest } from './mcp-route.mjs';
import { createOAuthLimiter, handleOAuthDecision, handleOAuthPublic, handleOAuthRequestInfo, isOAuthPublicPath, mcpChallenge } from './oauth-routes.mjs';
import { guardSeriesWrite, scopeRead } from './book-scope.mjs';
import { createPluginService } from './plugin-service.mjs';
import { createPresence } from './presence.mjs';
import { roleOnBook } from './policy.mjs';
import { checkModule, moduleOn, receiptsGate } from './preferences.mjs';
import { RESTORE_FOLDER_RE, handleApi, handleRestore, handleUpload, handleWrite, isApiPath, matchWriteRoute } from './router.mjs';
import { handleSharedRead, handleSharedWrite, matchSharedRoute } from './shared-routes.mjs';
import { hasRestoreHeaders, hasUploadHeaders, hasWriteHeaders, isRequestAllowed } from './security.mjs';
import { serveInteriorAsset, serveStatic } from './static.mjs';
import { SYNC_MAX_BODY_BYTES, handleSyncRequest } from './sync-api.mjs';
import pkg from '../package.json' with { type: 'json' };
import { createWebhookEvents } from './webhook-events.mjs';

const JSON_TYPE = 'application/json; charset=utf-8';
export const MAX_BODY_BYTES = 5 * 1024 * 1024;
/** The most one attachment upload may carry (M04-J04). */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;
/** v3 Phase 9 M1: the most one image upload (POST /assets) may carry. */
export const MAX_IMAGE_UPLOAD_BYTES = 10 * 1024 * 1024;
/** The most one backup restore upload may carry (M05-J03). */
export const MAX_RESTORE_BYTES = 512 * 1024 * 1024;

/**
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} body
 * @param {string[]} [setCookie]
 * @param {Record<string, string>} [extra] more headers (the OAuth endpoints: CORS, WWW-Authenticate)
 */
function sendJson(res, status, body, setCookie, extra) {
  const text = JSON.stringify(body);
  /** @type {Record<string, string | number | string[]>} */
  const headers = {
    'content-type': JSON_TYPE,
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  };
  if (setCookie && setCookie.length > 0) headers['set-cookie'] = setCookie;
  if (extra) Object.assign(headers, extra);
  res.writeHead(status, headers);
  res.end(text);
}

/**
 * Read a request body up to MAX_BODY_BYTES. Past the limit the rest is drained and discarded.
 * @param {import('node:http').IncomingMessage} req
 * @returns {Promise<{ tooLarge: true } | { tooLarge: false, buffer: Buffer }>}
 */
function readBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    let size = 0;
    let tooLarge = Number.isFinite(declared) && declared > MAX_BODY_BYTES;
    /** @type {Buffer[]} */
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      if (!tooLarge) chunks.push(chunk);
    });
    req.on('end', () => resolve(tooLarge ? { tooLarge: true } : { tooLarge: false, buffer: Buffer.concat(chunks) }));
    req.on('error', reject);
  });
}

/**
 * Read an upload body, never holding more than `max` bytes: a declared length over the limit is refused before reading, and a body that grows past it
 * (a missing or false length) stops being kept at once; the rest is drained and discarded.
 * @param {import('node:http').IncomingMessage} req @param {number} max
 * @returns {Promise<{ tooLarge: true } | { tooLarge: false, buffer: Buffer }>}
 */
function readUpload(req, max) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    let size = 0;
    let tooLarge = Number.isFinite(declared) && declared > max;
    /** @type {Buffer[]} */
    let chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > max) tooLarge = true;
      if (tooLarge) chunks = [];
      else chunks.push(chunk);
    });
    req.on('end', () => resolve(tooLarge ? { tooLarge: true } : { tooLarge: false, buffer: Buffer.concat(chunks) }));
    req.on('error', reject);
  });
}

/** The only Origin values POST /mcp accepts: ChatGPT's connectors. Any other Origin is a browser page and is refused. */
export const MCP_ORIGINS = Object.freeze(['https://chatgpt.com', 'https://chat.openai.com']);

/**
 * One line on stderr (the service journal) per POST /mcp request, to see how an MCP client talks to the server: the method, the answer code, whether a key and an
 * Origin header came, the client's name and the JSON-RPC method. Never the key, the body, a book's content or the client's address.
 * @param {import('node:http').IncomingMessage} req
 * @param {string | null} bearer what bearerOf() found: null (no Authorization header), '' (not a Bearer token) or the token
 */
function mcpRequestLog(req, bearer) {
  const clean = (/** @type {unknown} */ v, n = 120) => (typeof v === 'string' ? v.replace(/[^\x20-\x7e]/g, '?').slice(0, n) : undefined);
  const seen = {
    /** @type {unknown} */ rpc: undefined,
    /** @type {any} */ reply: undefined,
    /** @param {number} status */
    write(status) {
      const result = seen.reply?.result;
      const line = {
        method: req.method,
        status,
        auth: bearer === null ? 'none' : bearer === '' ? 'not-bearer' : 'bearer',
        origin: clean(req.headers.origin) ?? null,
        client: clean(req.headers['user-agent']) ?? null,
        rpc: clean(seen.rpc, 40) ?? null,
        ...(Array.isArray(result?.tools) ? { tools: result.tools.length } : {}),
        ...(typeof result?.protocolVersion === 'string' ? { protocol: result.protocolVersion } : {}),
        ...(typeof seen.reply?.error?.code === 'number' ? { rpc_error: seen.reply.error.code } : {}),
        ...(typeof seen.reply?.code === 'string' ? { code: seen.reply.code } : {}),
        content_type: clean(req.headers['content-type'], 60) ?? null,
        accept: clean(req.headers.accept, 80) ?? null,
        mcp_protocol: clean(req.headers['mcp-protocol-version'], 20) ?? null,
      };
      process.stderr.write(`storyforge: mcp request ${JSON.stringify(line)}\n`);
    },
  };
  return seen;
}

/**
 * This server's address as the client reached it, for links in MCP tool results: https behind the TLS proxy (shared mode), http on this computer. The Host header
 * has already passed the host check in shared mode; anything that is not a plain host[:port] gives '' (no links).
 * @param {import('node:http').IncomingMessage} req
 */
function publicOrigin(req) {
  const host = String(req.headers.host ?? '');
  if (!/^[A-Za-z0-9.-]+(:[0-9]{1,5})?$/.test(host)) return '';
  const https = /** @type {any} */ (req.socket)?.encrypted || String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https';
  return `${https ? 'https' : 'http'}://${host}`;
}

/**
 * @param {{ repository?: import('@storyforge/core').FileRepository, host?: ReturnType<typeof createLibraryHost>, webRoot?: string,
 *           recoverReport?: unknown, instance?: { pid: number, started_at: string, lock: string }, maxRestoreBytes?: number }} options
 *   `host` owns the library being served and switches to another one (POST /api/library/open); without it the
 *   server makes one around `repository`, which holds no lock of its own. Every request uses the host's current repository.
 *   `recoverReport` is the result of the recover() run at startup; GET /api/recover/last serves it.
 *   `instance` is what GET /api/status reports about this process (the lock it holds); default: no lock.
 *   `maxRestoreBytes` is the size cap of the backup restore upload (default 512 MB; tests lower it).
 *   `shared` (M07-J03) turns on shared mode: `gate` is createSharedGate(...) from shared-gate.mjs; `data` is the open shared data, `settings` the owner's settings,
 *   `audit` appends one audit event, `publicUrl` is the address links are built on (else the request's own Host). Without it the server is in personal mode:
 *   loopback clients only, no accounts, no policy.
 *   `profile` is the name of the profile this run uses (M07-J04; the CLI takes it from --profile or STORYFORGE_PROFILE); the switcher in Settings changes it for the run.
 *   `shared.dir` (M08-J02) is the shared-data folder: shared mode keeps plugin tokens and webhook subscriptions there (personal mode keeps them in the user config folder).
 *   `database` (Phase 1, `serve --database`) is an async function returning `{ kind, library_id, files }` for GET /api/status; absent in file mode.
 *   `safeMode` (V3-P7) is read once at start (the CLI takes it from --safe-mode or STORYFORGE_SAFE_MODE=1): no extension contributes anything; GET /api/status says so.
 *   `integrations` (M08-J02) is a test seam for webhook delivery ({ deliver, backoffMs, timeoutMs, now, sleep }); production never sets it.
 * @returns {import('node:http').Server} not yet listening; callers bind it to 127.0.0.1 (personal mode) or the shared-mode host
 */
export function createServer({ repository, host, webRoot, recoverReport, instance, maxRestoreBytes = MAX_RESTORE_BYTES, shared = null, profile = 'default', integrations, database, safeMode = false }) {
  const gate = shared ? shared.gate : null;
  /** Classes whose calls are audited (contract M07-J03 section 4). */
  const AUDITED = new Set(['write', 'suggest', 'comment', 'admin', 'ai']);
  /** The ids a write route is about: book, then the most specific object. @param {Record<string, any>} m */
  const targetOf = (m) => [m.bookId, m.sceneId ?? m.entryId ?? m.threadId ?? m.eventId ?? m.noteId ?? m.suggestionId ?? m.commentId ?? m.opId ?? m.profileId ?? m.tokenId ?? m.webhookId ?? m.n ?? m.slug].filter((x) => x !== undefined).join('/') || undefined;
  let libraryHost = host ?? null;
  if (!libraryHost && repository) {
    try {
      libraryHost = createLibraryHost({ repository });
    } catch {
      libraryHost = null; // a repository without a root cannot be switched away from
    }
  }
  // M08-J03: ONE key store for every secret of this process (AI keys, webhook signing secrets): in the user config folder, or the shared-data folder in shared mode
  const keystore = createKeystore({ dir: shared?.dir ?? userConfigDir() });
  // v3 ADR 0007: each person's workspace state (mode, tabs, recent places): the shared-data folder in shared mode (one entry per account; database
  // mode stores it in shared_doc), the user config folder in personal mode (one entry, "local"). Opened on first use; a damaged file never stops the server.
  /** @type {ReturnType<typeof openWorkspaces> | null} */
  let workspacesP = null;
  const workspaces = () => (workspacesP ??= openWorkspaces(shared?.dir ?? userConfigDir()).catch((e) => {
    workspacesP = null;
    throw e;
  }));
  /** Whose workspace a request reaches: the signed-in account in shared mode (never anything the request names), "local" in personal mode. */
  const workspaceOwner = (/** @type {any} */ who) => (gate ? (who?.kind === 'user' ? who.id : null) : 'local');
  // v3 Phase 5: the AI run history (ai-runs.json), kept beside the workspaces and opened on first use the same way
  /** @type {ReturnType<typeof openAiRuns> | null} */
  let aiRunsP = null;
  const aiRuns = () => (aiRunsP ??= openAiRuns(shared?.dir ?? userConfigDir()).catch((e) => {
    aiRunsP = null;
    throw e;
  }));
  // v3 Phase 9 M4: the export history (export-log.json), kept beside the workspaces and opened on first use the same way. Never in a book backup.
  /** @type {ReturnType<typeof openExportLog> | null} */
  let exportLogP = null;
  const exportLog = () => (exportLogP ??= openExportLog(shared?.dir ?? userConfigDir()).catch((e) => {
    exportLogP = null;
    throw e;
  }));
  // v3 Phase 9 M5 (ADR 0013): in-app notifications (notifications.json), kept beside the workspaces and opened on first use the same way. Ids only, never text.
  /** @type {ReturnType<typeof openNotifications> | null} */
  let notificationsP = null;
  const notifications = () => (notificationsP ??= openNotifications(shared?.dir ?? userConfigDir()).catch((e) => {
    notificationsP = null;
    throw e;
  }));
  // ADR 0016: device sync keys (sync-keys.json), shared mode only, kept beside the other shared-data stores and opened on first use the same way
  /** @type {ReturnType<typeof openSyncKeys> | null} */
  let syncKeysP = null;
  const syncKeys = () => (syncKeysP ??= openSyncKeys(/** @type {string} */ (shared?.dir)).catch((e) => {
    syncKeysP = null;
    throw e;
  }));
  // the in-app agent's run record (agent-runs.json, ADR 0015 amendment): opened on first use the same way; the agent runs in personal mode only
  /** @type {ReturnType<typeof openAgentRuns> | null} */
  let agentRunsP = null;
  const agentRuns = () => (agentRunsP ??= openAgentRuns(shared?.dir ?? userConfigDir()).catch((e) => {
    agentRunsP = null;
    throw e;
  }));
  const logNotification = (/** @type {any} */ e) => process.stderr.write(`storyforge: notification not written: ${e?.message ?? e}\n`);
  /** Fire-and-forget: tell members about a new comment or suggestion (owners and editors of the book, not the one who made it). */
  const notifyWrite = async (/** @type {any} */ match, /** @type {number} */ status, /** @type {any} */ body, /** @type {any} */ who) => {
    if (!gate || !shared?.data || who?.kind !== 'user' || status < 200 || status > 299) return;
    const kind = match.route === 'suggestion-create' ? 'suggestion' : match.route === 'comment-create' || match.route === 'comment-reply' ? 'comment' : null;
    if (kind === null || typeof match.bookId !== 'string') return;
    const ref = body?.id ?? body?.comment?.id ?? match.commentId;
    if (typeof ref !== 'string' || ref === '') return;
    const owners = shared.data.listMembers()
      .filter((/** @type {any} */ m) => !m.disabled && m.user !== who.id && ['owner', 'editor'].includes(String(roleOnBook({ kind: 'user', ...m, id: m.user }, match.bookId))))
      .map((/** @type {any} */ m) => m.user);
    if (owners.length === 0) return;
    const r = await (await notifications()).addMany(owners, { kind, book: match.bookId, ref });
    if (!r.ok) logNotification(r);
  };
  /** Fire-and-forget: a share link was opened; every owner is told. */
  const notifyShareOpened = async (/** @type {any} */ token) => {
    const share = shared?.data?.resolveShare(token);
    if (!share) return;
    const owners = shared.data.listMembers().filter((/** @type {any} */ m) => !m.disabled && m.role === 'owner').map((/** @type {any} */ m) => m.user);
    if (owners.length === 0) return;
    const r = await (await notifications()).addMany(owners, { kind: 'share-opened', book: share.book, ref: share.id });
    if (!r.ok) logNotification(r);
  };
  // V3-P7: the owner's approvals of declarative extensions (extensions.json), kept beside the workspaces and opened on first use the same way
  /** @type {ReturnType<typeof openExtensionApprovals> | null} */
  let extensionsP = null;
  const extensions = () => (extensionsP ??= openExtensionApprovals(shared?.dir ?? userConfigDir()).catch((e) => {
    extensionsP = null;
    throw e;
  }));
  const state = {
    lastRecover: recoverReport ?? { completed: [], rolledBack: [], needsAttention: [] },
    instance: instance ?? { pid: process.pid, started_at: new Date().toISOString(), lock: 'none' },
    host: libraryHost,
    ai: createAiService({ settings: { keystore } }), // optional AI workshop (M05-J04): profiles, session keys and stored previews live in this process only
    aiRuns,
    exportLog,
    notifications,
    extensions,
    safeMode: safeMode === true,
    runOwner: workspaceOwner,
    presence: createPresence(), // advisory "also in this scene" (M07-J03b): in memory only, expires after 60 s, never blocks a save
    profile,
    database: database ?? null,
    moduleOn: (/** @type {any} */ repo, /** @type {string} */ id, /** @type {any} */ which) => moduleOn(repo, state, id, which),
    // plugin tokens, webhook subscriptions and delivery (M08-J02): opened lazily; delivery is gated by the integrations module
    integrations: createPluginService({ shared, keystore, enabled: (/** @type {string} */ bookId) => moduleOn(current(), state, 'integrations', { bookId }), dispatcher: integrations }),
  };
  // ADR 0016: library sync, client side (sync-local-routes.mjs): personal mode only; the key lives in this process's one key store (id `sync.key`)
  state.sync = { shared: shared !== null, keystore };
  // the in-app agent (agent-routes.mjs): never in shared mode; it reaches the book only through this server's own /mcp, at the port it listens on
  state.agent = createAgentService({ shared: shared !== null, integrations: state.integrations, runLog: agentRuns, port: () => { const a = server.address(); return a && typeof a === 'object' ? a.port : 0; } });
  const hookEvents = createWebhookEvents({ service: state.integrations });
  // OAuth for the MCP service (oauth-routes.mjs): this server is its own authorization server. Its issuer is the public address in shared mode, else the address
  // the client reached (personal mode: this computer only).
  const oauthLimiter = createOAuthLimiter();
  const issuerOf = (/** @type {import('node:http').IncomingMessage} */ req) => (shared?.publicUrl ? new URL(shared.publicUrl).origin : publicOrigin(req));
  /** @type {WeakSet<object>} repositories that already know which modules are on (M07-J04: receipts are asked per book) */
  const gated = new WeakSet();
  const current = () => {
    const repo = /** @type {any} */ (libraryHost ? libraryHost.repository : repository);
    if (repo && typeof repo.setModuleGate === 'function' && !gated.has(repo)) {
      gated.add(repo);
      repo.setModuleGate(receiptsGate(repo, state));
    }
    return repo;
  };
  current();
  const server = http.createServer(async (req, res) => {
    try {
      // HEAD is a GET without the body (uptime monitors, curl -I): it passes every check a GET passes. Node already decided at this point to send no body for it.
      if (req.method === 'HEAD') req.method = 'GET';
      const address = server.address();
      const port = address && typeof address === 'object' ? address.port : 0;
      if (!gate && !isRequestAllowed(req, port)) return sendJson(res, 403, { error: 'forbidden' });

      const target = (req.url ?? '/').split('#')[0];
      const queryAt = target.indexOf('?');
      const pathname = queryAt < 0 ? target : target.slice(0, queryAt);
      const queryString = queryAt < 0 ? '' : target.slice(queryAt + 1);

      // M08-J02: a request with an Authorization header is a plugin request. It is decided by its own policy BEFORE the shared-mode gate and the member routes
      // (a bearer request carries no cookies, so the Origin and write-header checks do not apply and cookies are never read), and /api/v1 is reached only this way.
      const bearer = bearerOf(req);
      // OAuth (oauth-routes.mjs): the metadata, client registration, token and revocation endpoints. Like /mcp they are called by AI services, not by our pages,
      // so they come before the shared-mode Origin and cookie checks; they read no cookie and change nothing but oauth.json (and, on revoke, the connection).
      if (isOAuthPublicPath(pathname)) {
        if (gate && !gate.hostOk(req, port)) {
          req.resume();
          return sendJson(res, 403, { error: 'forbidden' });
        }
        const issuer = issuerOf(req);
        const r = await handleOAuthPublic({
          req, pathname, issuer, service: state.integrations, readBody: () => readBody(req), limiter: oauthLimiter,
          audit: gate && shared?.audit ? shared.audit : null,
        });
        if (r && r.status === 204) {
          res.writeHead(204, r.headers);
          return res.end();
        }
        if (r) return sendJson(res, r.status, r.body, undefined, r.headers);
      }
      // MCP over Streamable HTTP (mcp-route.mjs): the same bearer token and the same /api/v1 policy, one JSON-RPC message per POST. MCP clients are not
      // web pages, so a request that carries an Origin header is refused (no browser page can drive the tools with a token it was given), except ChatGPT's own
      // origins (MCP_ORIGINS): its connector servers may send one. The key is still required on every request.
      if (pathname === '/mcp') {
        const seen = mcpRequestLog(req, bearer);
        res.on('finish', () => seen.write(res.statusCode));
        if (gate && !gate.hostOk(req, port)) return sendJson(res, 403, { error: 'forbidden' });
        if (req.method !== 'POST' || (req.headers.origin !== undefined && !MCP_ORIGINS.includes(req.headers.origin))) {
          req.resume();
          return req.method !== 'POST' ? sendJson(res, 405, { error: 'method_not_allowed', message: 'MCP here is POST only (no SSE stream, no session)' }) : sendJson(res, 403, { error: 'forbidden', code: 'ORIGIN' });
        }
        if (!bearer) {
          req.resume();
          // RFC 9728: the challenge names the metadata, so an OAuth client (claude.ai, ChatGPT) finds the sign-in from here
          return sendJson(res, 401, { error: 'unauthorized', code: 'TOKEN', message: 'MCP needs an Authorization: Bearer token: an AI connection key, or an OAuth access token (a session cookie is never accepted here)' }, undefined, { 'www-authenticate': mcpChallenge(issuerOf(req), bearer === '') });
        }
        const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
        if (type !== 'application/json') {
          req.resume();
          return sendJson(res, 415, { error: 'unsupported_media_type', message: 'send content-type: application/json' });
        }
        const read = await readBody(req);
        if (read.tooLarge) return sendJson(res, 413, { error: 'too_large' });
        let message;
        try {
          message = JSON.parse(read.buffer.toString('utf8'));
        } catch {
          return sendJson(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'parse error' } });
        }
        seen.rpc = /** @type {any} */ (message)?.method;
        const r = await handleMcpRequest({
          bearer, message, repository: current(), state, service: state.integrations,
          audit: gate && shared?.audit ? shared.audit : null, ip: req.socket?.remoteAddress,
          afterProposal: (book, proposal, by) => void hookEvents.afterProposal(current(), book, proposal, by).catch(() => {}),
          origin: publicOrigin(req),
        });
        seen.reply = /** @type {any} */ (r.body);
        if (r.status === 401) return sendJson(res, 401, r.body, undefined, { 'www-authenticate': mcpChallenge(issuerOf(req), true) });
        if (r.status === 202) {
          res.writeHead(202, { 'cache-control': 'no-store', 'content-length': 0 });
          return res.end();
        }
        return sendJson(res, r.status, r.body);
      }
      // ADR 0016: library sync, host side. Shared mode only (a personal-mode server is never a sync host). Decided by the device sync key alone, before the
      // plugin branch and the member routes: cookies are never read, and a plugin token or an OAuth token is refused here.
      if (pathname === '/api/sync/v1' || pathname.startsWith('/api/sync/v1/')) {
        if (!gate || !shared) {
          if (req.method !== 'GET') req.resume();
          return sendJson(res, 404, { error: 'not_found', message: 'this server is not a sync host (shared mode only)' });
        }
        if (!gate.hostOk(req, port)) {
          req.resume();
          return sendJson(res, 403, { error: 'forbidden' });
        }
        if (!bearer) {
          if (req.method !== 'GET') req.resume();
          return sendJson(res, 401, { error: 'unauthorized', code: 'TOKEN', message: 'sync needs a device sync key (Authorization: Bearer sfs_...); a session cookie is never accepted here' });
        }
        const readJson = async () => {
          const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
          if (type !== 'application/json') {
            req.resume();
            return { ok: /** @type {const} */ (false), status: 415, body: { error: 'unsupported_media_type', message: 'send content-type: application/json' } };
          }
          const read = await readUpload(req, SYNC_MAX_BODY_BYTES);
          if (read.tooLarge) return { ok: /** @type {const} */ (false), status: 413, body: { error: 'too_large', message: 'a sync request is at most 32 MB; send fewer files at once' } };
          try {
            return { ok: /** @type {const} */ (true), value: JSON.parse(read.buffer.toString('utf8') || '{}') };
          } catch {
            return { ok: /** @type {const} */ (false), status: 400, body: { error: 'bad_request', message: 'body is not valid JSON' } };
          }
        };
        const r = await handleSyncRequest({ method: req.method ?? 'GET', pathname, params: new URLSearchParams(queryString), bearer, repository: current(), keys: syncKeys, data: shared.data, readJson, version: pkg.version });
        if (req.method !== 'GET' && !req.readableEnded) req.resume(); // a refused request's body is never read
        if (shared.audit) {
          await shared.audit({ ...r.event, result: r.status, ...(r.status === 401 ? { ip: req.socket?.remoteAddress } : {}) }).catch((e) => process.stderr.write(`storyforge: audit write failed: ${e?.message ?? e}
`));
        }
        return sendJson(res, r.status, r.body);
      }
      if (bearer !== null || pathname === '/api/v1' || pathname.startsWith('/api/v1/')) {
        if (gate && !gate.hostOk(req, port)) return sendJson(res, 403, { error: 'forbidden' }); // personal mode already passed its loopback and Host check above
        if (bearer === null) {
          if (req.method !== 'GET') req.resume();
          return sendJson(res, 401, { error: 'unauthorized', code: 'TOKEN', message: 'API v1 needs an Authorization: Bearer token (a session cookie is never accepted here)' });
        }
        // an OAuth access token's audience is the MCP service (resource <origin>/mcp); it is never a key for API v1
        if (isAccessToken(bearer)) {
          if (req.method !== 'GET') req.resume();
          return sendJson(res, 401, { error: 'unauthorized', code: 'TOKEN', message: 'an OAuth access token works only at /mcp; API v1 needs an AI connection or plugin key' });
        }
        const readJson = async () => {
          const type = String(req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
          if (type !== 'application/json') return { ok: /** @type {const} */ (false), status: 415, body: { error: 'unsupported_media_type', message: 'send content-type: application/json' } };
          const read = await readBody(req);
          if (read.tooLarge) return { ok: /** @type {const} */ (false), status: 413, body: { error: 'too_large' } };
          try {
            return { ok: /** @type {const} */ (true), value: JSON.parse(read.buffer.toString('utf8') || '{}') };
          } catch {
            return { ok: /** @type {const} */ (false), status: 400, body: { error: 'bad_request', message: 'body is not valid JSON' } };
          }
        };
        const r = await handlePluginRequest({ method: req.method ?? 'GET', pathname, params: new URLSearchParams(queryString), bearer, repository: current(), state, service: state.integrations, readJson });
        if (req.method !== 'GET') req.resume(); // a refused request's body is never read
        if (gate && shared?.audit) {
          await shared.audit({ ...r.event, result: r.status, ...(r.grant ? {} : { ip: req.socket?.remoteAddress }) }).catch((e) => process.stderr.write(`storyforge: audit write failed: ${e?.message ?? e}\n`));
        }
        if (r.status === 201 && r.proposal && r.by) void hookEvents.afterProposal(current(), r.book, r.proposal, r.by).catch(() => {});
        return sendJson(res, r.status, r.body);
      }

      /** @type {{ actor: string, event: string, target?: string } | null} */
      let auditCall = null;
      /** Audit the call that was just answered (shared mode, state-changing classes only). @param {number} status */
      const record = async (status) => {
        if (auditCall && shared?.audit) await shared.audit({ ...auditCall, result: status }).catch((e) => process.stderr.write(`storyforge: audit write failed: ${e?.message ?? e}
`));
      };
      let sharedMatch = null;
      /** Shared mode: who is asking (a signed-in user or a share link); null in personal mode. */
      let principal = null;
      if (gate) {
        // shared mode (M07-J03): any client address, but the Host must be ours, writes must come from our own pages, and every API route is
        // checked against the caller's role. The web app itself (static files) is public so the login page can load.
        if (!gate.hostOk(req, port)) return sendJson(res, 403, { error: 'forbidden' });
        if (req.method !== 'GET' && !gate.originOk(req)) return sendJson(res, 403, { error: 'forbidden', code: 'ORIGIN' });
        if (pathname.startsWith('/api/auth/')) {
          let authBody = {};
          if (req.method !== 'GET') {
            if (!hasWriteHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
            const read = await readBody(req);
            if (read.tooLarge) return sendJson(res, 413, { error: 'too_large' });
            try {
              authBody = JSON.parse(read.buffer.toString('utf8') || '{}');
            } catch {
              return sendJson(res, 400, { error: 'bad_request', message: 'body is not valid JSON' });
            }
          }
          const r = await gate.handleAuth(req, req.method ?? 'GET', pathname, authBody, new URLSearchParams(queryString));
          if (r && r.status === 200 && pathname === '/api/auth/share') void notifyShareOpened(authBody?.token).catch(logNotification);
          if (r) return sendJson(res, r.status, r.body, r.setCookie);
        }
        // a liveness probe (container HEALTHCHECK, uptime monitors) needs no login; signed-out callers learn only that the server is up
        if (req.method === 'GET' && pathname === '/api/health' && !(await gate.principalOf(req))) return sendJson(res, 200, { ok: true });
        if (req.method !== 'GET' || isApiPath(pathname)) {
          const who = await gate.principalOf(req);
          principal = who;
          sharedMatch = req.method !== 'GET' ? matchSharedRoute(req.method ?? '', pathname) : null;
          const writeMatch = req.method !== 'GET' ? (sharedMatch ?? matchWriteRoute(req.method ?? '', pathname)) : null;
          const verdict = gate.decide(who, req.method ?? 'GET', pathname, writeMatch);
          const audited = req.method !== 'GET' && writeMatch !== null && verdict.cls !== null && AUDITED.has(verdict.cls);
          if (audited && who && !writeMatch.shared) auditCall = { actor: who.id, event: `${verdict.cls}.${writeMatch.route}`, target: targetOf(writeMatch) };
          if (!verdict.ok) {
            if (audited) await shared?.audit?.({ actor: who ? who.id : "anonymous", event: `${verdict.cls}.${writeMatch.route}.refused`, target: targetOf(writeMatch), ...(who ? {} : { ip: req.socket?.remoteAddress }), result: verdict.status }).catch((e) => process.stderr.write(`storyforge: audit write failed: ${e?.message ?? e}
`));
            auditCall = null;
            if (req.method !== 'GET') req.resume();
            return sendJson(res, verdict.status, verdict.body);
          }
          // comments and who-is-here are for the people working on the book: a read-only share link (a reader) is not shown them (M07-J03b; FORMAT 9.5 "never exported to readers")
          if (who?.kind === 'share' && /^\/api\/books\/[^/]+\/(comments|presence)(\/|$)/.test(pathname)) {
            if (req.method !== 'GET') req.resume();
            return sendJson(res, 403, { error: 'forbidden', code: 'ROLE', message: 'comments are not shown to readers' });
          }
        }
      }

      if (gate && shared?.data && req.method === 'GET' && pathname.startsWith('/api/shared/')) {
        const { status, body } = handleSharedRead(pathname, { data: shared.data, settings: shared.settings, audit: shared.audit, actor: 'system', base: '' });
        return sendJson(res, status, body);
      }
      if (req.method !== 'GET') {
        if (gate && shared?.data && sharedMatch) {
          // the owner's admin routes (members, invites, shares, settings): audited by the handler itself
          if (!hasWriteHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
          const read = await readBody(req);
          if (read.tooLarge) return sendJson(res, 413, { error: 'too_large' });
          let parsed;
          try {
            const text = read.buffer.toString('utf8');
            parsed = req.method === 'DELETE' && text.trim() === '' ? {} : JSON.parse(text);
          } catch {
            return sendJson(res, 400, { error: 'bad_request', message: 'body is not valid JSON' });
          }
          const who = await gate.principalOf(req);
          const base = shared.publicUrl ? new URL(shared.publicUrl).origin : `http://${req.headers.host}`;
          const { status, body } = await handleSharedWrite(sharedMatch, parsed, { data: shared.data, settings: shared.settings, audit: shared.audit, actor: who?.id ?? 'system', base });
          // a removed member's workspace state goes with them (it is theirs, and their next account would have a new id)
          if (sharedMatch.route === 'shared-member-remove' && status === 200 && typeof sharedMatch.id === 'string') {
            await aiRuns().then((r) => r.removeOwner(/** @type {string} */ (sharedMatch.id))).catch((e) => process.stderr.write(`storyforge: ai run cleanup failed: ${e?.message ?? e}\n`));
            await exportLog().then((r) => r.removeOwner(/** @type {string} */ (sharedMatch.id))).catch((e) => process.stderr.write(`storyforge: export log cleanup failed: ${e?.message ?? e}\n`));
            await notifications().then((n) => n.removeOwner(/** @type {string} */ (sharedMatch.id))).catch((e) => process.stderr.write(`storyforge: notification cleanup failed: ${e?.message ?? e}\n`));
            await syncKeys().then((k) => k.removeOwner(/** @type {string} */ (sharedMatch.id))).catch((e) => process.stderr.write(`storyforge: sync key cleanup failed: ${e?.message ?? e}
`));
            await workspaces().then((w) => w.remove(/** @type {string} */ (sharedMatch.id))).catch((e) => process.stderr.write(`storyforge: workspace cleanup failed: ${e?.message ?? e}
`));
          }
          return sendJson(res, status, body);
        }
        const match = matchWriteRoute(req.method ?? '', pathname);
        if (!match) return sendJson(res, 405, { error: 'read_only' });
        // v3 ADR 0007: the caller's own workspace state; the account comes from the session, never from the request
        if (match.route === 'me-workspace-save') {
          if (!hasWriteHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
          const owner = workspaceOwner(principal);
          if (!owner) {
            req.resume();
            return sendJson(res, 403, { error: 'forbidden', code: 'ROLE' });
          }
          const read = await readBody(req);
          if (read.tooLarge) return sendJson(res, 413, { error: 'too_large' });
          let parsed;
          try {
            parsed = JSON.parse(read.buffer.toString('utf8'));
          } catch {
            return sendJson(res, 400, { error: 'bad_request', message: 'body is not valid JSON' });
          }
          const r = await (await workspaces()).set(owner, parsed);
          if (r.ok) return sendJson(res, 200, { ok: true });
          return sendJson(res, r.code === 'BAD_ARGS' ? 400 : r.code === 'FULL' ? 507 : 503, { error: r.code === 'BAD_ARGS' ? 'bad_request' : 'unavailable', code: r.code, message: r.message });
        }
        // ADR 0016: the caller's own device sync keys; the account comes from the session, never from the request. Shared mode only.
        if (match.route === 'me-sync-key-create' || match.route === 'me-sync-key-revoke') {
          if (!hasWriteHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
          if (!gate) {
            req.resume();
            return sendJson(res, 404, { error: 'not_found', message: 'sync keys exist in shared mode only' });
          }
          const owner = principal?.kind === 'user' ? principal.id : null;
          if (!owner) {
            req.resume();
            return sendJson(res, 403, { error: 'forbidden', code: 'ROLE' });
          }
          const read = await readBody(req);
          if (read.tooLarge) return sendJson(res, 413, { error: 'too_large' });
          let parsed;
          try {
            parsed = JSON.parse(read.buffer.toString('utf8') || '{}');
          } catch {
            return sendJson(res, 400, { error: 'bad_request', message: 'body is not valid JSON' });
          }
          const store = await syncKeys().catch((e) => e);
          if (store instanceof Error) return sendJson(res, 503, { error: 'unavailable', code: 'SYNC_KEYS_DAMAGED', message: store.message });
          const r = match.route === 'me-sync-key-create' ? await store.create(owner, parsed?.name) : await store.revoke(owner, /** @type {string} */ (match.keyId));
          // making or revoking a key is audited (who, which key; never the key itself)
          auditCall = { actor: owner, event: `self.${match.route}`, target: r.ok ? r.record.id : match.keyId };
          const status = r.ok ? (match.route === 'me-sync-key-create' ? 201 : 200) : r.code === 'NOT_FOUND' ? 404 : r.code === 'BAD_ARGS' ? 400 : r.code === 'NAME_TAKEN' || r.code === 'TOO_MANY' ? 409 : 503;
          await record(status);
          if (r.ok) return sendJson(res, status, match.route === 'me-sync-key-create' ? { ok: true, key: r.key, record: r.record } : { ok: true, record: r.record });
          return sendJson(res, status, { error: status === 404 ? 'not_found' : status === 400 ? 'bad_request' : status === 409 ? 'conflict' : 'unavailable', code: r.code, message: r.message });
        }
        // v3 Phase 9 M5 (ADR 0013): the caller marks their own notifications read; the account comes from the session
        if (match.route === 'me-notifications-read') {
          if (!hasWriteHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
          const owner = workspaceOwner(principal);
          if (!owner) {
            req.resume();
            return sendJson(res, 403, { error: 'forbidden', code: 'ROLE' });
          }
          const read = await readBody(req);
          if (read.tooLarge) return sendJson(res, 413, { error: 'too_large' });
          let parsed;
          try {
            parsed = JSON.parse(read.buffer.toString('utf8'));
          } catch {
            return sendJson(res, 400, { error: 'bad_request', message: 'body is not valid JSON' });
          }
          const ids = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed.ids : undefined;
          const valid = parsed?.all === true || (Array.isArray(ids) && ids.length <= 200 && ids.every((/** @type {any} */ x) => typeof x === 'string'));
          if (!valid) return sendJson(res, 400, { error: 'bad_request', message: 'expected { ids: string[] } (at most 200) or { all: true }' });
          const store = await notifications().catch((e) => e);
          if (store instanceof Error) return sendJson(res, 503, { error: 'unavailable', code: 'NOTIFICATIONS_DAMAGED', message: store.message });
          const r = await store.markRead(owner, parsed.all === true ? 'all' : ids);
          if (r.ok) return sendJson(res, 200, { ok: true, changed: r.changed });
          return sendJson(res, r.code === 'BAD_ARGS' ? 400 : 503, { error: r.code === 'BAD_ARGS' ? 'bad_request' : 'unavailable', code: r.code, message: r.message });
        }
        // the OAuth consent page's answer (owner only in shared mode; the gate decided that above). It needs the issuer, which only this file knows.
        if (match.route === 'oauth-approve' || match.route === 'oauth-deny') {
          if (!hasWriteHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
          const read = await readBody(req);
          if (read.tooLarge) return sendJson(res, 413, { error: 'too_large' });
          let parsed;
          try {
            parsed = JSON.parse(read.buffer.toString('utf8') || '{}');
          } catch {
            return sendJson(res, 400, { error: 'bad_request', message: 'body is not valid JSON' });
          }
          const { status, body } = await handleOAuthDecision(match, parsed && typeof parsed === 'object' ? parsed : {}, { repository: current(), service: state.integrations, issuer: issuerOf(req) });
          await record(status);
          return sendJson(res, status, body);
        }
        if (match.route === 'attachment-upload' || match.route === 'asset-upload') {
          if (!hasUploadHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
          const off = await checkModule(current(), state, match);
          if (off) {
            req.resume();
            return sendJson(res, off.status, off.body);
          }
          const imageOnly = match.route === 'asset-upload';
          const up = await readUpload(req, imageOnly ? MAX_IMAGE_UPLOAD_BYTES : MAX_UPLOAD_BYTES);
          if (up.tooLarge) return sendJson(res, 413, { error: 'too_large', code: 'TOO_LARGE', message: imageOnly ? 'images can be at most 10 MB' : 'attachments can be at most 25 MB' });
          const query = new URLSearchParams(queryString);
          // an image for a shared entry goes to the series' (or universe's) folder: a limited member may not change shared series data
          const where = query.get('where');
          const seriesRefusal = gate && where !== null ? await guardSeriesWrite(principal, match, { where }, current()) : null;
          if (seriesRefusal) {
            await record(seriesRefusal.status);
            return sendJson(res, seriesRefusal.status, seriesRefusal.body);
          }
          const { status, body } = await handleUpload(current(), match, { name: query.get('name'), note: query.get('note'), purpose: query.get('for'), where, bytes: up.buffer });
          await record(status);
          return sendJson(res, status, body);
        }
        if (match.route === 'backup-restore') {
          if (!hasRestoreHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
          const folder = new URLSearchParams(queryString).get('folder');
          if (folder === null || !RESTORE_FOLDER_RE.test(folder)) {
            req.resume();
            return sendJson(res, 400, { error: 'bad_request', message: 'folder must be a single folder name of 1 to 60 characters: a-z, 0-9 and hyphen' });
          }
          const up = await readUpload(req, maxRestoreBytes);
          if (up.tooLarge) return sendJson(res, 413, { error: 'too_large', code: 'TOO_LARGE', message: `backups can be at most ${Math.round(maxRestoreBytes / (1024 * 1024))} MB` });
          const { status, body } = await handleRestore(current(), folder, up.buffer);
          await record(status);
          return sendJson(res, status, body);
        }
        if (!hasWriteHeaders(req)) return sendJson(res, 403, { error: 'forbidden' });
        const read = await readBody(req);
        if (read.tooLarge) return sendJson(res, 413, { error: 'too_large' });
        let parsed;
        try {
          const text = read.buffer.toString('utf8');
          parsed = req.method === 'DELETE' && text.trim() === '' ? {} : JSON.parse(text); // a DELETE may carry no body
        } catch {
          return sendJson(res, 400, { error: 'bad_request', message: 'body is not valid JSON' });
        }
        // per-book access (book-scope.mjs): a member limited to some books may not change shared series data
        const seriesRefusal = gate ? await guardSeriesWrite(principal, match, parsed, current()) : null;
        if (seriesRefusal) {
          await record(seriesRefusal.status);
          return sendJson(res, seriesRefusal.status, seriesRefusal.body);
        }
        // shared mode: the request runs as its user, so receipts, suggestions and comments say who made them (`by`); personal mode runs as nobody
        const by = principal?.kind === 'user' ? { id: principal.id, name: principal.display_name } : null;
        const { status, body } = await runAs(by, () => handleWrite(current(), match, parsed, state, principal ? { principal } : {}));
        await record(status);
        void notifyWrite(match, status, body, principal).catch(logNotification);
        void hookEvents.afterWrite(current(), match, status, body, parsed, principal?.kind === 'user' ? { name: String(principal.display_name ?? principal.id) } : null).catch(() => {});
        return sendJson(res, status, body);
      }
      if (pathname === '/api/me/workspace') {
        const owner = workspaceOwner(principal);
        if (!owner) return sendJson(res, 403, { error: 'forbidden', code: 'ROLE' });
        const r = (await workspaces()).get(owner);
        if (r.ok) return sendJson(res, 200, { workspace: r.workspace });
        return sendJson(res, r.code === 'BAD_ARGS' ? 400 : 503, { error: 'unavailable', code: r.code, message: r.message });
      }
      if (pathname === '/api/me/sync-keys') {
        // ADR 0016: the caller's own device sync keys (never a key or a hash). Shared mode only: personal mode has no members and is never a sync host.
        if (!gate) return sendJson(res, 404, { error: 'not_found', message: 'sync keys exist in shared mode only' });
        if (principal?.kind !== 'user') return sendJson(res, 403, { error: 'forbidden', code: 'ROLE' });
        const store = await syncKeys().catch((e) => e);
        if (store instanceof Error) return sendJson(res, 503, { error: 'unavailable', code: 'SYNC_KEYS_DAMAGED', message: store.message });
        const r = store.list(principal.id);
        if (r.ok) return sendJson(res, 200, { keys: r.keys });
        return sendJson(res, 503, { error: 'unavailable', code: r.code, message: r.message });
      }
      if (pathname === '/api/me/notifications') {
        const owner = workspaceOwner(principal);
        if (!owner) return sendJson(res, 403, { error: 'forbidden', code: 'ROLE' });
        const q = new URLSearchParams(queryString);
        const limitParam = q.get('limit');
        const unreadParam = q.get('unread');
        if (limitParam !== null && (!/^[0-9]+$/.test(limitParam) || Number(limitParam) < 1 || Number(limitParam) > 200)) return sendJson(res, 400, { error: 'bad_request', message: 'limit must be an integer from 1 to 200' });
        if (unreadParam !== null && unreadParam !== '0' && unreadParam !== '1') return sendJson(res, 400, { error: 'bad_request', message: 'unread must be 0 or 1' });
        const store = await notifications().catch((e) => e);
        if (store instanceof Error) return sendJson(res, 503, { error: 'unavailable', code: 'NOTIFICATIONS_DAMAGED', message: store.message });
        const r = store.list(owner, { ...(limitParam !== null ? { limit: Number(limitParam) } : {}), unreadOnly: unreadParam === '1' });
        if (!r.ok) return sendJson(res, 503, { error: 'unavailable', code: r.code, message: r.message });
        const titles = new Map();
        const items = [];
        for (const item of r.items) {
          if (gate && roleOnBook(principal, item.book) === null) continue; // a book the member can no longer reach
          if (!titles.has(item.book)) titles.set(item.book, (await current().getBook(item.book).catch(() => null))?.title ?? null);
          items.push({ ...item, book_title: titles.get(item.book) });
        }
        // the unread count covers only what the caller can still reach, so the badge never counts items the list hides
        const reachable = (/** @type {any} */ i) => !gate || roleOnBook(principal, i.book) !== null;
        const all = gate ? store.list(owner, {}) : r;
        const unread = all.ok ? all.items.filter((i) => !i.read && reachable(i)).length : r.unread;
        return sendJson(res, 200, { items, unread });
      }
      if (pathname === '/api/oauth/request') {
        const { status, body } = await handleOAuthRequestInfo(new URLSearchParams(queryString), { repository: current(), service: state.integrations, issuer: issuerOf(req) });
        return sendJson(res, status, body);
      }
      if (isApiPath(pathname)) {
        // per-book access (book-scope.mjs): a member limited to some books sees only those books in the reads that cover the library
        const scope = gate ? scopeRead(principal, pathname, new URLSearchParams(queryString)) : { ok: /** @type {const} */ (true), narrow: null };
        if (!scope.ok) return sendJson(res, scope.status, scope.body);
        const answer = await handleApi(current(), pathname, state, new URLSearchParams(queryString), { principal });
        const { status, raw } = answer;
        const body = scope.narrow && status === 200 && !raw ? scope.narrow(answer.body) : answer.body;
        if (raw) {
          const dl = status === 200 ? /^\/api\/books\/([^/]+)\/(export|backup)$/.exec(pathname) : null;
          if (dl) void hookEvents.afterDownload(current(), /** @type {'export' | 'backup'} */ (dl[2]), decodeURIComponent(dl[1]), raw).catch(() => {});
          res.writeHead(status, { ...raw.headers, 'content-length': raw.bytes.length });
          return res.end(raw.bytes);
        }
        return sendJson(res, status, body);
      }
      // M13-J05: the Book interior preview's scripts and fonts come from a fixed allow-list, never from the web root
      const file = (pathname === '/interior-assets' || pathname.startsWith('/interior-assets/')) ? await serveInteriorAsset(pathname) : await serveStatic(webRoot, pathname);
      // the OAuth consent page is never shown inside another site's frame (clickjacking an Allow); personal mode has no SameSite cookie to stop that on its own
      const frame = pathname === '/oauth/authorize' ? { 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'", 'cache-control': 'no-store' } : {};
      res.writeHead(file.status, { 'content-type': file.type, 'content-length': Buffer.byteLength(file.body), ...('headers' in file ? file.headers : {}), ...frame });
      return res.end(file.body);
    } catch {
      if (!res.headersSent) return sendJson(res, 500, { error: 'internal' });
      return res.end();
    }
  });
  // libraries opened later put the real port into their lock files
  server.on('listening', () => {
    const address = server.address();
    if (libraryHost && address && typeof address === 'object') libraryHost.setPort(address.port);
  });
  return server;
}
