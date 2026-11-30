# ADR 0009 — Mode routes and legacy URL compatibility

**Status:** proposed 2026-11-28 (owner: v3 plan, Phase 0). Source: [plan §3.5](../plans/v3/phased-engineering-plan.md#35-mode-routing-and-compatibility). Built in Phase 1.

## Context

- `parseRoute` in `apps/web/src/routes.js` maps a URL to a page. The router itself is a small History API hook with no dependency (`apps/web/src/router.jsx`: `useLocation`, `useNavigate`, `Link`).
- The legacy book routes today:

| URL | Page |
| --- | --- |
| `/books/:id` | Manuscript. Selection by `?scene=` and `?file=`. |
| `/books/:id/plan`, `/codex`, `/timeline`, `/continuity`, `/places`, `/notes` | `PROJECT_TABS` |
| `/books/:id/insights`, `/tasks`, `/workspace`, `/style` | `MORE_TABS` |
| `/books/:id/interior` | Full page (export), not a tab |
| `/books/:id/settings[/general\|checks\|ai]` | Book settings |
| `/books/:id/canvas` | Old address for `plan`. `TAB_ALIASES` and `redirectFor` replace it. |

  Outside a book: `/`, `/settings[/section]`, `/settings/members`. Anything else is `notfound`.
- The `canvas` to `plan` redirect already exists. `App.jsx` (lines 85-91) calls `redirectFor` and uses `history.replaceState`, so Back does not return to the old address.
- The full old-to-new mapping is in [route-feature-matrix.md](../plans/v3/phase0/route-feature-matrix.md). It is not copied here.
- The owner confirmed [ADR 0004](0004-hosted-database-canonical.md) on 2026-11-28: the database is canonical and Markdown is an export format. This decision stays storage-neutral because routes carry ids and mode names only, and go through the repository and `/api` layer.

## Decision

| Concern | Choice |
| --- | --- |
| New canonical routes | `/books/:bookId/:mode` for `develop`, `world`, `plan`, `write`, `revise`, `publish` ([ADR 0006](0006-workspace-registry.md)). Project Home is `/books/:bookId/home`. |
| Legacy URLs | Every current URL keeps working indefinitely as an alias defined in `routes.js`. None is removed until a later ADR says so. |
| `/books/:id` | Keeps its current behaviour during Phases 0 and 1. |
| Aliases | Preserve query and hash. |
| Router | Keep the existing History API router. No router library. |
| History | Back and Forward restore mode and selection ([ADR 0008](0008-story-ref.md) `?sel=`). Layout-only changes never create a history entry ([ADR 0007](0007-workspace-state-persistence.md)). |
| Rollout | The mode bar is behind a profile flag. Turning it off restores the current `ProjectNav`. |

## Consequences

- **Name clash.** `plan` is both a mode id and a current tab (`PROJECT_TABS`, path `/plan`, the canvas page). Under this decision `/books/:id/plan` must keep showing the current Plan page while the flag is off. What it shows with the flag on is for the route-feature matrix to settle. The ids `workspace`, `style`, `insights` and `tasks` do not clash with a mode id.
- `parseRoute` today returns `notfound` for `/books/:id/write` and the other new ids (`routes.js:120`). Phase 1 adds them.
- **Hash is dropped today.** `redirectFor(pathname, search)` takes no hash and returns `path + search` (`routes.js:47-52`), and `App.jsx:89` replaces the URL with that string. The `canvas` alias therefore loses a `#fragment`. "Aliases preserve hash" is a change, not current behaviour.
- `useNavigate` always calls `pushState` (`router.jsx:24`). Layout-only changes and selection-only refinements must not use it. Phase 1 needs a replace variant. `BookView.jsx:269` and `ContinuityView.jsx:22` already use `replaceState` directly.
- The profile flag is a new profile key. The server rejects unknown profile keys today (see [ADR 0007](0007-workspace-state-persistence.md) Consequences).
- Each alias is a permanent test case. Phase 1 adds a test that walks the list above and asserts the page each URL reaches.
- Old bookmarks, shared links and plugin docs that name current URLs stay valid.

## Rejected

- **Remove the old URLs after a deprecation period** — bookmarks and shared links would break for no author benefit.
- **Adopt a router library** — a small History API router already works. A library adds a dependency and a migration.
- **Make `/books/:id` redirect to Project Home at once** — it changes the first thing every author sees. `/books/:id` keeps its current behaviour in Phases 0 and 1.
- **Put layout in the URL** — it would fill the history with non-navigation entries.
