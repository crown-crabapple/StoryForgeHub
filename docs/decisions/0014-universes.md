# ADR 0014 — Universes as library records, not a deeper folder level

**Status:** accepted 2026-11-30 (owner decision 2026-11-29: build universes). Plan: [Phase 9 engineering plan](../plans/v3/phase9-engineering-plan.md). Supersedes the "not built" note in [V3-P6](../contracts/V3-P6-series-studio.md).

## Context

- A library holds books and series. Discovery looks at most two levels down (`packages/format/src/library.mjs`); a deeper `book.md` is ignored (`W101`).
- V3-P6 left a universe root unbuilt because a folder above series would need a new library depth: a format migration.
- The owner decided: a shared world above several series that owns shared Codex entries.

## Decision

| Concern | Choice |
| --- | --- |
| Storage | `_universes/<slug>/universe.md`, schema `storyforge.universe/v1`: `slug title series[series slugs] labels`. Universe-wide entries in `_universes/<slug>/codex/`. |
| Folder layout | Series and books stay where they are. `_universes` joins the reserved top-level folders, so discovery depth does not change. |
| Membership | A series belongs to at most one universe. Listing a series in two universes is a validator error. Standalone books join through a one-book series. |
| Codex lookup | Book → series → universe. A nearer entry with the same slug wins and is reported (as series overrides are today). |
| Writes | Universe create, rename, add/remove series, and universe entry writes are class `admin` (like series routes). |
| Impact | The existing shared-entry usage and impact confirmation extend to universe entries across every member book. |
| Canon snapshots | Stay per series in this phase. |

## Consequences

- Older readers still find every book; they just do not see universe entries.
- Backup of a single book does not include universe entries. A library backup does. The plan's round-trip tests cover both.
- Moving a series between universes is an edit to two `universe.md` files, done as one store batch.

## Rejected

- A `<library>/<universe>/<series>/<book>` folder level: needs a discovery and format migration and breaks older readers.
- Universe as a field on `series.md`: no place for universe-wide entries and no single record to rename.
