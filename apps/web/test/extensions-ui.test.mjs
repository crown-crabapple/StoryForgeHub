// v3 Phase 7: Settings -> Extensions, the contributions of approved extensions, and the safe-mode banner (render level: no browser, no network).
import assert from 'node:assert/strict';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';
import { audit } from './a11y-check.mjs';

const webDir = fileURLToPath(new URL('..', import.meta.url));
let vite;
const m = {};
const html = (el) => renderToStaticMarkup(el);
const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

before(async () => {
  vite = await createServer({ root: webDir, logLevel: 'silent', server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } });
  for (const p of ['/src/extensions/extensions-model.js', '/src/extensions/ExtensionsSettings.jsx', '/src/extensions/ExtensionsContext.jsx', '/src/extensions/SafeModeBanner.jsx', '/src/prefs/PrefsContext.jsx', '/src/prefs/PreferencesSettings.jsx', '/src/prefs/appearance.js', '/src/prefs/themes.js']) {
    Object.assign(m, await vite.ssrLoadModule(p));
  }
  m.settings = await vite.ssrLoadModule('/src/ai/SettingsView.jsx');
  m.routes = await vite.ssrLoadModule('/src/routes.js');
});
after(async () => {
  await vite?.close();
});

// The list item as these tests assume the server sends it (GET /api/extensions): extension, name, version, description, status, problems, contributes, approved?, added?, removed?, and manifest_sha256.
const SHA = 'a'.repeat(64);
const CONTRIBUTES = {
  modes: [{ id: 'desk', label: 'Revision desk', icon: 'check', views: ['manuscript', 'continuity', 'tasks'] }],
  themes: { harbour: { '--bg': '#1B1D1F', '--text': '#ECE6DA', '--accent': '#5FA8D3' } },
  layouts: { Editing: { rail: { shown: true, width: 260 } } },
};
const ITEM = (over = {}) => ({ extension: 'revision-pack', name: 'Revision pack', version: '1.2.0', description: 'A desk and a harbour theme.', status: 'unapproved', problems: [], contributes: CONTRIBUTES, manifest_sha256: SHA, ...over });
const LIST = (extensions, over = {}) => ({ safeMode: false, extensions, ...over });

describe('the contributions an approved extension adds (GET /api/extensions/active)', () => {
  const ACTIVE = {
    safeMode: false,
    modes: [{ id: 'ext:revision-pack:desk', label: 'Revision desk', icon: 'check', views: ['manuscript', 'nope', 'tasks'] }],
    themes: { 'ext:revision-pack:harbour': { label: 'Revision pack: harbour', tokens: { '--bg': '#1B1D1F', '--accent': '#5FA8D3', '--bad': '#fff', '--text': 'red' } } },
    layouts: { 'ext:revision-pack:Editing': { label: 'Revision pack: Editing', rail: { shown: false, width: 200 }, inspector: { shown: true, width: 400 }, pinned: null } },
  };
  test('normalizeActive keeps what is valid and namespaced and drops the rest', () => {
    const a = m.normalizeActive(ACTIVE);
    assert.deepEqual(a.modes, [{ id: 'ext:revision-pack:desk', label: 'Revision desk', icon: 'check', views: ['manuscript', 'tasks'] }]);
    assert.deepEqual(a.themes['ext:revision-pack:harbour'], { label: 'Revision pack: harbour', tokens: { '--bg': '#1B1D1F', '--accent': '#5FA8D3' } });
    assert.deepEqual(a.layouts['ext:revision-pack:Editing'].layout, { rail: { shown: false, width: 200 }, inspector: { shown: true, width: 400 }, pinned: null });
    const odd = m.normalizeActive({ modes: [{ id: 'desk', label: 'x', views: ['tasks'] }, { id: 'ext:a:b', label: '', views: ['tasks'] }, { id: 'ext:a:c', label: 'C', views: ['zzz'] }, { id: 'ext:a:d', label: 'D', icon: 'rocket', views: ['tasks'] }, null], themes: { plain: { '--bg': '#000000' }, 'ext:a:t': { '--bg': 'nope' } }, layouts: { 'ext:a:l': 'x' } });
    assert.deepEqual(odd.modes.map((x) => [x.id, x.icon]), [['ext:a:d', 'spark']]);
    assert.deepEqual(odd.themes, {});
    assert.deepEqual(odd.layouts, {});
  });
  test('theme tokens may be named with or without the leading dashes', () => {
    assert.deepEqual(m.themeTokens({ bg: '#112233', '--text': '#445566' }), { '--bg': '#112233', '--text': '#445566' });
    assert.deepEqual(m.themeTokens({ tokens: { accent: '#778899' }, label: 'x' }), { '--accent': '#778899' });
  });
  test('nothing, garbage and safe mode all give no contributions', () => {
    for (const bad of [null, undefined, 'x', 3, []]) assert.equal(m.normalizeActive(bad), m.NO_ACTIVE);
    const safe = m.normalizeActive({ ...ACTIVE, safeMode: true });
    assert.deepEqual([safe.safeMode, safe.modes, safe.themes, safe.layouts], [true, [], {}, {}]);
  });
  test('without a provider nothing is contributed', () => {
    let seen;
    const Probe = () => {
      seen = m.useExtensions();
      return null;
    };
    html(h(Probe));
    assert.equal(seen.active, m.NO_ACTIVE);
  });
});

describe('the Appearance pickers', () => {
  const DEFAULTS = { theme: 'dark', typography: { family: 'serif', size: 18, lineHeight: 1.7, paragraphSpacing: 0, letterSpacing: 0, measure: 72 }, layout: { name: 'Writing' }, shortcuts: {}, modules: {}, labels: {}, export: {} };
  const prefs = (effective = {}, profile = {}) => ({
    profile: { name: 'default', names: ['default'], customThemes: {}, layouts: {} },
    layers: { library: null, book: null, profile },
    effective: { ...DEFAULTS, ...effective },
    sources: {},
    order: null,
    modules: {},
    warnings: [],
  });
  const ACTIVE = {
    safeMode: false,
    modes: [],
    themes: { 'ext:revision-pack:harbour': { label: 'Revision pack: harbour', tokens: { '--bg': '#1B1D1F', '--text': '#ECE6DA', '--accent': '#5FA8D3' } } },
    layouts: { 'ext:revision-pack:Editing': { label: 'Revision pack: Editing', rail: { shown: false, width: 200 }, inspector: { shown: true, width: 400 }, pinned: ['goal'] } },
  };
  const page = (active, p, part = 'appearance') => html(h(m.ExtensionsProvider, { initial: active }, h(m.PrefsProvider, { initial: p }, h(m.PreferencesSettings, { part }))));

  test('the theme and layout pickers list extension themes and layouts, read-only, labelled with the extension, keyed ext:...', () => {
    const out = page(ACTIVE, prefs());
    assert.match(out, /<optgroup label="From extensions \(read-only\)"><option value="ext:revision-pack:harbour">Revision pack: harbour<\/option><\/optgroup>/);
    assert.match(out, /<option value="ext:revision-pack:Editing">Revision pack: Editing<\/option>/);
    assert.equal((out.match(/From extensions \(read-only\)/g) ?? []).length, 2);
  });
  test('with no active extension the pickers are as they were', () => {
    const out = page({ safeMode: false, modes: [], themes: {}, layouts: {} }, prefs());
    assert.ok(!out.includes('From extensions'));
    assert.ok(!out.includes('ext:'));
  });
  test('a selected extension theme draws with its colours; the layout panel widths follow it', () => {
    const out = page(ACTIVE, prefs({ theme: 'ext:revision-pack:harbour', layout: { name: 'ext:revision-pack:Editing' } }, { theme: 'ext:revision-pack:harbour' }));
    assert.match(out, /--bg:#1B1D1F/);
    assert.match(out, /--accent:#5FA8D3/);
    assert.match(out, /--rail:0px/, 'the layout hides the chapters panel');
    assert.match(out, /--inspector:400px/);
    assert.match(out, /<option value="ext:revision-pack:harbour" selected="">/);
  });
  test('a selected theme or layout that is no longer available (revoked, changed, safe mode) falls back to the default', () => {
    const gone = { safeMode: false, modes: [], themes: {}, layouts: {} };
    const out = page(gone, prefs({ theme: 'ext:revision-pack:harbour', layout: { name: 'ext:revision-pack:Editing' } }, { theme: 'ext:revision-pack:harbour' }));
    assert.doesNotMatch(out, /--bg:#1B1D1F/);
    assert.match(out, /--rail:260px/, 'the Writing layout');
    assert.match(out, /<option value="" selected="">Follow the project/, 'the theme picker shows the default');
    assert.match(out, /<option value="Writing" selected="">Writing/);
    const safe = page({ ...ACTIVE, safeMode: true }, prefs({ theme: 'ext:revision-pack:harbour' }, { theme: 'ext:revision-pack:harbour' }));
    assert.doesNotMatch(safe, /--bg:#1B1D1F/);
    assert.ok(!safe.includes('From extensions'));
  });
  test('resolveTheme and cssVariables treat ext: like a custom theme and fall back to dark when it is missing', () => {
    const r = m.resolveTheme('ext:a:b', { 'ext:a:b': { '--bg': '#FFFFFF' } });
    assert.equal(r.scheme, 'light');
    assert.equal(r.tokens['--bg'], '#FFFFFF');
    assert.equal(m.resolveTheme('ext:a:b', {}).name, 'dark');
    assert.equal(m.cssVariables({ theme: 'ext:a:b' }, { customThemes: { 'ext:a:b': { '--accent': '#112233' } } })['--accent'], '#112233');
    assert.equal(m.cssVariables({ theme: 'ext:a:b' }, { customThemes: {} })['--accent'], undefined);
  });
});

describe('Settings -> Extensions', () => {
  test('the Extensions tab is a real link for everyone and has its own address', () => {
    assert.ok(m.routes.SETTINGS_SECTIONS.some((s) => s.key === 'extensions' && s.label === 'Extensions'));
    assert.deepEqual(m.routes.parseRoute(m.routes.settingsHref('extensions')), { name: 'settings', section: 'extensions' });
    const out = html(h(m.settings.SettingsView, { section: 'extensions' }));
    assert.match(out, /href="\/settings\/extensions"[^>]*aria-current="page"/);
    assert.match(out, /<h2 id="extensions-heading">Extensions<\/h2>/);
  });
  test('every status is said in plain words', () => {
    const words = { invalid: /Not usable/, unapproved: /Not approved/, active: /Active\./, changed: /Changed since you approved it/, 'safe-mode': /Safe mode is on/ };
    for (const [status, re] of Object.entries(words)) assert.match(m.statusText({ status }), re, status);
    assert.equal(m.statusText({ status: 'active' }), 'Active.');
    assert.equal(m.statusText({ status: 'zzz' }), 'Status unknown.');
    const out = text(html(h(m.ExtensionsView, { owner: true, data: LIST(Object.keys(words).map((status) => ITEM({ extension: `x-${status}`, name: `Ext ${status}`, status }))) })));
    for (const re of Object.values(words)) assert.match(out, re);
  });
  test('the owner gets Review and approve for an unapproved or changed extension and Revoke for an approved one; invalid has neither', () => {
    const out = html(
      h(m.ExtensionsView, {
        owner: true,
        data: LIST([
          ITEM({ extension: 'a', name: 'Alpha', status: 'unapproved' }),
          ITEM({ extension: 'b', name: 'Beta', status: 'active', approved: { version: '1.2.0' } }),
          ITEM({ extension: 'c', name: 'Gamma', status: 'changed', approved: { version: '1.0.0' } }),
          ITEM({ extension: 'd', name: 'Delta', status: 'invalid', problems: [{ code: 'E102', location: 'contributes.modes[0].views', message: 'unknown view key' }] }),
        ]),
      }),
    );
    assert.match(out, /aria-label="Review and approve Alpha"/);
    assert.match(out, /aria-label="Review and approve Gamma"/);
    assert.match(out, /aria-label="Revoke approval for Beta"/);
    assert.match(out, /aria-label="Revoke approval for Gamma"/);
    assert.ok(!/Review and approve Beta/.test(out));
    assert.ok(!/Review and approve Delta|Revoke approval for Delta/.test(out));
    assert.match(text(out), /E102 contributes\.modes\[0\]\.views: unknown view key/);
    assert.match(text(out), /Not usable/);
  });
  test('a non-owner sees the list without any button, and is told why', () => {
    const out = html(h(m.ExtensionsView, { owner: false, data: LIST([ITEM(), ITEM({ extension: 'b', name: 'Beta', status: 'active', approved: {} })]) }));
    assert.ok(!/<button/.test(out));
    assert.match(text(out), /Only the owner of this library can approve or revoke extensions/);
    assert.match(text(out), /Revision pack/);
    assert.match(text(out), /Not approved/);
  });
  test('an empty library says how to add one; safe mode is said on the page', () => {
    assert.match(text(html(h(m.ExtensionsView, { owner: true, data: LIST([]) }))), /None found/);
    assert.match(text(html(h(m.ExtensionsView, { owner: true, data: LIST([ITEM({ status: 'safe-mode' })], { safeMode: true }) }))), /Safe mode is on: extensions are turned off/);
    assert.equal(html(h(m.ExtensionsView, { owner: true, data: null })).includes('extensions-heading'), true, 'no answer yet still draws the panel');
  });
  test('safe mode with an extension never approved can still be reviewed (the server records it); one already approved can be revoked', () => {
    const out = html(h(m.ExtensionsView, { owner: true, data: LIST([ITEM({ extension: 'a', name: 'Alpha', status: 'safe-mode' }), ITEM({ extension: 'b', name: 'Beta', status: 'safe-mode', approved: { version: '1' } })], { safeMode: true }) }));
    assert.match(out, /Review and approve Alpha/);
    assert.ok(!/Review and approve Beta/.test(out));
    assert.match(out, /Revoke approval for Beta/);
  });

  describe('Review and approve', () => {
    const review = (item, extra = {}) => html(h(m.ExtensionsView, { owner: true, data: LIST([item]), reviewing: item, ...extra }));
    test('shows the description, version, modes with view labels, theme swatches and layout names', () => {
      const out = review(ITEM());
      const t = text(out);
      assert.match(out, /role="dialog"[^>]*aria-label="Review Revision pack"/);
      assert.match(t, /Version 1\.2\.0/);
      assert.match(t, /A desk and a harbour theme\./);
      assert.match(t, /Mode Revision desk : Manuscript, Continuity, Tasks/);
      assert.match(t, /Theme harbour/);
      for (const c of ['#1B1D1F', '#ECE6DA', '#5FA8D3']) {
        assert.ok(out.includes(`<code>${c}</code>`), c);
        assert.ok(out.includes(`background:${c}`), `swatch ${c}`);
      }
      assert.match(t, /Layout Editing/);
      assert.match(t, /cannot run code or read your writing/);
      assert.ok(!/What changed since/.test(t), 'only a changed extension shows a change');
    });
    test('a changed extension lists what was added and what was removed', () => {
      const out = text(review(ITEM({ status: 'changed', approved: { version: '1.0.0' }, added: { modes: ['ext:revision-pack:desk'], themes: ['harbour'], layouts: [] }, removed: { modes: [], themes: [], layouts: ['Reading'] } })));
      assert.match(out, /What changed since you last approved it/);
      assert.match(out, /Added: Modes: ext:revision-pack:desk Themes: harbour/);
      assert.match(out, /Removed: Layouts: Reading/);
      assert.match(text(review(ITEM({ status: 'changed', added: {}, removed: {} }))), /what it adds is the same/);
    });
    test('Approve is disabled while working, or when the list item has no manifest_sha256; Cancel is always there', () => {
      assert.match(review(ITEM(), { busy: true }), /disabled=""[^>]*>Approving…/);
      assert.match(review(ITEM({ manifest_sha256: undefined })), /disabled=""[^>]*>Approve<\/button>/);
      assert.match(review(ITEM()), /<button type="button" class="btn btn-primary">Approve<\/button>/);
      assert.match(review(ITEM()), />Cancel</);
    });
    test('an extension label is drawn as text, never as markup', () => {
      const out = review(ITEM({ name: '<img src=x onerror=1>', description: '<script>alert(1)</script>', contributes: { modes: [{ id: 'd', label: '<b>x</b>', views: ['tasks'] }] } }));
      assert.ok(!out.includes('<img') && !out.includes('<script') && !out.includes('<b>'));
      assert.match(out, /&lt;b&gt;x&lt;\/b&gt;/);
    });
    test('an error from the server is shown in the dialog as an alert', () => {
      assert.match(review(ITEM(), { error: 'Not approved (500).' }), /role="alert" class="field-error">Not approved \(500\)\./);
    });
    test('a contribution list may be given as names; an extension that adds nothing says so', () => {
      assert.match(text(review(ITEM({ contributes: { themes: ['harbour'], layouts: ['Editing'] } }))), /Theme harbour.*Layout Editing/);
      assert.match(text(review(ITEM({ contributes: {} }))), /It adds nothing/);
      assert.match(text(review(ITEM({ contributes: null }))), /It adds nothing/);
    });
    test('a theme colour that is not #RRGGBB is never put in a style', () => {
      const out = review(ITEM({ contributes: { themes: { evil: { '--bg': 'red;background:url(x)', '--text': '#ECE6DA' } } } }));
      assert.ok(!out.includes('url(x)'));
      assert.ok(out.includes('background:#ECE6DA'));
    });
  });

  describe('approve and revoke requests', () => {
    const post = (status, json = null) => {
      const calls = [];
      const fn = async (url, body) => {
        calls.push([url, body]);
        if (status === 'throw') throw new Error('offline');
        return { status, json };
      };
      fn.calls = calls;
      return fn;
    };
    test('approve sends { manifest_sha256 } from the list item to the extension\'s own address', async () => {
      const p = post(200, { ok: true });
      const r = await m.approveExtension(ITEM({ extension: 'revision-pack' }), p);
      assert.deepEqual(p.calls, [['/api/extensions/revision-pack/approve', { manifest_sha256: SHA }]]);
      assert.deepEqual([r.kind, r.message], ['approved', 'Approved Revision pack.']);
    });
    test('409 MANIFEST_CHANGED and 409 INVALID are explained in plain words and mean the list must be read again', async () => {
      const changed = await m.approveExtension(ITEM(), post(409, { code: 'MANIFEST_CHANGED', message: 'x' }));
      assert.equal(changed.kind, 'stale');
      assert.match(changed.message, /changed while you were reading/);
      assert.match(changed.message, /review it again/);
      const invalid = await m.approveExtension(ITEM(), post(409, { code: 'INVALID' }));
      assert.equal(invalid.kind, 'stale');
      assert.match(invalid.message, /has errors, so it cannot be approved/);
      assert.ok(!/MANIFEST_CHANGED|INVALID/.test(changed.message + invalid.message), 'no codes in the words');
    });
    test('other refusals and a dead server are errors the dialog shows', async () => {
      assert.match((await m.approveExtension(ITEM(), post(403, {}))).message, /Only the owner/);
      const e = await m.approveExtension(ITEM(), post(500, { message: 'The disk is full.' }));
      assert.deepEqual([e.kind, e.message], ['error', 'The disk is full.']);
      assert.deepEqual((await m.approveExtension(ITEM(), post('throw'))).kind, 'error');
      assert.match((await m.approveExtension(ITEM(), post(500, null))).message, /Not approved \(500\)/);
    });
    test('revoke posts to the extension\'s revoke address and says what happened', async () => {
      const p = post(200, {});
      assert.deepEqual(await m.revokeExtension(ITEM(), p), { ok: true, message: 'Revoked Revision pack.' });
      assert.deepEqual(p.calls, [['/api/extensions/revision-pack/revoke', {}]]);
      assert.equal((await m.revokeExtension(ITEM(), post(403, {}))).ok, false);
      assert.match((await m.revokeExtension(ITEM(), post(500, null))).message, /Not revoked \(500\)/);
      assert.equal((await m.revokeExtension(ITEM(), post('throw'))).ok, false);
    });
    test('a slug is encoded in the address', async () => {
      const p = post(200);
      await m.approveExtension(ITEM({ extension: 'a b/c' }), p);
      assert.equal(p.calls[0][0], '/api/extensions/a%20b%2Fc/approve');
    });
  });

  test('the diff helpers read ids, names or objects', () => {
    assert.deepEqual(m.diffLines({ modes: ['a', { label: 'B' }], themes: { t: 1 }, layouts: [] }), ['Modes: a, B', 'Themes: t']);
    assert.deepEqual(m.diffLines(null), []);
  });
  test('the panel, with and without the dialog, passes the accessibility audit', () => {
    const data = LIST([ITEM(), ITEM({ extension: 'b', name: 'Beta', status: 'active', approved: {} }), ITEM({ extension: 'c', name: 'Gamma', status: 'changed', added: { modes: ['x'] }, removed: {} }), ITEM({ extension: 'd', name: 'Delta', status: 'invalid', problems: [{ code: 'E102', location: 'schema', message: 'bad' }] })]);
    assert.deepEqual(audit(html(h(m.ExtensionsView, { owner: true, data }))), []);
    assert.deepEqual(audit(html(h(m.ExtensionsView, { owner: false, data }))), []);
    assert.deepEqual(audit(html(h(m.ExtensionsView, { owner: true, data, reviewing: data.extensions[2], error: 'Nope.' }))), []);
  });
});

describe('the safe-mode banner', () => {
  test('it says "Safe mode: extensions are turned off." when the server is in safe mode', () => {
    const out = html(h(m.SafeModeNotice, { safeMode: true }));
    assert.match(text(out), /^Safe mode: extensions are turned off\./);
    assert.equal(m.SAFE_MODE_TEXT, 'Safe mode: extensions are turned off.');
    assert.match(out, /role="status"/);
    assert.deepEqual(audit(out), []);
  });
  test('and shows nothing otherwise', () => {
    for (const v of [false, undefined, null, 'true', 1]) assert.equal(html(h(m.SafeModeNotice, { safeMode: v })), '');
    assert.equal(html(h(m.SafeModeBanner)), '', 'before the first status answer');
  });
});
