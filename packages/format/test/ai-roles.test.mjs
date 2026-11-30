// V3-P5 section 2: AI roles in _prompts/roles/ (parse, load, check).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PROMPT_TASKS, ROLE_SCHEMA, loadPrompts, parsePromptFile } from '../src/index.mjs';
import { checkPrompts } from '../src/prompts.mjs';

const ID = 'note_01S50000000000000000000011';
const ID2 = 'note_01S50000000000000000000012';
const role = (extra = '', body = 'Edit for rhythm.', id = ID) => `---\nschema: ${ROLE_SCHEMA}\nid: ${id}\nslug: line-editor\nname: Line editor\n${extra}---\n${body}\n`;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'sf-roles-'));
const put = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const items = (n, prefix = 'c') => Array.from({ length: n }, (_, i) => `  - ${prefix}${i}\n`).join('');

test('a valid role parses with its constraints and review criteria', () => {
  const r = parsePromptFile(role('constraints:\n  - Never change dialogue attribution.\nreview_criteria:\n  - Sentence rhythm\n'), 'line-editor', 'role');
  assert.equal(r.ok, true, JSON.stringify(r.problems));
  assert.equal(r.item.kind, 'role');
  assert.equal(r.item.name, 'Line editor');
  assert.deepEqual(r.item.constraints, ['Never change dialogue attribution.']);
  assert.deepEqual(r.item.review_criteria, ['Sentence rhythm']);
  assert.match(r.item.body, /Edit for rhythm/);
});

test('constraints and criteria are optional', () => {
  const r = parsePromptFile(role(), 'line-editor', 'role');
  assert.equal(r.ok, true);
  assert.deepEqual(r.item.constraints, []);
  assert.deepEqual(r.item.review_criteria, []);
});

test('problems: schema, id, slug, name, empty or long body, bad lists', () => {
  const where = (text, stem = 'line-editor') => parsePromptFile(text, stem, 'role').problems.map((p) => p.location);
  assert.ok(where(role().replace(ROLE_SCHEMA, 'storyforge.prompt/v1')).includes('schema'));
  assert.ok(where(role('', 'x', 'note_BAD')).includes('id'));
  assert.ok(where(role(), 'other-name').includes('slug'));
  assert.ok(where(role().replace('name: Line editor\n', '')).includes('name'));
  assert.ok(where(role('', '')).includes('body'));
  assert.ok(where(role('', 'x'.repeat(8001))).includes('body'));
  assert.deepEqual(where(role('', 'x'.repeat(8000))), []);
  assert.ok(where(role('constraints: nope\n')).includes('constraints'));
  assert.ok(where(role(`review_criteria:\n${items(21)}`)).includes('review_criteria'));
  assert.ok(where(role('constraints:\n  - 5\n')).includes('constraints'));
  assert.deepEqual(where(role(`constraints:\n${items(20)}`)), []);
});

test('review is a prompt task and needs no selection; a prompt may name a role', () => {
  assert.deepEqual(PROMPT_TASKS, ['chat', 'rewrite', 'review']);
  const p = (extra) => `---\nschema: storyforge.prompt/v1\nid: ${ID}\nslug: check\nname: Check\ninputs: [scene]\ntask: review\n${extra}---\nReview {{scene}}\n`;
  const ok = parsePromptFile(p('role: line-editor\n'), 'check', 'prompt');
  assert.equal(ok.ok, true, JSON.stringify(ok.problems));
  assert.equal(ok.item.task, 'review');
  assert.equal(ok.item.role, 'line-editor');
  assert.equal(parsePromptFile(p(''), 'check', 'prompt').item.role, null);
  assert.equal(parsePromptFile(p('role: Not A Slug\n'), 'check', 'prompt').ok, false);
});

test('loadPrompts returns roles; a missing roles folder is an empty list', async () => {
  const root = tmp();
  assert.deepEqual((await loadPrompts(root)).roles, []);
  put(root, '_prompts/roles/line-editor.md', role());
  const r = await loadPrompts(root);
  assert.equal(r.roles.length, 1);
  assert.equal(r.roles[0].slug, 'line-editor');
  assert.equal(r.roles[0].path, '_prompts/roles/line-editor.md');
  assert.deepEqual(r.diagnostics, []);
});

test('a bad role is a diagnostic, not a crash, and checkPrompts reports it', async () => {
  const root = tmp();
  put(root, '_prompts/roles/line-editor.md', role('constraints: nope\n'));
  put(root, '_prompts/roles/broken.md', '---\n: : bad\n  - [\n---\nx');
  const r = await loadPrompts(root);
  assert.ok(r.diagnostics.some((d) => d.file === '_prompts/roles/line-editor.md' && d.location === 'constraints'));
  assert.ok(r.diagnostics.some((d) => d.file === '_prompts/roles/broken.md'));
  const seen = [];
  await checkPrompts(root, (code, file, loc, msg) => seen.push({ code, file, loc, msg }));
  assert.ok(seen.some((d) => d.file === '_prompts/roles/line-editor.md' && d.code === 'E102'));
});

test('two roles with the same id are reported', async () => {
  const root = tmp();
  put(root, '_prompts/roles/line-editor.md', role());
  put(root, '_prompts/roles/other.md', role().replace('slug: line-editor', 'slug: other'));
  assert.ok((await loadPrompts(root)).diagnostics.some((d) => d.location === 'id'));
  put(root, '_prompts/roles/other.md', role('', 'x', ID2).replace('slug: line-editor', 'slug: other'));
  assert.deepEqual((await loadPrompts(root)).diagnostics, []);
});
