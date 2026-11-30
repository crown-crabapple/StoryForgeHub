# V3-P1 contract — workspace shell

This describes Phase 1 as built. Decisions behind it: [ADR 0006](../decisions/0006-workspace-registry.md) to [ADR 0010](../decisions/0010-workspace-extension-boundary.md) and [the v3 plan](../plans/v3/README.md).

## Scope

- A per-user store for workspace state, with `GET` and `PUT /api/me/workspace`.
- A web platform in `apps/web/src/platform/`: mode, command and panel registries, the workspace document, and the studio shell around a book.
- Mode routes `/books/:id/<mode>` that show the existing views.
- A command palette on Mod+K.
- A switch between the new shell and the classic layout.
- A warm dark palette and cream paper tokens.

No book content is read or written by any of this. A workspace save touches `workspaces.json` only.

## Per-user workspace store

Code: `packages/shared/src/workspaces.mjs`, `apps/server/src/policy.mjs`, `apps/server/src/router.mjs`, `apps/server/src/server.mjs`.

### API

| Method | Path | Class | Body | Responses |
|---|---|---|---|---|
| GET | `/api/me/workspace` | `self` | none | 200 `{ workspace: <document> }`, or `{ workspace: null }` when nothing is saved. 403 `{ error: 'forbidden', code: 'ROLE' }` when there is no owner (a share session). 503 `{ error: 'unavailable', code: 'WORKSPACE_DAMAGED', message }` when the file is damaged. |
| PUT | `/api/me/workspace` | `self` (route `me-workspace-save`) | The workspace document as JSON | 200 `{ ok: true }`. 400 `bad_request` for invalid JSON or a document that fails the checks below. 403 `forbidden` without the write headers, or `ROLE` when there is no owner. 413 `too_large` over the 5 MB request limit. 503 `WORKSPACE_DAMAGED`. 507 `FULL` when 1000 people are already stored. |

Rules:

- Class `self`: any signed-in member, about their own account only. A share link is never allowed (`policy.mjs`, `allowed`).
- The owner is never taken from the request. In shared mode it is the session user's id. In personal mode it is `local`. A user id in the path, query, header or body reaches nothing.
- Signed-out requests are refused by the shared-mode gate before the route runs.
- PUT needs the same write headers as every other write route (`hasWriteHeaders`).
- A save adds no audit line and changes no library file.

### Limits

| Limit | Value |
|---|---|
| Document size | 64 KiB, UTF-8 bytes of its JSON (`WORKSPACE_MAX_BYTES`) |
| People per file | 1000 (`WORKSPACE_MAX_USERS`) |
| Owner key | `usr_` + 26 Crockford base32 characters, or `local` |
| Server-side document check | a plain JSON object with `v` a positive whole number, within the size limit. Nothing else is checked on the server. |

### Storage

| Mode | Where |
|---|---|
| Shared | `workspaces.json` in the shared-data folder, one entry per account. In database mode the store's sink keeps it in `shared_doc`. |
| Personal | `workspaces.json` in the user config folder, one entry, `local`. |

File shape: `{ "version": 1, "workspaces": { "<owner>": <document> } }`. Writes are serialised. If a write fails, the in-memory entry goes back to what it was and the error is thrown.

The store opens on first use. If opening throws, the next request tries again.

### Damaged file

A damaged `workspaces.json` never stops the server. It holds no author data. The store then refuses reads and writes with `WORKSPACE_DAMAGED` and leaves the file alone, so a person can inspect or delete it. Damaged means unparseable, the wrong top level, more than 1000 entries, a bad owner key, or an entry that fails the document check. `remove` also does nothing while the file is damaged.

### Removed members

When the owner removes a member (`shared-member-remove`, status 200), the server deletes that member's entry. A failed cleanup is written to stderr and does not change the response. Only that route cleans up.

## Workspace document

Code: `apps/web/src/platform/workspace-state.js`, `WorkspaceContext.jsx`. The server stores the document as it is. The web app validates it.

### Shape

```
{
  v: 1,
  shell: 'studio' | 'classic',
  density: 'standard' | 'advanced',
  explorer: { shown: boolean },
  books: { [bookId]: { mode: string | null, lastByMode: { [modeId]: url }, tabs: [{ url, label }], active: url | null } },
  recent: [{ url, label, bookId, at }]
}
```

Defaults (`emptyWorkspace`): `shell: 'studio'`, `density: 'standard'`, `explorer: { shown: true }`, no books, no recent.

### Limits

| Limit | Value |
|---|---|
| Tabs per book | 12 |
| Recent entries | 50 (the explorer shows the newest 8 for the open book) |
| Books | 200 |
| URL length | 2000 |
| Label length | 120 (longer is cut) |
| Size | 64 KiB (`fitsSize`) |
| Nesting depth of unknown fields | 20 |

### Normalisation (`normalizeWorkspace`)

It never throws. It returns `{ value, problems }`.

- Not an object: defaults, with a problem.
- `v` other than 1: defaults, with a problem.
- Invalid `shell`, `density` or `explorer`: the default, with a problem.
- A book key must match `[A-Za-z0-9_-]{1,80}` and not be `__proto__`, `constructor` or `prototype`. Others are dropped.
- A book entry that is not an object is dropped. A `mode` that is not a known mode is dropped.
- `lastByMode` keeps only entries with a known mode and a safe URL.
- A tab needs a safe URL and a string label. Duplicate URLs are merged. Tabs over 12 are dropped.
- `active` is kept only when it names an open tab.
- A recent entry needs a safe URL, a string label, a valid book key and a finite number `at`. Invalid entries are dropped.
- A safe URL starts with `/`, not `//`, has no backslash and no control characters.
- Unknown fields are kept when they are plain JSON, without forbidden keys. Otherwise they are dropped with a problem.

### Save rules (`WorkspaceProvider`)

- The document loads once from `GET /api/me/workspace`.
- Nothing is saved before a change. Loading alone does not save.
- Changes that arrive before the load finishes are queued and replayed on top of the stored document. If that changes it, one save is scheduled.
- A save runs 1 s after the last change (`SAVE_DELAY_MS = 1000`).
- A pending save is flushed on `pagehide`.
- Nothing is saved while `canSave` is false, when nothing changed, or when the document is over 64 KiB.
- `canSave` is true only for a status 200 answer that is `{ workspace: null }` (nothing stored yet) or a document with no normalisation problems. Any other status, a network error, or a document with problems loads defaults and `canSave` false, so a stored document is never overwritten by defaults.
- If a save fails, the in-memory state stays, the next change tries again, and one console warning is written.

### Location tracking

`useTrackLocation` in `StudioShell.jsx` records the address (path, search and hash) whenever it changes, for a known book and a route that belongs to a mode. It sets the book's `mode`, its `lastByMode[mode]`, switches to the tab with that URL or replaces the active tab with it, and puts the place first in `recent`. It returns the same object when the workspace already says so, so a reload does not cause a save. It never navigates and never touches history.

## Modes and routes

Code: `apps/web/src/platform/mode-registry.js`, `mode-view.js`, `apps/web/src/routes.js`, `apps/web/src/App.jsx`.

| Mode | Mode URL | Phase 1 view | Views |
|---|---|---|---|
| Project Home | `/books/:id/home` | Insights page | Insights |
| Develop | `/books/:id/develop` | Notes page | Notes, AI Workspace |
| World | `/books/:id/world` | Codex page | Codex, Places |
| Plan | `/books/:id/plan` | Plan (canvas) page | Plan, Timeline |
| Write | `/books/:id/write` | Manuscript (`BookView`) | Manuscript |
| Revise | `/books/:id/revise` | Continuity page | Continuity, Style checks, Tasks |
| Publish | `/books/:id/publish` | Book interior page | Book interior |

Rules:

- A mode URL shows the page of the first visible view of that mode, with the same props as that view's own route (`routeForView`). The URL stays the mode URL.
- A view is visible when its module is on. Manuscript and Book interior are always visible. A mode with no visible view is left out of the mode bar, except Project Home, which always shows.
- A mode URL whose views are all off shows the "This feature is turned off" page.
- `plan` is not in `MODE_ROUTE_IDS` (`home`, `develop`, `world`, `write`, `revise`, `publish`). `/books/:id/plan` stays the existing tab route and counts as the Plan mode.
- View URLs are unchanged: Manuscript `/books/:id`, Book interior `/books/:id/interior`, the rest `/books/:id/<tab>` (`notes`, `workspace`, `codex`, `places`, `plan`, `timeline`, `continuity`, `style`, `tasks`, `insights`).
- `modeHref(bookId, mode)` returns `/books/<encoded id>/<mode>` for a mode in `MODE_ROUTE_IDS` or `plan`, else `null`.
- Parsing: `parseRoute` returns `{ name: 'mode', bookId, mode }` for the six mode ids.
- Legacy addresses keep working. `/books/:id/canvas` is replaced by `/books/:id/plan`. `redirectFor` keeps the search, and keeps the hash when it starts with `#`.
- A mode link in the mode bar goes to the last place saved for that mode in that book (`lastByMode`), else to the mode URL.

## Shell regions

Code: `apps/web/src/platform/StudioShell.jsx`, `shell-regions.js`, `ModeBar.jsx`, `ToolRail.jsx`, `Explorer.jsx`, `DocumentTabs.jsx`, `CommandPalette.jsx`, `platform.css`.

`StudioShell` is used for book routes (book, tab, mode, interior) when the workspace `shell` is `studio`. Order: skip link, top bar, mode bar, then tool rail, explorer and the main column (document tabs, offline bar, banner, page), then toasts and the palette. The page is always rendered at the same place in the tree, so toggling a panel does not remount an open editor.

| Region | Landmark and label | Content |
|---|---|---|
| Top bar | the existing `TopBar` | Unchanged. |
| Mode bar | `nav` "Modes" | Project Home and the visible modes as links, `aria-current="page"` on the active one. At the end: a "Commands" button (shows the Mod+K hint, `aria-keyshortcuts`), a "Layout" group (Focus, Standard, Advanced, `aria-pressed`), a Book settings link, the book's actions menu. A button at the start shows or hides the explorer (`aria-expanded`, `aria-controls="project-explorer"`, label "Show or hide explorer"). |
| Tool rail | `nav` "Tools" | Library, Search (opens the palette), Notes, Codex, Timeline, Tasks, AI, Exports (each only when its view is visible), Settings. |
| Explorer | `aside` "Project explorer", id `project-explorer` | The book title, the views of the active mode, up to 8 recent places of this book, then contributed panels. |
| Document tabs | `nav` "Open tabs" | One link and one close button ("Close <label>") per tab. Nothing is drawn when the book has no tabs. Closing the active tab navigates with `replace` to the tab that took over, else to the mode URL. |
| Palette | modal dialog "Command palette" | See Commands. |

- Focus mode (`useFocus`) hides every bar and panel, including the top bar. The page stays.
- Outside a known book (no book id, or an id not in the library list once it has loaded) only the top bar is drawn.
- Contributed explorer panels come from `panelRegistry`, each in a `section` labelled with its title inside a `ContributionBoundary`. A failing panel shows "This panel is unavailable." with a "Try again" button and does not take the shell down.
- The tool rail and mode bar links are plain links. The palette field is a combobox over a listbox of command options; arrow keys, Home and End move, Enter runs, Tab stays in the field, Escape closes.

### Breakpoints

| Width | Behaviour |
|---|---|
| 1200 px and wider | Explorer follows the saved `explorer.shown`. |
| Below 1200 px | Explorer starts collapsed. The toggle opens it as a panel over the page (85vw at most). In the Advanced layout the tool rail uses the narrow icon-over-label form. |
| Below 900 px | Layout switch buttons get tighter padding. |
| Below 760 px | The tool rail is hidden. The explorer panel opens from the left edge. The end of the mode bar scrolls sideways (55% at most). The shortcut hint in the Commands button is hidden. |

Animations and transitions are off under `prefers-reduced-motion: reduce`.

## Commands

Code: `apps/web/src/platform/command-registry.js`, `core-commands.js`, `palette-model.js`, `apps/web/src/shortcuts/registry.js`.

The palette opens on `palette.open`, bound to Mod+K, from the mode bar button, or from the Search tool. The scene editor keeps Mod+K for "Link to Codex or thread": CodeMirror handles the key first, and the global listener skips key presses an editor already handled.

Search ranks a label prefix, then a word prefix, then a substring, then keywords. A command that is not available stays in the list with its reason.

| Command id | Label | Group | Notes |
|---|---|---|---|
| `core.library` | Go to Library | Navigate | |
| `core.mode.<mode>` | Go to <mode label> | Navigate | One per visible mode. Needs a book ("Open a book first"). Goes to the last saved place for that mode, else the mode URL. |
| `core.view.<key>` | Open <view label> | Navigate | One per visible view, only inside a book. |
| `core.settings` | Open Settings | Navigate | |
| `core.focus.toggle` | Toggle focus mode | View | Shortcut `focus.toggle`. |
| `core.shortcuts` | Show keyboard shortcuts | Help | Shortcut `help.shortcuts`. |
| `core.density.standard` | Standard layout | View | "Already on" when current. |
| `core.density.advanced` | Advanced layout | View | "Already on" when current. |
| `core.explorer.toggle` | Hide explorer / Show explorer | View | |
| `core.tab.close` | Close current tab | View | Only when the book has an active tab. |
| `core.shell.classic` | Switch to the classic layout | View | Shown when the shell is `studio`. |
| `core.shell.studio` | Switch to the new workspace | View | Shown when the shell is `classic`. |
| `core.layout.reset` | Reset workspace layout | View | Sets density to standard and shows the explorer. |

Registry rules: ids look like `group.name` (lower case, dotted), labels are at most 80 characters, a duplicate id throws, and a command that throws when run returns `{ ok: false, reason }`.

## Classic layout switch

The choice is the `shell` field of the user's workspace document, so it is per account and survives a reload.

- Off: run "Switch to the classic layout" from the palette. Book routes then render the existing `AppShell` instead of `StudioShell`.
- On: in the classic layout, `AppShell` has a button that calls `setShell(w, 'studio')`. The palette command "Switch to the new workspace" does the same.
- New and unreadable workspaces default to `studio`.
- Non-book pages (Library, Settings, Members, Not found) always use `AppShell`.

## Theme

Code: `apps/web/src/theme/tokens.css`, `apps/web/src/prefs/themes.js`, `apps/web/src/styles.css`.

- Dark reference palette is warm: `--bg #161718`, `--surface #1E1F20`, `--text #EEEAE2`, `--accent #E0A64B`. The gold accent is the default. Accent overrides keep their `[data-accent]` form.
- Paper tokens: `--paper-bg #F3EBDD`, `--paper-text #2A2118`, `--paper-muted #6B5A44`, `--paper-selection #E6CF9F`, `--paper-focus #8A5A00`, and marks `--paper-danger`, `--paper-warning`, `--paper-ok`. The same in every theme.
- Inside `.paper`, the chrome tokens (`--bg`, `--surface`, `--text`, `--muted`, `--accent`, `--danger`, `--focus` and others) are remapped to their paper equivalents, so prose, comments, inline marks, the focus ring and the selection read on the cream sheet. In focus mode the sheet is dropped and the page keeps the chrome tokens.
- Contrast of the paper pairs is tested in `apps/web/test/contrast.test.mjs`.

## Known limits for Phase 2

- Document tabs only follow navigation. Nothing opens a second tab yet, so in practice there is one tab per book.
- The explorer has no contributed panels yet. `panelRegistry` is empty.
- Book pages render nothing until the workspace load finishes (`App.jsx` returns `null` for a book route while `loaded` is false).
- On desktop the book page still opens scrolled to the current scene, as before v3 (`ChapterEditor.jsx`, `showScene`).
- The explorer is not resizable. It can be collapsed only.
- The page's own rail and inspector (`BookView`, `shell/Workspace.jsx`) still live inside the main column.
- `GET /api/auth/me` answers 404 in personal mode. This was already so before Phase 1.
- A removed member's workspace is deleted only through the owner's remove route.

## Tests

| File | Covers |
|---|---|
| `packages/shared/test/workspaces.test.mjs` | The store: get, set, remove, limits, damaged file. |
| `apps/server/test/me-workspace.test.mjs` | The routes in personal and shared mode: headers, limits, per-member isolation, roles, share and signed-out refusals, damaged file, member removal. |
| `apps/server/test/m07-proof.test.mjs` | The shared-mode proof run. |
| `apps/web/test/platform-workspace-state.test.mjs` | Document normalisation and updaters. |
| `apps/web/test/workspace-context.test.mjs` | Load interpretation and save decisions. |
| `apps/web/test/platform-modes.test.mjs` | Mode registry and visibility. |
| `apps/web/test/routes-modes.test.mjs` | Mode routes and redirects. |
| `apps/web/test/platform-commands.test.mjs` | Command registry and core commands. |
| `apps/web/test/platform-palette.test.mjs` | Palette rows and key movement. |
| `apps/web/test/platform-panels.test.mjs` | Panel registry. |
| `apps/web/test/studio-shell.test.mjs` | Shell regions and markup. |
| `apps/web/test/contrast.test.mjs`, `theme-colors.test.mjs` | Palette and paper contrast. |
