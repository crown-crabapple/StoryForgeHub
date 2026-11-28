# Story Engine: design (pass 1: workflow, pipeline, agents)

Historical design record; 'Stephen' is the original author. The working rules are in CLAUDE.md.

Status: built 2026-11-28. Where this design and `CLAUDE.md` differ, `CLAUDE.md` wins (it reflects the StoryForge tool contracts as they actually are: Workspace doc addresses must start with `workspace/`, `state/` or `development/`; `codex_create_entry` creates entries directly as seed/sketch while `codex_save_entry` is a suggestion; chapters are made of scenes).
Sources: `E:\Claude-Book-main` (Story Orchestrator, StoryForge edition) and `E:\novel-engine-main` (Novel Engine, 15-phase app).
Decisions so far: runs as a Claude (Cowork / Claude Code) orchestrator, StoryForge is the source of truth, lives in this new folder.

---

## 1. The idea in one paragraph

Claude-Book is a strong **chapter factory**: plan, write, humanize, three reviewers, deterministic continuity check, state and ledgers written back to StoryForge. It has almost nothing before the chapter loop (pitch, outline) or after it (structural edit, copy edit, build, publish). Novel Engine is the opposite: a full **pitch-to-publish pipeline** with good editorial roles (Spark, Ghostlight, Lumen, Forge, Sable, Quill), but a thin drafting loop and no real continuity model. Story Engine keeps Claude-Book's spine and StoryForge plumbing, wraps it in Novel Engine's pipeline, and puts the `novel-beta-reader` skill at the center of every read.

## 2. What we keep from each

| From Claude-Book | From Novel Engine |
|---|---|
| StoryForge as single source of truth; agents only see local context packs; the orchestrator does all `codex_*` I/O | Full pipeline: pitch → scaffold → draft → read → assess → plan → revise → copy edit → build → publish |
| Planner → writer → humanizer → 3 reviewers → state-updater loop | Spark's pitch card and "kill early, kill cheap" gate |
| Deterministic `codex_continuity_check` before LLM review | Verity's split prompt (core + phase file + ledger protocol) |
| Ledgers: cast, knowledge, state events, promises/questions | Motif ledger: systems, foreshadows, flagged phrases (retired / limited / anti-pattern) |
| Rule IDs (WR/CH/WB) with MUST/SHOULD/MAY and Blocking/Warning/Question | Draft → cheap JSON audit → surgical fix loop |
| `body_hash` writes, locked state docs, append-only history, `propose_edit` for revisions | Lumen's 8 lenses and Scene Necessity Audit |
| Revision plan rows with Fix now / Hold for payoff / Change the plan / Ask the author | Forge's phase-0 author blockers, fixed task ordering, session handoffs |
| Voice fingerprint + humanizer | Sable's style sheet and five-pass copy edit; Quill's publishing package |
| Development mode (`development/*` are proposals, never canon) | Per-agent always/never-read lists (cold-read isolation) |

## 3. Design principles

1. **StoryForge holds the record.** Chapters, entries, Workspace docs, ledgers, tasks. Local `.work/` is scratch only.
2. **One prose writer.** Only the Writer (Verity) produces or changes prose. Every other agent is read-only on chapters and reports findings.
3. **Every gate is a structured file plus Stephen's click.** No word-count gates. A gate passes when the report's machine-readable header says so *and* Stephen approves (for stage gates) or the orchestrator validates (for per-chapter gates).
4. **Cold reads stay cold.** The beta reader never sees the plan, bible, ledgers or earlier reports before its cold sections are written. Enforced by what the orchestrator copies into its folder, not by asking nicely.
5. **Flag, don't freelance.** Missing canon becomes a task. Contradictions become findings. No agent writes canon entries during writing.
6. **Respect the author's hand.** Published chapters change only through `codex_propose_edit`. Stephen's hand edits are diffed and shown to the Writer as "keep".
7. **Rules are defaults, not quotas.** Shared rules and the book's style doc decide. Script checks produce warnings unless the book doc marks a metric as a hard limit.
8. **Any stage can repeat.** Revision cycles are numbered (`cycle-1`, `cycle-2`, …), not hard-coded to two.

## 4. Pipeline overview

Twelve stages in four movements. ◆ = Stephen's approval gate.

```
SETUP        S0 Author & voice ─────────────────────────────────────────◆
CONCEIVE     S1 Pitch ◆ → S2 World build (W0–W6, see §6) ◆ → S3 Scaffold ◆
DRAFT        S4 Chapter loop (per chapter, auto-gated)
               ├─ canon gap blocks a plan: S2 in Gap mode (one system) ◆
               └─ every act end: ask Stephen → S5a Act checkpoint (beta read, act scope) ◆
REVISE       S5 Alpha read ─→ S6 Structural assessment ─→ S7 Revision plan ◆
               → S8 Revise (suggestions) ◆ accept in StoryForge
               → S9 Verify + second read ─→ back to S6 or forward ◆
FINISH       S10 Copy edit ◆ → S11 Build ◆ → S12 Publish package ◆
```

Pipeline state lives in the Workspace doc `workspace/pipeline-state` (see §9). The orchestrator reads it at the start of every run and resumes at the first stage that isn't confirmed.

### Stage table

| # | Stage | Agent(s) | Reads | Writes (StoryForge) | Gate |
|---|---|---|---|---|---|
| S0 | Author & voice | Voice Setup | samples or interview | local `voice/sample.md`, `voice/voice-fingerprint.json`; `workspace/voice` (readable profile) | ◆ Stephen approves fingerprint |
| S1 | Pitch | Spark | author profile, series bible if any | `workspace/pitch` (pitch card), `workspace/book` (settings) | ◆ Approve / Revise / Shelve / Kill |
| S2 | World build | Loremaster, Worldsmith, Casting Director, Canon Auditor, Entry Scribe | pitch, sources, all entries, published chapters | `development/*` proposals, `development/decisions/<date>`, entry **suggestions**, `workspace/world-coverage` | ◆ decisions session (W4); ◆ Stephen accepts each entry suggestion (W5) |
| S3 | Scaffold | Architect (story-ideator + Verity-scaffold) | pitch, entries, structure templates | StoryForge planner: story plan, synopsis, structure + beats, chapters/scenes with scene plans, arcs, relationships, clues, ledger threads (§10.1) | ◆ plan approved; `codex_get_plan_check` clean |
| S4 | Chapter loop | Planner, Writer, Humanizer, Auditor, 3 Reviewers, State Keeper | context pack | chapter, `state/chapter-NN/*`, timeline, ledgers and threads, log | auto (see §7) |
| S5a | Act checkpoint | Beta Reader (beta mode, act scope) | the act's chapters only | `development/revision/act-<N>-read-<date>` | ◆ continue / pause to revise |
| S5 | Alpha read | Beta Reader (alpha mode) | manuscript, then notes | `development/revision/<cycle>/reader-report` | none (feeds S6) |
| S6 | Structural assessment | Lumen | reader report, manuscript, plan, ledgers | `development/revision/<cycle>/dev-report`, rebuilds flagged phrases in `workspace/style-sheet` | none (feeds S7) |
| S7 | Revision plan | Forge | reader + dev reports, ledger, tasks | `development/revision/<cycle>/plan` (rows + sessions) | ◆ row-by-row approval |
| S8 | Revise | Writer (revision mode) + Reviewers | approved rows, context pack | `codex_propose_edit` suggestions; tasks | ◆ Stephen accepts in StoryForge |
| S9 | Verify + second read | Verifier, then Beta Reader | rows vs. accepted diffs; manuscript | `development/revision/<cycle>/verification`, `development/revision/<cycle+1>/reader-report` + delta | ◆ another cycle, or go to S10 |
| S10 | Copy edit | Sable, then Writer (mechanical) | manuscript, style sheet, entries | `workspace/style-sheet`, `development/copyedit/<date>/audit`, suggestions | ◆ accept suggestions |
| S11 | Build | Builder (script) | all chapters, front/back matter docs | local `dist/` (md, docx via `md-to-atticus-docx`, epub) | ◆ Stephen checks output audit |
| S12 | Publish package | Quill | dist, pitch, voice, style sheet | `workspace/publish-metadata`, `workspace/publish-descriptions`, `workspace/publish-queries-*` | ◆ |

S1 and S3 can be skipped for a book that already exists in StoryForge (Bootstrap marks them confirmed when the docs are present and Stephen agrees). S2 is never "done" for good: it can be re-entered in Expand or Gap mode at any point (§6.1).

## 5. Agent roster

Twenty-three roles. Agent files live in `.claude/agents/`. Every agent gets `rules/*` plus its role file. "Never reads" is enforced by the context pack.

| Agent | Origin | Model | Writes | Never reads |
|---|---|---|---|---|
| **Orchestrator** (CLAUDE.md) | Claude-Book orchestrator + Novel Engine PipelineService | main session | all StoryForge writes | — |
| **Voice Setup** | NE VOICE-SETUP + CB fingerprint | opus | voice fingerprint draft | manuscript of the book |
| **Spark** (pitch) | NE SPARK + PITCH-ROOM | opus | pitch card draft | — |
| **Loremaster** (world-build lead) | `codex-world-builder` phases 0–4 | opus | coverage map, layer plan, decision sheets | — |
| **Worldsmith** | CB `world-system.md` template + world-builder layers | opus | `development/world/*` proposals (lore, factions, locations, objects) | reader/dev reports |
| **Casting Director** | CB `character.md` template + Novel Engine bible format | opus | `development/characters/*` proposals | reader/dev reports |
| **Canon Auditor** | world-builder phase 3 + CB WB rules + `codex-continuity-check` | sonnet | world audit report | proposals' own reasoning (audits the claims, not the pitch) |
| **Entry Scribe** | new | sonnet | entry drafts in Codex format, backlink list | — |
| **Architect** | CB story-ideator + NE VERITY-SCAFFOLD | opus | planner drafts: story plan, synopsis, structure, scene plans, arcs, clues, threads | — |
| **Planner** | CB chapter-planner | opus | chapter plan | later chapters' plans |
| **Writer** (Verity) | CB chapter-writer + NE VERITY-CORE/DRAFT/REVISION/MECHANICAL/LEDGER | opus | chapter text, `notes` | reader/dev reports in draft mode |
| **Humanizer** | `agentic-humanizer` skill | skill | humanized text + report | — |
| **Auditor** | NE VERITY-AUDIT | sonnet | JSON audit | plan, bible |
| **Style Reviewer** | CB style-linter + style checker | sonnet | style report | plot docs |
| **Character Reviewer** | CB character-reviewer | sonnet | character report | style doc |
| **Continuity Reviewer** | CB continuity-reviewer | sonnet | continuity report | style doc |
| **State Keeper** | CB state-updater + NE ledger update | sonnet | state drafts, ledger JSON (incl. thread updates) | — |
| **Beta Reader** | `novel-beta-reader` skill (replaces Ghostlight) | opus, fresh sub-agent | reader report | context pack, this conversation, `notes/` until §1–13 done |
| **Lumen** (structural) | NE LUMEN | opus | dev report, flagged-phrase rebuild | — |
| **Forge** (revision planner) | NE FORGE + CB revision-plan template | sonnet | revision plan rows + sessions | chapters (works from reports) |
| **Verifier** | NE REVISION-VERIFICATION, made strict | sonnet | verification report | — |
| **Sable** (copy edit) | NE SABLE | sonnet | style sheet, audit | pitch, plan, reader/dev reports |
| **Quill** (publisher) | NE QUILL | sonnet | metadata, blurbs, query letters | chapters except via `dist/` |

Optional specialist: `novel-character-analysis` (cast pass) can run beside S5 when Stephen asks, or automatically when the alpha read's Characters section flags a problem.

### 5.1 Short specs for the new or changed roles

**Spark.** Pitch-mode conversation (8 questions, max 3 live pitches) ending in a pitch card: logline, comps, theme, POV/tense, want/need/flaw, engine, emotional arc, risks, confidence. On Approve, the orchestrator writes `workspace/pitch` and `workspace/book`. Shelved pitches go to `development/pitches/<slug>`. Spark never writes prose, never writes to the planner.

**World-building agents.** Loremaster, Worldsmith, Casting Director, Canon Auditor and Entry Scribe are specified in §6.3.

**Architect.** Runs story-ideator phases 3–6 from an approved pitch (seed expansion, synopsis, chapter plan), then a Verity-style scene pass: each chapter gets entry / turn / exit, POV, timeline marker, word target. It also seeds:
- the story plan, synopsis and a structure with beats;
- chapters and scenes, each with a scene plan (goal, opposition, conflict, turn, outcome, consequence, stakes, emotional start/end, purpose, characters);
- arcs for the main cast, key relationships, and clues/reveals/secrets;
- ledger threads for promises, questions, foreshadows and motifs (status `planned`).
All of it is drafted locally first and written to the planner only after the S3 ◆ (§10.1).
Drops the dead `analysis/output` plagiarism check unless `analysis/` is rebuilt.
Plan size rule: one scene plan is at most ~250 words. Detail belongs in the chapter plan at S4, not here.

**Planner.** Claude-Book planner, unchanged in output sections (Objective, Starting Point, Beats, Ending Hook, Cast, Ledger, Key Elements, New elements, Rule Check), plus:
- a **Motifs** section (which motif and foreshadow threads plant, develop or pay off; which flagged phrases to avoid)
- a hard cap: plan ≤ 2,500 words. The 7–8k-word plans in `.work/kethra/` cost more than the chapters and still drift. Long "do not" lists go to a separate `constraints` block the reviewers also see.

**Writer (Verity).** One agent file with a shared core and four modes, loaded by the orchestrator as core + mode file + ledger protocol:
- `draft`: Claude-Book writer rules (beats in order, exact canon names, knowledge files bind, no invented named things) + Verity craft rules (enter late, two jobs per scene, trust the reader) + thread and flagged-phrase pre-flight.
- `fix`: rewrites only passages named in the audit JSON or reviewer findings. Deletes editorial narration rather than replacing it.
- `revision`: Claude-Book revision mode (approved rows only, keep list untouchable, author edits preserved) + Verity's "pattern failure" rule (feedback repeated across reports changes a habit, not a sentence).
- `mechanical`: Sable's audit items, nothing else.
Meta-commentary goes to `.work/<book>/chapter-NN-notes.md`, never into prose.

**Auditor.** Cheap model, JSON only: `editorial-narration`, `flagged-phrase` (from the `workspace/style-sheet` flagged-phrase list), `anti-pattern` (shared AI-prose list), `voice-drift` (vs. fingerprint `dont_list`), plus severity. Runs after the humanizer. Moderate or heavy → Writer `fix` mode once, before the reviewers. Keeps the reviewers focused on story, not tics.

**Style Reviewer.** Claude-Book style-linter, but the checker script is reworked (§11): its numbers are warnings unless `book` lists them under `hard_limits`. This ends the routine hand-override of automated FAILs seen in ch 13–22.

**State Keeper.** Claude-Book state-updater plus a `threads` block in the ledger JSON: for each promise, question, foreshadow or motif thread, the scene ids where it was set up, developed or paid off, and any status change. Also clue knowers and arc milestones reached. Cast is split into `cast` (characters) and `present` (objects, locations) to fix the mixed-type cast seen in `chapter-20-ledgers.json`.

**Beta Reader.** See §8.

**Lumen.** The 8 lenses from `LUMEN.md`, fed by the alpha reader report instead of Ghostlight's. Required sections, because Forge depends on them: Revision Roadmap (ordered by impact), Scene Necessity Audit table, Questions for the Author, Flagged-phrase rebuild. Lumen also cross-checks the ledger: overdue promises, payoffs with weak setups.

**Forge.** Merges Claude-Book's revision-plan template with Forge's discipline:
- Every row has one verdict: Fix now / Hold for payoff / Change the plan / Ask the author.
- Lumen questions and Beta Reader "Ask the author" items become **Phase 0 blockers**. Nothing in S8 runs until they're answered.
- Fix-now rows are ordered: structural → chapter-level → continuity → line. They are grouped into **sessions** of at most 4 chapters, each with a fully resolved prompt and a handoff file.
- Never lists as a change what the reader report's §4 says to keep.
- Never re-diagnoses; extra observations go to "Possible gaps".

**Verifier.** Replaces NE's soft "gut-check". For each Fix-now row: reads the accepted diff (chapter before/after) and answers Done / Partial / Not done / Regressed, with the quote. Also re-runs `codex_continuity_check`. Output feeds the second read's brief.

**Sable.** Five passes (style sheet, continuity vs. entries, grammar and dialogue punctuation, repetition with counts, formatting). Flags only. Severity Critical / Standard / Minor / Query. Builds and maintains `workspace/style-sheet`. The voice fingerprint outranks Chicago.

**Quill.** NE Quill, retargeted: halts unless `workspace/pipeline-state` has S11 confirmed. Writes metadata, three description variants, pricing notes, keywords, and (on request) query letters with web-researched targets. Never fabricates credentials, reviews or contacts.

## 6. S2: World building (building out the Codex)

This stage fills the five Codex databases (Characters, Locations, Factions, Objects, Lore, plus Meta) before and during drafting. Its design uses `books/kethra/development/` as a worked example of the practice: what worked there is kept, and what went wrong is designed out. Nothing in the engine acts on kethra.

### 6.0 What the kethra development docs teach

| Seen in `books/kethra/development/` | Keep or fix |
|---|---|
| Proposals carry a status line (`PROPOSED`, `APPROVED by Stephen <date>`, `SUPERSEDED (<date>) by …`), list the existing entries they touch, and record Stephen's starting choices | **Keep.** Make the header mandatory |
| Sections like Story purpose, Truth and evidence, Capabilities and constraints, Consistency test, On-page introduction, Canon impact (`world/emily-condition.md`, `world/humanity-2340.md`) | **Keep.** These are the `world-system.md` template; make them required |
| Numbered "Decisions for Stephen" with a recommendation, then a "To apply (when Stephen says go)" list naming entries, plan chapters and drafted chapters (`world/suit-rules.md`, `world/region-cut.md`) | **Keep.** This becomes the input to W4 and W5 |
| A dated decisions log that overrides proposals (`decisions-2026-10-27.md`, "where a proposal conflicts with this file, this file wins") | **Keep the rule.** Fix: that file grew to 3,200 words and mixed world decisions with chapter drafting notes ("Ch 5 drafted…"). Decisions only, one doc per session |
| `suit-rules.md` was SUPERSEDED because it "was built from stale local files and conflicts with canon through Ch 25" | **Fix.** Proposals are built from fresh `codex_get_entry` pulls; the header records each source's `body_hash`; W5 refuses to apply a proposal whose sources changed |
| Approved decisions stayed "not StoryForge canon until synced" and drifted against the local `codex-staging/` copy | **Fix.** W5 sends entry changes as StoryForge suggestions straight away; no local staging copy |
| `region-cut.md` adapts a game map ("game map to novel route"), with cut/merge tables; entries refer to "canon endings" | **Add** a Source import mode for adapting existing material (game docs, the `worldanvil/` export, earlier books) |
| World systems decided mid-draft: suit rules around Ch 25; the condition "needs a world-system proposal before Book 1 Act 3 (WB-03)" | **Add** Gap mode with a "needed by chapter N" deadline that the Planner respects |
| Character work split across several docs (`emily.md`, `emily-backstory.md`, `emily-body-and-clothing.md`) | **Allow.** One hub proposal per character, with linked sub-docs |
| A StoryForge note "reconstructed from search snippets … line breaks inferred" | **Fix.** Notes the engine needs live as Workspace docs `workspace/notes-<slug>` |
| Codex entries share a shape: header bullets (Slug, Status, Type, Kind/Domain, First appearance, Reveal level, Related `[[links]]`), Overview, type-specific sections, Open Threads, Sources; Lore keeps a "binding rules" block ("the six rules … the book never breaks these") | **Keep.** It becomes the per-database entry schema in `templates/entries/` |
| `Meta/progressions.md` holds world state at the start plus open threads to pay off | **Connect** to the ledger: each thread becomes a ledger item, so continuity checks can see it |

### 6.1 Modes

| Mode | Trigger | Scope |
|---|---|---|
| **Build** | after S1 for a new book, or "build the world for <book>" | all layers, all databases |
| **Expand** | "build out the factions", "flesh out Orra" | one database, region or layer |
| **Gap** | Planner marks a plan "needing resolution"; a coverage item's `needed_by` chapter is within 2 of the next chapter; a canon-gap task names a system | one system or entry; S4 pauses until W5 is done |
| **Source import** | "adapt this game / World Anvil export / earlier book" | builds a source digest first, then Build or Expand |
| **Sync** | "sync the world", or W0 finds stale or orphaned proposals | proposals, decisions and entries reconciled; no new invention |

### 6.2 Phases W0–W6

**W0. Inventory and coverage.** The Loremaster pulls `codex_list_entries` for every database and reads each entry. It writes `workspace/world-coverage`:
- per database: entries by status (seed / sketch / canon), required fields missing (§6.4), open threads, broken `[[links]]`, entries nothing links to;
- names the manuscript uses with no entry (from canon-gap tasks and the State Keeper's `unknown_names`);
- open proposals and their status, and undecided decisions;
- a **needed-by** list: for each missing system or entry, the first scene in the planner that depends on it.

**W1. Seeds and sources.** Inputs: `pitch`, `synopsis` if it exists, theme notes, and, in Source import mode, the source material. For sources, the Loremaster writes `development/sources/<name>` with three lists: binding (keep as is), adaptable (keep the function, change the form) and cut. Each cut gets a cost line, as `region-cut.md` does.

**W2. Generate by layer.** The Loremaster orders the work using the world-builder's dependency chain (geography → resources → peoples → politics → economy → military → culture → technology → history → tensions → characters → secrets) and hands each layer to an author:
- **Worldsmith:** world systems and places → `development/world/<slug>` (Lore, Locations, Factions, Objects).
- **Casting Director:** people → `development/characters/<slug>` (hub) plus sub-docs.

Every proposal uses its template and the mandatory header:

```
Status: PROPOSED | APPROVED <date> | REJECTED <date> | SUPERSEDED <date> by <path>
Book: <id>   Mode: build | expand | gap | import   Needed by: ch NN (gap mode)
Sources read: entries/<db>/<slug> @<body_hash>, chapters 01–NN @<latest>, decisions/<date>
Existing entries touched: <db>/<slug> (status) …
Stephen's starting choices: …
```

Pacing follows the world-builder's three styles: **collaborative** (stop after each layer), **fast** (stop after each batch of layers) or **full-draft** (stop once, at W4).

**W3. Audit.** The Canon Auditor reads each proposal against:
1. `canon` entries, which bind, and published chapters, which outrank any proposal; every conflict is quoted with chapter and line;
2. the decisions logs (the newest wins);
3. the WB rules: WB-04 (no new exceptions), WB-03 (documented systems), WB-19 (keep invented vocabulary small), WB-05 (label deliberate departures);
4. cross-layer logic: does the economy pay for the military, can travel times support the plan's calendar, does each faction have the resources its plan needs;
5. the consistency test: could this trivialize an earlier obstacle, could an opponent use it, how does it fail;
6. staleness: any source `body_hash` that no longer matches.

The report uses the standard header (§9.2). A FAIL holds that proposal back from W4 until it's fixed.

**W4. Decision session ◆.** The orchestrator merges every "Decisions for Stephen" item from the passing proposals into one decision sheet, recommendation first, and asks in batches of at most 4. Answers go to `development/decisions/<date>`, which holds world and story decisions only. Proposal statuses are then updated to APPROVED, REJECTED or SUPERSEDED; nothing is deleted.

**W5. Promote ◆.** The Entry Scribe turns each approved proposal into entry drafts in the database schema (§6.4). The orchestrator sends them with `codex_create_entry` / `codex_save_entry`, which create **suggestions** that Stephen accepts or rejects in StoryForge, so canon is never written directly. Rules:
- New entries arrive as `seed` or `sketch`. Only Stephen sets `canon`.
- Backlinks are sent in the same batch: every entry a new entry names gets the reverse `[[link]]` added to its Related list.
- A source hash that changed since W3 stops this proposal and sends it back to W3.
- The "To apply" list is routed, never applied silently:
  - plan changes → a Change-the-plan row for Stephen;
  - new promises, questions, foreshadows and motifs → ledger threads (`codex_save_ledger_item`, status `planned`);
  - clues and secrets → `codex_create_clue`; arcs and relationships from character proposals → `codex_create_arc` / `codex_create_relationship`;
  - published chapters that now conflict → an S8 revision row (a suggestion via `codex_propose_edit`) or a task;
  - optional plants in drafted chapters → Hold-for-payoff tasks.

**W6. Verify and close.** After Stephen accepts, the orchestrator:
- re-pulls the changed entries and checks they match what was sent;
- runs `codex_continuity_check` and a link check;
- refreshes `workspace/world-coverage` and Meta `progressions`;
- tells Stephen which canon-gap tasks are now covered;
- marks the stage confirmed in `workspace/pipeline-state`, or, in Gap mode, resumes S4 at the blocked chapter.

### 6.3 World-building agents

**Loremaster** (opus). It leads the stage and writes no lore itself. It produces the coverage map (W0), source digests (W1), the layer order and assignments (W2) and the decision sheet (W4). It follows the world-builder's 13 layers and its `layer-dependencies.md`.

**Worldsmith** (opus). It writes proposals for Lore, Locations, Factions and Objects from `templates/development/world-system.md`, plus three new templates: `location.md`, `faction.md` and `object.md` (§6.4). Rules:
- Every system states its cost, access, failure modes and countermeasures.
- "Unknown" is allowed and listed. Nothing is invented to fill a blank the story doesn't need yet.
- Each proposal gives an on-page introduction plan: which chapter, what the reader learns, and what is held back (the Lore "Reveal level").

**Casting Director** (opus). It writes proposals from `templates/development/character.md`: role, want and pressure, ability and limits, voice under pressure, relationships table, knowledge and arc, and the behavior-test mini-scene. It adds two things from Novel Engine's bible format: a timeline anchor (age and key dates) and continuity flags. It follows CH-01–20 and the book's theme notes (for example a thematic-direction note).

**Canon Auditor** (sonnet, read-only). Runs W3 as described above. It cites rule IDs and quotes chapters, and it never fixes anything. It can call `codex-continuity-check` logic on the pulled entries for link and status drift.

**Entry Scribe** (sonnet). It converts approved proposals into entry text: header bullets, Overview, the type's sections, Open Threads, and Sources (pointing to the proposal and decision doc). It also writes the backlink list and, for Gap-mode stubs, quotes only what the page says. It never adds facts that aren't in the approved proposal or the decisions.

### 6.4 Entry schema and coverage targets per database

| Database | Header fields | Required sections (sketch) | Extra for canon |
|---|---|---|---|
| Characters | Slug, Status, Type, Role, Age/dates, First appearance, Related | Overview, Wants, Arc, Voice, Relationships, Knowledge limits, Open Threads, Sources | appearance reference, behavior notes |
| Locations | Slug, Status, Type, Kind, Region/parent, First appearance, Related | Overview, Sites, Geography, Sensory (for the page), Hazards, Distances and travel time, Open Threads, Sources | map position, who controls it |
| Factions | Slug, Status, Type, Kind, Leadership, Allegiance/opposition, Related | Overview, Goals, Resources and base, Methods, Military or reach, Role in the story, Open Threads, Sources | named members, internal tensions |
| Objects | Slug, Status, Type, Kind, Holder, Location, Related | Overview, Appearance, Function, Rules and limits, Costs, Open Threads, Sources | holder/location kept in the state-events ledger |
| Lore | Slug, Status, Type, Domain, Reveal level, Related | Summary, **Binding rules**, For the page, Constraints and consequences, Open Threads, Sources | each rule's first on-page chapter |
| Meta | — | `progressions` (world state at start, threads to pay off), `genre-notes` | — |

Coverage targets are guidance (§3, principle 7): before S3, every faction, location and lore item the synopsis names is at least `sketch`; every `pov` and `appears` character in Act 1 is at least `sketch`; any system a beat depends on has its binding rules written.

### 6.5 Hooks into the rest of the pipeline

- **S3 Architect** reads `workspace/world-coverage`. A plan row that needs a missing system gets `needed_by`, so Gap mode starts on time, not at Ch 25.
- **S4 Planner** reports "needing resolution" instead of inventing. The orchestrator then starts Gap mode for that item.
- **S4 step 14** (canon gaps), upgraded: besides the task, the Entry Scribe drafts `seed` stubs that quote only the chapter. They are sent as suggestions, which Stephen accepts or rejects (decided).
- **S8 revision:** a Change-the-plan row that alters a world fact goes through W3–W5 before any chapter is touched.

## 7. S4: the chapter loop

Claude-Book's 15 steps, with three insertions (marked **new**) and one fix.

1. Resolve book; `codex_status`; read `workspace/pipeline-state`.
2. Load position (`codex_list_chapters`, `latest_state`). Back-fill state for hand-written chapters.
3. Build base context pack. The planner objects are rendered to files (`plan.md` from scene plans, `threads.md`, `arcs.md`, `clues.md`, `relationships.md`) so agents still read only local files. Adds **`voice-profile.md`** and the `workspace/style-sheet` flagged phrases.
4. Planner → plan. Orchestrator validates (no payoff before setup, overdue threads, motif threads consulted, ≤ 2,500 words). One send-back.
5. Pull canon and knowledge for the plan's Cast and Key Elements.
6. Writer (`draft`).
7. Humanizer (voice fingerprint on; settings from `book`).
8. **new** Auditor → JSON. Moderate/heavy → Writer (`fix`) once.
9. `codex_continuity_check` (candidate). Errors → Writer before review.
10. Three reviewers in parallel. Each report starts with the standard header (§9.2).
11. Gate loop, max 3. **Fix:** a revision pass that only addresses findings goes through Writer `fix` mode and logs `chapter-NN-fixes.md` (this formalizes the ad-hoc fixes files seen from ch 20 on).
12. State Keeper → state, timeline, ledger JSON, **thread updates**.
13. Publish: chapter, state docs, timeline, ledgers, **thread updates (`codex_save_ledger_item` with `base_sha256`), clue knowers, arc milestones**, continuity re-check, writing log.
14. Flag canon gaps as one task, and send a `seed` stub suggestion for each unlisted name (Entry Scribe, page quotes only).
15. Archive timeline, lock `state/chapter-NN`, update `pipeline-state.draft.last_chapter`.
16. **new** If this chapter closes an act (from the structure's beats), ask Stephen whether to run S5a now.
17. **new** Every 3 chapters, a scoped Lumen lens-8 run rebuilds the `workspace/style-sheet` flagged phrases from the last 6 chapters (NE's motif-audit cadence).

## 8. Beta Reader: where it runs and how

The `novel-beta-reader` skill replaces Ghostlight. It is a better reader report (strongest thing named, drift points, plausibility, genre fit, revision priorities) and its alpha mode already does what NE needed Lumen to partly do: compare the page with the plan and triage Fix now / Hold for payoff / Change the plan.

### 8.1 Three uses

| Use | When | Mode | Scope | Output |
|---|---|---|---|---|
| **Act checkpoint** (S5a) | end of each act in S4, if Stephen says yes | beta | that act's chapters (plus a one-paragraph "previously" Stephen approves, or none) | `development/revision/act-<N>-read-<date>` |
| **Alpha read** (S5) | end of draft, or "alpha read <book>" | alpha | ch 1 to latest (or Stephen's range) | `development/revision/<cycle>/reader-report` |
| **Second read** (S9) | after each accepted revision cycle | alpha | full manuscript | new reader report **plus** a delta section |
| Hot take (optional) | any time on one chapter | beta, ≤5 paragraphs | one chapter | chat only |

### 8.2 Isolation (enforced)

The orchestrator builds `.work/<book>/revision/<cycle>/` exactly as Claude-Book R1 does:

```
manuscript/chapter-NN.md     codex_get_chapter, nothing else
notes/                       synopsis, plan, structure, style, timeline/history,
                             state/current/*, ledger.md, threads, arcs, clues, main-cast entries
notes/proposals/             development/* (marked not canon)
brief.md                     genre, stage, Stephen's focus questions
```

It launches a **fresh general-purpose sub-agent** with no context pack and no conversation history, using the prompt from Claude-Book R2 (do not open `notes/` until sections 1–13 are written; no `codex_*` calls). For the second read, the previous reader report goes into `notes/previous-read.md` so it can't color the cold sections.

### 8.3 Second-read delta (new)

NE never checked whether a revision fixed what the first read complained about. After sections 1–15 and A1–A5, the second read adds:

- **D1. Then and now:** each §6 drift point and §14 priority from the previous report → Fixed / Better / Same / Worse / New problem, with a quote.
- **D2. Did the keep survive:** previous §4 "strongest thing" still intact?
- **D3. Verifier cross-check:** where the Verifier said Done but the reader still feels it, flag it.

### 8.4 Quality check before use

Orchestrator spot-checks 5 quotes against `manuscript/` (Claude-Book R2.2). Any wrong quote → back once. Then the report's §14 + A2–A5 rows go to Lumen and Forge.

### 8.5 Outside readers

Human alpha/beta reports (e.g. `books/<book>/Alpha read.pdf`) are never given to the Beta Reader. Forge adds their points as extra rows marked with the source.

## 9. State, gates and reports

### 9.1 Pipeline state (`workspace/pipeline-state`)

```yaml
book: <id>
stage: S4
confirmed: [S0, S1, S2, S3]
cycle: 1                 # revision cycle
draft:
  last_chapter: 25
  acts_read: [1, 2]
history:
  - {stage: S3, confirmed: 2026-10-02, by: Stephen, note: "plan v2"}
```

Saved with `body_hash`. "Revert to stage X" un-confirms X and everything after it but never deletes docs; old reports stay under their cycle folder.

### 9.2 Standard report header

Every review/assessment report starts with the same block, so gates are parsed, not guessed (fixes the "PASS - 0 errors" / "VERDICT: PASS … 5 should-fix" drift):

```
---
report: continuity | character | style | audit | reader | dev | copyedit | verification
chapter: 20            # or range
verdict: PASS | FAIL | N/A
blocking: 0
warnings: 5
questions: 1
iteration: 2
---
```

### 9.3 Gate rules

| Gate type | Passes when |
|---|---|
| Per-chapter (S4) | all three reviewers `verdict: PASS`, continuity check has no errors, auditor severity ≤ minor after fix |
| Stage (◆) | the stage's required docs exist with valid headers **and** Stephen confirms in chat; the orchestrator then writes `workspace/pipeline-state` |
| Plan check (S3, and after any planner change) | `codex_get_plan_check` shows no PL1–PL6 errors (e.g. no clue revealed before it is planted, no beat without a scene), and every thread's payoff scene comes after its setup |

## 10. Storage map (additions to Claude-Book's table)

| What | StoryForge location |
|---|---|
| Pipeline state | `workspace/pipeline-state` |
| Pitch card | `workspace/pitch`; shelved `development/pitches/<slug>` |
| World coverage map | `workspace/world-coverage` |
| Notes the engine reads (theme direction, style notes, decisions from elsewhere) | `workspace/notes-<slug>` |
| World and character proposals | Workspace `development/world/<slug>`, `development/characters/<slug>` (+ sub-docs) |
| Source digests | Workspace `development/sources/<name>` |
| Decisions logs | Workspace `development/decisions/<date>` (decisions only) |
| Entry changes | StoryForge entries, as suggestions via `codex_create_entry` / `codex_save_entry` |
| Readable voice profile | `workspace/voice` (fingerprint JSON stays local, hash-checked) |
| Motifs and foreshadows | Ledger threads (kind `promise`, title prefixed `Motif:` or `Foreshadow:`) |
| Flagged phrases (retired / limited / anti-pattern) | `workspace/style-sheet`, section "Flagged phrases" |
| Reader, dev, verification reports, revision plan | `development/revision/<cycle>/*` |
| Style sheet | `workspace/style-sheet` |
| Copy-edit audit | `development/copyedit/<date>/audit` |
| Front/back matter | `workspace/matter-<name>` |
| Publishing outputs | `workspace/publish-<name>` |
| Build output | local `dist/` only |

### 10.1 Planning lives in StoryForge's planner (decided)

Claude-Book's Workspace `synopsis`, `structure` and `plan` docs are replaced by StoryForge's native planning objects:

| Planning material | StoryForge object | Tools |
|---|---|---|
| Premise, logline, theme question, central conflict, protagonist and goal, stakes | Story plan | `codex_get_plan`, `codex_save_story_plan` |
| Synopsis | Synopses | `codex_create_synopsis`, `codex_update_synopsis` |
| Acts and beats | Structure from a template, with beats | `codex_list_structure_templates`, `codex_create_structure`, `codex_set_beats` |
| Chapter and scene outline | Chapters, scenes and scene plans | `codex_create_chapter`, `codex_create_scene`, `codex_save_scene_plan`, `codex_add_plan_cards` |
| Character arcs | Arcs and milestones | `codex_create_arc`, `codex_set_arc_milestones` |
| Relationships | Relationships and developments | `codex_create_relationship`, `codex_set_relationship_developments` |
| Clues, reveals, secrets, who knows them | Clues and knowers | `codex_create_clue`, `codex_set_clue_knowers` |
| Promises, questions, foreshadows, motifs | Ledger threads (setup / develop / payoff scene ids; status planned → planted → developed → paid, or dropped / unresolved) | `codex_save_ledger_item`, `codex_list_threads` |
| First appearances | Entry first appearance | `codex_set_first_appearance` |
| Checks | Plan check PL1–PL6 | `codex_get_plan_check` |

Rules that follow from this:
- **Planner writes are direct, not suggestions.** Unlike entries, they change the planning file at once (Stephen can Undo). So the orchestrator writes to the planner only after a ◆ approval (S3, W4/W5, an approved Change-the-plan row in S7), always with `base_sha256`.
- **Permission check.** The connector needs the plan permission. `codex_status` at the start of a run confirms it; without it, the run stops and says so.
- **Threads are scene-based.** The Architect creates scenes for each chapter at S3, and the State Keeper maps the written chapter to those scene ids.
- **Motifs as ledger items.** Threads only come in two kinds, `promise` and `question`. Motifs and foreshadows become `promise` threads titled `Motif: …` or `Foreshadow: …`, with occurrences as develop scenes. Flagged phrases aren't story threads, so they live in the `workspace/style-sheet`.
- **Agents still read files.** The orchestrator renders the planner into the context pack (`plan.md`, `threads.md`, `arcs.md`, `clues.md`, `relationships.md`), the same way it renders entries today.
- **Change-the-plan rows** (S7) now edit planner objects, not a `plan` doc.

## 11. Known problems this design fixes

| Problem (found in the repos) | Fix |
|---|---|
| Style checker hard-codes 40% dialogue and blocks on SHOULD rules; linter overrides every FAIL by hand | Checker reads limits from `book.hard_limits`; everything else is a warning |
| Checker writes reports to shared `.work/` root; stale `story/chapters`, `bible/` paths | Per-book paths; remove stale defaults |
| Report verdict formats drift | Standard header (§9.2) |
| `-fixes.md`, `-v2` reports, context backups done ad hoc | Writer `fix` mode, iteration numbers in headers, orchestrator snapshots context before each loop |
| Plans larger than chapters | 2,500-word cap; constraints block |
| Cast mixes objects and locations | `cast` vs. `present` |
| Dead refs: `bible/`, `analysis/.claude/agents/`, `examples/` | Not carried over; book-analyzer and bible-merger left out of pass 1 |
| NE revision queue sessions likely miss Verity's revision/ledger prompts | Orchestrator always composes core + mode + ledger |
| NE gates on word counts and "differs from v1" | Structured headers + Stephen's confirmation |
| NE revision fixed at 2 cycles; no proof fixes worked | Numbered cycles; Verifier + second-read delta |
| NE Lumen multi-call drops Questions for the Author | Required sections in Lumen spec; orchestrator rejects a dev report without them |
| Humanizer report says "voice=off (fingerprint ON)" | Report states `voice_flag=off, fingerprint=on, sample_hash=ok` explicitly |
| kethra `suit-rules.md` built from stale local files, superseded | Proposals record source `body_hash`es; W5 refuses stale proposals |
| Approved world decisions waited for a manual sync; local `codex-staging/` drifted | W5 sends entry suggestions directly; no local staging copy |
| `decisions-2026-10-27.md` mixed decisions with drafting notes | One decisions doc per session, decisions only |
| World systems settled late (suit rules ~Ch 25; condition "before Act 3") | `needed_by` on coverage items; Gap mode starts before the chapter that needs it |

## 12. Proposed folder layout (for the build pass)

```
story-engine/
  CLAUDE.md                     orchestrator: stages, chapter loop, revision, storage map
  DESIGN.md                     this file
  .claude/agents/
    voice-setup.md  spark.md  architect.md
    loremaster.md  worldsmith.md  casting-director.md  canon-auditor.md  entry-scribe.md
    planner.md  writer.md  auditor.md  verifier.md
    style-reviewer.md  character-reviewer.md  continuity-reviewer.md
    state-keeper.md  lumen.md  forge.md  sable.md  quill.md
  modes/writer/                 draft, fix, revision, mechanical, ledger (read by the writer)
  .claude/skills/
    story-ideator/              (ported, analysis dependency optional)
  rules/                        WR/CH/WB + review-checklist + anti-patterns.md (from VERITY-AUDIT)
  templates/
    book/  state/  revision/  pitch-card.md  pipeline-state.md
    development/                character, world-system, location, faction, object,
                                source-digest, decision-sheet, decisions-log
    entries/                    Codex schema per database (§6.4)
    reports/                    header + section skeleton per report type
  scripts/
    style/style_checker.py      (reworked)
    build/assemble.py           chapters + matter → dist/
  voice/                        sample + fingerprint
  .work/                        gitignored scratch
```

Global skills used as-is: `novel-beta-reader`, `agentic-humanizer`, `novel-character-analysis`, `codex-world-builder`, `storyforge`, `md-to-atticus-docx`.

## 13. Decisions and open questions

Decided by Stephen (2026-11-27):

| # | Question | Decision |
|---|---|---|
| 1 | Planning home | StoryForge's native planner objects (§10.1) |
| 2 | Act checkpoints | The orchestrator asks at each act end |
| 3 | Auditor model | Sonnet |
| 4 | Motif ledger home | Ledger items (threads), see §10.1 |
| 5 | Publishing | Keep S12 |
| 6 | Unlisted names in a chapter | The Entry Scribe sends a `seed` stub suggestion, quoting only the page, alongside the task |
| 7 | StoryForge notes the engine needs | Move them to Workspace docs `workspace/notes-<slug>` (read with `codex_get_doc`) |
| 8 | Motif thread naming | The `Motif:` / `Foreshadow:` title prefix on `promise` threads is enough |

The kethra development docs were an example of world-building practice only. Story Engine takes nothing to do on kethra.

No open questions remain for pass 1.

## 14. Next pass (build order)

1. CLAUDE.md orchestrator with S4 only (Claude-Book loop + auditor + planner-backed threads + report headers). Test on a scratch book in StoryForge.
2. Beta Reader integration: S5a (with the ask), S5, S9 with delta. Test on the scratch book's chapters.
3. World build: W0 coverage map and Gap mode first (they unblock drafting), then Expand, then Build and Source import.
4. Lumen, Forge, Verifier → first full revision cycle.
5. Spark, Architect (front of pipeline).
6. Sable, Builder, Quill (back of pipeline).
