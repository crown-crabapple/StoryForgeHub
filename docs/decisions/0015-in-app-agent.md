# ADR 0006 — An in-app agent that runs the Story Engine (local only)

**Status:** accepted 2026-11-28 (owner, in the AI Workspace redesign session). **Amends:** the AI workshop's "no tools" rule ([M05-J04](../contracts/M05-J04-ai-workshop.md), `packages/ai/src/claude-cli.mjs`) for one new, separate surface; the workshop itself is unchanged. **Plan:** [Story Engine integration](../plans/story-engine-integration.md), phase 5.

## Context

- The Story Engine (`engine/`) is a Claude Code orchestrator that works on a book only through StoryForge's MCP tools. Until now the author had to run it in a separate Claude Code window.
- The owner wants the AI Workspace to look and work like the novel-engine "streamlined workspace" mockup: a pipeline on the left, a live agent chat in the middle, a reader on the right, with the chat really running the engine.
- That needs an agentic CLI with tools, started by the server. The existing `claude-cli` provider is deliberately tool-less, and the hosted server is shared.

## Decision

| Concern | Choice | Why |
| --- | --- | --- |
| Where it runs | **Personal mode only.** The agent routes answer `503 HOSTED` in shared mode and never spawn. It also needs `STORYFORGE_CLAUDE_CLI` (absolute path to `claude.exe` or the CLI's `cli.js`; script wrappers are refused) and the engine folder (`engine/`, or `STORYFORGE_ENGINE_DIR`). | It runs with the author's own CLI login on their own computer. On a shared host it would spend someone else's account and widen the attack surface. |
| How it reaches the book | Only through this server's `POST /mcp`, with a **short-lived grant for that one book**, issued per run in memory (`plugin-service.mjs` `issueEphemeral`, never written to `plugin-tokens.json`) and revoked when the run ends, whatever the outcome. Permissions read, propose, workspace, plan, draft — capped as always by the book's AI level. | Every change goes through `/api/v1` policy, the AI level, the op journal, AI Activity and Undo, the same as any AI connection. |
| Files and commands | Tools limited to Read, Write, Edit, Glob, Grep, Task, Skill, TodoWrite and Bash. `--permission-mode dontAsk` refuses anything not on the allow list: read under `engine/`, write and edit only under `engine/.work/` and `engine/voice/`, and Bash only for `scripts/style/style_checker.py`. No web tools. `--setting-sources project` keeps the author's global Claude settings (and their allow rules) out. | The owner chose "engine folder only". |
| The token on disk | Only in a temp MCP config file (mode 0600) in a private temp folder that is removed when the run ends; redacted from any error text. | The CLI reads MCP servers from a file; nothing else needs the token. |
| Environment | The child gets only what the CLI needs to find its login and run (PATH, HOME/USERPROFILE, APPDATA, LOCALAPPDATA, SystemRoot, TEMP, the CLI's own auth variables). | Same rule as the workshop's CLI: nothing else of the server's. |
| Conversations | Kept per book in the user config folder (`agent-sessions/<book>.json`), with the CLI's session id for `--resume`. Not book data, not synced. | A chat is the author's working log, not manuscript. |
| Limits | One run per book, two at once overall, one hour per turn, Stop kills the whole process tree. | A run can be long (a chapter loop) but must never be unbounded. |

## Consequences

- The author can run the whole engine from the app, and still from Claude Code: both use the same MCP tools and the same `workspace/pipeline-state`.
- Questions the engine would ask with a tool are asked in the reply instead; the author answers in the next message or with the gate buttons.
- Global skills the engine uses (`novel-beta-reader`, `agentic-humanizer`) may be missing under `--setting-sources project`; the engine says so when a step needs one.
- Nothing changes in shared mode or for the tool-less AI workshop.
