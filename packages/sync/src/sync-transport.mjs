// THE ONLY outbound network module for library sync (ADR 0016), the fourth allowed transport file. It is used only for the host's /api/sync/v1 routes.
// Refusals mirror packages/ai/src/transport.mjs: bad URL, non-http(s), user:password in the address, http to anything but this computer, redirects.
// Nothing here logs, and no error message ever contains a header value (the Authorization key travels only inside `headers`).

/** Hosts that count as this computer. `http:` is allowed only to these. */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export class SyncTransportError extends Error {
  /** @param {string} code @param {string} message */
  constructor(code, message) {
    super(message);
    this.name = 'SyncTransportError';
    this.code = code;
  }
}

/** @param {string} url @returns {URL} */
function vetUrl(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw new SyncTransportError('BAD_URL', 'the address is not a valid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SyncTransportError('REFUSED_PROTOCOL', `only http: and https: addresses are allowed (not ${parsed.protocol})`);
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new SyncTransportError('REFUSED_CREDENTIALS', 'the address must not contain a user name or password');
  }
  if (parsed.protocol === 'http:' && !LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new SyncTransportError('REFUSED_INSECURE', 'http: is only allowed to this computer (localhost); a server must use https:');
  }
  return parsed;
}

/**
 * Vet a server address and return it normalized (origin plus path, no trailing slash, no query or fragment). Throws SyncTransportError.
 * @param {string} url
 * @returns {string}
 */
export function vetSyncUrl(url) {
  const parsed = vetUrl(url);
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
}

/** @param {any} e @param {AbortSignal | undefined} signal */
function mapFetchError(e, signal) {
  if (e instanceof SyncTransportError) return e;
  if (e?.name === 'TimeoutError') return new SyncTransportError('TIMEOUT', 'the server did not answer in time');
  if (e?.name === 'AbortError') return new SyncTransportError(signal?.aborted ? 'ABORTED' : 'TIMEOUT', signal?.aborted ? 'the request was cancelled' : 'the server did not answer in time');
  if (/redirect/i.test(String(e?.cause?.message ?? e?.message ?? ''))) return new SyncTransportError('REDIRECT_REFUSED', 'the server answered with a redirect, which is not followed');
  return new SyncTransportError('NETWORK', 'the server could not be reached');
}

/** @param {Response} res @param {number} maxBytes @param {AbortSignal | undefined} signal */
async function readText(res, maxBytes, signal) {
  const tooLarge = () => new SyncTransportError('RESPONSE_TOO_LARGE', `the answer is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  /** @type {Buffer[]} */
  const chunks = [];
  let size = 0;
  try {
    if (res.body) {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > maxBytes) {
          await reader.cancel().catch(() => {});
          throw tooLarge();
        }
        chunks.push(Buffer.from(value));
      }
    }
  } catch (e) {
    if (e instanceof SyncTransportError) throw e;
    throw mapFetchError(e, signal);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * One request to the host. Refuses (SyncTransportError, nothing is sent) a bad address (BAD_URL), a protocol other than http:/https: (REFUSED_PROTOCOL),
 * embedded credentials (REFUSED_CREDENTIALS) and http: to a non-loopback host (REFUSED_INSECURE). Redirects are never followed (REDIRECT_REFUSED).
 * Also RESPONSE_TOO_LARGE, TIMEOUT, ABORTED and NETWORK.
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string, string>, body?: unknown, timeoutMs?: number, maxBytes?: number, signal?: AbortSignal }} [options]
 * @returns {Promise<{ status: number, ok: boolean, json: any }>} `json` is null when the answer is empty or not JSON
 */
export async function syncRequest(url, { method = 'GET', headers = {}, body, timeoutMs = 60_000, maxBytes = 48 * 1024 * 1024, signal } = {}) {
  const parsed = vetUrl(url);
  /** @type {Record<string, string>} */
  const h = { ...headers, accept: 'application/json' };
  /** @type {string | undefined} */
  let payload;
  if (body !== undefined) {
    payload = JSON.stringify(body);
    if (payload === undefined) throw new SyncTransportError('BAD_BODY', 'the request body cannot be written as JSON');
    h['content-type'] = 'application/json';
  }
  const timer = AbortSignal.timeout(timeoutMs);
  const combined = signal ? AbortSignal.any([timer, signal]) : timer;
  let res;
  try {
    res = await globalThis.fetch(parsed.href, { method, headers: h, body: payload, signal: combined, redirect: 'error' });
  } catch (e) {
    throw mapFetchError(e, signal);
  }
  const text = await readText(res, maxBytes, signal);
  /** @type {any} */
  let json = null;
  if (text !== '') {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  return { status: res.status, ok: res.ok, json };
}
