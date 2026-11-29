# StoryForgeHub V2 — phased engineering implementation plan

**Audit target:** `https://github.com/crown-crabapple/StoryForgeHub`, branch `v2`  
**Audited commit:** `ecea1338bd5195ef410eddeeee0922ea903fd144` — *Merge pull request #43 from crown-crabapple/feat/story-engine-pipeline-ui* (2026-11-28 13:35:50 -06:00)  
**Audit date:** 2026-11-28  
**Scope:** engineering plan only; no production source was modified.

## Executive direction

Adopt the approved **platform-first evolutionary redesign**: establish a reusable workspace platform and migrate current capabilities into it in small, reversible releases. Do **not** rewrite the Markdown-first domain model, safe-write path, AI consent model, or plugin security boundary merely to change presentation.

The audit found a mature V2 monorepo, not a collection of prototypes. The best technical path is therefore:

1. Introduce a workspace registry, persisted workspace state, mode compositions, and a design-system extension on top of the existing React app.
2. Adapt the existing feature views into the six approved modes, preserving their current URLs during migration.
3. Add connected-story and advanced-studio capabilities only after the shell has proven it can host current features without data loss or accessibility regressions.
4. Expose extension points internally first; retain the current external-process, scoped-token plugin model until a separately designed isolation runtime is justified.

### Audit confidence and runtime limitation

| Evidence class | Meaning |
|---|---|
| **Verified** | Read directly from the audited commit. Paths and symbols below are source-grounded. |
| **Proposed** | A recommended contract, new file, or implementation sequence; it does not yet exist. |
| **Unverified at runtime** | The local interfaces at `http://127.0.0.1:4831` and `http://127.0.0.1:4840` both refused connections during this audit. No browser/runtime behavior was inferred from either. The README documents default server port `4317`. |

Dependencies were not installed in the audit checkout, so the repository-wide suite was not executed. The plan specifies the required test gates instead of reporting an unrun suite as passing.

## 1. Verified architecture inventory

### 1.1 Boundaries, storage, and migration constraints

| Concern | Verified implementation | Engineering consequence |
|---|---|---|
| Canonical data | Markdown folders plus front matter; format validator in `packages/format/src/`; filesystem repository in `packages/core/src/fs-repository.mjs`. | Existing books remain the source of truth. Workspace state must be separate from story content unless it is intentional, documented portable author data. |
| Safe writes | `packages/store/src/{store,atomic,journal,recover,trash}.mjs`; write composition in `packages/core/src/fs-writes.mjs`; recovery banner in `apps/web/src/App.jsx`. | All new persisted author data uses repository/store methods, base hashes, journaled writes, trash/undo semantics, and recovery coverage. No browser-side direct writes. |
| Index | Rebuildable SQLite projection in `packages/index/src/`; documented as disposable in `docs/compatibility.md`. | Do not make workspace state depend on index-only facts; index additions must rebuild safely. |
| Hosted direction | `packages/db/src/{document-store,migrate,materialize}.mjs`, ADR `docs/decisions/0004-hosted-database-canonical.md`. | New repository interfaces must work through `FileRepository`, not reach into filesystem details. Treat file/hosted parity as a design requirement. |
| API | Local API routing in `apps/server/src/{server,router,api-v1}.mjs`; client calls are in `apps/web/src/api.js`. | New UI data should arrive through additive API reads/writes; preserve API-v1's additive-only compatibility guarantee. |
| Shell | `AppShell`, `Workspace`, `ProjectNav`, `Inspector`, `RailSlot`, and `TopBar` under `apps/web/src/shell/`. | Reuse this groundwork; evolve it into a general workspace rather than adding a parallel shell. |
| Routing | Lightweight History API router in `apps/web/src/router.jsx`; route parser/tabs in `apps/web/src/routes.js`; composition in `apps/web/src/App.jsx`. | Preserve existing deep links and add mode routes as aliases/canonical redirects, not a breaking replacement. |
| Preferences | Layered preferences and layouts in `apps/web/src/prefs/`, `packages/core/src/config.mjs`, and contract `M07-J04`. | Per-user workspace layout belongs in the profile layer; book/library defaults obey the existing precedence model. |
| Security | Shared-mode gate/policy (`apps/server/src/shared-gate.mjs`, `policy.mjs`), plugin policy (`plugin-policy.mjs`), bearer-only `/api/v1`, and CSP/static protection. | Every new command/action must respect member roles, book scope, module gates, CSRF/origin checks, and plugin permissions. |

### 1.2 Current feature modules to reuse

| Approved studio destination | Reuse now | Main source anchors | Later refactor boundary |
|---|---|---|---|
| Develop | Notes, research, canvases, AI workspace docs/engine | `notes/`, `canvas/`, `workspace/`, `packages/core/src/fs-context.mjs` | Present the tools as a coherent ideation surface; do not duplicate their document formats. |
| World | Codex entries, labels, shared worlds | `codex/`, `world/`, `packages/core/src/fs-world.mjs` | Add object relationships/knowledge-state views as projections of existing objects. |
| Plan | Canvas, board, outline, threads, arcs, relationships, structures, clues, timeline | `canvas/plan/`, `planning/`, `planner/`, `timeline/`, `packages/core/src/fs-planner.mjs` | Consolidate view selection and inspector contributions; preserve individual planner endpoints. |
| Write | Chapter/editor, scene tree, focus, goals/timers/revisions | `chapter/`, `editor/`, `writing/`, `structure/` | Keep current offline queue, conflict, CodeMirror/Tiptap and scene safety behavior. |
| Revise | Suggestions, continuity, grammar, style, receipts, comments | `suggestions/`, `continuity/`, `grammar/`, `style/`, `receipts/`, `collab/` | Provide unified review queues; retain hunk decisions and evidence references. |
| Publish | Export, backup/restore, EPUB validation, book interior | `export/`, `interior/`, server `epub-*`, `interior-*`, `packages/export/` | Create a publish dashboard around existing exporters/preflight rather than replacing them. |
| Library / universe | Library, series, shared-world support and creation flows | `library/`, `packages/core/src/{library-host,create-book,create-series,move-book}.mjs` | Add an author-facing universe layer after cross-book rules and portability are specified. |

### 1.3 AI, suggestions, receipts, and extension facts

* **AI is already optional and preview-first.** `packages/ai/src/context.mjs` builds bounded context; `apps/server/src/ai-routes.mjs` handles it; `apps/web/src/ai/{AiContext,AiPanel,RewriteDialog,parts}.jsx` renders the workflow. `docs/privacy-ai.md` requires preview and explicit Send, and cloud confirmation.
* **Suggested edits already have an approval boundary.** `packages/suggestions/src/suggestion.mjs` creates/validates hunks; `packages/core/src/suggestions.mjs` creates and decides them; `apps/web/src/suggestions/{RailSuggestions,SuggestionReview,useSuggestionActions}.jsx` reviews them. New AI or analyzer findings must feed this protocol, not write prose directly.
* **Receipts are an existing integrity asset.** `packages/receipts/src/{receipt,verify,lineage,diff}.mjs`, `packages/core/src/receipts.mjs`, and `apps/web/src/receipts/RailReceipts.jsx` support chain verification and history. Use receipt references in the future Review mode and object activity UI.
* **Extensions are already deliberately process-isolated.** `packages/mcp/`, `apps/server/src/{plugin-policy,plugin-service,plugin-admin,mcp-route}.mjs`, `docs/plugins.md`, and `docs/contracts/M08-J02-extensions-api-webhooks.md` implement a versioned token/API model. A manifest does not execute code, and plugins cannot alter canonical prose outside explicit permitted domains or proposals.

## 2. Approved-decision traceability

The source conversation's final consolidated blueprint is normalized below into 23 decisions. “Coverage” says where the decision is implemented; it is not a claim that the full experience exists today.

| # | Approved decision | Plan phase(s) | Existing leverage / proposed outcome |
|---:|---|---|---|
| 1 | Hybrid adaptive workspace | 0–2 | Extend `shell/Workspace.jsx` into a persistent multi-mode host. |
| 2 | Horizontal mode bar + vertical tool rail | 1 | Replace book-tab primacy with registered modes/tools while retaining tab links as compatibility routes. |
| 3 | Tabs and dockable panels | 1–2 | Reuse resize/drawer primitives; add bounded tab/split/panel state, not an unrestricted window manager. |
| 4 | Layered project explorer | 1–2 | Generalize current manuscript `BookLayout`/rail and planner selectors into object-aware explorer providers. |
| 5 | Intelligent narrative inspector | 1–3 | Extend `shell/Inspector.jsx` and existing inspectors with contextual contributions. |
| 6 | Customizable creative modes | 1–2 | Add declarative mode/layout registry on top of existing profile layouts/modules. |
| 7 | Connected workspaces/context | 2–3 | Use stable object references, graph/index and existing context packs; no mandatory AI. |
| 8 | Develop studio | 2 | Compose notes, canvas, research and existing Workspace docs. |
| 9 | World studio | 2 | Compose Codex/shared-world/labels and relationship projections. |
| 10 | Plan studio | 2 | Compose planner/canvas/timeline rather than remaking their domain APIs. |
| 11 | Write studio | 2 | Make current manuscript editor the first fully migrated high-quality mode. |
| 12 | Revise studio | 2–4 | Consolidate continuity/style/grammar/suggestions/receipts queues. |
| 13 | Publish studio | 2–4 | Surface existing export/validation/interior as one workflow. |
| 14 | Integrated AI collaboration layer | 3–5 | Preserve consent/context preview; add profiles and evidence-linked proposals. |
| 15 | Professional literary visual identity | 0–1 | Evolve `theme/tokens.css`, `base.css`, existing Inter/Literata assets. |
| 16 | Progressive workspace customization | 1–2 | Extend documented profiles/layouts/shortcuts, retaining safe defaults. |
| 17 | Integrated author library | 0–2 | Refine `library/` and start flows; no change to book-folder ownership. |
| 18 | Connected universe/series studio | 3–6 | Build on shared worlds/series before introducing cross-book canon operations. |
| 19 | Adaptive creative launch | 0–2 | Enhance `library/StartFlows.jsx`, templates, and `create-book.mjs`. |
| 20 | Integrated creative progress | 2–3 | Reuse goals, sessions, insights and writing log; define cross-mode projections. |
| 21 | Unified object-centered interaction system | 1–3 | Introduce stable `StoryRef`, commands, previews, history, and contextual actions. |
| 22 | Integrated creative ecosystem | 1, 7 | Internal registry first, author-configurable content next, public SDK last. |
| 23 | Platform-first evolutionary redesign | all | Gate each release behind compatibility, migration, security, a11y, and rollback criteria. |

## 3. Target contracts (proposed)

These are deliberately small contracts. They are new work, and should first live as documented TypeScript-style JSDoc/JavaScript interfaces plus contract tests; the repository is presently ESM JavaScript.

### 3.1 Workspace registry

**Proposed:** `apps/web/src/platform/registry.js`, `mode-registry.js`, `command-registry.js`, and `panel-registry.js`.

```js
// Proposed client-only contract; no canonical story writes.
const mode = {
  id: 'write',                 // stable, URL-safe, never localized
  label: 'Write',
  order: 40,
  icon: 'pen',
  enabled: ({ moduleOn, book }) => true,
  route: ({ bookId }) => `/books/${encodeURIComponent(bookId)}/write`,
  render: ({ bookId, selection, workspace }) => ReactNode,
  explorer: { provider: 'manuscript' },
  inspector: { contributions: ['scene', 'writing-status', 'review'] },
  commands: ['scene.new', 'focus.toggle'],
};

const contribution = {
  id: 'continuity.findings',
  when: (selection) => selection?.kind === 'scene',
  priority: 40,
  render: (ctx) => ReactNode,
};
```

Rules: IDs are stable public-ish keys; registrations are pure import-time data; `enabled` is evaluated against existing module/role/book scope; a failed contribution is contained and shown as unavailable, not allowed to break the editor. Built-in features must use the same registry before extension exposure.

### 3.2 Object references and selection

**Proposed:** `packages/core/src/story-ref.mjs` and additive API serializers.

```js
// Logical identity; never expose an absolute filesystem path.
{ kind: 'scene'|'entry'|'thread'|'event'|'note'|'canvas'|'suggestion'|'receipt',
  bookId, id, section?: string, anchor?: { from?: number, to?: number, line?: number } }
```

Use current IDs and hashes from repository reads. `StoryRef` is a navigation/selection contract, not a new canonical object store. It must resolve to null safely after archive/delete, carry no untrusted rich HTML, and use `sha256`/base hashes where a mutation is subsequently requested.

### 3.3 Workspace state

**Proposed:** additive `workspace` area in the existing user profile, with optional portable book defaults in existing `preferences:` maps.

* Profile-only: active layout/mode, tabs, split ratios, hidden/pinned panels, recent object refs. It must not alter Markdown bytes.
* Book/library portable defaults: default mode/layout only when explicitly saved as author data, validated using the existing preference precedence rules.
* Schema version every persisted profile object; tolerate unknown fields; validate and fall back to safe defaults; bounded recent-tab history.
* Keep current `shell/save-state.js` behavior as a migration input; never overwrite user preferences on first run.

### 3.4 Commands, contextual actions, and proposals

**Proposed:** one command registry with `{id,label,shortcut,scope,isEnabled,run}` and one action registry keyed by `StoryRef.kind`.

Commands request existing API/domain operations; they never mutate files directly. Any prose, canonical Codex, or canon change created by AI/analyzer/extension remains a `storyforge.suggestion/v1` and requires the existing accept/decline flow. Commands must report permission/module/role reasons accessibly.

### 3.5 Mode routing and compatibility

Canonical new routes may use `/books/:bookId/:mode` (`develop`, `world`, `plan`, `write`, `revise`, `publish`) with query state for selected object. Current URLs such as `/books/:id`, `/plan`, `/codex`, `/timeline`, `/continuity`, `/notes`, `/insights`, `/tasks`, `/workspace`, `/style`, and `/interior` remain supported indefinitely through `routes.js` alias/redirect rules. Browser Back/Forward must restore selection without silently saving a layout.

### 3.6 Extension evolution

Keep the current manifest/token/API v1 model as the production extension boundary. Phase 7 can add a **declarative contribution manifest** for themes, templates, prompt profiles, custom modes built only from existing trusted panels, and workflow definitions. Do not load arbitrary in-process JavaScript from a library or third party. An executable SDK needs a dedicated ADR covering sandboxing, signing, capability transport, version negotiation, memory/network limits, crash containment, safe mode, and uninstall/data retention.

## 4. Delivery phases

### Phase 0 — baseline, prototype, and architecture decision record

**Goal:** remove design ambiguity without changing production behavior.

**Tasks**

1. Capture source-backed feature inventory and URL/API matrix from `routes.js`, `App.jsx`, `router.mjs`, and API-v1 docs; label unsupported design concepts as proposed.
2. Write ADRs for registry ownership, workspace persistence layer, `StoryRef`, route compatibility, and extension boundary. Update `docs/contracts/` instead of letting behavior live only in JSX.
3. Produce an isolated high-fidelity prototype using representative fixture data; it must not write fixture books or be packaged as the app shell.
4. Establish visual tokens: map existing `apps/web/src/theme/tokens.css`, `theme/base.css`, `styles.css`, and `responsive.css` to semantic tokens with light/dark/high-contrast coverage.
5. Record a baseline: URL deep-link checks, keyboard path, screenshots/manual a11y audit, initial bundle/test timing, and fixture-library hashes.

**Acceptance:** approved interactive prototype covers Library + all six modes, panel responsive states, focus, command palette, and light/dark/high-contrast. No runtime source behavior changes. Baseline artifact records that ports 4831/4840 were unavailable if still so.

### Phase 1 — workspace platform foundation (P0)

**Goal:** a persistent, accessible shell that can host existing pages without data migration.

**Implement**

* Introduce `platform/` registry and a `StudioShell` that composes existing `AppShell` and `Workspace`, rather than replacing their a11y primitives.
* Add fixed six-mode bar, tool rail, registered explorer/inspector slots, command palette, command registry, recent navigation, and bounded document tabs.
* Extend `PrefsContext`/profile persistence for workspace layout with migration from current `layout`/`shell/save-state.js` state.
* Add mode routes and legacy aliases in `routes.js`/`App.jsx`; direct legacy links enter an appropriate mode with the feature selected.
* Make every panel keyboard resizable, collapsible, responsive as the current drawer behavior, focus-restoring, and announced. Preserve focus mode and skip link.

**Reuse:** `shell/Workspace.jsx`, `PanelSeparator.jsx`, `useDrawer.js`, `ShortcutsContext.jsx`, `shortcuts/registry.js`, `ProjectNav.jsx`, `Inspector.jsx`, existing theme and preference machinery.

**Do not:** ship a fully arbitrary docking engine, replace the History API router, duplicate session/role checks, or write workspace layout into project Markdown by default.

**Dependencies:** Phase 0 ADRs and token map.

**Acceptance/tests:** all legacy routes resolve; Back/Forward works; an unsaved `SceneEditorPage` buffer survives panel/mode layout changes; no extra API write occurs when changing layout; keyboard-only panel/command-palette test; narrow/medium/wide visual tests; profile precedence and malformed-state recovery tests; existing `a11y-*.test.mjs`, shell tests, and `routes` tests stay green.

**Rollback:** mode bar feature flag/profile preference restores legacy project nav. Workspace state is ignored by older builds; no book migration.

### Phase 2 — migrate existing capabilities into six studios (P0/P1)

**Goal:** give authors the new everyday experience before expanding scope.

**Sequence**

1. **Write:** adapt `BookView`, manuscript explorer, chapter/scene editor, `writing/`, revision controls and scene inspector into the Write composition. This is the release-quality reference mode.
2. **Plan:** wrap `PlanningWorkspace`, `canvas/plan`, `planner/`, and `timeline/` under Plan. Use a shared selected `StoryRef` for scene/thread/event deep links.
3. **World:** wrap `CodexView`, `world/`, labels, and shared-world data; reuse `EntryInspector` as a contribution rather than making a second entry editor.
4. **Develop:** compose notes/research, canvases and the existing `workspace/` docs/engine; clearly distinguish author notes from AI-workspace outputs.
5. **Revise:** compose existing continuity, grammar, style, suggestions, comments, tasks, and receipt panels into review queues/filterable passes.
6. **Publish:** compose existing export/backup, EPUB checks, and interior preview. Preserve the current download/security paths.
7. Refine Library/StartFlows so choosing a book opens its remembered/safe default mode and templates are described as launch configurations, not data-model rewrites.

**Acceptance/tests:** every existing feature is reachable from its legacy and assigned mode URL; each migrated mode has explorer, content, and inspector at desktop and drawer behavior on narrow screens; role/module-off behavior is identical; write/review/publish smoke tests prove no affected data schema changed; every legacy deep link maps to the same object or a clear not-found state.

**Rollback:** keep current page components and aliases until two releases of successful compatibility tests. Per-mode routing can revert to its legacy component with no content conversion.

### Phase 3 — connected story intelligence (P1)

**Goal:** shared context and object-centered navigation that work without AI.

**Implement**

* Add `StoryRef` resolving/navigation and a central selection context in web code.
* Add object preview cards, link/backlink views, navigation history, related-object inspector contributions, and a cross-mode command search.
* Build projections from existing graph/index/continuity/planner data; defer expensive calculations and expose stale/loading state.
* Provide a reviewable “context basket” built from references. It feeds AI preview but is useful independently for exports/checks.
* Surface goals/sessions/insights as projections in modes, never as a competing canonical progress store.

**Data/API:** additive `GET` responses may return `ref`/`links` only after API-v1 compatibility review. Index can accelerate discovery but every action must resolve against repository data.

**Acceptance/tests:** deleted/archived/unavailable references fail safely; search/access is book-and-role scoped; same `StoryRef` opens equivalent content from every mode; index rebuild leaves data intact; no AI request from context-basket actions; performance tests cover a large fixture.

### Phase 4 — deepen creative studios (P2)

**Goal:** add advanced workflows only where the shared platform proved useful.

* Develop: alternative ideas/decisions and explicit promotion-to-canon proposals.
* World: relationship graph, world rules, knowledge states, and timeline-aware object projections.
* Plan: synchronized board/outline/timeline/arc views, alternative structure branches, and impact previews.
* Write: continuous chapter editing and saved scene collections; preserve scene-level conflict checks.
* Revise: named editorial passes, findings aggregation, comparison/review session state, and evidence links to receipts/suggestions.
* Publish: edition profiles, deterministic typesetting preview, preflight dashboard; retain `pagedjs`/EPUBCheck integrations already present rather than introducing them as new dependencies.

Each proposed canonical field/file must be optional/additive in format v1, documented in `docs/format.md`, validated in `packages/format`, and supported by explicit upgrade only if old data needs rewriting.

### Phase 5 — AI collaboration platform (P1/P2)

**Goal:** make AI capabilities coherent while preserving author control.

**Reuse and retain:** `packages/ai` provider profiles/keystore/transport/context store; `ai-routes.mjs`; `AiContext`; custom `_prompts` workflows; AI-level gates; AI activity and receipts.

**Add:** named reusable AI profiles, context composer using `StoryRef`, workflow run history, evidence-linked findings, model capability metadata, and proposal batch review. Provider configuration remains outside book files; prompt/context preview remains exact; cloud sends remain confirmable; cancellation discards incomplete output.

**Acceptance/tests:** no provider means no AI UI/network traffic; the preview byte-for-byte identifies sent sources; AI never auto-applies prose/canon changes; stale base hash rejects apply; secret redaction/secure storage tests pass; plugin/MCP AI level caps remain enforced; accessibility tests cover consent, streaming, errors, and review.

### Phase 6 — connected universe and series studio (P2/P3)

**Goal:** support cross-book canon without breaking portable independent books.

Start from verified series/shared-world support in `fs-world.mjs`, `create-series.mjs`, `move-book.mjs`, planner series views, and existing format rules. Specify a universe manifest as a new optional author-data root with stable IDs, book membership, shared entries, canon snapshot references, and inheritance/override semantics. No implicit relocation or rewriting of books.

Deliver cross-book navigator, shared identity views, series timelines, character arcs, impact analysis, and published-canon snapshots incrementally. Every cross-book change needs an affected-book preview and a reversible journaled transaction or proposal workflow.

**Acceptance:** standalone book export/backup remains portable; a missing universe root degrades to current behavior; permission filtering prevents a shared-mode member seeing inaccessible books through graph/search; move/detach/reconnect tests preserve IDs and report unresolved references; rollback is a metadata-only detach plus retained shared files.

### Phase 7 — extension ecosystem (P3)

**Goal:** expose stable platform capabilities only after they have survived internal use.

1. Internal built-ins use registry contracts (Phases 1–3).
2. Authors configure layouts, custom modes from trusted existing panels, templates, prompt profiles, and declarative workflows.
3. Version and document a declarative extension manifest; validate it with `packages/format` and retain existing grant consent.
4. Expand API/MCP only additively with scoped permissions and contract/golden tests.
5. Consider executable extension hosting only after a dedicated security/compatibility ADR and threat-model review. Preserve safe mode and external-process fallback.

**Acceptance:** removed/invalid declarative extension leaves books readable and workspace usable; grants never widen on upgrade; extension contributions cannot bypass roles/module gates/proposal review; API compatibility/golden manifest tests pass; no outbound traffic with no opted-in integration.

## 5. Test, quality, security, and accessibility gates

### Required automated layers

| Layer | Required tests / existing anchors |
|---|---|
| Pure contracts | Registry ordering/gating, route aliases, state migration, `StoryRef` resolution, command conflict handling. |
| Format/domain | `packages/format/test`, `packages/core/test`, `packages/manuscript/test`, `packages/store/test`; fixture hashes before/after UI-only migration. |
| API | `apps/server/test`, `packages/mcp/test`, plugin policy and API-v1 additive-shape/golden tests. |
| UI | Existing `apps/web/test/*.test.mjs`, expanded for modes, drawers, focus restoration, inspector contributions, legacy deep links, unsaved buffers, and all six compositions. |
| Data integrity | Suggestions/receipts tests (`packages/suggestions/test`, `packages/receipts/test`), journal interruption/recovery, base-hash conflicts, archive/restore, backup/restore. |
| Security | Existing policy/shared/plugin/AI tests plus role/book leakage matrix, CSP/static path checks, no-secret/log tests, zero-traffic tests. |
| A11y | `apps/web/test/a11y-{audit,check,styles}.test.mjs`; keyboard-only journeys, focus trap/return, skip link, dialog announcements, reduced motion, contrast for built-in themes, responsive drawer behavior. |
| Release | `npm ci && npm run build && npm run lint && npm test && npm run test:large && npm run ci` on clean supported environments, matching the repository’s documented CI command. |

### Security guardrails

* Keep web code confined to `/api`; maintain the documented layer rule and ESLint enforcement.
* Do not turn UI registration into executable plugin loading. Maintain bearer-only `/api/v1`, per-book grants, AI-level caps, proposal-only prose changes, and explicit author consent.
* No absolute project paths in new `StoryRef`, search, extension, or telemetry responses. Preserve existing containment and attachment allowlists.
* Treat all extension, AI, import, and Markdown-derived labels as untrusted display input; render text safely and reuse existing CSP/static policies.
* New outbound integrations must follow the existing tightly limited network boundary, user consent, destination validation, and zero-traffic test pattern.

### Accessibility baseline

Retain the current semantic landmark approach (`main`, `nav`, `aside`), skip link, keyboard separators, drawer Escape/focus behavior, and live announcements. New workspace UI must have visible focus, operable controls without pointer drag, meaningful labels/tooltips that are not the sole accessible name, non-color status signals, reduced-motion behavior, and no loss of editor cursor/focus when a panel changes.

## 6. Migration and rollback plan

1. **No format migration in Phases 0–2.** The shell/profile rollout changes user config only. Validate that project Markdown hashes remain unchanged.
2. **Version every new preference/config shape.** Read old values, write new values only after successful validation, retain unknown fields, and fall back rather than block app startup.
3. **Use opt-in/feature flags first.** Built-in workspace shell and each mode migration are independently switchable. A failed feature reverts to legacy pages, not an old application binary.
4. **Additive content only.** When Phase 4+ requires narrative metadata, use optional fields/files with format validation. If conversion is unavoidable, expose an explicit, idempotent command that creates a backup/trash/receipt and offers dry run.
5. **Do not migrate the index.** Follow the current compatibility policy: rebuild `.storyforge/index.sqlite`; do not store sole-authoritative workspace/canon facts there.
6. **Backup rehearsal before release.** Test a pre-release library through backup, upgrade, UI changes, restore into a clean folder, legacy route access, export, and downgrade/read-only behavior.
7. **Observe without telemetry.** Provide local diagnostic/report export and clear repair paths; honor the no mandatory telemetry guarantee.

## 7. Suggested implementation order and work packages

| Package | Depends on | Primary deliverable | Done when |
|---|---|---|---|
| WP-0: baseline/ADRs | none | contracts, route map, prototype acceptance | Design and technical contracts signed off. |
| WP-1: semantic tokens | WP-0 | token map + theme regression tests | Built-ins meet contrast and old pages retain layout. |
| WP-2: registry/state | WP-0 | mode/panel/command registry + versioned profile state | No Markdown changes; corrupt profile is recoverable. |
| WP-3: StudioShell | WP-1, WP-2 | mode bar, rail, inspector, tabs, palette | Keyboard/responsive/unsaved-buffer tests pass. |
| WP-4: Write migration | WP-3 | fully featured Write studio | Editor, conflicts, offline queue, review rail unchanged in behavior. |
| WP-5: Plan/World/Develop | WP-3, WP-4 | three composed studios | Legacy and new links resolve to same objects. |
| WP-6: Revise/Publish/Library | WP-3, WP-4 | remaining compositions + launch refinement | All existing tools reachable and secure. |
| WP-7: object intelligence | WP-5 | StoryRef/context basket/navigation | Works without AI and honors scope. |
| WP-8: advanced workflows | WP-7 | only validated new domain additions | Additive format/API and migration tests pass. |
| WP-9: AI platform | WP-7 | profiles/workflows/evidence proposals | Consent, secrets, and no-auto-write guarantees pass. |
| WP-10: universe | WP-7 | optional universe/series layer | Detach/export/shared-mode tests pass. |
| WP-11: extension SDK | WP-2, WP-7, WP-9 | declarative extension release | Security review and backward-compat tests pass. |

## 8. Release readiness checklist

Before each phase ships, confirm:

- [ ] All current and added tests pass on a clean clone; no unrun test is described as passing.
- [ ] Legacy URLs, exports, backup/restore, and existing book fixtures remain usable.
- [ ] The release changes no canonical files unless a documented explicit migration says it does.
- [ ] Role/module/plugin/AI-level checks are demonstrated for every new command and endpoint.
- [ ] Keyboard, screen-reader, contrast, reduced-motion, and narrow-screen paths have passed the defined acceptance journeys.
- [ ] Network behavior is opt-in and covered by zero-traffic tests.
- [ ] Rollback disables the new composition without data repair; release notes and compatibility notes describe any user-visible transition.

## Appendix A — paths most likely to change

**New (proposed):** `apps/web/src/platform/{registry,mode-registry,panel-registry,command-registry,StudioShell,selection}.js[x]`; tests beside them; ADR/contracts in `docs/decisions/` and `docs/contracts/`.

**Likely adaptations:** `apps/web/src/{App.jsx,routes.js,BookView.jsx,LibraryView.jsx,styles.css,responsive.css}`; `apps/web/src/shell/{AppShell,Workspace,ProjectNav,Inspector,TopBar}.jsx`; `apps/web/src/prefs/{PrefsContext,appearance,themes,ShortcutSettings}.jsx`; feature view entry points named in §1.2.

**Only if a phase needs durable domain additions:** `packages/format/src/{schema,preferences,world,links}.mjs`, `packages/core/src/{repository,fs-repository,fs-world,fs-context}.mjs`, `apps/server/src/{router,api-v1,plugin-policy}.mjs`, plus their contract tests. These are intentionally deferred; the workspace foundation should not need them.

## Appendix B — audit commands/results

* Branch/commit were read from a fresh single-branch clone of `v2`.
* Repository layout and source files were inspected with file inventory and source search; relevant manifests, README, compatibility, format/API/plugin/privacy/accessibility docs, routes, shell, repository, AI, suggestions, receipts, and plugin-policy modules were read.
* `127.0.0.1:4831/api/health` and `127.0.0.1:4840/api/health` returned connection refused.
* `node --version` reported `v24.18.0`; no `node_modules` directory existed in the checkout. Tests were therefore not run.

