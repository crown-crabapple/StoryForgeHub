# Story Engine integration plan

Status: draft, 2026-11-28. D1 decided 2026-11-28: option A (pack + native
support). D2–D4 use their defaults unless changed.

## What Story Engine is

`E:\story-engine` is a pitch-to-publish novel pipeline run by Claude Code (or
Cowork) against StoryForge through the `codex_*` MCP tools. It has 13 stages
(S0 voice … S12 publish package), 20 sub-agents in `.claude/agents/`, writer
modes, rules, templates, a style checker (`scripts/style/style_checker.py`) and
a build script (`scripts/build/assemble.py`). StoryForge is its record; its own
`.work/` folder is scratch. See its `CLAUDE.md` and `DESIGN.md`.

## What StoryForge already gives it

- MCP connector with every tool the engine calls: plan, ledger, workspace doc,
  draft, proposal, continuity and task tools (`packages/mcp/src/tools.mjs`).
- `ai_level` gating (advisor / planner / cowriter) per book
  (`apps/server/src/api-v1.mjs:132-140`). The engine's stage-to-level table
  matches it.
- Workspace docs with `base_sha256`, lock and append
  (`packages/manuscript/src/workspace.mjs`).
- AI Activity with one Undo per item.
- Export of markdown, docx, epub (with epubcheck) and pdf (`packages/export`).
- A lighter cousin: `skills/storyforge-chapter-loop/` (one chapter, no pipeline).

What it does not have: any notion of a pipeline, stage, gate or report. The
in-app AI workshop is deliberately tool-less: `claude-cli` runs `claude -p`
with `--tools ""`, cwd `/` and no MCP (`packages/ai/src/claude-cli.mjs`).

## D1. How deep to integrate (Stephen decides)

| Option | What it means |
|---|---|
| **A. Pack + native support** (recommended) | The engine ships in this repo and keeps running in Claude Code over MCP. StoryForge learns to show and approve its pipeline: stage board, gate buttons, report viewer. No change to the safety model. |
| B. In-app runner | StoryForge spawns an agentic Claude with MCP access to itself and runs stages from a button. Reverses the tool-less design of the workshop, needs an ADR, and is hard to do safely on the hosted server. |

Recommendation: A now. Keep B as phase 5, behind its own ADR, only if A shows
that starting runs from Claude Code is the real friction.

Decided: A. The rest of this plan assumes it.

## Gaps found (must fix for the engine to run clean)

1. **Nested development paths are refused.** The engine writes
   `development/revision/cycle-1/plan`, `development/world/<slug>`,
   `development/copyedit/<date>/audit`. `WORKSPACE_ADDRESS_RE` allows only one
   segment after `development/` (`workspace.mjs:15`). The engine has a
   flatten-with-hyphens fallback, but that makes the report tree unreadable.
2. **Task flag name.** The engine calls `codex_create_task(…,
   for_claude=false)`. StoryForge already has this as `for: ai | author`
   (`packages/mcp/src/tools.mjs:587`). Fix is in the engine pack, not the
   server.
3. **No engine starters.** `codex_setup_workspace` seeds only `workspace/book`,
   `workspace/style` and `state/chapter-00/*`
   (`workspace-templates.mjs:216`). The engine bootstraps ~8 more docs by hand
   (`pipeline-state`, `style-sheet`, `timeline-current`, `timeline-history`,
   `world-coverage`, `voice`, `pitch`).
4. **Two book templates.** The engine's `templates/book/book.md` and
   `style.md` differ from StoryForge's `BOOK_TEMPLATE` / `STYLE_TEMPLATE`. One
   must win.
5. **Build runs outside the app.** `assemble.py` + optional pandoc duplicates
   `packages/export`, which already does docx and checked epub.

## Phases

### Phase 1. Bring the pack in

- Copy `E:\story-engine` to `engine/` at the repo root (not `skills/`: it is a
  Claude Code workspace with its own `CLAUDE.md`, not a single skill). Keep
  `.work/` gitignored. Leave `voice/sample.md` and `voice-fingerprint.json`
  out of git (author material); ship `voice/README.md` saying how S0 makes them.
- Replace "Stephen" in prompts with "the author" so the pack works for any
  StoryForge user.
- Add `docs/story-engine.md`: what it is, how to connect, which `ai_level`
  each stage needs.
- Cross-link with `skills/storyforge-chapter-loop`: the skill stays as the
  light path; the engine's S4 is the heavy path.

Done when: `engine/` runs "Bootstrap <book>" against a scratch book on a local
server with no edits outside `engine/`.

### Phase 2. Close the server gaps

- Allow nested development addresses: `development/<seg>(/<seg>){0,3}`, each
  segment `[a-z0-9-]{1,60}`. Update the regex, the archive path logic, the
  doc list and the MCP golden file. Tests in `packages/manuscript/test`.
- Engine starters: a `profile: "engine"` option on `codex_setup_workspace`
  that also seeds the engine docs from templates shipped in
  `packages/manuscript`. Default profile stays as today.
- Pick one book/style template (D2 below) and make both sides use it.

Done when: the engine runs Bootstrap and S4 on a scratch book with no
flattened addresses and no hand-made starter docs; affected suites pass.

### Phase 3. Pipeline in the UI

A **Pipeline** tab on the book page, read from Workspace docs only (no new
storage):

- Stage board from `workspace/pipeline-state`: S0–S12, confirmed / current /
  not started, revision cycle, last chapter drafted.
- **Gate buttons.** For ◆ stages, Confirm and Revert. Confirm appends to
  `confirmed` and `history` and saves with `base_sha256`, exactly the write
  the engine makes when the author confirms in chat. The engine already
  re-reads the doc each run, so it picks this up for free.
- Report viewer for `development/revision/*`, `development/copyedit/*` and
  act reads. Parse the standard report header (`report`, `verdict`,
  `blocking`, `warnings`) into a badge row.
- S7 revision plan: approve / reject per row, written back into the plan doc.

Done when: an author can see where a book is, confirm a gate and approve
revision rows without opening Claude Code; web tests cover parsing a valid,
missing and malformed header.

### Phase 4. Build through StoryForge

- Add a read-only MCP tool `codex_export_check(book, format)` (markdown, docx,
  epub, pdf) backed by `packages/export` via `GET /api/v1/books/:b/export-check`.
  It returns file name, size, warnings and verification, **not the file**:
  an epub sent through MCP would flood the AI's context. The author downloads
  from the Export page.
- Change engine S11 to call it and write an output-audit report. Retire
  `assemble.py`; keep `md-to-atticus-docx` only for the Atticus Word variant.
- Keep `scripts/style/style_checker.py`. `packages/style` lacks its metrics
  (word range, sentence length, dialogue ratio, banned words, hard limits),
  and diagnostics are format checks, not style.

Done when: S11 runs with no Python build script or pandoc, and Quill works
from the build report and rendered chapters.

Phase 3 scope note: the Story Engine view is a section of the AI Workspace
tab (`?section=engine`), not a new top-level tab. Gate writes go through
author-only session routes (`GET /api/books/:b/engine`,
`POST /api/books/:b/engine/gate`), not MCP. Row-by-row S7 approval in the UI
is deferred; the plan doc stays editable in the Docs section.

### Phase 5. In-app runner — decided 2026-11-28, see [ADR 0006](../decisions/0006-in-app-agent.md)

Local only, engine-folder-only tools, one-book short-lived grant per run. The
AI Workspace becomes a 3-column page (pipeline, live agent chat, reader). The
original sketch follows.

Only if Stephen wants runs started from the app. Sketch: a `claude-agent`
provider that spawns Claude Code with cwd `engine/`, an MCP config pointing at
this server, and a short-lived token scoped to one book and the stage's
permissions. Needs: job records, cancel, log streaming, cost caps, and a clear
answer for the hosted server (whose CLI login, whose bill). Not planned until
phases 1–4 are in use.

## Decisions needed

| # | Question | Default if no answer |
|---|---|---|
| D1 | Integration depth | **Decided: A** (pack + native support) |
| D2 | Which book/style template wins | **Decided:** default profile keeps StoryForge's book doc; `profile: "engine"` seeds the engine's book doc (a superset: hard limits, humanizer). Style guide is StoryForge's in both. |
| D3 | Pack home | `engine/` at repo root |
| D4 | Ship the engine's 20 agents as-is, or trim | As-is; trim after a full run |

## Risks

- The engine assumes a single author ("Stephen"). Hosted multi-user books
  need the prompts generalised (phase 1) and gate writes tied to the
  signed-in author (phase 3).
- Gate state lives in a Markdown doc. A UI that edits YAML inside Markdown
  can fight a running engine; `base_sha256` handles the race, but the UI must
  show a clear "changed elsewhere, reload" message.
- Pack and app can drift. Add a CI check that every `codex_*` name the engine
  mentions exists in `packages/mcp/test/golden/mcp-tools.json`.
