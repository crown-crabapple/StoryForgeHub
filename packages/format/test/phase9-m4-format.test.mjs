// v3 Phase 9 M4 (ADR 0012, additive within v1): storyforge.edition/v1 under publish/editions/, the one-primary rule, and the pure edition resolver.
// Each validate case adds files to a temp copy of valid/salt-orchard and compares the diagnostics with the untouched copy's.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validate, editionsOf, pickEdition, virtualEdition, includeOf } from '../src/index.mjs';
import { VALID } from './helpers.mjs';

const keys = (r) => r.diagnostics.map((d) => `${d.code} | ${d.file} | ${d.location}`).sort();
const bases = [];
after(() => {
  for (const b of bases.splice(0)) fs.rmSync(b, { recursive: true, force: true });
});
/** Add files { rel: content } to a fresh copy; the diagnostics that are new. */
async function added(files) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-fmt-p9m4-'));
  bases.push(base);
  const root = path.join(base, 'salt-orchard');
  fs.cpSync(path.join(VALID, 'salt-orchard'), root, { recursive: true });
  const before = keys(await validate(root));
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  return keys(await validate(root)).filter((k) => !before.includes(k));
}

let n = 0;
/** An edition file with `extra` front-matter lines. */
function ed(slug, extra = '', { primary = true } = {}) {
  n += 1;
  const id = `note_01H0000000000000000000E${String(n).padStart(3, '0')}`;
  return `---\nschema: storyforge.edition/v1\nid: ${id}\nslug: ${slug}\nname: ${slug}\nformat: print\nprimary: ${primary}\n${extra}${extra && !extra.endsWith('\n') ? '\n' : ''}---\n\nNotes.\n`;
}
const at = (slug) => `publish/editions/${slug}.md`;
const J = JSON.stringify;

test('a full, valid edition adds no diagnostic', async () => {
  const extra = [
    'isbn: "978-0-306-40615-7"',
    'version: "Second edition"',
    `interior: ${J({ trim: '5.5x8.5', fontSize: 11.5, margins: { inside: 0.8 }, frontMatter: { dedication: 'For M.' } })}`,
    `include: ${J({ front: ['title', 'copyright'], back: [], exclude_statuses: ['outline', 'drafting'] })}`,
    'cover: assets/covers/ebook.png',
    `distribution: ${J({ bisac: ['FIC019000', 'FIC045000'], keywords: ['orchard'], price: { amount: 4.99, currency: 'USD' }, publication_date: '2027-03-01', publisher: 'Saltmarsh Press' })}`,
  ].join('\n');
  assert.deepEqual(await added({ [at('paperback')]: ed('paperback', extra) }), []);
});

test('an edition outside publish/editions/ is W201', async () => {
  const got = await added({ 'planning/paperback.md': ed('paperback') });
  assert.ok(got.some((k) => k.startsWith('W201') && k.includes('planning/paperback.md')), got.join('\n'));
});

test('missing name and a bad format are reported', async () => {
  const text = `---\nschema: storyforge.edition/v1\nid: note_01H0000000000000000000EZ01\nslug: x\nformat: audiobook\nprimary: true\n---\n`;
  const got = await added({ [at('x')]: text });
  assert.ok(got.some((k) => k.includes('| format')), got.join('\n'));
  assert.ok(got.some((k) => k.includes('| name')), got.join('\n'));
});

for (const [label, extra, loc] of [
  ['bad isbn', 'isbn: "978-0-306-40615-8"', 'isbn'],
  ['multi-line version', 'version: "a\\nb"', 'version'],
  ['interior out of range', `interior: ${J({ fontSize: 30 })}`, 'interior.fontSize'],
  ['unknown interior key', `interior: ${J({ colour: 'red' })}`, 'interior.colour'],
  ['unknown include key', `include: ${J({ middle: [] })}`, 'include.middle'],
  ['unknown front section', `include: ${J({ front: ['preface'] })}`, 'include.front'],
  ['repeated back section', `include: ${J({ back: ['about-author', 'about-author'] })}`, 'include.back'],
  ['unknown status', `include: ${J({ exclude_statuses: ['done'] })}`, 'include.exclude_statuses'],
  ['cover outside assets', 'cover: chapters/x.png', 'cover'],
  ['bad bisac', `distribution: ${J({ bisac: ['fiction'] })}`, 'distribution.bisac'],
  ['empty keyword', `distribution: ${J({ keywords: [''] })}`, 'distribution.keywords'],
  ['price with 3 decimals', `distribution: ${J({ price: { amount: 1.234, currency: 'USD' } })}`, 'distribution.price'],
  ['price lower-case currency', `distribution: ${J({ price: { amount: 1, currency: 'usd' } })}`, 'distribution.price'],
  ['impossible date', `distribution: ${J({ publication_date: '2027-02-30' })}`, 'distribution.publication_date'],
  ['unknown distribution key', `distribution: ${J({ territory: 'US' })}`, 'distribution.territory'],
]) {
  test(`E102: ${label}`, async () => {
    const got = await added({ [at('p')]: ed('p', extra) });
    assert.ok(got.includes(`E102 | ${'salt-orchard/'}${at('p')} | ${loc}`) || got.some((k) => k.startsWith('E102') && k.endsWith(`| ${loc}`)), got.join('\n'));
  });
}

test('two live editions with one primary are fine; none or two primaries are E102 primary', async () => {
  assert.deepEqual(await added({ [at('a')]: ed('a'), [at('b')]: ed('b', '', { primary: false }) }), []);
  const none = await added({ [at('a')]: ed('a', '', { primary: false }), [at('b')]: ed('b', '', { primary: false }) });
  assert.equal(none.filter((k) => k.startsWith('E102') && k.endsWith('| primary')).length, 2, none.join('\n'));
  const two = await added({ [at('a')]: ed('a'), [at('b')]: ed('b') });
  assert.equal(two.filter((k) => k.startsWith('E102') && k.endsWith('| primary')).length, 2, two.join('\n'));
});

test('an archived edition does not count toward the primary rule', async () => {
  const got = await added({ [at('a')]: ed('a'), 'archive/publish/editions/b.md': ed('b') });
  assert.equal(got.filter((k) => k.endsWith('| primary')).length, 0, got.join('\n'));
});

test('editionsOf: no edition files gives the virtual primary from book.md', () => {
  const list = editionsOf([], { isbn: '978-0-306-40615-7', edition: 'First', cover: 'assets/c.png' });
  assert.equal(list.length, 1);
  assert.deepEqual(list[0], virtualEdition({ isbn: '978-0-306-40615-7', edition: 'First', cover: 'assets/c.png' }));
  assert.equal(list[0].virtual, true);
  assert.equal(list[0].slug, null);
  assert.equal(list[0].isbn, '978-0-306-40615-7');
  assert.equal(list[0].version, 'First');
  assert.deepEqual(list[0].include, { front: ['title', 'copyright', 'dedication'], back: ['about-author'], exclude_statuses: [] });
  assert.equal(pickEdition(list, undefined), list[0]);
  assert.equal(pickEdition(list, 'ebook'), null);
});

test('editionsOf: live files, primary first, archived left out; pickEdition by slug', () => {
  const doc = (slug, name, primary, archived = false) => ({ kind: 'edition', archived, rel: `publish/editions/${slug}.md`, body: '\nNotes\n', fm: { slug, name, format: 'ebook', primary } });
  const list = editionsOf([doc('z', 'Zed', false), doc('a', 'Ay', false), doc('p', 'Primary', true), doc('old', 'Old', true, true), { kind: 'scene', fm: {} }], {});
  assert.deepEqual(list.map((e) => e.slug), ['p', 'a', 'z']);
  assert.equal(list[0].file, 'publish/editions/p.md');
  assert.equal(list[0].notes, 'Notes');
  assert.equal(pickEdition(list).slug, 'p');
  assert.equal(pickEdition(list, 'z').name, 'Zed');
});

test('includeOf keeps given lists and fills the missing ones', () => {
  assert.deepEqual(includeOf({ front: [] }), { front: [], back: ['about-author'], exclude_statuses: [] });
});
