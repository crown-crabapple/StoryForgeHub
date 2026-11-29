# ADR 0010 — Extension boundary for the workspace platform

**Status:** proposed 2026-11-28 (owner: v3 plan, Phase 0). Source: [plan §3.6](../plans/v3/phased-engineering-plan.md#36-extension-evolution). The declarative manifest is Phase 7.

## Context

- A plugin today is a separate program the author starts. It uses a manifest, a scoped bearer token, `/api/v1` and MCP. "StoryForge never loads or runs it" ([plugins.md](../plugins.md), [M08-J02](../contracts/M08-J02-extensions-api-webhooks.md) principle).
- The process boundary is the isolation. A crashing plugin "can only lose its own token".
- The policy is code. `apps/server/src/plugin-policy.mjs` lists the routes a token may reach (`V1`) and decides each request (`decidePlugin`). A bearer request reaches `/api/v1` only, needs the route's permission, and is limited to granted books. The permissions are `read`, `propose`, `events`, `canvas`, `plan`, `workspace` and `draft`.
- The book's AI level caps every token (`level` in `V1`; [plugins.md](../plugins.md)).
- [ADR 0006](0006-workspace-registry.md) adds registries for modes, panels and commands. Without a rule, someone could register a third-party contribution and run its JavaScript inside the app.
- The owner confirmed [ADR 0004](0004-hosted-database-canonical.md) on 2026-11-28: the database is canonical and Markdown is an export format. This decision stays storage-neutral because plugins reach book data only through `/api/v1`, which sits on the existing repository layer.

## Decision

| Concern | Choice |
| --- | --- |
| Executable boundary | The external-process plugin model (manifest, scoped bearer token, `/api/v1`, MCP) stays the **only** executable extension boundary. |
| Registry contributions | Modes, panels and commands are **built-in only** until Phase 7. |
| Phase 7 option | A **declarative** contribution manifest may add: themes, templates, prompt profiles, custom modes composed only of trusted built-in panels, and workflow definitions. |
| Validation | `packages/format` validates it. The existing grant consent applies. Grants never widen on upgrade. |
| In-process third-party JavaScript | Never, without a new ADR. |
| Labels | All extension-supplied labels are untrusted display text. |

A future ADR for in-process JavaScript must cover:

- sandboxing
- signing
- capability transport
- version negotiation
- memory and network limits
- crash containment
- safe mode
- uninstall and data retention

## Consequences

- Nothing in Phases 0 to 6 loads code from a library, a plugin or the network.
- Declarative content is data. It can pick from built-in panels. It cannot add a panel, a command handler or a route.
- A manifest that asks for more than its last grant needs a new author confirmation. An upgrade alone never adds permissions.
- Labels from an extension are rendered as text. They are never HTML, never used as ids and never used as a route segment.
- The plugin permission list in `plugin-policy.mjs` and [plugins.md](../plugins.md) is unchanged by this ADR.
- Source discrepancy: the [M08-J02](../contracts/M08-J02-extensions-api-webhooks.md) text lists permissions `read | propose | events` (lines 19 and 45-48). The code and plugins.md also have `canvas`, `plan`, `workspace` and `draft`. The contract notes `canvas` and `plan` as later additions (line 50). It does not mention `workspace` or `draft`. This ADR follows the code.

## Rejected

- **In-process plugins now** — a plugin could read the session, the DOM and every book the user opens. The process boundary is what makes a bad plugin harmless today.
- **A registry open to third parties in Phase 1** — it is the same risk through a different door.
- **Loading a mode or panel from a library folder** — a shared library could then carry code to every reader.
- **Silent permission growth on plugin upgrade** — consent would stop meaning anything.
