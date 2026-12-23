// Book settings -> AI approval: the "Accept AI suggestions automatically" switch. Server-rendered.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  Object.assign(m, await vite.ssrLoadModule('/src/prefs/AiAutoAccept.jsx'));
});
after(async () => {
  await vite?.close();
});

const render = (props) => renderToStaticMarkup(h('main', { id: 'main' }, h(m.AiAutoAcceptView, props))).replace(/&#x27;/g, "'");

test('off: an unchecked switch and the Revise queue line', () => {
  const html = render({ on: false, source: 'builtin' });
  assert.match(html, /AI approval/);
  assert.match(html, /Accept AI suggestions automatically/);
  assert.doesNotMatch(html, /checked=""/);
  assert.match(html, /wait in the Revise queue/);
  assert.doesNotMatch(html, /book\.md|library\.md/);
  assert.deepEqual(audit(html, { landmarks: ['main'] }), []);
});

test('on: a checked switch, the Undo line, and where it is set', () => {
  const html = render({ on: true, source: 'book' });
  assert.match(html, /checked=""/);
  assert.match(html, /go straight into the text/);
  assert.match(html, /Saved in this book \(book\.md\)/);
  assert.deepEqual(audit(html, { landmarks: ['main'] }), []);
});
