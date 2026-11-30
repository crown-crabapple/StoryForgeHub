# V3-P2 contract — studio modes

This describes Phase 2 as built. It extends [V3-P1](V3-P1-workspace-shell.md) and [the v3 plan](../plans/v3/README.md). Every legacy route and where it lands: [the parity ledger](../plans/v3/phase2/parity-ledger.md).

## Scope

- Two regions that pages fill: the explorer and a new inspector (`ShellExplorer`, `ShellInspector`).
- A resizable inspector with a "Details" toggle and a drawer below 1200 px.
- Plan mode with five views.
- A "+" button on the document tabs.
- Library cards that open the book where it was left.
- Page migrations: each page keeps its classic markup and, in the studio, moves one side panel into a region.

No book content is read or written by any of this. The only stored change is the panel widths and the inspector's `shown` flag in the workspace document.

## Regions API

Code: `apps/web/src/platform/regions.jsx`.

`StudioShell` renders two stable elements, an explorer slot and an inspector slot, and gives them to pages through `ShellRegionsContext`. A page wraps what belongs in a region. In the studio the content is portalled into the slot, so the React tree stays under the page and nothing remounts when a panel is shown or hidden. Outside the studio (the classic shell, or no provider) both components return their children in place.

| Export | Behaviour |
|---|---|
| `ShellRegionsContext` | Value `{ inStudio: true, explorerEl, inspectorEl, registerInspector, inline? }`, or `null` outside the studio. |
| `useInStudio()` | `true` inside the studio shell. |
| `ShellExplorer({ label, children })` | Studio: `<section class="studio-explorer-page" aria-label={label}>` in the explorer slot, below the explorer's own sections. |
| `ShellInspector({ label, children })` | Studio: `<aside class="studio-inspector-page" aria-label={label}>` in the inspector region. Registers an inspector with the shell, which then shows the "Details" toggle and the region. |

Pattern, as used by `codex/CodexPage.jsx`:

```jsx
import { ShellInspector, useInStudio } from '../platform/regions.jsx';

const inStudio = useInStudio();
// ...
{inStudio ? (
  <ShellInspector label="Entry details">{detail}</ShellInspector>
) : (
  <aside aria-label="Entry details" className="codex-detail">
    {detail}
  </aside>
)}
```

Rules, as the migrated pages follow them:

- Keep the classic markup for the not-studio branch unchanged. The classic tests in `studio-world.test.mjs` and `studio-plan.test.mjs` check it.
- The label names the content ("Entry details", "Canvases"). The wrapper is the landmark; do not nest a second `aside` inside it (the studio tests assert this for the Inspector and Timeline).
- One `main` per page, and the page's h1 stays inside it. If the h1 would move out with a panel, keep an `sr-only` h1 in `main`. `canvas/CanvasView.jsx` does this: in the studio the list heading is an h2 "Canvases" and `<h1 className="sr-only">Plan</h1>` sits in `main`.
- Styles for the studio branches are in `platform/studio-world.css`, `studio-plan.css`, `studio-develop.css`, `studio-revise.css` and `studio-publish.css`.

Test seam: server rendering has no portals and no slot elements yet. `StudioShell` takes `inlineRegions`; with it, region content renders in place inside its wrapper and an inspector counts as present. Without it, a studio render with no slot element draws nothing. Examples: `apps/web/test/studio-regions.test.mjs`.

## Inspector region, resize and drawer

Code: `platform/StudioShell.jsx`, `platform/ResizeHandle.jsx`, `platform/workspace-state.js`.

Workspace document: `explorer: { shown, width }` and `inspector: { shown, width }`. Defaults: explorer 280 px, inspector 340 px, both shown.

| Panel | Min | Max | Step | Default |
|---|---|---|---|---|
| Explorer | 200 | 480 | 16 | 280 |
| Inspector | 260 | 560 | 16 | 340 |

Source: `PANEL_RANGES`. `clampWidth` rounds to a whole number inside the range; a non-number gives the default.

- The inspector region exists whenever a book is open and is hidden rather than removed. It opens only when a page has registered an inspector. Focus mode hides it.
- A "Details" button (`aria-expanded`, `aria-controls`) shows or hides it. At 1200 px and wider it flips the saved `inspector.shown`.
- Resize handles ("Resize the inspector" and the explorer's) are `role="separator"`: drag, arrow keys (Shift takes four steps), Home and End. Arrows grow a panel toward the page. The inspector handle is drawn only at 1200 px and wider and while the inspector is open.
- Below 1200 px the inspector is a drawer, closed at first. Open, it has a Close bar and a scrim, keeps Tab inside (`useDrawer`), closes on Escape, a tap outside or its Close button, and gives focus back to "Details". The rest of the page is `inert` while it is open. Opening and closing is announced politely. The drawer state is not saved.
- Verified in browser 2026-11-28 (lead): the drawer at 1000 px traps focus, locks the page, closes on Escape and returns focus.

## Plan mode views

Code: `platform/mode-registry.js`, `platform/mode-view.js`.

Plan lists five views: Plan (`plan`), Board (`board`), Outline (`outline`), Threads (`threads`), Timeline (`timeline`).

| View | Address |
|---|---|
| Plan | `/books/:id/plan` |
| Timeline | `/books/:id/timeline` |
| Board, Outline, Threads | `/books/:id?view=board`, `?view=outline`, `?view=threads` (`PLANNING_VIEWS`) |

- `modeOfRoute(route, search)`: a `book` route whose search has `view=board|outline|threads` is `plan`; any other `book` route is `write` (read and source stay in Write). `planningViewOf(search)` returns the planning view or null.
- A mode URL never shows a planning view: `viewKeyForRoute` skips them. `plan` is not a mode route, so `/books/:id/plan` is always the existing tab route.
- Visibility (`viewVisible`, `tabVisible`): Board and Outline need module `board`; Threads needs `threads`; Plan needs `planner` or `board`; Timeline needs `timeline`.
- Verified in browser 2026-11-28 (lead): the Board view counts as Plan.

## Document tabs "+"

Code: `platform/DocumentTabs.jsx`.

- "Keep this page in a new tab" adds a tab for the current address and navigates to it (replacing the history entry). The tab you were on keeps its last address.
- Tabs are told apart by address, so the copy carries a `#tab-N` fragment, N being the smallest number from 2 that no open tab uses (`copyTabUrl`). A trailing `#tab-N` on the source is replaced, not stacked.
- The button is disabled at the limit of tabs per book (12) or without a current address.
- Close buttons are named "Close <label>", and "Close <label> (2)", "(3)" for later tabs with the same label.

## Library landing

Code: `platform/landing.js`, `library/CoverCard.jsx`, `library/LibraryPage.jsx`.

`landingHref(workspace, bookId)` returns the book's `lastByMode[mode]` for its saved `mode`, else `/books/:id`. It falls back to `/books/:id` for a missing or damaged workspace, an unknown mode, no saved place, an unsafe address, or an address that is not this book's own (it must be the book address followed by the end, `/`, `?` or `#`). The Library cards and the "continue" button use it. Verified in browser 2026-11-28 (lead): a card opens the last location.

The explorer's Recent list shows at most 5 places of the open book (`RECENT_SHOWN` in `platform/Explorer.jsx`; Phase 1 showed 8). The stored list still holds up to 50. Verified in browser 2026-11-28 (lead): capped at 5.

## Pages

| Page | File | Explorer | Inspector | Classic layout |
|---|---|---|---|---|
| Write (manuscript) | `shell/Workspace.jsx` (`StudioWorkspace`) | "Manuscript" (the outline rail) | "Inspector" (scene inspector) | `ClassicWorkspace` |
| Codex, Places | `codex/CodexPage.jsx` | none | "Entry details" | `aside.codex-detail` |
| Plan (canvas) | `canvas/CanvasView.jsx`, `canvas/plan/Inspector.jsx` | "Canvases" | "Inspector" | list with h1 "Plan" |
| Timeline | `timeline/TimelinePage.jsx` | none | "Event details" | `tl-aside` |
| Notes | `notes/NotesPage.jsx` | "Notes sections" | none | sidebar |
| Continuity | `continuity/ContinuityPage.jsx` | "Continuity filters" | none | sidebar |
| Tasks | `tasks/TasksPage.jsx` | "Task filters" | none | sidebar |
| AI Workspace | `workspace/WorkspaceShell.jsx` | "AI pipeline" | none | `aside.ws-pipeline` |
| Book interior | `interior/InteriorView.jsx` | none | "Interior settings" | `div.interior-side` |
| Insights, Style checks | not migrated | none | none | n/a |

Verified in browser 2026-11-28 (lead): every mode page renders one `main` with its h1 inside and no horizontal scroll at 1440 px; the Write editor and outline survive hiding and showing panels without remounting.

## Known limits

- Detail dialogs in Notes, Continuity and Tasks are still dialogs, not inspector panels.
- Insights and Style checks have no side panels.
- A copied tab carries a `#tab-N` fragment in its address.
- `modeOfRoute` ignores module state. A `?view=board` address with the Board module off is labelled Plan, while `BookView` shows the write view (it falls back to `write` when the module for `board` or `threads` is off).
- With only the `threads` module on, `/books/:id/plan` shows the "This feature is turned off" page (the Plan tab needs `planner` or `board`), although Threads is listed under Plan.
- The Codex type list stays in the page content, not the explorer.
- Project Home is still the Insights page. (Resolved in Phase 4: `/home` opens the Overview dashboard, see [V3-P4](V3-P4-deeper-studios.md).)
- The page-level view switch (Write, Board, Outline, Threads, Read) still shows inside the page as well as in the explorer.
- Settings, Members, Book settings and Library are outside the studio shell and use `AppShell`.

## Tests

| File | Covers |
|---|---|
| `apps/web/test/studio-regions.test.mjs` | Region components, `Workspace` in the studio, `BookLayout` markup, resize maths, tab "+" and close names, Library landing. |
| `apps/web/test/studio-world.test.mjs` | Codex and Places entry details. |
| `apps/web/test/studio-plan.test.mjs` | Canvas explorer and inspector, Timeline details. |
| `apps/web/test/studio-develop-revise.test.mjs` | Notes, AI Workspace, Continuity and Tasks explorers. |
| `apps/web/test/studio-publish.test.mjs` | Book interior settings. |
| `platform-*.test.mjs`, `studio-shell.test.mjs`, `workspace-context.test.mjs` | Updated for the new document fields and shell. |
