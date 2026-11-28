// Workspace doc addresses: nested development/ addresses (up to four levels) are accepted, everything else keeps its old rule.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWorkspaceAddress, workspacePath } from '../src/index.mjs';
import { ENGINE_STARTERS, WORKSPACE_STARTERS } from '../src/workspace-templates.mjs';

test('development addresses may nest 1 to 4 levels deep', () => {
  for (const a of ['development/ideas', 'development/revision/cycle-1/plan', 'development/a/b', 'development/a/b/c', 'development/a/b/c/d', 'development/copyedit/2026-11-28/audit']) assert.equal(isWorkspaceAddress(a), true, a);
  assert.equal(workspacePath('development/a/b'), 'planning/development/a/b.md');
});

test('depth 5, bad segments and the other families keep being refused', () => {
  for (const a of ['development/a/b/c/d/e', 'development', 'development/', 'development//a', 'development/a/', 'development/A', 'development/a_b', 'development/a/../b', 'development/' + 'x'.repeat(61), 'development/a/' + 'x'.repeat(61), 'workspace/a/b', 'state/chapter-01/situation/x', 'notes/plan', '']) assert.equal(isWorkspaceAddress(a), false, a);
  assert.equal(isWorkspaceAddress('workspace/book'), true);
  assert.equal(isWorkspaceAddress('state/chapter-04/knowledge'), true);
  assert.equal(isWorkspaceAddress(undefined), false);
});

test('ENGINE_STARTERS: the default set with the engine book text plus four engine docs, all valid addresses, no personal names', () => {
  assert.deepEqual(ENGINE_STARTERS.map((d) => d.path), [...WORKSPACE_STARTERS.map((d) => d.path), 'workspace/style-sheet', 'workspace/pipeline-state', 'workspace/timeline-current', 'workspace/timeline-history']);
  for (const d of ENGINE_STARTERS) {
    assert.equal(isWorkspaceAddress(d.path), true, d.path);
    assert.doesNotMatch(d.body, /Stephen/);
  }
  const byPath = Object.fromEntries(ENGINE_STARTERS.map((d) => [d.path, d]));
  assert.notEqual(byPath['workspace/book'].body, WORKSPACE_STARTERS[0].body);
  assert.doesNotMatch(byPath['workspace/book'].body, /Doc addresses/);
  assert.equal(byPath['workspace/style'].body, WORKSPACE_STARTERS[1].body);
  assert.match(byPath['workspace/style-sheet'].body, /## Flagged phrases\n\n\| Phrase \| Status \| Limit \| Note \|\n\| --- \| --- \| --- \| --- \|\n$/);
  assert.equal(byPath['workspace/pipeline-state'].title, 'Pipeline state');
});
