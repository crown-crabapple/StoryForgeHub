# StoryForge v3

v3 moves the app into one workspace shell with six modes (Develop, World, Plan, Write, Revise, Publish), a per-book Project Home and the Library. It is a platform-first, step-by-step redesign. Existing books, routes and safety rules stay as they are.

## Source documents

- [Master product design spec](master-product-design-spec.md): the approved product direction (23 decisions).
- [Phased engineering plan](phased-engineering-plan.md): the audited delivery plan (Phases 0–7).

## Phase 0: baseline, prototype and decisions

| Deliverable | File | Status |
| --- | --- | --- |
| Route, API and feature map | [phase0/route-feature-matrix.md](phase0/route-feature-matrix.md) | done |
| Workspace registry | [ADR 0006](../../decisions/0006-workspace-registry.md) | proposed |
| Workspace state persistence | [ADR 0007](../../decisions/0007-workspace-state-persistence.md) | proposed, amended for per-user state |
| StoryRef | [ADR 0008](../../decisions/0008-story-ref.md) | proposed |
| Mode routes and legacy URLs | [ADR 0009](../../decisions/0009-mode-routes-compatibility.md) | proposed |
| Extension boundary | [ADR 0010](../../decisions/0010-workspace-extension-boundary.md) | proposed |
| Semantic token map | [phase0/token-map.md](phase0/token-map.md) | accepted |
| Design prototype (static, not shipped) | [phase0/prototype/](phase0/prototype/StoryForgeHub_Prototype_Visual.html) | imported, needs your approval |
| Baseline record | [phase0/baseline.md](phase0/baseline.md) | done except running-app checks |

## Phase 1: workspace shell

Contract: [V3-P1-workspace-shell.md](../../contracts/V3-P1-workspace-shell.md).

| Deliverable | Status |
| --- | --- |
| Per-user workspace store and `GET`/`PUT /api/me/workspace` | built, tested; verified in browser (per-user save) |
| Workspace document, save rules and location tracking | built, tested |
| Mode, command and panel registries | built, tested |
| Studio shell: mode bar, tool rail, explorer, document tabs | built, tested; verified in browser |
| Mode routes `/books/:id/<mode>` | built, tested; verified in browser |
| Command palette (Mod+K) | built, tested; verified in browser |
| Classic layout switch | built, tested; verified in browser |
| Phone width layout | built; verified in browser |
| Warm dark palette and cream paper tokens | built, contrast tested |

Known limits carried to Phase 2 are listed in the contract.

## Owner decisions (2026-11-28)

1. **Canonical storage.** The database is the master copy. Markdown is an export and import format. This confirms [ADR 0004](../../decisions/0004-hosted-database-canonical.md) and overrides the "Markdown-canonical, local-first" constraint in the v3 spec.
2. **Workspace state is per user.** In hosted and shared mode each signed-in account has its own workspace state (mode, tabs, recent items, panel layout), not one profile shared by every account on the server. Built in Phase 1 as a per-account store ([contract](../../contracts/V3-P1-workspace-shell.md), [ADR 0007](../../decisions/0007-workspace-state-persistence.md)).
3. **Look.** The warmer dark palette from the token map and the cream "paper" behind manuscript prose are adopted ([token map](phase0/token-map.md)).

## Rules for every phase

No change to book content in Phases 0–2. Fixture digests in the baseline must stay the same. Legacy URLs keep working. Each mode can be switched off with a flag.
