# StoryForgeHub Master Product Design Specification

**Status:** Approved product direction; implementation blueprint, not a claim of current product behavior  
**Audience:** Product, design, and Codex engineering teams  
**Version:** 1.0  
**Date:** 2026-11-28

## 1. Purpose and decision status

StoryForgeHub is to evolve from a collection of novel-writing capabilities into a unified, extensible, local-first creative studio for an author's books, worlds, and connected universes.

Its guiding principle is:

> **One workspace. One connected story. Multiple creative perspectives.**

This document is the authoritative product-design baseline for that evolution. It records the 23 approved decisions from the design conversation, translates them into requirements and platform contracts, and deliberately separates those decisions from verified current behavior and unvalidated technical proposals.

### 1.1 Evidence labels

| Label | Meaning |
| --- | --- |
| **Approved requirement** | A direction explicitly approved in the referenced design conversation. Build toward it unless superseded by a later product decision. |
| **Verified capability** | Observed through the connected StoryForgeHub API on 2026-11-28, or explicitly confirmed by a repository audit. API verification does not verify a UI implementation. |
| **Proposed capability** | A desirable future behavior or technical approach. It requires design validation and engineering feasibility review. |
| **Assumption / to validate** | A planning assumption that must not be implemented as fact without an audit. |

### 1.2 Verified current surface (limited)

The connected StoryForgeHub service reported API version `1` and server version `0.1.0`; it exposes a library of books with scene and word counts and AI levels. The connected API documentation also exposes read/proposal-oriented access to chapters, scenes, Codex entries, relationships, arcs, plan objects, timelines, diagnostics, canvases, and threads. It describes author-accepted proposals for prose/entry edits and local planning/canvas operations with concurrency protection.

This is **not** verification of the current web/desktop UI, repository layout, Markdown schema, export stack, feature completeness, or which modules are enabled in production. All statements elsewhere about “existing” features must be validated by a source and runtime audit before they become migration commitments.

## 2. Product vision and boundaries

### 2.1 Product promise

StoryForgeHub should let an author work on prose, story structure, worldbuilding, revision, and publication preparation without losing context or treating each activity as a separate application. The product supports a book today while making room for a connected universe tomorrow.

### 2.2 Non-negotiable constraints

> **Owner amendment 2026-11-28:** the database is the master copy and Markdown is an export (and import) format, per [ADR 0004](../../decisions/0004-hosted-database-canonical.md). This overrides the "Local-first" and "Markdown-canonical" bullets below where they conflict.

- **Local-first:** author data remains usable without a network connection. Networked services are optional and explicit.
- **Markdown-canonical:** Markdown and adjacent portable project files remain the canonical author-owned source of narrative content. Derived indexes, caches, embeddings, and layouts are replaceable.
- **Author control:** AI output, bulk changes, destructive actions, extension permissions, and shared-canon changes require transparent review and appropriate confirmation.
- **Compatibility:** existing projects remain readable and usable during migration. A visual redesign must not silently rewrite an author’s work.
- **Progressive complexity:** first-run and focused writing workflows stay calm; advanced tools appear when needed.
- **Accessibility and portability:** keyboard access, readable contrast, semantic controls, responsive desktop layouts, and exportable data are baseline requirements.

### 2.3 Explicit non-goals for the foundation release

- A fully unrestricted, desktop-OS-style docking engine.
- A public plugin marketplace or execution of untrusted third-party code.
- A replacement storage engine merely for architectural novelty.
- Mandatory AI, cloud accounts, embeddings, or external model providers.
- Advanced cover-design software.
- Full cross-universe inheritance and impact analysis before core project migration is stable.

## 3. Approved decision register

The approved choices below are the product contract. Some were grouped in the conversation as a single decision because they describe one coherent workspace system; together they constitute **23 approved design decisions**.

| # | Approved decision | Product implication |
| ---: | --- | --- |
| 1 | **Hybrid adaptive workspace** | A stable shell adapts to the author’s current intent, density preference, and selected object. |
| 2 | **Horizontal mode bar** | The primary switcher exposes the six creative modes: Develop, World, Plan, Write, Revise, Publish. |
| 3 | **Vertical tool rail** | Secondary tools are globally available, registered, and contextual rather than scattered across independent navigation schemes. |
| 4 | **Tabs and dockable panels** | Authors can retain parallel context, use split views, and restore a working session. |
| 5 | **Layered project explorer** | Persistent left-side navigation presents project hierarchy and relevant story objects. |
| 6 | **Intelligent narrative inspector** | Persistent right-side context shows metadata, relationships, actions, and relevant linked objects for the selection. |
| 7 | **Creative studio with customizable modes** | Modes are perspectives on one connected project, not mandatory workflow stages or separate applications. |
| 8 | **Connected workspaces** | Selection, pins, references, history, and appropriate context survive movement between modes. |
| 9 | **Integrated Develop studio** | Early exploration, research, notes, canvases, alternatives, and decisions belong in the unified workspace. |
| 10 | **Integrated Worldbuilding studio** | Characters, locations, rules, lore, relationships, and canonical knowledge receive a connected object model and views. |
| 11 | **Integrated narrative Planning studio** | Structure, beats, arcs, timelines, threads, boards, and planning documents are connected rather than isolated artifacts. |
| 12 | **Adaptive Writing studio** | Scene and chapter work prioritizes prose while offering optional, non-intrusive story context. |
| 13 | **Integrated Editorial studio** | Revision passes, style/continuity findings, comparisons, and approvals operate as persistent editorial work. |
| 14 | **Integrated Publishing studio** | Export, manuscript preparation, edition settings, preflight, and publishing outputs have a dedicated perspective. |
| 15 | **Integrated AI collaboration layer** | AI uses the same project context and proposal model, remains optional, and never becomes the source of truth. |
| 16 | **Hybrid professional literary visual identity** | The interface balances editorial clarity, literary warmth, and professional information density. |
| 17 | **Progressive workspace customization** | Focus, Standard, and Advanced defaults precede deep layout personalization. |
| 18 | **Integrated author library and adaptive creative launch** | Library-level book discovery, status, and entry points are first-class; new projects start from an intent-aware, template-supported flow while a book remains independently portable. |
| 19 | **Connected universe and series management** | Shared canon and cross-book views are supported as an additive layer; ownership and portability remain explicit. |
| 20 | **Integrated creative progress system** | Tasks, goals, milestones, statistics, editorial progress, and attention items are evidence-based and author-defined. |
| 21 | **Unified object-centered interaction system** | Stable references, previews, contextual actions, direct manipulation, keyboard access, history, and safe edits behave consistently. |
| 22 | **Integrated creative ecosystem** | Native tools, extensions, integrations, workflows, templates, and author customization use consistent platform contracts while preserving privacy and portability. |
| 23 | **Platform-first evolutionary redesign** | Establish shared design, workspace, and extension contracts first; migrate working capabilities incrementally; then add advanced features. |

## 4. Information architecture

### 4.1 Workspace shell

Every book workspace uses the same conceptual shell:

```text
┌ App header: book / universe context · sync/save status · search · account/settings ┐
├ Mode bar: Develop | World | Plan | Write | Revise | Publish                       ┤
├ Tool rail | Project explorer | Tabs / primary view / split view | Narrative inspector ┤
└ Status bar: save state · selection/context · word/progress status · background work ┘
```

Requirements:

- The shell persists while changing modes; switching a mode must not discard unsaved text or unrelated panel state.
- The default desktop composition is explorer + primary view + inspector. Each side region is collapsible and resizable.
- Tabs may show documents, story-object detail views, tool views, or revision results. They must preserve scroll/cursor state where meaningful.
- A mode may supply a preferred central view and contextual panels, but it may not replace global save, navigation, reference, accessibility, or permission behavior.
- Focus layout suppresses nonessential chrome; Standard is the default; Advanced reveals denser panels and configuration.

### 4.2 Mode contract

Each mode registers:

```ts
interface ModeDefinition {
  id: string;                 // stable, namespaced; e.g. "core.write"
  label: string;
  icon: string;
  availability(context: WorkspaceContext): Availability;
  defaultLayout: LayoutPreset;
  primaryView(context: WorkspaceContext): ViewDescriptor;
  explorerContributions?: ExplorerContribution[];
  inspectorContributions?: InspectorContribution[];
  commands?: CommandDefinition[];
  objectActions?: ObjectActionDefinition[];
}
```

`WorkspaceContext` must expose only selection, book/universe identity, permissions, feature availability, and read models necessary for the view. It must not give a mode unrestricted write access to project files.

### 4.3 Six mode requirements

| Mode | Primary jobs | Foundation release | Later proposal |
| --- | --- | --- | --- |
| Develop | Explore possibilities and capture source material | Notes/research entry points, linked references, existing canvases where available | Alternatives, decisions, and promotion-to-canon workflow |
| World | Define and consult story knowledge | Codex object navigation and detail views where existing data supports them | Knowledge states, rules engine, relationship graph |
| Plan | Shape sequence and causality | Existing planning structures/timelines/threads where available | Synchronized alternative structures and richer narrative visualizations |
| Write | Draft and revise prose in place | Chapter/scene navigation and editor integration | Continuous chapter editing, custom scene collections |
| Revise | Find, organize, and resolve editorial work | Existing checks/suggestions and review entry points | Persistent editorial passes, comparisons, evidence-linked findings |
| Publish | Prepare deliverables | Existing export/manuscript-prep entry points | Edition profiles, live typesetting, Paged.js/EPUBCheck preflight after audit |

Nothing in the table asserts that a listed foundation feature is already available in the current UI. “Existing” means *candidate for reuse pending audit*.

## 5. Story-object and data architecture

### 5.1 Canonical versus derived data

> **Owner amendment 2026-11-28:** the database is canonical and Markdown is an export (and import) format, per [ADR 0004](../../decisions/0004-hosted-database-canonical.md). Read "Project Markdown files" in the table as the export form. Workspace state is per user (per account in shared and hosted modes), per [ADR 0007](../../decisions/0007-workspace-state-persistence.md).

| Data category | Source of truth | Examples | Rules |
| --- | --- | --- | --- |
| Narrative content | Project Markdown files | manuscript, notes, scene summaries | Human-readable, versionable, exportable; never replaced by UI state. |
| Structured author metadata | Portable sidecar Markdown/front matter or documented project files | IDs, titles, status, links, tags | Schema-versioned and backward compatible. |
| Derived data | Regenerable local index/cache | search index, graph projection, diagnostics cache | May be deleted/rebuilt without losing author intent. |
| Workspace state | Per-user local state, separate from narrative | open tabs, pane sizes, recent locations | Must not alter project content; allow reset/export where practical. |
| AI/analysis artifacts | Explicit project artifacts or local cache, depending on author choice | proposals, findings, prompts, evidence | Must identify source inputs, model/tool version, and approval state. |

### 5.2 Stable object identity

Every meaningful object shall have a stable ID independent of its display name and file path. Suggested form: `type:uuid` or a namespace-safe equivalent, persisted in documented metadata. Renaming or moving an item preserves its identity. IDs must not be generated from a mutable title alone.

Supported reference targets are expected to include books, chapters, scenes, characters, locations, Codex entries, world rules, notes, beats, timeline events, tasks, editorial findings, and research items. Exact schemas are **to validate** in the repository audit.

### 5.3 Reference behavior

- `@` invokes a searchable object picker in structured authoring surfaces.
- A reference stores an ID and renders a human label; resolving must tolerate a renamed target.
- In manuscript prose, semantic references are optional. Publication exports must omit editor-only markup unless an export profile explicitly asks for it.
- Preview, open-in-tab, pin, copy-link, reveal-in-explorer, and contextual actions are shared primitives.
- Broken references show a recoverable state and repair path; they must never silently relink to a same-named object.

### 5.4 Universe and series boundary

Books stay self-contained by default. Shared universe resources require explicit ownership and linkage:

- a book may **copy**, **reference**, or **inherit** a shared canon item; the selected relationship is visible;
- shared resource changes surface affected-book impact before apply;
- published canon snapshots can be pinned to prevent retroactive continuity changes;
- detaching a book preserves an exportable local copy or records an intentional reference, as chosen by the author.

Full inheritance semantics are a Phase 6 proposal, not a foundation dependency.

## 6. Interaction, safety, and accessibility contracts

### 6.1 Universal interaction grammar

| Input | Required default behavior |
| --- | --- |
| Single click | Select object; update inspector without destructive navigation. |
| Double click / Enter | Open primary editor or detail view. |
| Context menu | Show actions permitted for object and current state. |
| Drag | Move, organize, or connect only when supported; expose keyboard alternative. |
| Hover / focus | Offer nonessential supplementary information without obscuring primary work. |
| Space during navigation | Open quick preview where it does not conflict with text entry/accessibility. |
| `Ctrl/Cmd+K` | Command palette for actions, navigation, and search. |
| Back / Forward | Restore cross-mode working locations, including relevant tab, scroll, and selection state. |

Shortcuts must respect text editing, operating-system conventions, remapping where supported, screen readers, and keyboard-only users.

### 6.2 Saves, undo, and external changes

- Routine prose saves are automatic and visibly reported; save failure has clear recovery guidance.
- Text-edit undo is independent from structural-operation undo.
- Structural actions (move chapter, change relationship, delete object) are undoable where technically possible and otherwise require clear confirmation.
- Deletion defaults to recoverable removal, not irreversible destruction.
- Bulk actions show scope, affected objects, and a review/confirmation step.
- External Markdown changes are detected and reconciled; the product must never overwrite an external change silently.
- AI output is a proposal until the author approves its application.

### 6.3 Accessibility acceptance baseline

- Full keyboard completion of primary workflows and visible focus indication.
- Semantic names/roles for controls; inspector and panel changes announced appropriately.
- Text and non-text contrast meet the adopted accessibility target (minimum WCAG 2.1 AA unless a later standard is deliberately adopted).
- Density/theme settings do not reduce essential information below readable limits.
- Motion is restrained and honors reduced-motion preference.

## 7. Visual system requirements

The target is a **hybrid professional literary studio**, not a generic dark IDE and not a decorative word processor.

- Establish semantic design tokens for color, typography, spacing, borders, elevation, focus, status, and density; components consume tokens rather than hard-coded values.
- Ship light and dark themes together for the shared shell and all migrated core components.
- Typography favors sustained reading and editing. Manuscript typography is independent of application chrome typography and export typography.
- Use restrained visual hierarchy: meaningful status color, clear selected/active states, low-noise backgrounds, and compact but legible metadata.
- Components must support Focus, Standard, and Advanced layouts without breaking semantic order or keyboard flow.

## 8. AI collaboration requirements

AI is an optional collaboration layer, not a prerequisite to writing or a hidden controller of author data.

### 8.1 Required behavior

- Context composition is inspectable: the author can see what project items, excerpts, and instructions are supplied.
- Reusable AI profiles can define a role, constraints, tools, and review criteria.
- Findings cite source objects/excerpts where possible; uncertainty is expressed rather than fabricated as canon.
- Suggested edits, task creation, structural changes, and canon changes are proposals with an explicit author decision.
- Model/provider configuration, network use, retention, and estimated cost (where available) are visible before use.
- Local-only workflows remain viable if AI is unavailable, disabled, or offline.

### 8.2 Proposal contract

```ts
interface Proposal {
  id: string;
  kind: "text-edit" | "metadata-edit" | "finding" | "task" | "structural-change";
  targetRefs: StoryRef[];
  baseRevision: string; // protects against stale application
  rationale: string;
  evidenceRefs?: StoryRef[];
  generatedBy?: Provenance;
  status: "draft" | "pending" | "accepted" | "rejected" | "stale" | "superseded";
}
```

Applying a proposal must validate `baseRevision`, show a diff for authored text, and leave an audit trail that remains local/portable where practicable.

## 9. Extensibility platform

### 9.1 Extension model

Internal capabilities and future third-party extensions participate through the same contracts for tools, views, modes, commands, object actions, analyzers, importers/exporters, templates, themes, connectors, workflows, and AI profiles.

Initial implementation is declarative and internal. Author-configurable layouts, templates, and workflows precede a third-party executable SDK.

### 9.2 Extension safety rules

- Every extension declares identity, version, compatible platform range, contributions, storage needs, and permissions.
- Permissions are explicit and revocable: project read, scoped project write, filesystem access, network domains, external credentials, AI access, and background execution.
- A UI permission checkbox alone is not security. Executable extensions require an isolated runtime and enforcement architecture before release.
- Safe mode starts without third-party extensions.
- Removing or disabling an extension leaves projects readable; unknown extension metadata is preserved rather than destroyed.
- Contracts are versioned and deprecated with migration guidance.

## 10. Architecture contracts for engineering

### 10.1 Layering

```text
Presentation: shell, modes, panels, components, accessibility
Workspace platform: layout/session, tabs, commands, history, selection, notifications
Domain services: books, manuscript, Codex, plan, tasks, revision, export, proposals
Project adapter: Markdown/filesystem schema, versioning, validation, migrations
Derived services: local search, graph/index, diagnostics cache, optional AI connectors
```

Rules:

1. Presentation code does not write arbitrary project files.
2. Domain services do not depend on a specific mode, panel, or component.
3. Project adapters own schema validation, safe writes, and compatibility handling.
4. Derived services may be rebuilt from canonical data and never become required to open a book.
5. UI/workspace state is stored separately from story content.
6. Permissions are checked at the service boundary, not only hidden in the interface.

### 10.2 Registration and command contracts

- All commands use stable IDs, human labels, enablement conditions, shortcut metadata, telemetry-free local execution metadata, and undo/proposal semantics.
- Object actions declare supported object types, required capability/permission, and whether they mutate canonical content.
- Panels subscribe to selection through a shared selection service; selection updates must not cause hidden writes.
- Modes and extensions may contribute commands/panels but cannot circumvent save, validation, proposal, or permission policies.

### 10.3 State boundaries

| State | Location | Sharing expectation |
| --- | --- | --- |
| Story content / explicit metadata | portable project | author-controlled, versionable |
| Workspace layout and recent tabs | local per-user state | not required for project portability |
| Selection, hover, transient popovers | memory | never persisted as content |
| Search/graph/AI caches | regenerable local data | opt-in export only |
| Proposal/audit history | portable project artifact where useful | retained under author control |

## 11. Migration plan

### Phase 0 — Design and audit

Deliver high-fidelity designs and an interactive prototype; inventory the repository, project schemas, feature flags, tests, exports, desktop/web runtime boundaries, and all current entry points. Produce a feature-to-mode migration map with owners and rollback strategy.

**Exit:** usability review of core workflows; approved tokens/components/contracts; audited compatibility baseline; no production data changes.

### Phase 1 — Unified workspace foundation (P0)

Build the application shell, mode bar, tool rail, explorer framework, tabs, resizable/collapsible regions, inspector framework, command palette, layout persistence, and design system.

**Exit:** a book can open in the new shell, switch modes without lost work, restore basic session state, and use keyboard navigation/accessibility baseline.

### Phase 2 — Existing feature migration (P0)

Move audited existing capabilities into the new shell one capability at a time. Keep an explicit parity ledger: original route, replacement route, unsupported behavior, test coverage, migration status, and rollback owner.

Likely migration candidates — **must validate:** notes, canvas, research, Codex/worldbuilding, planning boards/structures/timelines/threads, scene editor/manuscript navigation, diagnostics/suggestions, exports, tasks, AI workshop, receipts/settings.

**Exit:** routine author workflows do not require returning to legacy navigation; existing projects open without content loss; parity gaps are visible and approved.

### Phase 3 — Connected story intelligence (P1)

Add stable references, cross-mode history, pins, shared selection, preview, structured links, and locally derived indexes. These capabilities must work without AI.

**Exit:** an author can navigate between linked scene, character, plan, and finding context with correct identity and safe failure behavior.

### Phase 4 — Advanced creative studios (P2)

Deepen mode-specific workflows: alternatives/decisions, knowledge states/rules/graphs, synchronized planning views, advanced writing collections, persistent editorial passes/comparison, and publishing preflight. Evaluate Harper, textlint, Paged.js, and EPUBCheck only after licensing, platform fit, packaging, performance, and offline behavior are reviewed.

### Phase 5 — AI collaboration platform (P2)

Unify current and new AI integrations around profiles, inspectable context, findings, proposals, evidence, approval, privacy, and provider configuration.

### Phase 6 — Connected universes (P2/P3)

Introduce explicit shared resource ownership, series/universe views, cross-book timelines, character development, canon snapshots, and impact analysis.

### Phase 7 — Extension ecosystem (P3)

Stabilize internal registration APIs, expose declarative author customization, release a versioned SDK, and only then enable isolated executable extensions.

## 12. Acceptance criteria

### Foundation and migration

- [ ] Opening an existing supported project does not rewrite canonical Markdown merely to display it in the new shell.
- [ ] A book opens with visible save/error state, explorer, primary view, and inspector; panels may be collapsed without losing content.
- [ ] A mode switch preserves unsaved editor content and restores its prior working location when returned to.
- [ ] Layout reset returns to a safe default without altering author content.
- [ ] Every migrated capability is listed in the parity ledger and has a regression test or a documented test plan.
- [ ] Legacy routes are not removed until parity, migration, and rollback criteria are accepted.

### Data integrity

- [ ] Rename/move preserves stable object references.
- [ ] Broken links are visible and repairable; no automatic name-based relink occurs.
- [ ] External file change conflicts are surfaced before overwrite.
- [ ] Failed saves never report success and provide recovery information.
- [ ] Structural operations have undo or an explicit irreversible-action confirmation.
- [ ] A project remains readable with derived indexes/caches removed.

### Interaction and accessibility

- [ ] Primary writing, navigating, opening, previewing, command-palette, and save-recovery workflows are keyboard-operable.
- [ ] Active selection, focus, mode, and save state are visually and programmatically discernible.
- [ ] Text-edit shortcuts do not conflict with global shortcuts while an editor has focus.
- [ ] Back/forward traverses mode changes and restores a meaningful prior location.

### AI and extensions

- [ ] AI is usable only after the author makes an explicit configuration/consent choice; the rest of the product remains functional without it.
- [ ] Every proposed AI change identifies target, rationale, base revision, and author decision state.
- [ ] An extension cannot perform an undeclared privileged action; this is verified at the enforcement boundary.
- [ ] Safe mode opens projects when third-party extensions are disabled or unavailable.

## 13. Limitations and unresolved decisions

1. No repository or live UI audit was performed for this specification. The API-level observations in §1.2 do not establish UI parity or current data schemas.
2. The exact Markdown/front-matter schema, identity format, conflict algorithm, editor technology, desktop runtime, and export architecture remain to be audited.
3. The 23 approved decisions establish product direction, not a delivery estimate, staffing plan, or commitment to every advanced capability.
4. “Dockable panels” means useful resizable/collapsible regions and saved layouts for the foundation; it does not commit the product to arbitrary freeform windowing.
5. Universe sharing and executable plugins are intentionally deferred because they have substantial portability, migration, security, and support implications.
6. AI capability must not be inferred from the currently connected API’s `cowriter` permission level; provider behavior, data retention, and UI workflows require independent verification.
7. Before production implementation, create a traceability matrix that links every requirement in this document to repository evidence, owner, target phase, tests, and a verified status.

## 14. Codex implementation guardrails

When Codex is asked to implement this specification, it must:

- inspect the repository and existing project fixtures before altering architecture or claiming feature parity;
- preserve canonical Markdown and make migrations reversible, versioned, and testable;
- avoid replacing working domain logic solely to fit a new component structure;
- deliver phases independently, with feature flags or safe rollout boundaries where appropriate;
- keep UI state separate from narrative data;
- require tests for migrations, reference integrity, save/conflict handling, permissions, accessibility, and no-AI/offline workflows;
- label unverified legacy capabilities and proposed features in implementation plans; and
- update this specification’s evidence/status sections after each completed audit or product decision.

## 15. Definition of success

The redesign succeeds when an author experiences StoryForgeHub as one calm, capable creative environment: prose stays central; planning and world knowledge are close at hand; transitions preserve context; every important change is safe and understandable; author-owned Markdown remains portable; and the platform can grow without fragmenting the story or compromising author control.
