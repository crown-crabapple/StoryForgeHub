// What the server keeps for the extension boundary (M08-J02): the plugin access tokens and the webhook subscriptions, both opened lazily from one folder (the user
// config folder in personal mode, the shared-data folder in shared mode; never a library), and the webhook dispatcher. Nothing is opened, read or written until a
// plugin request, a Settings call or a webhook event needs it; with no subscription an event costs one lookup and no network traffic.
import { createDispatcher, openWebhooks } from '@storyforge/integrations';
import { hashToken, isAccessToken, isTokenShape, newId, newToken, openOAuth, openPluginTokens } from '@storyforge/shared';
import { userConfigDir } from '@storyforge/store';

/** The longest a short-lived grant may live (the in-app agent's runs stop well before this). */
const EPHEMERAL_MAX_MS = 2 * 60 * 60 * 1000;

/**
 * @param {{ shared?: { dir?: string } | null, keystore?: ReturnType<typeof import('@storyforge/ai').createKeystore> | null, enabled?: (bookId: string) => Promise<boolean> | boolean,
 *   dispatcher?: { deliver?: any, backoffMs?: readonly number[], timeoutMs?: number, now?: () => number, sleep?: (ms: number) => Promise<void> } }} p
 *   `dispatcher` is a test seam for the delivery function and the retry timing; production never sets it.
 */
export function createPluginService({ shared = null, keystore = null, enabled, dispatcher: seam = {}, now = Date.now }) {
  /**
   * Short-lived grants the server issues to itself (the in-app agent's run), kept in memory only: never written to plugin-tokens.json, gone on restart, dead
   * once revoked or past their expiry. Keyed by the token's hash, as the file store keys its tokens.
   * @type {Map<string, { grant: { id: string, plugin: string, permissions: string[], books: 'all' | string[], created: number, last_used: number | null, revoked: boolean }, expires: number }>}
   */
  const ephemeral = new Map();
  /** The folder both stores live in; null when shared mode was started without one. */
  const dir = () => (shared ? shared.dir ?? null : userConfigDir());
  /** @type {Promise<Awaited<ReturnType<typeof openPluginTokens>>> | null} */
  let tokensP = null;
  /** @type {Promise<Awaited<ReturnType<typeof openWebhooks>>> | null} */
  let hooksP = null;
  /** @type {Promise<Awaited<ReturnType<typeof openOAuth>>> | null} */
  let oauthP = null;
  /** @template T @param {() => Promise<T>} open @param {Promise<T> | null} cur @param {(p: Promise<T> | null) => void} set */
  const lazy = (open, cur, set) => {
    if (cur) return cur;
    const p = open();
    set(p);
    p.catch(() => set(null)); // a damaged file is reported each time; it is never cached as "empty"
    return p;
  };
  const service = {
    /** @returns {Promise<Awaited<ReturnType<typeof openPluginTokens>>>} throws when the folder is unknown or plugin-tokens.json is damaged */
    tokens() {
      const d = dir();
      if (d === null) return Promise.reject(new Error('no shared-data folder'));
      return lazy(() => openPluginTokens(d), tokensP, (p) => (tokensP = p));
    },
    /** The OAuth clients and tokens (oauth.json, beside plugin-tokens.json). @returns {Promise<Awaited<ReturnType<typeof openOAuth>>>} */
    oauth() {
      const d = dir();
      if (d === null) return Promise.reject(new Error('no shared-data folder'));
      return lazy(() => openOAuth(d), oauthP, (p) => (oauthP = p));
    },
    /**
     * The live grant a bearer stands for: a plugin token (an AI connection's key), or an OAuth access token, which names the grant of the connection the owner
     * approved. Null for anything unknown, expired or revoked. Throws when a store cannot be read.
     * @param {unknown} bearer
     */
    async resolveBearer(bearer) {
      if (isTokenShape(bearer)) {
        const h = hashToken(/** @type {string} */ (bearer));
        const e = ephemeral.get(h);
        if (e) {
          if (now() < e.expires) return { ...e.grant, permissions: [...e.grant.permissions], books: e.grant.books === 'all' ? 'all' : [...e.grant.books] };
          ephemeral.delete(h);
          return null;
        }
      }
      if (isAccessToken(bearer)) {
        const at = (await service.oauth()).resolveAccess(bearer);
        return at ? (await service.tokens()).resolveId(at.grant) : null;
      }
      return (await service.tokens()).resolve(bearer);
    },
    /**
     * Issue a short-lived grant for one book (the in-app agent). `books` must name exactly one book slug and `ttlMs` is capped at two hours. The token is
     * returned once and never stored in clear; `revoke()` kills it at once (call it when the run ends, whatever the outcome).
     * @param {{ plugin: string, permissions: string[], book: string, ttlMs: number, aiMadeRun?: string }} p `aiMadeRun` (ADR 0017): the agent run id; a grant that carries it gets the ai_made mark and the AUTHOR_OWNED check on its writes
     * @returns {{ token: string, id: string, revoke: () => void }}
     */
    issueEphemeral({ plugin, permissions, book, ttlMs, aiMadeRun }) {
      if (typeof book !== 'string' || book === '') throw new Error('an ephemeral grant names exactly one book');
      if (!Array.isArray(permissions) || permissions.length === 0) throw new Error('an ephemeral grant needs permissions');
      const token = newToken();
      const h = hashToken(token);
      const created = now();
      const grant = { id: newId('eph'), plugin, permissions: [...permissions], books: [book], created, last_used: null, revoked: false, ...(typeof aiMadeRun === 'string' && aiMadeRun !== '' ? { aiMadeRun } : {}) };
      ephemeral.set(h, { grant, expires: created + Math.max(1, Math.min(ttlMs, EPHEMERAL_MAX_MS)) });
      return { token, id: grant.id, revoke: () => void ephemeral.delete(h) };
    },
    /** @returns {Promise<Awaited<ReturnType<typeof openWebhooks>>>} */
    webhooks() {
      const d = dir();
      if (d === null) return Promise.reject(new Error('no shared-data folder'));
      return lazy(() => openWebhooks(d, keystore ? { keystore } : {}), hooksP, (p) => (hooksP = p));
    },
    dispatcher: createDispatcher({
      store: () => service.webhooks().catch(() => null),
      ...(enabled ? { enabled } : {}),
      ...seam,
    }),
  };
  return service;
}
