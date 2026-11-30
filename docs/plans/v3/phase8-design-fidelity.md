# Phase 8: design fidelity

Status: approved 2026-11-29. M1–M5 built on branch `v3-design`, each with a full CI run and a browser check on the demo library.

## Goal

Make the v3 studio look and read like the approved design canvas (8 screens: Library, Project Home, Develop, World, Plan, Write, Revise, Publish). The v3 shell and all six modes already exist (Phases 1–7). This phase restyles and rearranges them. It does not change book content or the API contract. Routes are additive only (see below).

## Built

| Milestone | Commit | Notes |
| --- | --- | --- |
| M1 look and shell | 87044a8 | Danger colour darkened to `#E8665C` so it differs from the accent by lightness. No chapter count in the book summary, so the project card shows Scenes and Draft % only. |
| M2 Library and Project Home | 88958eb | The library now renders inside the studio shell (rail with Home, Search, Settings). My Library is one grid in the chosen sort, not grouped by series. |
| M3 Write and Plan | 9e0417f | New route `/books/:id/structure` (Plan landing). POV and Status chips save through the existing one-field write; Location is display-only (the fields route does not write it). The AI actions menu is in the source editor's toolbar; the chapter editor's toolbar has no AI buttons. |
| M4 World and Develop | 89eba24 | New route `/books/:id/studio` (Develop landing). Sticky-note tints are contrast-tested in the dark theme only. |
| M5 Revise and Publish | (this commit) | Review queue lists Resolved items from decided suggestions, acknowledged findings and done tasks. Publishing studio keeps the `/preflight` URL; the classic shell no longer has the inline "Book details" inspector (the form is in the page). |

New view keys `structure` and `studio` were added to `BUILTIN_VIEW_KEYS` in `@storyforge/format` (additive). Every legacy URL still works.

Design reference: the "StoryForgeHub Studio UI" design canvas (claude.ai artifact). Its sample text (The Last Salvage, Emily Teague) is placeholder content; real books show their own data.

## Rule for this phase

Only show what the app already stores. A design tile that needs data the app does not have is left out, not faked. Those tiles are listed under "Later, needs new data" and each needs its own owner decision.

## Milestones

Each milestone ends with a full `npm run ci`, a browser check of the screens it touched, and a stop for owner review.

### M1: look and shell (shared by every screen)

- Warm brown dark palette: new values for the existing dark-theme tokens (page `#120f0b`, panel `#1a1510`, border `#33291f`, accent `#e3a466`, active `#5a3a1d` / `#a8682f`, text `#f0e7da`, muted `#a8998a`). Light and high-contrast themes keep matching contrast. Contrast tests updated.
- Panel and card styles: one `Card` / section-heading style used by every page.
- Header: one "Find anything or run a command… Ctrl+K" field (opens the palette, still searches); save status; book switcher.
- Mode bar: icons on all seven modes, larger active state; Focus / Standard / Advanced kept; the gear and Book actions move to the header.
- Tool rail: first item labelled Home; AI in accent colour.
- Project card at the top of the explorer: cover (from `GET /api/books/:b/cover`, else the generated cover), title, genre, word progress, status, Chapters / Scenes / Draft % tiles.
- Shared `EntryPortrait` (codex entry `image`, else initials) and `BookCover` components.
- Tabbed inspector frame (`InspectorTabs`) that pages can fill.

### M2: Library and Project Home

- Library inside the shell (rail and header), left list (Launchpad, All projects, Standalone, Series, Archived), hero band, "Resume where you left off" row (up to 4 books), project grid with covers, Status / Series / Genre filters, right column with counts and series list.
- Project Home: hero with cover, series line, genre and status; Resume tile with scene title, words and status; Manuscript Progress tiles; Priorities (open tasks); Open Questions; Project Inspector with Attention (split by area), Key Links with portraits.

### M3: Write and Plan

- Write: scene header with POV / Location / Status chips, toolbar restyle, status line with scene / chapter / book totals, Reference side panel (pinned entry card, Notes tab, focus timer), inspector tabs Scene / Characters / World / Timeline arranged as in the design.
- Plan: studio header with view switch; Acts strip from parts; chapter cards with scene count, words, beat / arc / thread badges; arc tracks chart from existing arcs; manuscript-order vs story-time lanes; inspector with Narrative Purpose (scene goal), characters, setup/payoff (clues), timeline placement.

### M4: World and Develop

- World: entry types and names in the explorer; entry header with portrait, tags and a facts strip from typed fields; graph panel on the entry page; inspector with Appears In, continuity concerns, related objects and scenes.
- Develop: one Creative Studio page with Canvas / Notebook / Board switch over the existing canvas, notes and ideas; Idea Inbox cards; inspector for an idea (status, links, Promote to Codex).

### M5: Revise and Publish

- Revise: findings list with severity and Open / Resolved / All tabs; prose with finding marks beside the list; proposed revision panel (original vs suggested with word counts, Accept / Decline / Compare / Edit); Editorial Inspector (summary, evidence, linked context, review actions, Apply & next).
- Publish: Publishing Studio header; left list mapped to what exists (Book content, Typography, Page layout, Cover, Metadata, Preview, Preflight); configuration form; live preview with page navigation; preflight and export buttons on the page; Publication Inspector (status, validation notes, metadata completeness, export readiness).

## Later, needs new data (not in Phase 8)

Decided 2026-11-29: see [Phase 9 data decisions](phase9-data-decisions.md). The list as it stood:

- Named editorial passes with objectives and progress; "Defer" for findings.
- Milestones / roadmap; recent-activity feed; task priority; planned chapter and scene totals; draft version (v0.7).
- Decisions, alternatives, implications; idea stage, priority and category; inspiration board; development threads.
- Multiple editions, edition format and version, included-content lists, export history, publishing templates, distribution, cover upload and several cover assets.
- World rules, canon authority, canonical facts, character states.
- Chapter art; scene dependencies (requires / enables); thread coverage.
- Library collections, universes, book templates, pinned projects; notifications.

## Rules

No change to book content. Legacy URLs keep working. Classic layout stays available. Every migrated page keeps its tests; new components get tests; contrast tests cover the new palette.
