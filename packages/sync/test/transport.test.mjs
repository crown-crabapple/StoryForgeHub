import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { syncRequest, vetSyncUrl, SyncTransportError } from '../src/index.mjs';

async function withFetchSpy(fn) {
  const real = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    throw new Error('fetch must not be called');
  };
  try {
    await fn(() => calls);
  } finally {
    globalThis.fetch = real;
  }
}

test('refusals never call fetch', async () => {
  await withFetchSpy(async (calls) => {
    const cases = [
      ['not a url', 'BAD_URL'],
      ['ftp://example.com/', 'REFUSED_PROTOCOL'],
      ['file:///etc/passwd', 'REFUSED_PROTOCOL'],
      ['https://user:pw@example.com/', 'REFUSED_CREDENTIALS'],
      ['http://example.com/', 'REFUSED_INSECURE'],
      ['http://192.168.1.2/', 'REFUSED_INSECURE'],
    ];
    for (const [url, code] of cases) {
      await assert.rejects(() => syncRequest(url), (e) => e instanceof SyncTransportError && e.code === code, url);
      assert.throws(() => vetSyncUrl(url), (e) => e instanceof SyncTransportError && e.code === code, url);
    }
    assert.equal(calls(), 0);
  });
});

test('vetSyncUrl normalizes and allows loopback http and https', () => {
  assert.equal(vetSyncUrl('https://host.example.com/'), 'https://host.example.com');
  assert.equal(vetSyncUrl('https://host.example.com/sf/'), 'https://host.example.com/sf');
  assert.equal(vetSyncUrl('http://localhost:3000'), 'http://localhost:3000');
  assert.equal(vetSyncUrl('http://127.0.0.1:3000/'), 'http://127.0.0.1:3000');
  assert.equal(vetSyncUrl('http://[::1]:3000/'), 'http://[::1]:3000');
});

async function withServer(handler, fn) {
  const server = http.createServer(handler);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  try {
    await fn(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.closeAllConnections?.();
    await new Promise((r) => server.close(r));
  }
}

test('happy path: GET and POST with a JSON body and headers', async () => {
  await withServer(
    async (req, res) => {
      let raw = '';
      for await (const c of req) raw += c;
      res.writeHead(201, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ method: req.method, auth: req.headers.authorization, ct: req.headers['content-type'] ?? null, body: raw }));
    },
    async (base) => {
      const get = await syncRequest(`${base}/x`, { headers: { authorization: 'Bearer k' } });
      assert.equal(get.status, 201);
      assert.equal(get.ok, true);
      assert.deepEqual(get.json, { method: 'GET', auth: 'Bearer k', ct: null, body: '' });
      const post = await syncRequest(`${base}/x`, { method: 'POST', body: { a: 1 } });
      assert.equal(post.json.method, 'POST');
      assert.equal(post.json.ct, 'application/json');
      assert.equal(post.json.body, '{"a":1}');
    },
  );
});

test('non-JSON and empty answers give json null; error statuses are returned, not thrown', async () => {
  await withServer(
    (req, res) => {
      if (req.url === '/empty') {
        res.writeHead(204);
        return res.end();
      }
      res.writeHead(500, { 'content-type': 'text/plain' });
      res.end('boom');
    },
    async (base) => {
      assert.deepEqual(await syncRequest(`${base}/empty`), { status: 204, ok: true, json: null });
      assert.deepEqual(await syncRequest(`${base}/x`), { status: 500, ok: false, json: null });
    },
  );
});

test('a response over the byte cap is refused', async () => {
  await withServer(
    (req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ pad: 'x'.repeat(5000) }));
    },
    async (base) => {
      await assert.rejects(() => syncRequest(`${base}/x`, { maxBytes: 1000 }), (e) => e.code === 'RESPONSE_TOO_LARGE');
    },
  );
  await withServer(
    (req, res) => {
      res.writeHead(200, { 'transfer-encoding': 'chunked' }); // no content-length: caught while reading
      res.write('x'.repeat(3000));
      res.end('y'.repeat(3000));
    },
    async (base) => {
      await assert.rejects(() => syncRequest(`${base}/x`, { maxBytes: 1000 }), (e) => e.code === 'RESPONSE_TOO_LARGE');
    },
  );
});

test('a redirect is refused', async () => {
  let hits = 0;
  await withServer(
    (req, res) => {
      hits++;
      if (req.url === '/target') {
        res.writeHead(200);
        return res.end('{}');
      }
      res.writeHead(302, { location: '/target' });
      res.end();
    },
    async (base) => {
      await assert.rejects(() => syncRequest(`${base}/x`), (e) => e.code === 'REDIRECT_REFUSED');
      assert.equal(hits, 1);
    },
  );
});

test('timeout, abort and unreachable', async () => {
  await withServer(
    () => {},
    async (base) => {
      await assert.rejects(() => syncRequest(`${base}/x`, { timeoutMs: 50 }), (e) => e.code === 'TIMEOUT');
      const ac = new AbortController();
      setTimeout(() => ac.abort(), 30);
      await assert.rejects(() => syncRequest(`${base}/x`, { signal: ac.signal }), (e) => e.code === 'ABORTED');
    },
  );
  const dead = http.createServer();
  await new Promise((r) => dead.listen(0, '127.0.0.1', r));
  const port = dead.address().port;
  await new Promise((r) => dead.close(r));
  await assert.rejects(() => syncRequest(`http://127.0.0.1:${port}/x`), (e) => e.code === 'NETWORK');
});
