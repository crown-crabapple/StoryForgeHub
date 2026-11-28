// The Story Engine pack (engine/) must only name StoryForge MCP tools that exist: every `codex_*` token in its Markdown files is checked against the golden tool list.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const ENGINE = fileURLToPath(new URL('../../../engine/', import.meta.url));
const GOLDEN = JSON.parse(readFileSync(new URL('./golden/mcp-tools.json', import.meta.url), 'utf8'));
const TOOL_NAMES = new Set(GOLDEN.tools.map((t) => t.name));

// Engine calls that have no StoryForge equivalent and could not be fixed. Empty on purpose; add a name here only with a comment saying why.
const KNOWN_UNFIXABLE_CALLS = [];

function markdownFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === '.work' || entry.name === 'node_modules' || entry.name === '.venv') continue;
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...markdownFiles(full));
    else if (entry.name.endsWith('.md')) out.push(full);
  }
  return out;
}

test('every codex_* tool named in engine/ exists in the golden tool list', () => {
  const files = markdownFiles(ENGINE);
  assert.ok(files.length > 20, `expected the engine pack's Markdown files, found ${files.length}`);
  const unknown = [];
  for (const file of files) {
    for (const m of readFileSync(file, 'utf8').matchAll(/codex_[a-z_]+/g)) {
      if (!TOOL_NAMES.has(m[0]) && !KNOWN_UNFIXABLE_CALLS.includes(m[0])) unknown.push(`${file}: ${m[0]}`);
    }
  }
  assert.deepEqual(unknown, []);
});
