# Engine integration — build plan

Design: [ADR 0017](../../decisions/0017-engine-builds-the-story.md). Branch: `v3-engine-integration` from `v3`. One milestone, nine jobs. Workers run only the test files they touch plus lint on those paths; the full gate is GitHub CI on the PR (never `npm run ci` locally).

## Order

```
J1 format ──┬─ J2 mark + ownership ──┬─ J5 run events ── J7 web: run log
            │                        ├─ J6 digest
            ├─ J3 undo ──────────────┤
            └─ J4 MCP tools ─────────┴─ J8 engine pack
                                        J9 web: AI badge, Mark as mine, Undo run (after J2, J3)
```

J2, J3 and J4 can run in parallel after J1 (they touch different files). J5 and J6 run after J2. J7, J8 and J9 run last, in parallel.

## Jobs

### J1 — `ai_made` in the format
- `packages/format/src/schema.mjs`: optional `ai_made: { run: string, at: ISO time, sha256: 64 hex }` on entry, thread, event, structure, arc, clue, relationship, synopsis, scene plan, story plan and scene. A malformed value is a warning (new `W3xx`), never an error.
- `packages/format/src/canvas.mjs`: optional top-level `storyforge.ai_made` with the same shape.
- New helper `aiMadeHash(fileText)`: the sha256 of the file with the `ai_made` block (or canvas key) removed; and `isAiOwned(fileText)`.
- Docs: `docs/format.md` and the FORMAT document mark it "additive within v1, ADR 0017".
- **Done when:** a file with a valid mark validates clean; a malformed mark gives the warning; `isAiOwned` is true right after stamping and false after any byte of the rest changes. Format tests pass.

### J2 — Stamp the mark, drop it, and protect the author
- In the v1 write path (`apps/server/src/api-v1.mjs`, `memberWrite`), when the actor is a `story-engine` grant: after a successful create or update, stamp `ai_made` (run id from the grant, `at`, hash) in the same batch.
- Before an update from that grant: if the target exists and `isAiOwned` is false, refuse `409 AUTHOR_OWNED` (`{ code, kind, id, hint: "propose instead" }`) and write nothing. Creates are always allowed.
- The app's own write routes drop `ai_made` from an item they change. New route `POST /api/books/:b/items/:id/mine` (class `write`) drops it with no other change.
- The grant carries the run id (`agent-routes.mjs` where the ephemeral grant is made).
- **Done when:** tests show: engine create → marked; engine update of an AI-owned item → still marked with a new hash; author edit in the app → mark gone; outside edit → `isAiOwned` false; engine update of an author item → 409 and file unchanged; Mark as mine works; other plugin tokens behave as before.

### J3 — Undo for creations, and Undo this run
- `packages/manuscript/src/structure.mjs`: add `createEntry`, `createThread`, `createCanvas`, `createEvent` and `saveWorkspaceDoc` (created) to `CREATION_UNDOABLE`; undo moves the created file to the trash.
- New `POST /api/books/:b/agent/runs/:run/undo`: the run's ops (journal entries whose actor id is the run's grant) newest first; stops at the first that is not undoable and reports `{ undone: n, stopped_at: { opId, reason } | null }`.
- **Done when:** each new creation undoes to the trash and can be restored from it; a run of five writes undoes fully; a run where the author edited one item since stops there and leaves that item and everything older alone.

### J4 — MCP tools and grant
- `packages/mcp/src/tools.mjs` + `api-v1.mjs`: new `codex_create_event` (`plan`); widen `codex_update_event` (title, order, when, date, characters, locations, scenes); new `codex_propose_change` (`propose`) that makes a Review task with the target, proposed fields and reason; new `codex_get_changes` (`read`, `since`).
- Tool results map `AUTHOR_OWNED` to a clear message: which item, that the author owns it, and which propose tool to use.
- `agent-routes.mjs`: the grant gains `canvas`.
- **Done when:** MCP tests cover each new tool and the `AUTHOR_OWNED` message; the agent's tool list includes the canvas tools; `docs/mcp.md` and `docs/api.md` list them.

### J5 — `made` run events
- In the v1 write path, when the actor is a run's grant, push `{ type: 'made', kind, id, title, href, op }` onto that run's event list (`agent-routes.mjs` event store). `op` is `created`, `updated`, `proposed` or `refused`.
- **Done when:** a test run that creates an entry, updates a thread, is refused on an author item and proposes a change emits four `made` events in order with working `href`s.

### J6 — The change digest
- New `changesSince(bookId, t)` in `packages/core` from the op journal (batches with no actor after `t`) plus watcher reconcile changes, minus the engine's own ops; mapped to `{ kind, id, title, what }` lines (`created`, `edited`, `archived`, `restored`, `took over`, `accepted`, `declined`, `undone`).
- `agent-routes.mjs` `runTurn`: cut-off = latest `ended_at` in `agent-runs.json` for the book; prefix the prompt with the `Author changes since the last run` block (max 60 lines plus "and N more; call codex_get_changes").
- **Done when:** tests show: no previous run → no block; author edits an entry, archives a thread and declines a suggestion → three lines; engine's own writes do not appear; an AI-made item the author edited shows as `took over`; 100 changes → 60 lines plus the count.

### J7 — Web: run log and faster refresh
- The AI Studio chat renders `made` events as a run log under the reply, each a link; `refused` and `proposed` rows link to Review.
- `apps/web/src/status.jsx`: poll every 1 s while any agent run is going for the open book, 3 s otherwise.
- **Done when:** web tests for the run log rows; checked in the browser with a recorded run fixture.

### J8 — Engine pack
- `engine/CLAUDE.md`: the digest rule at the top; S2 adds the World map canvas; S3 adds planned timeline events and the Plot board; S4 records each chapter's events with `codex_create_event`/`codex_update_event` and updates thread status; S6–S8 update AI-owned items and propose for the rest; an `AUTHOR_OWNED` result means "propose, never retry the write".
- `docs/story-engine.md`: what the engine builds at each stage, the AI mark, Mark as mine, Undo this run, and the digest.
- **Done when:** the engine docs match the tools in J4; a dry read of `engine/CLAUDE.md` names only tools that exist.

### J9 — Web: AI badge, Mark as mine, Undo this run
- An **AI** badge (with the tooltip from the ADR) on AI-owned items in the Codex cards and pages, thread list, timeline, outline and canvas list; **Mark as mine** in each item's menu.
- AI Studio's run history: **Undo this run** with a confirm that lists what it will undo and the result (`undone n`, or where it stopped and why).
- **Done when:** web tests for the badge (shown only when owned), Mark as mine and the undo dialog; checked in the browser.

## Milestone end

- CHANGELOG Unreleased entry; ADR 0017 status to accepted.
- One end-to-end check by hand on a scratch book, with the owner's OK before any real agent run (it spends Claude credit).
- PR into `v3`; GitHub CI (Linux and Windows) is the gate.
