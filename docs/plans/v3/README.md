# StoryForge v3

v3 moves the app into one workspace shell with six modes (Develop, World, Plan, Write, Revise, Publish), a per-book Project Home and the Library. It is a platform-first, step-by-step redesign. Existing books, routes and safety rules stay as they are.

## Source documents

- [Master product design spec](master-product-design-spec.md): the approved product direction (23 decisions).
- [Phased engineering plan](phased-engineering-plan.md): the audited delivery plan (Phases 0–7).

## Phase 0: baseline, prototype and decisions

| Deliverable | File | Status |
| --- | --- | --- |
| Route, API and feature map | [phase0/route-feature-matrix.md](phase0/route-feature-matrix.md) | done |
| Workspace registry | [ADR 0006](../../decisions/0006-workspace-registry.md) | proposed |
| Workspace state persistence | [ADR 0007](../../decisions/0007-workspace-state-persistence.md) | proposed, amended for per-user state |
| StoryRef | [ADR 0008](../../decisions/0008-story-ref.md) | proposed |
| Mode routes and legacy URLs | [ADR 0009](../../decisions/0009-mode-routes-compatibility.md) | proposed |
| Extension boundary | [ADR 0010](../../decisions/0010-workspace-extension-boundary.md) | proposed |
| Semantic token map | [phase0/token-map.md](phase0/token-map.md) | accepted |
| Design prototype (static, not shipped) | [phase0/prototype/](phase0/prototype/StoryForgeHub_Prototype_Visual.html) | imported, needs your approval |
| Baseline record | [phase0/baseline.md](phase0/baseline.md) | done except running-app checks |

## Phase 1: workspace shell

Contract: [V3-P1-workspace-shell.md](../../contracts/V3-P1-workspace-shell.md).

| Deliverable | Status |
| --- | --- |
| Per-user workspace store and `GET`/`PUT /api/me/workspace` | built, tested; verified in browser (per-user save) |
| Workspace document, save rules and location tracking | built, tested |
| Mode, command and panel registries | built, tested |
| Studio shell: mode bar, tool rail, explorer, document tabs | built, tested; verified in browser |
| Mode routes `/books/:id/<mode>` | built, tested; verified in browser |
| Command palette (Mod+K) | built, tested; verified in browser |
| Classic layout switch | built, tested; verified in browser |
| Phone width layout | built; verified in browser |
| Warm dark palette and cream paper tokens | built, contrast tested |

Known limits carried to Phase 2 are listed in the contract.

## Phase 2: studio modes

Contract: [V3-P2-studio-modes.md](../../contracts/V3-P2-studio-modes.md). Route-by-route record: [phase2/parity-ledger.md](phase2/parity-ledger.md).

| Deliverable | Status |
| --- | --- |
| Explorer and inspector regions for pages (`ShellExplorer`, `ShellInspector`) | built, tested |
| Resizable inspector, "Details" toggle, drawer below 1200 px | built, tested; verified in browser |
| Plan mode with Plan, Board, Outline, Threads, Timeline | built, tested; verified in browser |
| Document tabs "+" and unique close labels | built, tested |
| Library cards open the last location; Recent shows 5 | built, tested; verified in browser |
| Page migrations: Write, Codex and Places, Plan, Timeline, Notes, Continuity, Tasks, AI Workspace, Book interior | built, tested; verified in browser |
| Insights and Style checks side panels | not built |
| Parity ledger (every legacy route) | done |

Known limits are listed in the contract.

## Phase 3: connected story

Contract: [V3-P3-connected-story.md](../../contracts/V3-P3-connected-story.md).

| Deliverable | Status |
| --- | --- |
| StoryRef module (`@storyforge/format/story-ref`) | built, tested |
| `GET /api/books/:b/outlinks/:id` and `GET /api/books/:b/refs?ids=` | built, tested |
| Selection from the address; Connections panel in the explorer | built, tested; verified in browser |
| Preview cards on object links | built, tested; verified in browser |
| Pinned list, context basket (copy as list), progress footer | built, tested; pin verified in browser |
| Palette object search ("In this book") | built, tested; verified in browser |
| `chapter` and `receipt` refs | not built |
| AI use of the basket | built in Phase 5 (Basket and Pinned can be added to the AI context) |

Known limits are listed in the contract.

## Phase 4: deeper studios

Contract: [V3-P4-deeper-studios.md](../../contracts/V3-P4-deeper-studios.md).

| Deliverable | Status |
| --- | --- |
| Project Home (Overview): resume, progress, today, priorities, needs attention, open questions, pinned, goals | built, tested; verified in browser |
| Review queue: continuity findings, open suggestions and tasks in one filtered list | built, tested; verified in browser (renders) |
| World graph: Relationships and Connections views; "In the story" in the character entry inspector | built, tested; Connections verified in browser |
| Ideas inbox: capture, park, archive, Promote to Codex | built, tested; capture and promote verified in browser |
| Preflight: export checks (run on request), EPUBCheck panel, "Book details & edition" form | built, tested; ISBN refusal and save verified in browser |
| `PUT /api/books/:b/metadata` (editor and owner) with a byte-precise `book.md` write | built, tested; verified in browser |
| `isbn` and `edition` in `book.md` (format v1, additive); EPUB identifier and copyright page use them | built, tested |

Not in Phase 4, need new data (owner decision):

- Decision records and alternatives.
- Named editorial passes with progress.
- A "defer" action for findings.
- Export history.
- Author-defined world rules.
- Named scene collections.
- Cover upload.
- Milestone and recent-activity tiles.

Known limits are listed in the contract.

## Phase 5: AI collaboration

Contract: [V3-P5-ai-collaboration.md](../../contracts/V3-P5-ai-collaboration.md).

| Deliverable | Status |
| --- | --- |
| Model facts (context window, image input, estimated price) in Settings and the preview | built |
| AI roles (`_prompts/roles/`), plus a prompt `role` and the `review` task | built |
| Context from story objects (open object, Pinned, Basket) via `refs` | built |
| Review task with evidence-checked findings and "Make a task" | built |
| Run history (`ai-runs.json`, no text) and the "Recent runs" list | built |
| Batch accept/decline in the Review queue (`POST /suggestions/batch`) | built |

Known limits are listed in the contract.

## Phase 6: connected series studio

Contract: [V3-P6-series-studio.md](../../contracts/V3-P6-series-studio.md).

| Deliverable | Status |
| --- | --- |
| Graph names of other books hidden from limited members | built |
| Series page in Plan mode (books, characters across books, timeline, snapshots) | built |
| Series timeline (`GET /series-timeline`) | built |
| Shared entry usage and impact confirm | built |
| Canon snapshots with drift and per-entry diff | built |
| Leave the series (detach with preview, optional copy of shared entries) and reconnect via move-to-series | built |
| Universe root above series | not built (owner decision) |

Known limits are listed in the contract.

## Phase 7: declarative extensions

Contract: [V3-P7-extensions.md](../../contracts/V3-P7-extensions.md). Decision: [ADR 0011](../../decisions/0011-declarative-extensions-no-executable-code.md).

| Deliverable | Status |
| --- | --- |
| Per-user custom modes (`customModes` in the workspace document) | built |
| Extension manifest (`storyforge.extension/v1`) validated by the format package | built |
| Owner approval pinned to the manifest hash; changed manifests go inactive | built |
| Settings → Extensions | built |
| Safe mode (`--safe-mode`, `STORYFORGE_SAFE_MODE=1`) | built |
| API and MCP unchanged (golden tests) | built |
| Executable extensions | not built (ADR 0011) |

## Owner decisions (2026-11-28)

1. **Canonical storage.** The database is the master copy. Markdown is an export and import format. This confirms [ADR 0004](../../decisions/0004-hosted-database-canonical.md) and overrides the "Markdown-canonical, local-first" constraint in the v3 spec.
2. **Workspace state is per user.** In hosted and shared mode each signed-in account has its own workspace state (mode, tabs, recent items, panel layout), not one profile shared by every account on the server. Built in Phase 1 as a per-account store ([contract](../../contracts/V3-P1-workspace-shell.md), [ADR 0007](../../decisions/0007-workspace-state-persistence.md)).
3. **Look.** The warmer dark palette from the token map and the cream "paper" behind manuscript prose are adopted ([token map](phase0/token-map.md)).

## Rules for every phase

No change to book content in Phases 0–2. Fixture digests in the baseline must stay the same. Legacy URLs keep working. Each mode can be switched off with a flag.
