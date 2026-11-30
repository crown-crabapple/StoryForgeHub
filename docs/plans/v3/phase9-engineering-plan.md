# Phase 9: engineering plan (new data)

Status: proposed 2026-11-29, waiting for owner approval. Builds the features the owner decided in [Phase 9 data decisions](phase9-data-decisions.md).

## Principles

1. **Book data is a book file.** Anything that belongs to a book is a `storyforge.<kind>/v1` Markdown file in the book folder, or a new optional field on an existing kind. That gives database storage (`library_file`), backup, restore, DB import and the Markdown round trip with no database code (`docs/database.md`, `packages/store/src/sink.mjs`).
2. **Per-user data is shared JSON.** Pins, collections, presets and notifications are per account. They go in the workspace document (`/api/me/workspace`, ADR 0007) or a capped shared-data file like `ai-runs.json` (`packages/shared`). They are not in a book backup.
3. **Additive within format v1.** New optional fields and new kinds only (`docs/compatibility.md`). No renames, no enum widening on existing fields (an older reader would reject the value), no new library depth. Each new kind: a `KINDS` entry (`packages/format/src/schema.mjs`), `SCHEMA_RE` if hyphenated (`load.mjs:19`), placement rule (`placement.mjs`), fixtures.
4. **Every new route is classified.** `matchWriteRoute` + `handleWrite` + a `WRITE_CLASSES` entry (`apps/server/src/policy.mjs`), `classifyRead` for GETs (private data `shareable: false`), a `SAMPLES` row in `m07-proof.test.mjs`, a module in `moduleOfRoute` where one applies.
5. **API v1 and MCP stay as they are** unless a step says otherwise. Where a v1 response gains a field (task `priority`), the golden files are regenerated on purpose (`UPDATE_GOLDEN=1`) and the change is noted in the contract.
6. **No derived data is stored.** Thread coverage, development threads, scene-order warnings and the activity feed are computed.

## Data design per feature

### Book-level fields (`book.md`, additive)

| Field | Shape | Notes |
| --- | --- | --- |
| `planned_chapters`, `planned_scenes` | integer ≥ 1, optional | "x of y" tiles. |
| `draft_version` | string ≤ 32, optional | Shown on the project card ("Draft v0.7"). |
| `milestones` | map of fixed keys `outline`, `first_draft`, `revision`, `beta_read`, `final_edit`, `publish` → `{ done: bool, done_at?: date, target?: date }` | Unknown keys are an error inside the map; the map itself is optional. |

`PUT /api/books/:b/metadata` gains these keys and `word_target` (which has no write route today). Same line-level write and `base_sha256` conflict check (`setBookMetadata`, `fs-writes.mjs`). Book templates keep `planned_*` but drop `milestones` and `draft_version`.

### Tasks: `priority`

Optional `priority: high | medium | low` on `storyforge.task/v1`. New route `POST tasks/:id/priority` (class `write`, module `tasks`). The v1 task response gains the field: regenerate `v1-read-shapes.json`.

### Ideas: `stage`, `priority`

Ideas are research notes tagged `idea` (`ideas-model.js`). Add optional `stage: idea | explore | refine | decide` and `priority: high | medium | low` to `storyforge.research/v1`. Ignored on notes without the `idea` tag. Written through the existing note-fields route.

### Development threads

Computed: ideas and open questions grouped by shared tag. No data.

### Decisions (new kind)

`planning/decisions/<slug>.md`, `storyforge.decision/v1`: `id slug title question status(open|decided) alternatives[{key, text, note?}] chosen?(a key) implications[] links[] created labels`. Body: rationale. Routes `decision-create/update/archive/restore` (class `write`, module `research`). Shown in Develop (Decisions list and the idea inspector) and linkable from Codex entries.

### Inspiration board (images)

One generic upload route replaces the per-feature gaps (see "Uploads"). Inspiration images go to `assets/inspiration/<name>` with the existing sidecar kind `storyforge.asset-note/v1` (used by AI cover drafts), extended with optional `caption`, `tags[]` and `links[]`. Board filters are tags.

### Uploads (shared by several features)

`POST /api/books/:b/assets?for=<purpose>&name=<file>`, class `write`, raw body, image allowlist (png, jpg, jpeg, webp, gif; no SVG), 10 MB cap, the same checks as `uploadAttachment` (`packages/manuscript/src/research.mjs`). Purposes and folders: `cover` → `assets/covers/`, `inspiration` → `assets/inspiration/`, `chapter` → `assets/chapters/`, `entry` → `assets/entries/`. The route only stores the file. A second, purpose-specific write points to it (book `cover:`, an edition cover, chapter `image`, entry `image`), each a one-line front-matter edit with `base_sha256`. This also fixes the missing entry-image and cover-upload writers.

### Editorial passes (new kind)

`planning/passes/<slug>.md`, `storyforge.pass/v1`: `id slug title status(active|done) goals[{text, done}] chapters_reviewed[chapter ids] items[refs] created labels`. Body: notes. `items` are refs to the things filed under the pass (task ids, suggestion paths, continuity fingerprints), so no other kind changes. Progress = reviewed chapters / chapters. Routes `pass-create/update/goals/chapters/items/archive` (class `write`, module `continuity` or `suggestions`; decided in the contract).

### Defer (review state)

Not an enum change. One file per book, `planning/review/deferred.md`, `storyforge.review-state/v1`: `deferred[{ref, at, by}]` where `ref` is a suggestion path, task id or continuity fingerprint. Deferred items leave Open and show in a Deferred tab. Reopen removes the row. Route `review-defer` / `review-reopen` (class `write`). Stale refs (the item was decided or deleted) are dropped when read.

### Milestones

`book.md` `milestones` (above). Project Home shows the six-stage track.

### World rules

A built-in Codex type `rule` (folder `codex/rules/`) with typed fields `statement` (text) and `scope` (text). Added to both `BUILTIN_TYPES` lists (`packages/core/src/fs-repository.mjs`, `apps/web/src/codex/model.js`). Rules are added to AI and review context like other entries. Not checked automatically.

### Canon level and facts

Optional entry fields on `storyforge.entry/v1`: `canon_level: primary | secondary | tentative` (separate from `status`, which stays seed/sketch/canon) and `facts[{text, scene?}]`. Written through `setEntryFields`. A later continuity rule may compare scene text against facts; not in this phase.

### Character states

Optional entry field `states[{name, from?: chapter id, to?: chapter id, note?}]`. Shown on the entry page and in the arc stepper. Separate from the append-only ledger state events (`planning/timeline/chapter-N-state.md`), which stay as they are.

### Chapter art

Optional `image` on the chapter kind (book-relative path, the same rule as the entry `image`: must stay inside the book). Served like the entry image. Set through the upload route plus a chapter-image write.

### Scene dependencies

No new kind. The existing causal `link` kind already has an `enables` relation (`schema.mjs:157`). "Requires" is the inverse view of `enables`. The Structure view and scene inspector show both directions and warn when a scene comes before a scene it requires (computed).

### Editions — see ADR 0012

New kind `storyforge.edition/v1` in `publish/editions/<slug>.md`: `id slug name format(print|ebook|hardcover) primary isbn? version? interior{…same keys as preferences.interior…} include{front[], back[], exclude_statuses[]} cover? distribution{bisac[], keywords[], price?{amount, currency}, publication_date?, publisher?}`. A book with no edition files has one virtual primary edition built from `book.md` (`isbn`, `edition`, `preferences.interior`, `cover`), so nothing changes until the author creates an edition. Export takes `?edition=<slug>`. Distribution fields go into EPUB metadata. Exactly one primary edition (validator error otherwise).

### Export history

Shared-data file `export-log.json`, like `ai-runs.json`: per book, capped at 200 rows, closed key list `id at owner book edition format filename bytes outcome`. No file content kept. Read `GET /api/books/:b/exports/log` (members only, not shareable). Not in the book backup.

### Activity feed and notifications — see ADR 0013

- Activity feed is computed from the existing write receipts (`provenance/`), which already record who changed what and when. No new store. When the receipts module is off, the feed says so.
- Notifications: per-user shared-data file `notifications.json`, capped per user, written by the server on events (comment or suggestion on a book you own or edit, AI run finished, share link opened). Read/unread per item. `GET/POST /api/me/notifications` (class `self`).

### Publishing templates (interior presets)

Per user, in the workspace document: `interiorPresets[{id, name, interior{…}}]`, additive at `v: 1` (as ADR 0007's Phase 3 amendment did for pins). Applied to an edition or the book with the existing interior write.

### Library pins and collections

Per user, in the workspace document: `library{ pins[bookId], collections[{id, name, books[bookId]}] }`, additive at `v: 1`.

### Universes — see ADR 0014

A library-level record instead of a deeper folder: `_universes/<slug>/universe.md` (`storyforge.universe/v1`: `slug title series[series slugs] labels`) plus its own `codex/` folder for universe-wide entries. Series stay where they are, so discovery depth does not change and older readers still see every book. Codex lookup order for a book: book → series → universe. `_universes` joins the reserved top-level folders (`packages/format/src/library.mjs:30`).

### Book templates

Templates exist (`packages/templates`, save-as-template, new-book flow). This phase: keep codex types, labels and the `interior` preferences in a saved template (`KEEP`, `templates/src/index.mjs`), and add a Templates tab in the Library listing built-in and library templates with "New book from template".

## Milestones

Each milestone ends with a full `npm run ci`, a browser check and a stop for owner review (as Phase 8).

| Milestone | Scope | Needs |
| --- | --- | --- |
| P9-M1 Foundations | Generic asset upload; `book.md` fields (planned totals, draft version, milestones, `word_target` write); task priority; idea stage and priority; workspace additions (pins, collections, interior presets); UI for each (project card, Project Home milestone track, task lists, idea cards, Library pins and collections). | — |
| P9-M2 Revise | Editorial passes; deferred review state; Revise UI (passes header and progress, Deferred tab, Defer action). | — |
| P9-M3 Develop and World | Decisions; inspiration board; `rule` type; canon level and facts; character states; chapter art; scene dependencies view and warnings. | — |
| P9-M4 Publish | Editions with interior, include lists, cover assets, distribution metadata; export by edition; EPUB metadata; export log; Publishing studio edition switcher. | ADR 0012 accepted |
| P9-M5 Activity and notifications | Activity feed from receipts on Project Home and Library; notifications store, bell and inbox. | ADR 0013 accepted |
| P9-M6 Universes and templates | Universe record and codex lookup; Library universes view; templates keep types, labels, interior; Library Templates tab. | ADR 0014 accepted |

## Tests for every milestone

- Format: `KINDS` entry, valid and invalid fixtures, placement, unknown-field info; `packages/format/CONTRACT.md` additions.
- Server: route tests, policy classification (`shared-mode.test.mjs`, `m07-proof.test.mjs` `SAMPLES`), role sweep, conflict (409) on stale `base_sha256`.
- Round trip: write, backup, restore into a fresh library, DB import, read back equal.
- Golden: v1 and MCP goldens unchanged, except where a contract names a deliberate regeneration.
- Web: model helpers and render tests as in Phase 8.

## Open questions for the owner

1. Pass module gate: tie editorial passes to the `continuity` module, the `suggestions` module, or no module (always on)? Proposed: always on.
2. Notifications in personal mode (one author, no members): only "AI run finished"? Proposed: yes, and hide the bell when there is nothing to show.
3. Export log retention: 200 rows per book enough? Proposed: yes.
