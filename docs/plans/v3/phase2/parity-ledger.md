# V3 Phase 2 parity ledger

How every legacy client route is reached in the studio layout. Rows follow [Table 1 of the route matrix](../phase0/route-feature-matrix.md) (rows 1 to 26), with the `?view=` variants of `/books/:id` listed separately. Behaviour is described in [V3-P2-studio-modes.md](../../../contracts/V3-P2-studio-modes.md).

Columns:

- **Still works**: the legacy URL resolves to the same page as before. `parseRoute` in `apps/web/src/routes.js` is unchanged for every legacy path.
- **Mode URL**: the address the mode bar can also use (`/books/:id/<mode>`). A mode URL shows the first visible view of the mode (`viewKeyForRoute`, `mode-view.js`).
- **Panels**: where the page's parts go in the studio. Explorer is the left region, inspector the right one, content is the page's own `main`.
- **Status**: `migrated` (a part moved to the explorer or inspector), `unchanged page` (shown inside the studio, nothing moved), `not a book page` (outside `StudioShell`).
- **Rollback**: the classic layout switch (palette command "Switch to the classic layout"). With it on, every migrated page renders its classic markup. Pages that are not book pages have no layout switch and no change.

Browser checks marked "verified in browser 2026-11-28" were done by the lead, not by the tests.

## Book pages (inside the studio shell)

| Table 1 row | Legacy URL | Still works | v3 mode | Mode URL | Panels (explorer / content / inspector) | Tests | Status | Rollback |
|---|---|---|---|---|---|---|---|---|
| 7 | `/books/:id` (`?scene=`, `?file=`) | yes | Write | `/books/:id/write` | Explorer: the Manuscript outline (`nav` "Manuscript"). Content: the editor in `main`. Inspector: the scene inspector ("Inspector"). | `studio-regions.test.mjs` | migrated | classic switch |
| 7 | `/books/:id?view=board` | yes | Plan | `/books/:id/plan` (the page itself stays at its `?view=` address) | Explorer: the Outline rail (via `shell/Workspace.jsx` StudioWorkspace, same as Write). Content: the Board view. Inspector: the scene inspector. | `studio-regions.test.mjs` (Plan mode from a planning address) | migrated (through shell/Workspace) | classic switch |
| 7 | `/books/:id?view=outline` | yes | Plan | as above | as above | `studio-regions.test.mjs` | migrated (through shell/Workspace) | classic switch |
| 7 | `/books/:id?view=threads` | yes | Plan | as above | as above; Threads puts the thread inspector in the inspector slot | `studio-regions.test.mjs` | migrated (through shell/Workspace) | classic switch |
| 7 | `/books/:id?view=read` | yes | Write | `/books/:id/write` | Content: the read view. | `studio-regions.test.mjs` (a plain manuscript address is Write) | unchanged page | classic switch |
| 7 | `/books/:id?view=source` | yes | Write | `/books/:id/write` | Content: the source view. | none specific | unchanged page | classic switch |
| 8 | `/books/:id/plan` (all its `?` query names) | yes | Plan | `/books/:id/plan` | Explorer: the Canvases list (`section` "Canvases"). Content: the board, with an `sr-only` h1 "Plan" in `main`. Inspector: the canvas Inspector. | `studio-plan.test.mjs` | migrated | classic switch |
| 19 | `/books/:id/canvas` | yes (replaced by `/books/:id/plan`, search and `#` hash kept) | Plan | `/books/:id/plan` | as row 8 | `routes-modes.test.mjs` (redirect, Phase 1) | migrated | classic switch |
| 11 | `/books/:id/timeline` | yes | Plan | none: `/books/:id/plan` is the Plan page (not a mode route); Timeline keeps its own URL and is listed under Plan in the explorer | Content: the timeline list, one column. Inspector: "Event details". | `studio-plan.test.mjs` | migrated | classic switch |
| 9 | `/books/:id/codex` | yes | World | `/books/:id/world` | Content: the type list and the card grid. Inspector: "Entry details". | `studio-world.test.mjs` | migrated | classic switch |
| 10 | `/books/:id/places` | yes | World | none: `/books/:id/world` shows the Codex (always visible), so Places is reached by its own URL | Content: the Codex locked to type `location`. Inspector: "Entry details". | `studio-world.test.mjs` | migrated | classic switch |
| 13 | `/books/:id/notes` | yes | Develop | `/books/:id/develop` | Explorer: "Notes sections". Content: the note list. | `studio-develop-revise.test.mjs` | migrated | classic switch |
| 16 | `/books/:id/workspace` | yes | Develop | `/books/:id/develop` only when Notes is off | Explorer: "AI pipeline". Content: the open step. | `studio-develop-revise.test.mjs` | migrated | classic switch |
| 12 | `/books/:id/continuity` | yes | Revise | `/books/:id/revise` | Explorer: "Continuity filters". Content: findings. | `studio-develop-revise.test.mjs` | migrated | classic switch |
| 15 | `/books/:id/tasks` | yes | Revise | none: `/books/:id/revise` shows Continuity, or Style checks when Continuity is off (Style checks has no module), never Tasks | Explorer: "Task filters". Content: the task list. | `studio-develop-revise.test.mjs` | migrated | classic switch |
| 17 | `/books/:id/style` | yes | Revise | `/books/:id/revise` when Continuity is off | Content: the whole page. No side panel. | none | unchanged page | classic switch |
| 14 | `/books/:id/insights` | yes | Project Home | `/books/:id/home` | Content: the whole page. No side panel. | none | unchanged page | classic switch |
| 18 | `/books/:id/interior` | yes | Publish | `/books/:id/publish` | Content: the preview. Inspector: "Interior settings". | `studio-publish.test.mjs` | migrated | classic switch |

Mode URL notes: `plan` is not in `MODE_ROUTE_IDS` (`routes.js`), so `/books/:id/plan` is always the tab route. A mode URL shows the first visible view of the mode, in the order of the registry (`mode-registry.js`): Develop Notes then AI Workspace; World Codex then Places; Revise Continuity, Style checks, Tasks. For a mode URL the planning views (Board, Outline, Threads) are skipped (`viewKeyForRoute`).

## Pages outside the studio shell

`App.jsx` uses `StudioShell` only for the route names `book`, `tab`, `mode` and `interior` (`BOOK_ROUTES`). These pages keep `AppShell` and are unchanged.

| Table 1 row | Legacy URL | Still works | v3 mode | Mode URL | Panels | Tests | Status | Rollback |
|---|---|---|---|---|---|---|---|---|
| 1 | `/` | yes | Library | none | Cards link to `landingHref` (see the contract) | `studio-regions.test.mjs` (landing) | not a book page; card links changed | none needed: a book with no saved place still opens `/books/:id` |
| 2 | `/settings` | yes | none | none | unchanged | none | not a book page | none |
| 3 | `/settings/:section` | yes | none | none | unchanged | none | not a book page | none |
| 4 | `/settings/members` | yes | none | none | unchanged | none | not a book page | none |
| 5 | `/books/:id/settings` | yes | none | none | unchanged | none | not a book page | none |
| 6 | `/books/:id/settings/:section` | yes | none | none | unchanged | none | not a book page | none |
| 20 | anything else (Not found) | yes | none | none | unchanged | none | not a book page | none |
| 21 to 26 | `/oauth/authorize`, `/setup`, `/invite`, `/s`, sign-in, share session | yes | none | none | unchanged (`SessionGate`) | none | not a book page | none |

## Browser verification

Verified in browser 2026-11-28 (lead):

- Every mode page renders one `main`, its h1 inside `main`, and no horizontal scroll at 1440 px.
- Explorer and inspector content per page matches the tables above.
- The Write editor and its outline survive hiding and showing panels with no remount.
- The Details drawer at 1000 px traps focus, locks the page, closes on Escape and returns focus.
- The Board view counts as Plan.
- A Library card opens the last location.
- The Recent list is capped at 5.
