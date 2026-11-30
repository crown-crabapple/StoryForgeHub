# ADR 0011 — Declarative extensions only; no executable extension code in v3

**Status:** accepted 2026-11-29 (owner: v3 plan, Phase 7). Follows [ADR 0010](0010-workspace-extension-boundary.md). Contract: [V3-P7-extensions.md](../contracts/V3-P7-extensions.md).

## Context

- [ADR 0010](0010-workspace-extension-boundary.md) left the Phase 7 option open: a declarative manifest may add themes, layouts and custom modes made of built-in panels. It named in-process JavaScript as "never, without a new ADR".
- Outbound network I/O is allowed in three transport files only: `packages/ai/src/transport.mjs`, `packages/integrations/src/webhook-transport.mjs` and `packages/mcp/src/bridge-transport.mjs`. Lint enforces it (`eslint.config.mjs`).
- Plugins stay separate programs behind `/api/v1` and MCP ([plugins.md](../plugins.md)).

## Decision

| Concern | Choice |
| --- | --- |
| Extension format | An extension is `<library>/_extensions/<slug>/extension.md`, schema `storyforge.extension/v1`, validated by `packages/format`. |
| Contributions | Modes composed of built-in views, themes and layouts. Nothing else. |
| Approval | The owner approves an extension. The approval is pinned to the sha256 of the manifest bytes. A changed manifest is `changed`: it contributes nothing until it is approved again. |
| Safe mode | `--safe-mode` or `STORYFORGE_SAFE_MODE=1` starts the server with no extension contributions. |
| Custom modes | Each user can build modes from built-in views in their own workspace document. They need no approval because they contain no extension content. |
| Executable extensions | **Not built.** No in-process JavaScript and no hosted sandbox. |

A future ADR must settle all of this before executable extensions are considered:

- **Isolation runtime and enforcement boundary.** What runs the code, and what stops it from leaving.
- **Permission model.** How it maps to the existing roles, module gates and proposal review.
- **Network egress.** Today only three transport files may do outbound I/O, and lint enforces it. An extension needs its own rule.
- **Secrets access.** What an extension can read, and what it can never read.
- **Update and signing.** How an upgrade is verified, and how "never widen on upgrade" holds for code.
- **Safe mode and crash containment.** A failing extension must not take the studio down.
- **Data portability.** What happens to an author's data when an extension is removed.
- **Support and compatibility versioning.** Which extension API versions are supported, and for how long.
- **Threat model review.** A written review of the design before any code ships.

## Consequences

- Authors can arrange and restyle the studio: their own modes, and shared themes, layouts and modes from an approved extension.
- Nothing in v3 loads or runs third-party code from a library, a plugin or the network.
- A changed manifest cannot widen what was approved. The owner sees what was added or removed before approving again.
- Removing an extension folder cannot make a book unreadable, because books never reference extensions.
- Executable extensions are deferred.
- `/api/v1` and MCP stay the route for external programs (plugins). Both are unchanged, and the `v1-compat*` and `mcp-tools.json` golden tests prove it.

## Rejected

- **In-process extension JavaScript** — it would read the session, the DOM and every book the user opens, as in [ADR 0010](0010-workspace-extension-boundary.md).
- **A hosted sandbox now** — it needs the runtime, egress, secrets and signing answers listed above, and none of them exist.
- **Approval by extension name or version** — the manifest could change under the same name. The hash pins the exact bytes.
