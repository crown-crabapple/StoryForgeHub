# Story Engine

A pitch-to-publish novel pipeline run by Claude (Cowork or Claude Code) against
StoryForge. It merges Claude-Book's StoryForge chapter loop with Novel Engine's
editorial pipeline, adds a Codex world-building stage, and uses the
`novel-beta-reader` skill for every read.

- `CLAUDE.md`: the orchestrator. Start here.
- `DESIGN.md`: why it works this way.

## Stages

S0 Author & voice · S1 Pitch · S2 World build · S3 Scaffold · S4 Chapter loop
(S5a act checkpoint on request) · S5 Alpha read · S6 Structural assessment ·
S7 Revision plan · S8 Revise · S9 Verify + second read · S10 Copy edit ·
S11 Build · S12 Publish package

## Layout

```
CLAUDE.md               orchestrator
DESIGN.md               design notes
.claude/agents/         20 sub-agents (writer.md + 19 others)
modes/writer/           writer mode files: draft, fix, revision, mechanical, ledger
.claude/skills/         story-ideator
rules/                  WR / CH / WB rules, review checklist, anti-patterns (AP-)
templates/              book, state, scaffold, development, entries, reports,
                        revision, pitch card, pipeline state
scripts/style/          style_checker.py (hard limits from workspace/book)
scripts/build/          assemble.py (manuscript → dist/, optional pandoc)
voice/                  sample.md + approved voice-fingerprint.json
.work/                  per-book scratch (gitignored)
```

## Getting started

1. Connect the StoryForge MCP connector (see docs/mcp.md) and give the book the AI
   level the stage needs (planner for planning and world building, cowriter for
   drafting).
2. Open `engine/` as the Claude Code working folder, then tell Claude: "Bootstrap <book id>", then "run S1", or
   "build the world for <book>", or "write the next chapter of <book>".

## Requirements

- Python 3 (stdlib only) for the scripts; `pandoc` optional for EPUB/DOCX.
- Global skills: `novel-beta-reader`, `agentic-humanizer`,
  `novel-character-analysis`, `codex-world-builder`, `storyforge`,
  `md-to-atticus-docx`.
