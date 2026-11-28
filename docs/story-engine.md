# Story Engine

Story Engine is a pitch-to-publish novel pipeline that Claude runs for you against StoryForge. It lives in the `engine/` folder of this repository. It takes a book from a first hunch to a publishing package: pitch, world building, scaffold, chapters, reads, revision, copy edit, build.

It keeps its record in StoryForge, through the StoryForge MCP tools, and its scratch files in `engine/.work/` on your machine. You stay in charge. Steps marked as gates wait for your approval, and your own text is never changed without your say-so.

## How to run it

1. Connect the StoryForge MCP connector to Claude Code (see [mcp.md](mcp.md)).
2. Give the book the AI level the stage needs (table below). This is set per book in StoryForge.
3. Open the `engine/` folder as the Claude Code working folder.
4. Tell Claude: "Bootstrap <book id>". Then ask for a stage, for example "run S1" or "write the next chapter of <book>".

Bootstrap creates only the Workspace docs that are missing. It never overwrites one. Nested `development/` Workspace addresses need a current StoryForge server; if a save is refused with a path error, the engine stops and tells you the server is too old.

## Stages

S0 Author and voice, S1 Pitch, S2 World build, S3 Scaffold, S4 Chapter loop (S5a act checkpoint on request), S5 Alpha read, S6 Structural assessment, S7 Revision plan, S8 Revise, S9 Verify and second read, S10 Copy edit, S11 Build, S12 Publish package.

Each stage needs a minimum AI level on the book:

| ai_level | Allows | Needed for |
|---|---|---|
| advisor | suggestions, tasks, checks | S5-S10 suggestions, reports |
| planner | + planner, Workspace docs, ledgers | S0-S3, S2 world build, S4 state and ledgers |
| cowriter | + new chapters and scenes as drafts | S3 step 4 (chapters and scenes), S4 publishing prose |

Each level includes the ones above it in the table. If the level is too low for the stage, the engine stops and tells you which level it needs. The exact needs per stage are in `engine/CLAUDE.md`, section "Connector and permission level".

## Build

S11 does not assemble files itself. The engine asks StoryForge to build the export with `codex_export_check` (docx, epub, and pdf if you want print) and writes the result (file name, size, warnings, verification) to a build report; the tool returns no file contents. You download the actual files from the book's Export page in StoryForge. For an Atticus-ready Word file the engine renders the chapters with `codex_get_chapter` and uses the `md-to-atticus-docx` skill. S12 (Quill) works from the build report and chapter files the engine renders for it.

## Where its documents land

In the book's Workspace (the AI Workspace tab):

- `workspace/book`, `workspace/style`, `workspace/style-sheet`, `workspace/pipeline-state`, `workspace/timeline-current`, `workspace/timeline-history`
- `workspace/pitch`, `workspace/voice`, `workspace/world-coverage`, and `workspace/notes-*`
- `state/chapter-NN/` (situation, characters, knowledge, inventory), one set per chapter
- `development/...` for world-building and revision records

Planner material (story plan, structure, arcs, clues, threads) goes into the Story Planner. Changes to your text, and to entries you wrote, arrive as suggestions you accept or reject.

## Your voice files

`engine/voice/sample.md` and `engine/voice/voice-fingerprint.json` are yours. Stage S0 makes them, and they are never committed.

## The lighter path

If you only want chapters written, use the chapter-loop skill (`skills/storyforge-chapter-loop/`). The engine is the full pipeline; the chapter loop is the smaller, quicker route.
