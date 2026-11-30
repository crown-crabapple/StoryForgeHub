# V3-P7 contract — declarative extensions and custom modes

Phase 7 opens the studio to author customization and to declarative extensions. It stays inside the boundary of ADR 0010:

- No third-party code runs inside StoryForge.
- A contribution can only arrange or restyle what StoryForge already has.
- Grants never widen without the owner's approval.

Executable extensions are not built. ADR 0011 records why, and what a future ADR must settle first.

Plan: phased plan, Phase 7.
ADR: [0010](../decisions/0010-workspace-extension-boundary.md), plus the new 0011.

## Scope

1. **Custom modes, per user.** Anyone can build a mode from the built-in views ("My revision desk": Manuscript + Continuity + Tasks). It is saved in their workspace document.
2. **Extension manifest.** `<library>/_extensions/<slug>/extension.md`, schema `storyforge.extension/v1`, validated by `packages/format`. It may contribute:
   - modes (from built-in views)
   - themes (colour tokens)
   - layouts (panel arrangements, in the same shape as profile layouts)
3. **Owner approval.** An extension contributes nothing until the owner approves it. Approval records exactly what was approved. If the manifest changes later, the extension goes inactive until it is approved again ("never widen on upgrade").
4. **Safe mode.** `--safe-mode` (or `STORYFORGE_SAFE_MODE=1`) starts the server with no extension contributions at all. The web shows a banner. Custom modes still work, because they are only built-in views.
5. **ADR 0011.** No executable extensions in v3, and what a future ADR must cover.

What stays as it is:

- The `/api/v1` routes and MCP tools are unchanged. The golden tests `v1-compat*` and `mcp-tools.json` prove that nothing was removed or changed.
- Plugins (`_plugins/`, bearer grants) are unchanged.

## 1. Custom modes (per user)

The workspace document gains an optional `customModes` field:

```js
customModes: [{ id: 'my-<slug>', label: string (1..40), icon: <one of MODE_ICONS>, views: [<built-in view key>, ...] (1..8, unique) }]  // at most 6
```

- **Normalizing** (`normalizeWorkspace`):
  - An entry with a bad id, label or icon is dropped.
  - Unknown view keys are dropped, and an entry left with no views is dropped.
  - Labels are display text only: they are rendered as text and never as HTML.
  - Ids must match `^my-[a-z0-9-]{1,30}$` and be unique.
- **Rendering.** Custom modes come after the built-in modes in the mode bar and the palette ("Open My revision desk").
  - A view in a custom mode still follows `viewVisible` (module gates, `inSeries`). If every view of a mode is hidden, the mode is hidden too.
  - Opening a view through a custom mode goes to the same route as the built-in view. Server roles apply as always.
- **Editing.** It is done in Settings → Workspace → "Custom modes": add, rename, choose an icon, pick and order views, delete. Saving uses `PUT /api/me/workspace` (class `self`).
- **Mode registry.** `mode-registry.js` gets `allModes(extra)`, and the functions that take a mode id accept an optional list of extra modes. Built-in `MODES` stays frozen.
- **Unknown modes.** A book's saved `mode` can be a custom or extension mode id (`my-…` or `ext:…`) and is kept even if that mode is not loaded. If the mode is not there when the shell renders, the shell falls back to the default mode and does not rewrite the saved value.

`MODE_ICONS` are the icons the built-in modes and tools already use: home, bulb, globe, layers, pen, check, upload, notes, search, tasks, timeline, spark. They are exported from `mode-registry.js`.

## 2. Extension manifest — `packages/format/src/extensions.mjs`

```yaml
---
schema: storyforge.extension/v1
id: note_<ULID>
extension: revision-pack        # slug = folder name
name: Revision pack
version: 1.2.0                  # semver
api: 1                          # EXTENSION_API_MAJOR; higher -> W316 and not loadable
description: One line.          # optional, up to 200 chars
contributes:
  modes:                        # optional, up to 6
    - { id: desk, label: Revision desk, icon: check, views: [manuscript, continuity, tasks] }
  themes:                       # optional, up to 5; same token rules as profile customThemes
    harbour: { bg: '#1B1D1F', text: '#ECE6DA', accent: '#5FA8D3' }
  layouts:                      # optional, up to 5; same shape rules as profile layouts
    Editing: { ... }
---
Optional longer description (Markdown, shown to the owner before approval).
```

- **Loading.** `parseExtensionManifest(text, folder)` returns `{ ok, item, problems }`, and `loadExtensions(libraryRoot)` returns `{ extensions, diagnostics }`. The same shape as `plugins.mjs`.
- **Validation:**
  - Problems are E102 at the key, W316 for an API from the future, and E102 for a duplicate `extension` slug or id.
  - Mode view keys must be built-in view keys. The list is exported from `packages/format` as `BUILTIN_VIEW_KEYS`, kept equal to the web registry by a test.
  - Theme tokens and layouts reuse the `profileProblems` rules.
  - A manifest that fails validation contributes nothing and is listed with its problems.
- **Validator wiring.** `library.mjs` skips `_extensions` as a non-book folder, the way it skips `_plugins`, and `checkExtensions` adds the diagnostics to the library's diagnostics.
- **Namespaced ids.** Each contribution gets an id namespaced by the extension:
  - Modes: `ext:<extension>:<id>`.
  - Themes and layouts: `<Extension name>: <name>` in pickers, with a stable key `ext:<extension>:<name>`.

## 3. Approval store and routes

### Store

`packages/shared/src/extensions.mjs`, file `extensions.json`. It sits in the shared-data folder in shared mode (so database mode keeps it in `shared_doc`) and in the user config folder in personal mode. It uses the same pattern as `workspaces.mjs`.

```js
{ version: 1, approved: { [extension]: { version, manifest_sha256, contributes: { modes: [ids], themes: [names], layouts: [names] }, at, by } } }
```

### Status of each extension

| Status | Meaning |
|---|---|
| `invalid` | The manifest has errors. |
| `unapproved` | Never approved. |
| `active` | Approved, and the manifest bytes still have the approved sha256. |
| `changed` | Approved, but the manifest bytes differ. Nothing is contributed until it is approved again. The answer shows `added` and `removed` contributions compared with what was approved. |
| `safe-mode` | The server runs in safe mode. Nothing is contributed. |

### Routes

| Method | Path | Class | Does |
|---|---|---|---|
| GET | `/api/extensions` | read | `{ safeMode, extensions: [{ extension, name, version, description, status, problems, contributes, approved?, added?, removed? }] }` |
| GET | `/api/extensions/active` | read | `{ safeMode, modes: [...], themes: {...}, layouts: {...} }`: only what `active` extensions contribute, with ids already namespaced. This is the only thing the web uses to render contributions. |
| POST | `/api/extensions/:slug/approve` | admin | Body `{ manifest_sha256 }`. It must equal the current bytes' hash, otherwise 409 `MANIFEST_CHANGED`. An invalid manifest gives 409 `INVALID`. Records the approval. |
| POST | `/api/extensions/:slug/revoke` | admin | Removes the approval. The extension goes back to `unapproved`. |

- `book-scope.mjs`: both GETs carry no book content, so add them to `NARROW` as `null` (open to limited members).
- Add both writes to `WRITE_CLASSES` (admin) and to the m07-proof SAMPLES.
- In safe mode, `/active` returns empty contributions and approve still records. The server reads `--safe-mode` / `STORYFORGE_SAFE_MODE=1` once at start, and `GET /api/status` gains `safeMode: boolean`.

### Removing an extension

A missing or invalid extension contributes nothing. Its approval stays in the store, harmlessly, and the list shows the extension only while its folder exists. Books never reference extensions, so removing one cannot make a book unreadable.

## 4. Web

- **Settings → Extensions** (owner) lists every extension with its status in plain words.
  - "Review and approve" shows the description, the version and every contribution (modes with their views, themes as colour swatches, layout names).
  - For `changed`, it shows what was added or removed since the last approval.
  - Non-owners see the list without buttons.
- **Contributions.** Extension modes join the mode bar after the custom modes. Extension themes and layouts appear in the Appearance pickers, read-only and labelled with the extension name. A contribution that is no longer active disappears. A theme or layout that was selected and is no longer available falls back to the default.
- **Safe mode.** The web shows a banner: "Safe mode: extensions are turned off."

## Tests

| Area | Tests |
|---|---|
| Manifest | `packages/format/test/extensions-format.test.mjs`: valid manifest, each E102, W316, a duplicate, view keys, theme and layout rules reused, `BUILTIN_VIEW_KEYS` |
| Store | `packages/shared/test/extensions.test.mjs` |
| Server | `apps/server/test/extensions-routes.test.mjs`: statuses; approve with a stale sha gives 409; editing the manifest after approval gives `changed`, an empty `/active` and correct added/removed; revoke; safe mode; a limited member reads but cannot approve; a removed folder leaves books readable |
| Web | `apps/web/test/extensions-ui.test.mjs`, `apps/web/test/custom-modes.test.mjs`. Custom-mode normalizing, rendering hidden by module gate, palette commands, fallback for a missing mode, the settings UI with owner vs non-owner, the safe-mode banner, a11y |
| Additive proof | `v1-compat*` and `mcp-tools.json` golden tests pass unchanged |

## As built

- **List entries.** Each entry in `GET /api/extensions` also carries `manifest_sha256` (the web sends it back to approve) and `body`. The web does not show `body` yet.
  - `contributes` holds the full objects. An invalid manifest shows empty contributions.
  - Status precedence: `safe-mode` first, then `invalid` (any E problem, or W316), then `unapproved`, then `active` or `changed`.
- **Active contributions.** In `/active`, themes and layouts are objects: `{ extension, label, tokens }` and `{ extension, label, layout }`.
- **Manifest rules.** Unknown keys under `contributes` or inside a mode are E102, so nothing unvetted rides along.
  - Theme tokens use the profile's `--name` form.
- **Approvals.** `by` is the user id in shared mode and `local` in personal mode.
  - A damaged `extensions.json` reads as "nothing approved", so it can never widen anything. Approve then answers 503 `EXTENSIONS_DAMAGED`.
- **Safe mode.** It is a `createServer` option. `main.mjs` reads `--safe-mode` and `STORYFORGE_SAFE_MODE=1` once, and `help.mjs` documents both.
- **Stored preferences.** The preference rules accept `theme: ext:<extension>:<name>` and an `ext:` layout name (up to 160 characters), so an extension theme or layout can be stored as the chosen one.
- **Settings tabs.** Custom modes are edited in Settings → Workspace, a new tab that holds only that editor. Extensions is its own Settings tab.
- **Palette and mode bar.** The palette offers "Open <label>" for custom and extension modes. Opening a mode records it as the book's mode.

## Known limits

- The long description (`body`) of an extension is not shown in the review dialog.
- A workspace document with a damaged `customModes` value cannot be saved from the web until it is fixed. This is the same rule as any other damaged workspace data.
- Extensions cannot contribute prompts, roles or templates. Those stay as library folders (`_prompts`, `_templates`).
