# ADR 0006 — Workspace registry: client-only modes, panels and commands

**Status:** proposed 2026-11-28 (owner: v3 plan, Phase 0). Source: [plan §3.1](../plans/v3/phased-engineering-plan.md#31-workspace-registry). Built in Phase 1.

## Context

- Today the book pages are a fixed list. `PROJECT_TABS` and `MORE_TABS` in `apps/web/src/routes.js` name the tabs. `ProjectNav` (`apps/web/src/shell/ProjectNav.jsx`) draws the first list and hides a tab when its module is off (`tabVisible`, `TAB_MODULES`).
- Module state already reaches the client through `usePrefs().moduleOn` (`apps/web/src/prefs/PrefsContext.jsx`). The server enforces the same modules on writes (`403 MODULE_OFF`, [M07-J04](../contracts/M07-J04-customization-modules.md) §5).
- v3 wants six modes with an explorer, an inspector and commands. Features must plug in without editing a central list.
- `apps/web/src` has no error boundary today, so one failing panel can blank the page.
- The owner confirmed [ADR 0004](0004-hosted-database-canonical.md) on 2026-11-28: the database is canonical and Markdown is an export format. This decision stays storage-neutral because the registry holds no book data. Anything a mode shows comes through the existing repository and `/api` layer.

## Decision

| Concern | Choice |
| --- | --- |
| Location | New folder `apps/web/src/platform/` with `registry.js`, `mode-registry.js`, `panel-registry.js` and `command-registry.js`. Client only. |
| Registration | Pure import-time data. No dynamic import, no remote loading, no registration from a network response. |
| Modes | Exactly six built-in modes: `develop`, `world`, `plan`, `write`, `revise`, `publish`. Ids are stable, URL-safe and never localized. Only `label` is display text. |
| Project Home | The per-book landing view. It is **not** a seventh mode. It sits at the start of the mode bar as a home destination. |
| Library | Stays outside the book workspace. |
| Mode shape | `{ id, label, order, icon, enabled(ctx), route(ctx), render(ctx), explorer, inspector, commands }` |
| Contribution shape | `{ id, when(selection), priority, render(ctx) }` |
| `enabled` | Display only. It reads the existing module, role and book-scope information. The server stays the enforcer of permissions. |
| Failure | Each contribution renders inside an error boundary. A failure shows "unavailable" for that contribution and never breaks the editor. |
| Order of use | Built-in features register through the registry first. Nothing is exposed to extensions before that works ([ADR 0010](0010-workspace-extension-boundary.md)). |

## Consequences

- Hiding a mode or panel is a courtesy. A hidden mode's routes still answer, and a write is still refused by the server.
- The registries never read or write book data. A mode calls the same `/api` routes the current pages call.
- The error boundary is new code. Tests must show that a throwing contribution leaves its neighbours and the editor alive.
- `ProjectNav` and the `routes.js` tab lists keep working until the mode bar replaces them behind a profile flag ([ADR 0009](0009-mode-routes-compatibility.md)).
- Registry ids become public-ish keys (commands, saved layouts). Renaming one is a breaking change.

## Rejected

- **A seventh mode for Project Home** — it is a landing view, not a way of working. Counting it as a mode would break the six-mode model.
- **Dynamic or remote registration now** — it is a code-loading path. [ADR 0010](0010-workspace-extension-boundary.md) keeps that closed.
- **Server-side registries** — mode layout is a display concern. The server already owns permissions and modules.
- **Letting `enabled` grant access** — a client check can be bypassed. Only the server decides.
