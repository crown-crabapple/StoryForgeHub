# StoryForge v3 Phase 0: route, API and feature matrix

Source-backed inventory of what the `v3` worktree does today, mapped to the six v3 modes (Develop, World, Plan, Write, Revise, Publish) plus Project Home and the Library. Mode assignments follow [phased-engineering-plan.md](../phased-engineering-plan.md) section 1.2; the URL proposal follows section 3.5.

Read from: `apps/web/src/{routes.js,router.jsx,App.jsx,api.js}`, the web feature folders, `apps/server/src/{router.mjs,policy.mjs,server.mjs,shared-routes.mjs,shared-gate.mjs,oauth-routes.mjs,api-v1.mjs,plugin-policy.mjs}`, `packages/format/src/preferences.mjs`, `docs/api.md`, `docs/decisions/0004-hosted-database-canonical.md`.

## Evidence labels

| Label | Meaning |
|---|---|
| Verified | Read in source at the `file:line` given. |
| Partial | Part of the concept exists; the evidence says which part and what is missing. |
| Proposed | Not in code. A grep of `apps/`, `packages/*/src` found nothing for it (terms are named in Table 4). |

A cell in the "assigned v3 mode" column is the plan's assignment (section 1.2) unless it says otherwise. "Proposed URL" cells are always Proposed. Query names in them are copied from code where a code cite is given.

Mode URL proposal (plan 3.5): `/books/:bookId/:mode`, `mode` one of `develop world plan write revise publish`. Every current URL stays supported through `routes.js` alias rules (`redirectFor`, routes.js:47-52, is the existing mechanism).

## Table 1: client routes

Routing is hand-rolled: `parseRoute(pathname, search)` in routes.js:90-121 returns a route name, and `Routes()` in App.jsx:79-148 picks the view. `router.jsx` only supplies `useLocation`, `useNavigate` and `Link` (router.jsx:1-43). Module gating is in `routes.js` (`TAB_MODULES`, routes.js:23; `TAB_ANY_MODULES`, routes.js:28; `tabVisible`, routes.js:33-38). A tab whose module is off still resolves: App.jsx:114-123 renders "This feature is turned off".

| # | Path pattern | Component | Feature folder | Gate | Assigned v3 mode | Proposed URL + query | Source |
|---|---|---|---|---|---|---|---|
| 1 | `/` | `LibraryView` | `library/` (+ root `LibraryView.jsx`) | none | Library | `/` (unchanged) | routes.js:91; App.jsx:95 |
| 2 | `/settings` | `SettingsView` | `ai/` | none | unassigned: app settings, not book work | unchanged | routes.js:92; App.jsx:96 |
| 3 | `/settings/:section` (`appearance`, `ai`, `integrations`, `export`, `books`; `general` is `/settings`) | `SettingsView section=` | `ai/` | `integrations` and `export` tabs: owner-only in shared mode (ai/SettingsView.jsx:337-340); unknown section is not-found | unassigned: app settings | unchanged | routes.js:55-63, 94-95; App.jsx:96 |
| 4 | `/settings/members` | `MembersView` | `shared/` | tab shown only to role `owner` (ai/SettingsView.jsx:339; shared/MembersView.jsx:22, 63) | unassigned: shared-mode admin | unchanged | routes.js:93; App.jsx:97 |
| 5 | `/books/:id/settings` | `BookSettingsView section="general"` | `prefs/` | none | unassigned: per-book settings (Project Home candidate) | `/books/:id/settings` (unchanged; not a mode) | routes.js:96-101; App.jsx:98-101 |
| 6 | `/books/:id/settings/:section` (`checks`, `ai`) | `BookSettingsView` | `prefs/` | unknown section is not-found (routes.js:98) | unassigned: per-book settings | unchanged | routes.js:66-70, 98; App.jsx:98-101 |
| 7 | `/books/:id` (`?scene=`, `?file=`, `?view=`, `?status=`) | `BookView` | root `BookView.jsx`; `chapter/`, `editor/`, `structure/`, `writing/`; also `planning/` and `reading/` through `?view=` | none | Write (manuscript); `?view=board\|outline\|threads` is `planning/`, which the plan assigns to Plan; `?view=read` is `reading/` | `/books/:id/write?scene=<id>`; `?file=` and `?view=source` carried over. Board, Outline, Threads: `/books/:id/plan` (Proposed; see Gaps) | routes.js:113-116; App.jsx:102-104; BookView.jsx:181 (`parseView`), 240-258 (planning render), 264 (`?view=source`); planning/model.js:53-58 |
| 8 | `/books/:id/plan` (`?canvas=`, `?view=flow\|arcs\|structure\|synopsis\|clues`, `?node=`, `?link=`, `?arc=`, `?relationship=`, `?structure=`, `?clue=`, `?branch=`, `?mode=list\|graph\|relationships`, `?filter=unlinked`, `?select=`) | `CanvasView` (canvas page with the Planner inside) | `canvas/`, `canvas/plan/`, `planner/` | module `planner` or `board` (any one keeps it on) | Plan per 1.2 for `canvas/plan`, `planner/`; `canvas/` itself is Develop per 1.2 (see Gaps) | `/books/:id/plan` (same path and query) | routes.js:6, 28; App.jsx:127; canvas/model.js:13-14; planner/model.js:24-35, 52, 78; canvas/plan/deepLink.js:21-30 |
| 9 | `/books/:id/codex` (`?type=`, `?entry=`) | `CodexView` | `codex/`, `world/` | none | World | `/books/:id/world?type=&entry=` | routes.js:7; App.jsx:132; codex/model.js:53-55 |
| 10 | `/books/:id/places` (`?entry=`) | `CodexView places` (the Codex locked to type `location`) | `codex/` | none | World | `/books/:id/world` with a place filter (Proposed; query name not in code) | routes.js:10; App.jsx:132; codex/CodexView.jsx:25, 69 |
| 11 | `/books/:id/timeline` (`?event=`, `?order=book\|story`) | `TimelineView` | `timeline/` | module `timeline` | Plan | `/books/:id/plan` with a timeline view (Proposed; `?order=` and `?event=` exist) | routes.js:8, 23; App.jsx:124; timeline/model.js:22-23 |
| 12 | `/books/:id/continuity` (`?finding=`, `?suggestion=`, `?family=`) | `ContinuityView` | `continuity/` | module `continuity` | Revise | `/books/:id/revise?finding=&suggestion=&family=` | routes.js:9, 23; App.jsx:125; continuity/model.js:86-87 |
| 13 | `/books/:id/notes` (`?section=`, `?tag=`, `?note=`) | `NotesView` | `notes/` | module `research` | Develop | `/books/:id/develop?section=&tag=&note=` | routes.js:11, 23; App.jsx:126; notes/model.js:30-32 |
| 14 | `/books/:id/insights` (`?cell=`) | `InsightsView` | `insights/` | module `insights` | unassigned: plan 1.2 does not list Insights; Project Home candidate | `/books/:id` Project Home (Proposed) | routes.js:16, 23; App.jsx:128; insights/model.js:18 |
| 15 | `/books/:id/tasks` (`?task=`, `?status=`, `?select=`, `?notice=`) | `TasksView` | `tasks/` | module `tasks` | Revise | `/books/:id/revise?task=&status=` | routes.js:17, 23; App.jsx:129; tasks/model.js:34-36, 70, 76 |
| 16 | `/books/:id/workspace` (`?section=`, `?chapter=`, `?part=`) | `WorkspaceView` | `workspace/` | module `workspace` | Develop | `/books/:id/develop?section=&chapter=&part=` | routes.js:18, 23; App.jsx:130; workspace/model.js:40-42; workspace/WorkspaceView.jsx:52 |
| 17 | `/books/:id/style` (`?group=chapter`, `?at=`) | `StyleChecksView` | `style/` | no module (routes.js:14, 19) | Revise | `/books/:id/revise?group=&at=` | routes.js:19; App.jsx:131; style/model.js:30, 43 |
| 18 | `/books/:id/interior` | `InteriorView` | `interior/` | none in routes.js; the page's reads are member-only, never a share link (policy.mjs:111) | Publish | `/books/:id/publish` | routes.js:117; App.jsx:105-109 |
| 19 | `/books/:id/canvas` (old address) | redirects to row 8, search kept | `canvas/` | as row 8 | as row 8 | already an alias; keep | routes.js:41, 47-52, 119; App.jsx:85-91 |
| 20 | anything else | "Not found" page | none | none | unassigned: error page | unchanged | routes.js:95, 98, 106, 120; App.jsx:133-142 |
| 21 | `/oauth/authorize` | `OAuthConsentPage`, shown without the app shell | `integrations/` | owner only in shared mode (`oauth-approve` is class `admin`, policy.mjs:63) | unassigned: sign-in for AI apps | unchanged (server-owned path) | App.jsx:39, 179, 192 |
| 22 | `/setup` | `SetupPage` | `shared/` | shared mode, signed out | unassigned: accounts | unchanged | App.jsx:193 |
| 23 | `/invite` | `InvitePage` | `shared/` | shared mode, signed out | unassigned: accounts | unchanged | App.jsx:194 |
| 24 | `/s` | `ShareEntry` (read-only share link) | `shared/` | shared mode, signed out | unassigned: accounts | unchanged | App.jsx:195 |
| 25 | any path while signed out in shared mode | `LoginPage` | `shared/` | shared mode | unassigned: accounts | unchanged | App.jsx:196 |
| 26 | any path in a share session | `ShareReader` (not the app shell) | `shared/` | share session | unassigned; Write/read-only candidate | unchanged | App.jsx:180-189 |

Notes on Table 1:

- Rows 1 to 20 are everything `parseRoute` can return: `library`, `settings`, `members`, `bookSettings`, `book`, `tab` (ten tab keys: `plan codex timeline continuity places notes insights tasks workspace style`), `interior`, `notfound` (routes.js:88). That is 20 URL patterns. Rows 21 to 26 are the session-level pages in `SessionGate` (App.jsx:175-197).
- `PROJECT_TABS` (routes.js:4-12) and `MORE_TABS` (routes.js:15-20) are the tab lists the nav renders; `tabHref` (routes.js:80-83) builds their URLs.
- The `view` query name means different things on different routes: `planning/` on `/books/:id` (BookView.jsx:181), `planner/` and `canvas/plan` on `/plan` (planner/model.js:27; deepLink.js:27, 30), `source` on `/books/:id` (BookView.jsx:264). A single `/books/:id/:mode?view=` scheme needs these disambiguated.
- Plan 3.5 lists the URLs that must stay supported but omits `/places`, `/canvas` (already an alias), `/settings/*` and `/books/:id/settings/*`. All of them are live routes today.

## Table 2: server HTTP endpoints

`handleApi` (router.mjs:48) answers `GET /api/...`. `matchWriteRoute` (router.mjs:698) names the guarded non-GET routes and `handleWrite` (router.mjs:1140) runs them. Anything else non-GET is 405 (router.mjs:693).

Gate columns, read from code:

- Class (`read`, `export`, `comment`, `suggest`, `write`, `ai`, `admin`, `auth`, `public`) comes from `classifyRead` (policy.mjs:85) and `WRITE_CLASSES` (policy.mjs:15). It applies in shared mode only; personal mode never consults it (policy.mjs:1-2). Rank: viewer 1, reviewer 2, editor 3, owner 4 (policy.mjs:11-12).
- Module is `moduleOfRoute` (packages/format/src/preferences.mjs:428-442). A write whose module is off returns 403 `MODULE_OFF` before anything runs (router.mjs:1145; `checkModule`, apps/server/src/preferences.mjs:88, the refusal body at :81). Reads are not module-gated (router.mjs:336, 346, 348 comments).
- Every non-GET needs the `x-storyforge: 1` header (api.js:44, 63, 80; security.mjs:31-50).
- Hosted vs file: see "Hosted vs file" below. No route in this table is hosted-only except the `database` field of `GET /api/status`; `POST /api/library/open` is refused in database mode.
- Consumer: the web feature folder that builds the URL (found by grepping the path literal in `apps/web/src`; `api.js` itself only has the generic `useApi`, `postJson`, `putJson`, `deleteJson`, api.js:16, 41, 60, 79). "api-v1" means API v1 reaches the same repository operation (docs/api.md). MCP tools call `/api/v1` (packages/mcp/src/tools.mjs).

### 2a. Reads (`GET`)

| Method | Path | R/W | Auth / gate (policy.mjs class) | Mode | Consumer | Source |
|---|---|---|---|---|---|---|
| GET | `/api/health` | read | public | unassigned: system probe | none in apps/web/src (no literal found); ops | router.mjs:56 |
| GET | `/api/recover/last` | read | admin | unassigned: system | App.jsx:43 RecoverBanner | router.mjs:60 |
| GET | `/api/status` | read | read | unassigned: system (hosted adds `database` field, line 73) | status.jsx, shell, library | router.mjs:63 |
| GET | `/api/ai/profiles` | read | admin | Settings (no mode) | ai (SettingsView) | router.mjs:78 |
| GET | `/api/tools` | read | admin | Settings (no mode; feeds Publish) | prefs | router.mjs:80 |
| GET | `/api/tools/status` | read | admin | Settings (no mode; feeds Publish) | prefs | router.mjs:81 |
| GET | `/api/search?q=&book=&kinds=&limit=` | read | read | cross-mode (shell search) | SearchBox, codex, library, notes | router.mjs:82 |
| GET | `/api/plugins` | read | admin | Settings (no mode) | integrations (PluginsPanel) | router.mjs:84 |
| GET | `/api/webhooks` | read | admin | Settings (no mode) | integrations (WebhooksPanel) | router.mjs:84 |
| GET | `/api/index/status` | read | read | unassigned: system | App.jsx / IndexStatus.jsx (literal `api/index` in root files) | router.mjs:85 |
| GET | `/api/library` | read | read | Library | library, prefs, export | router.mjs:88 |
| GET | `/api/library/recent` | read | admin | Library | library (OpenFolderDialog); 501 without a library host (router.mjs:92) | router.mjs:91 |
| GET | `/api/preferences` | read | read | Settings (no mode); read by every mode (modules) | prefs, editor, export, interior, style, workspace | router.mjs:96 |
| GET | `/api/prompts` | read | read | Settings (no mode) | prefs (PromptRunner) | router.mjs:97 |
| GET | `/api/templates` | read | read | Library | library (NewBookDialog) | router.mjs:98 |
| GET | `/api/books` | read | read | Library | App.jsx:83, library, shell BookSwitcher | router.mjs:102 |
| GET | `/api/books/:b` | read | read (share link may read) | Project Home (proposed) / Write | BookView, shell, every view | router.mjs:103 |
| GET | `/api/books/:b/checks/style/dismissals` | read | read | Revise | style, editor | router.mjs:108 |
| GET | `/api/books/:b/checks/style/scans/:scanId` | read | read | Revise | style (in-memory scan status) | router.mjs:109 |
| GET | `/api/books/:b/cover` | read | read (share link may read) | Publish (also Library cards) | library (CoverCard), ai (CoverDrafts) | router.mjs:110 |
| GET | `/api/books/:b/export?format=` | read | export | Publish | export (ExportDialog); api-v1 export-check (docs/api.md:121) | router.mjs:111 |
| GET | `/api/books/:b/export/validations/:id` | read | read | Publish | export (ValidationPanel); in-memory job | router.mjs:113 |
| GET | `/api/books/:b/export/validations/:id/file` | read | read | Publish | export (ValidationPanel) | router.mjs:114 |
| GET | `/api/books/:b/export/validations/:id/report` | read | read | Publish | export (ValidationPanel) | router.mjs:114 |
| GET | `/api/books/:b/export/planning` | read | read | Publish (Plan data) | export (BookActions) | router.mjs:115 |
| GET | `/api/books/:b/interior/fingerprint` | read | read | Publish | interior (requests.js builds the URL) | router.mjs:117 |
| GET | `/api/books/:b/interior/snapshots/:id/preview.html` | read | read | Publish | interior (preview frame) | router.mjs:118 |
| GET | `/api/books/:b/backup` | read | admin | Publish (backup, plan 1.2) | export (BackupDialog), library | router.mjs:119 |
| GET | `/api/books/:b/diagnostics` | read | read | cross-mode (Project Home attention, proposed) | shell, codex, editor, export, timeline | router.mjs:120 |
| GET | `/api/books/:b/ai-activity` | read | read | Revise (provenance); shown in insights and workspace | insights (AiActivityPanel), workspace | router.mjs:124 |
| GET | `/api/books/:b/continuity` | read | read | Revise | continuity, tasks, workspace, insights | router.mjs:129 |
| GET | `/api/books/:b/continuity/settings` | read | read | Revise | continuity (ContinuitySettings) | router.mjs:137 |
| GET | `/api/books/:b/continuity/context` | read | read | Revise | continuity (ShowBoth) | router.mjs:142 |
| GET | `/api/books/:b/suggestions` | read | read | Revise | suggestions, editor, workspace | router.mjs:151 |
| GET | `/api/books/:b/suggestions/:id` | read | read | Revise | suggestions (SuggestionReview) | router.mjs:157 |
| GET | `/api/books/:b/comments` | read | read | Revise | collab (RailComments), editor, reading | router.mjs:162 |
| GET | `/api/books/:b/presence?scene=` | read | read | Revise | collab (Presence), codex (PresenceBars) | router.mjs:168 |
| GET | `/api/books/:b/receipts?scene=` | read | read | Revise | receipts (RailReceipts) | router.mjs:174 |
| GET | `/api/books/:b/receipts/blame` | read | read | Revise | receipts | router.mjs:180 |
| GET | `/api/books/:b/receipts/verify` | read | read | Revise | receipts | router.mjs:189 |
| GET | `/api/books/:b/repair/plan` | read | admin | Write (structure) | RepairDialog.jsx, structure | router.mjs:193 |
| GET | `/api/books/:b/raw?path=` | read | read | Write (raw editor) | editor (RawEditor), many views via file links | router.mjs:197 |
| GET | `/api/books/:b/objects?kinds=` | read | read | cross-mode (link pickers) | editor, codex, notes, planning, timeline, world | router.mjs:203 |
| GET | `/api/books/:b/scenes/:id` | read | read (share link may read) | Write | editor, chapter, canvas/plan, planner | router.mjs:213 |
| GET | `/api/books/:b/scenes/:id/revisions` | read | read | Write | writing (Revisions), editor | router.mjs:218 |
| GET | `/api/books/:b/scenes/:id/revisions/:file` | read | read | Write | writing (Revisions) | router.mjs:222 |
| GET | `/api/books/:b/activity?days=` | read | read | Write (goals, timers); Project Home (proposed) | writing, insights, workspace | router.mjs:226 |
| GET | `/api/books/:b/insights` | read | read | unassigned in plan 1.2 (Insights dashboard; Project Home candidate) | insights (InsightsView) | router.mjs:235 |
| GET | `/api/books/:b/goals` | read | read | Write / Project Home (proposed) | insights (GoalsPanel) | router.mjs:239 |
| GET | `/api/books/:b/tasks` | read | read | Revise | tasks; api-v1 GET tasks | router.mjs:243 |
| GET | `/api/books/:b/ledger` | read | read | World (data) / Develop (UI in workspace/) | workspace, integrations; api-v1 | router.mjs:255 |
| GET | `/api/books/:b/cast` | read | read | World / Develop (UI in workspace/) | workspace, continuity; api-v1 | router.mjs:259 |
| GET | `/api/books/:b/knowledge?character=&at=` | read | read | World / Develop (UI in workspace/) | continuity, workspace; api-v1 | router.mjs:265 |
| GET | `/api/books/:b/state-events` | read | read | World / Develop (UI in workspace/) | workspace; api-v1 | router.mjs:274 |
| GET | `/api/books/:b/context?chapter=&budget=` | read | read | Develop (AI workspace) | ai, workspace; api-v1; MCP codex_get_context | router.mjs:281 |
| GET | `/api/books/:b/tasks/:id` | read | read | Revise | tasks; api-v1 | router.mjs:287 |
| GET | `/api/books/:b/entries/:id` | read | read | World | codex; api-v1 GET entries/:id | router.mjs:291 |
| GET | `/api/books/:b/entries/:id/image` | read | read | World | codex (CodexCard) | router.mjs:295 |
| GET | `/api/books/:b/threads` | read | read | Plan | planning (ThreadsView); api-v1 GET threads | router.mjs:297 |
| GET | `/api/books/:b/threads/:id` | read | read | Plan | planning (ThreadInspector) | router.mjs:301 |
| GET | `/api/books/:b/timeline` | read | read | Plan | timeline; api-v1 GET events | router.mjs:306 |
| GET | `/api/books/:b/events/:id` | read | read | Plan | timeline (EventBodyEditor) | router.mjs:310 |
| GET | `/api/books/:b/notes` | read | read | Develop | notes | router.mjs:314 |
| GET | `/api/books/:b/notes/:id` | read | read | Develop | notes | router.mjs:318 |
| GET | `/api/books/:b/scene-notes` | read | read | Develop (notes) / Write (scene notes margin) | chapter (NotesMargin), notes | router.mjs:322 |
| GET | `/api/books/:b/attachments?path=` | read | read | Develop | notes, canvas | router.mjs:326 |
| GET | `/api/books/:b/canvases` | read | read | Conflict: Develop (plan 1.2) vs Plan (Plan tab) | canvas, canvas/plan; api-v1 | router.mjs:328 |
| GET | `/api/books/:b/canvases/:slug` | read | read | Conflict: Develop vs Plan | canvas; api-v1 | router.mjs:332 |
| GET | `/api/books/:b/workspace/docs[?path=]` | read | read | Develop | workspace; api-v1 | router.mjs:337 |
| GET | `/api/books/:b/engine` | read | read | Develop | workspace (EngineSection) | router.mjs:347 |
| GET | `/api/books/:b/links` | read | read | Plan | planner, canvas/plan; api-v1 plan/links | router.mjs:349 |
| GET | `/api/books/:b/links/:slug` | read | read | Plan | planner | router.mjs:353 |
| GET | `/api/books/:b/scene-plans/:sceneId` | read | read | Plan | planner (ScenePlanSection), canvas/plan | router.mjs:357 |
| GET | `/api/books/:b/flow` | read | read | Plan | planner, canvas/plan | router.mjs:361 |
| GET | `/api/books/:b/story-plan` | read | read | Plan | canvas/plan, planner | router.mjs:366 |
| GET | `/api/books/:b/plan-overview` | read | read | Plan | planner (OverviewView), canvas/plan | router.mjs:370 |
| GET | `/api/books/:b/arcs` | read | read | Plan | planner (ArcsView) | router.mjs:375 |
| GET | `/api/books/:b/arcs/:slug` | read | read | Plan | planner | router.mjs:379 |
| GET | `/api/books/:b/structure-templates` | read | read | Plan | planner (BeatSheetEditor) | router.mjs:384 |
| GET | `/api/books/:b/structures` | read | read | Plan | planner, canvas/plan | router.mjs:385 |
| GET | `/api/books/:b/structures/:slug` | read | read | Plan | planner | router.mjs:389 |
| GET | `/api/books/:b/relationships` | read | read | Plan (graph view also proposed for World) | planner (RelationshipGraph), codex | router.mjs:394 |
| GET | `/api/books/:b/relationships/:slug` | read | read | Plan | planner | router.mjs:398 |
| GET | `/api/books/:b/synopses` | read | read | Plan | planner (SynopsisView) | router.mjs:403 |
| GET | `/api/books/:b/synopses/:slug` | read | read | Plan | planner | router.mjs:407 |
| GET | `/api/books/:b/synopses/:slug/extract` | read | read | Plan | planner | router.mjs:411 |
| GET | `/api/books/:b/clues` | read | read | Plan | planner (ClueView) | router.mjs:416 |
| GET | `/api/books/:b/clues/:slug` | read | read | Plan | planner | router.mjs:420 |
| GET | `/api/books/:b/series-plan` | read | read | Plan (series view) | canvas (CanvasView), planner (SeriesSection) | router.mjs:424 |
| GET | `/api/books/:b/plan-badges` | read | read | Plan | planning (badges for Board, Outline, Matrix) | router.mjs:428 |
| GET | `/api/books/:b/ai/status` | read | read | cross-mode (AI panel) | ai | router.mjs:433 |
| GET | `/api/books/:b/ai/cover` | read | read | Publish | ai (CoverDrafts) | router.mjs:433 |
| GET | `/api/books/:b/ai/cover-draft` | read | read | Publish | ai (CoverDrafts) | router.mjs:433 |
| GET | `/api/books/:b/ai/stream` | read | ai | cross-mode (Write rewrite) | ai (useExchange) | router.mjs:433 |
| GET | `/api/books/:b/graph?node=&kinds=` | read | read | World | planner, editor; api-v1 GET graph | router.mjs:434 |
| GET | `/api/books/:b/codex/types` | read | read | World | codex, world; api-v1 | router.mjs:445 |
| GET | `/api/books/:b/codex/entries` | read | read | World | codex, world; api-v1 GET entries | router.mjs:449 |
| GET | `/api/books/:b/labels` | read | read | World | world (LabelManager), codex | router.mjs:454 |
| GET | `/api/books/:b/link-targets` | read | read | World / cross-mode (link picker) | codex, editor, world | router.mjs:458 |
| GET | `/api/books/:b/backlinks/:id` | read | read | World | no literal found in apps/web/src (consumer unclear) | router.mjs:462 |
| GET | `/api/books/:b/mentions?entry=&scene=` | read | read | World | codex | router.mjs:465 |

### 2b. Writes (`POST`, `PUT`, `DELETE`)

Rows are in the order of `matchWriteRoute`. `ai-context`, `ai-send`, `ai-apply`, `ai-discard` are one `includes` line (router.mjs:748) and appear as four rows. `entry-restore` and `event-restore` each have two routes (collection and item) and appear twice.

| Method | Path | R/W | Auth / gate (policy.mjs class; module) | Mode | Consumer | Source |
|---|---|---|---|---|---|---|
| PUT | `/api/tools` | write | admin | Settings (no mode; EPUBCheck paths feed Publish) | prefs | router.mjs:705 (`tools-save`) |
| POST | `/api/recover` | write | admin | unassigned: system | App.jsx RecoverBanner, shell | router.mjs:706 (`recover`) |
| POST | `/api/index/rebuild` | write | write | unassigned: system | App.jsx RecoverBanner, shell | router.mjs:707 (`index-rebuild`) |
| POST | `/api/books` | write | admin | Library | library, export (RestoreDialog), prefs, world (SaveAsTemplateDialog) | router.mjs:708 (`book-create`) |
| POST | `/api/series` | write | admin | Library | library, export (RestoreDialog), prefs, world (SaveAsTemplateDialog) | router.mjs:709 (`series-create`) |
| POST | `/api/library/open` | write | admin | Library | library, export (RestoreDialog), prefs, world (SaveAsTemplateDialog) | router.mjs:710 (`library-open`) |
| POST | `/api/library/recent/remove` | write | admin | Library | library, export (RestoreDialog), prefs, world (SaveAsTemplateDialog) | router.mjs:711 (`recent-remove`) |
| POST | `/api/library/restore` | write | admin | Library | library, export (RestoreDialog), prefs, world (SaveAsTemplateDialog) | router.mjs:712 (`backup-restore`) |
| POST | `/api/ai/profiles` | write | admin | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:715 (`ai-profile-create`) |
| PUT | `/api/ai/profiles/:profileId` | write | admin | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:716 (`ai-profile-update`) |
| DELETE | `/api/ai/profiles/:profileId` | write | admin | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:717 (`ai-profile-delete`) |
| POST | `/api/ai/profiles/:profileId/test` | write | admin; module `ai` | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:718 (`ai-profile-test`) |
| POST | `/api/ai/profiles/:profileId/discover` | write | admin; module `ai` | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:720 (`ai-profile-discover`) |
| POST | `/api/ai/profiles/:profileId/secure` | write | admin | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:721 (`ai-profile-secure`) |
| PUT | `/api/profile` | write | admin | Settings (no mode) | prefs | router.mjs:725 (`profile-save`) |
| POST | `/api/profile/switch` | write | admin | Settings (no mode) | prefs | router.mjs:726 (`profile-switch`) |
| DELETE | `/api/profiles/:name` | write | admin | Settings (no mode) | prefs | router.mjs:727 (`profile-delete`) |
| POST | `/api/oauth/approve` | write | admin | Settings (no mode) | integrations | router.mjs:730 (`oauth-approve`) |
| POST | `/api/oauth/deny` | write | admin | Settings (no mode) | integrations | router.mjs:731 (`oauth-deny`) |
| POST | `/api/plugins/grants` | write | admin | Settings (no mode) | integrations | router.mjs:735 (`plugin-grant`) |
| DELETE | `/api/plugins/grants/:tokenId` | write | admin | Settings (no mode) | integrations | router.mjs:736 (`plugin-revoke`) |
| POST | `/api/webhooks` | write | admin | Settings (no mode) | integrations | router.mjs:740 (`webhook-create`) |
| DELETE | `/api/webhooks/:webhookId` | write | admin | Settings (no mode) | integrations | router.mjs:741 (`webhook-revoke`) |
| PUT | `/api/books/:b/ai/profile` | write | admin | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:746 (`ai-book-profile`) |
| PUT | `/api/books/:b/ai/records` | write | admin | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:747 (`ai-records`) |
| POST | `/api/books/:b/ai/context` | write | ai; module `ai` | cross-mode (Write, Develop) | ai (AiPanel, RewriteDialog) | router.mjs:748 (`ai-context`) |
| POST | `/api/books/:b/ai/send` | write | ai; module `ai` | cross-mode (Write, Develop) | ai (AiPanel, RewriteDialog) | router.mjs:748 (`ai-send`) |
| POST | `/api/books/:b/ai/apply` | write | ai; module `ai` | cross-mode (Write, Develop) | ai (AiPanel, RewriteDialog) | router.mjs:748 (`ai-apply`) |
| POST | `/api/books/:b/ai/discard` | write | ai; module `ai` | cross-mode (Write, Develop) | ai (AiPanel, RewriteDialog) | router.mjs:748 (`ai-discard`) |
| POST | `/api/books/:b/ai/cancel` | write | ai; module `ai` | cross-mode (Write, Develop) | ai (AiPanel, RewriteDialog) | router.mjs:750 (`ai-cancel`) |
| POST | `/api/books/:b/ai/cover-generate` | write | ai; module `ai` | Publish | ai (CoverDrafts) | router.mjs:751 (`ai-cover-generate`) |
| POST | `/api/books/:b/ai/cover-use` | write | write; module `ai` | Publish | ai (CoverDrafts) | router.mjs:752 (`ai-cover-use`) |
| POST | `/api/books/:b/ai/cover-delete` | write | write; module `ai` | Publish | ai (CoverDrafts) | router.mjs:753 (`ai-cover-delete`) |
| POST | `/api/books/:b/export/validations` | write | write | Publish | export (ValidationPanel), prefs (EpubSettings) | router.mjs:767 (`validation-start`) |
| POST | `/api/books/:b/export/validations/:validationId/cancel` | write | write | Publish | export (ValidationPanel), prefs (EpubSettings) | router.mjs:768 (`validation-cancel`) |
| POST | `/api/books/:b/interior/layout` | write | write | Publish | interior | router.mjs:773 (`interior-layout`) |
| POST | `/api/books/:b/interior/snapshots` | write | read | Publish | interior | router.mjs:774 (`interior-snapshot`) |
| POST | `/api/books/:b/checks/style` | write | write | Revise | style, editor, suggestions | router.mjs:779 (`book-checks-style`) |
| POST | `/api/books/:b/checks/style/dismissals` | write | write | Revise | style, editor, suggestions | router.mjs:780 (`style-dismiss`) |
| DELETE | `/api/books/:b/checks/style/dismissals/:slug` | write | write | Revise | style, editor, suggestions | router.mjs:781 (`style-undismiss`) |
| POST | `/api/books/:b/checks/style/check` | write | read | Revise | style, editor, suggestions | router.mjs:782 (`style-check`) |
| POST | `/api/books/:b/checks/style/scans` | write | read | Revise | style, editor, suggestions | router.mjs:783 (`style-scan-start`) |
| POST | `/api/books/:b/checks/style/scans/:scanId/cancel` | write | read | Revise | style, editor, suggestions | router.mjs:784 (`style-scan-cancel`) |
| POST | `/api/books/:b/repair` | write | admin | Write (structure) | RepairDialog.jsx, structure, receipts | router.mjs:756 (`repair`) |
| POST | `/api/books/:b/activity/session` | write | write | Write (timers, goals); Project Home (proposed) | writing, insights | router.mjs:758 (`activity-session`) |
| POST | `/api/books/:b/goal` | write | write | Write (timers, goals); Project Home (proposed) | writing, insights | router.mjs:759 (`goal`) |
| POST | `/api/books/:b/ai-level` | write | admin | Settings (no mode) | ai (SettingsView), prefs, workspace | router.mjs:761 (`book-ai-level`) |
| POST | `/api/books/:b/checks/grammar` | write | write | Revise | grammar, prefs | router.mjs:763 (`book-checks-grammar`) |
| POST | `/api/books/:b/checks/epub` | write | write | Publish | export (ValidationPanel), prefs (EpubSettings) | router.mjs:765 (`book-checks-epub`) |
| POST | `/api/books/:b/title` | write | admin | Library | library, export (RestoreDialog), prefs, world (SaveAsTemplateDialog) | router.mjs:788 (`book-title`) |
| POST | `/api/books/:b/move-to-series` | write | admin | Library | library, export (RestoreDialog), prefs, world (SaveAsTemplateDialog) | router.mjs:789 (`book-move-to-series`) |
| POST | `/api/books/:b/goals` | write | write | Write (timers, goals); Project Home (proposed) | writing, insights | router.mjs:791 (`goal-set`) |
| DELETE | `/api/books/:b/goals/:id` | write | write | Write (timers, goals); Project Home (proposed) | writing, insights | router.mjs:792 (`goal-remove`) |
| POST | `/api/books/:b/tasks` | write | write; module `tasks` | Revise | tasks; api-v1 | router.mjs:793 (`task-create`) |
| POST | `/api/books/:b/tasks/:id/status` | write | write; module `tasks` | Revise | tasks; api-v1 | router.mjs:794 (`task-status`) |
| POST | `/api/books/:b/scenes/:id/cast` | write | write; module `workspace` | World (data) / Develop (UI in workspace/) | workspace; api-v1 | router.mjs:796 (`scene-cast`) |
| POST | `/api/books/:b/knowledge` | write | write; module `workspace` | World (data) / Develop (UI in workspace/) | workspace; api-v1 | router.mjs:797 (`ledger-knowledge-record`) |
| POST | `/api/books/:b/state-events` | write | write; module `workspace` | World (data) / Develop (UI in workspace/) | workspace; api-v1 | router.mjs:798 (`ledger-state-record`) |
| POST | `/api/books/:b/activity/ai-words` | write | write; module `workspace` | Develop (AI workspace) | api-v1 / MCP (codex_log_writing); web: workspace | router.mjs:799 (`activity-ai-log`) |
| POST | `/api/books/:b/scenes/:id/revisions` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:800 (`revision-save`) |
| POST | `/api/books/:b/scenes/:id/revisions/:file/restore` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:801 (`revision-restore`) |
| PUT | `/api/books/:b/scenes/:id/body` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:802 (`body`) |
| PUT | `/api/books/:b/scenes/:id/ai-draft` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:804 (`scene-ai-draft`) |
| PUT | `/api/books/:b/scenes/:id/raw` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:805 (`scene-raw`) |
| POST | `/api/books/:b/scenes` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:806 (`create`) |
| POST | `/api/books/:b/scenes/:id/archive` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:807 (`archive`) |
| POST | `/api/books/:b/scenes/:id/apply-finding` | write | write | Revise | style, editor, suggestions | router.mjs:809 (`scene-apply-finding`) |
| POST | `/api/books/:b/archive/restore` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:810 (`restore`) |
| POST | `/api/books/:b/scenes/merge` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:812 (`scene-merge`) |
| POST | `/api/books/:b/scenes/archive` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:813 (`scenes-archive`) |
| POST | `/api/books/:b/scenes/restore` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:814 (`scenes-restore`) |
| POST | `/api/books/:b/scenes/:id/fields` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:815 (`scene-fields`) |
| POST | `/api/books/:b/scenes/:id/move` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:816 (`scene-move`) |
| POST | `/api/books/:b/scenes/:id/split` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:817 (`scene-split`) |
| POST | `/api/books/:b/chapters` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:818 (`chapter-create`) |
| POST | `/api/books/:b/chapters/renumber` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:819 (`chapters-renumber`) |
| POST | `/api/books/:b/chapters/:id/fields` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:820 (`chapter-fields`) |
| POST | `/api/books/:b/chapters/:id/archive` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:821 (`chapter-archive`) |
| POST | `/api/books/:b/chapters/:id/move` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:822 (`chapter-move`) |
| POST | `/api/books/:b/acts` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:823 (`act-create`) |
| POST | `/api/books/:b/acts/:id/fields` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:824 (`act-fields`) |
| POST | `/api/books/:b/ops/:id/restore` | write | write | Write | chapter, editor, structure, writing, shell; api-v1 for chapter/scene create and ai-draft | router.mjs:825 (`op-restore`) |
| POST | `/api/books/:b/entries` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:827 (`entry-create`) |
| POST | `/api/books/:b/entries/restore` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:828 (`entry-restore`) |
| POST | `/api/books/:b/entries/:id/fields` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:829 (`entry-fields`) |
| POST | `/api/books/:b/entries/:id/slug` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:830 (`entry-slug`) |
| POST | `/api/books/:b/entries/:id/archive` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:831 (`entry-archive`) |
| POST | `/api/books/:b/entries/:id/restore` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:832 (`entry-restore`) |
| PUT | `/api/books/:b/entries/:id/body` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:833 (`entry-body`) |
| POST | `/api/books/:b/codex/types` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:834 (`codex-type-create`) |
| POST | `/api/books/:b/entries/:id/move-to-series` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:836 (`entry-move-to-series`) |
| POST | `/api/books/:b/entries/:id/copy-to-book` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:837 (`entry-copy-to-book`) |
| POST | `/api/books/:b/labels` | write | write | World | codex, world; api-v1 for entry-create/fields | router.mjs:838 (`labels-set`) |
| POST | `/api/books/:b/save-as-template` | write | admin | Library | library, export (RestoreDialog), prefs, world (SaveAsTemplateDialog) | router.mjs:839 (`template-save`) |
| POST | `/api/books/:b/threads` | write | write; module `threads` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:841 (`thread-create`) |
| POST | `/api/books/:b/threads/:id/fields` | write | write; module `threads` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:842 (`thread-fields`) |
| PUT | `/api/books/:b/threads/:id/body` | write | write; module `threads` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:843 (`thread-body`) |
| POST | `/api/books/:b/events` | write | write; module `timeline` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:845 (`event-create`) |
| POST | `/api/books/:b/events/restore` | write | write; module `timeline` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:846 (`event-restore`) |
| POST | `/api/books/:b/events/:id/fields` | write | write; module `timeline` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:847 (`event-fields`) |
| POST | `/api/books/:b/events/:id/archive` | write | write; module `timeline` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:848 (`event-archive`) |
| POST | `/api/books/:b/events/:id/restore` | write | write; module `timeline` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:849 (`event-restore`) |
| PUT | `/api/books/:b/events/:id/body` | write | write; module `timeline` | Plan | planning (threads), timeline; api-v1 for thread and event fields | router.mjs:850 (`event-body`) |
| POST | `/api/books/:b/notes` | write | write; module `research` | Develop | notes, canvas | router.mjs:851 (`note-create`) |
| POST | `/api/books/:b/notes/:id/fields` | write | write; module `research` | Develop | notes, canvas | router.mjs:852 (`note-fields`) |
| POST | `/api/books/:b/notes/:id/archive` | write | write; module `research` | Develop | notes, canvas | router.mjs:853 (`note-archive`) |
| POST | `/api/books/:b/notes/:id/restore` | write | write; module `research` | Develop | notes, canvas | router.mjs:854 (`note-restore`) |
| PUT | `/api/books/:b/notes/:id/body` | write | write; module `research` | Develop | notes, canvas | router.mjs:855 (`note-body`) |
| POST | `/api/books/:b/continuity/exceptions` | write | write; module `continuity` | Revise | continuity; api-v1 (exceptions) | router.mjs:857 (`continuity-exception-create`) |
| DELETE | `/api/books/:b/continuity/exceptions/:x` | write | write; module `continuity` | Revise | continuity; api-v1 (exceptions) | router.mjs:858 (`continuity-exception-archive`) |
| POST | `/api/books/:b/continuity/settings` | write | write; module `continuity` | Revise | continuity; api-v1 (exceptions) | router.mjs:860 (`continuity-settings-save`) |
| POST | `/api/books/:b/suggestions/:id` | write | write; module `suggestions` | Revise | suggestions, editor; api-v1 proposals create suggestions | router.mjs:862 (`suggestion-decide`) |
| POST | `/api/books/:b/suggestions/:id/hunks/:file` | write | write; module `suggestions` | Revise | suggestions, editor; api-v1 proposals create suggestions | router.mjs:863 (`suggestion-hunk-decide`) |
| POST | `/api/books/:b/suggestions` | write | suggest; module `suggestions` | Revise | suggestions, editor; api-v1 proposals create suggestions | router.mjs:864 (`suggestion-create`) |
| POST | `/api/books/:b/check` | write | write | Revise | style, editor, suggestions | router.mjs:865 (`check-scene`) |
| POST | `/api/books/:b/comments` | write | comment | Revise | collab, codex (PresenceBars) | router.mjs:867 (`comment-create`) |
| POST | `/api/books/:b/comments/:id` | write | comment | Revise | collab, codex (PresenceBars) | router.mjs:868 (`comment-resolve`) |
| POST | `/api/books/:b/comments/:id/replies` | write | comment | Revise | collab, codex (PresenceBars) | router.mjs:869 (`comment-reply`) |
| POST | `/api/books/:b/presence` | write | read | Revise | collab, codex (PresenceBars) | router.mjs:870 (`presence`) |
| POST | `/api/books/:b/receipts/flush` | write | write; module `receipts` | Revise | receipts | router.mjs:872 (`receipts-flush`) |
| POST | `/api/books/:b/attachments` | write | write; module `research` | Develop | notes, canvas | router.mjs:873 (`attachment-upload`) |
| POST | `/api/books/:b/canvases` | write | write; module `board` | Conflict: Develop (plan 1.2) vs Plan (the Plan tab renders canvas/) | canvas, canvas/plan; api-v1 | router.mjs:875 (`canvas-create`) |
| PUT | `/api/books/:b/canvases/:id` | write | write; module `board` | Conflict: Develop (plan 1.2) vs Plan (the Plan tab renders canvas/) | canvas, canvas/plan; api-v1 | router.mjs:876 (`canvas-save`) |
| POST | `/api/books/:b/canvases/:id/archive` | write | write; module `board` | Conflict: Develop (plan 1.2) vs Plan (the Plan tab renders canvas/) | canvas, canvas/plan; api-v1 | router.mjs:877 (`canvas-archive`) |
| POST | `/api/books/:b/canvases/:id/restore` | write | write; module `board` | Conflict: Develop (plan 1.2) vs Plan (the Plan tab renders canvas/) | canvas, canvas/plan; api-v1 | router.mjs:878 (`canvas-restore`) |
| POST | `/api/books/:b/workspace/docs` | write | write; module `workspace` | Develop | workspace; api-v1 | router.mjs:880 (`workspace-doc-save`) |
| POST | `/api/books/:b/workspace/docs/append` | write | write; module `workspace` | Develop | workspace; api-v1 | router.mjs:881 (`workspace-doc-append`) |
| POST | `/api/books/:b/workspace/docs/lock` | write | write; module `workspace` | Develop | workspace; api-v1 | router.mjs:882 (`workspace-doc-lock`) |
| POST | `/api/books/:b/workspace/docs/archive` | write | write; module `workspace` | Develop | workspace; api-v1 | router.mjs:883 (`workspace-doc-archive`) |
| POST | `/api/books/:b/workspace/docs/restore` | write | write; module `workspace` | Develop | workspace; api-v1 | router.mjs:884 (`workspace-doc-restore`) |
| POST | `/api/books/:b/workspace/setup` | write | write; module `workspace` | Develop | workspace; api-v1 | router.mjs:885 (`workspace-setup`) |
| POST | `/api/books/:b/engine/gate` | write | write; module `workspace` | Develop | workspace; api-v1 | router.mjs:887 (`workspace-engine-gate`) |
| POST | `/api/books/:b/links` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:889 (`planner-link-create`) |
| POST | `/api/books/:b/links/:id` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:890 (`planner-link-update`) |
| POST | `/api/books/:b/links/:id/archive` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:891 (`planner-link-archive`) |
| POST | `/api/books/:b/links/:id/restore` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:892 (`planner-link-restore`) |
| POST | `/api/books/:b/scene-plans/:id` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:893 (`planner-scene-plan-save`) |
| POST | `/api/books/:b/story-plan` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:894 (`planner-story-plan-save`) |
| POST | `/api/books/:b/arcs` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:895 (`planner-arc-create`) |
| POST | `/api/books/:b/arcs/:id` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:896 (`planner-arc-update`) |
| POST | `/api/books/:b/arcs/:id/milestones` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:897 (`planner-arc-milestones`) |
| POST | `/api/books/:b/arcs/:id/archive` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:898 (`planner-arc-archive`) |
| POST | `/api/books/:b/arcs/:id/restore` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:899 (`planner-arc-restore`) |
| POST | `/api/books/:b/structures` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:900 (`planner-structure-create`) |
| POST | `/api/books/:b/structures/:id` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:901 (`planner-structure-update`) |
| POST | `/api/books/:b/structures/:id/beats` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:902 (`planner-structure-beats`) |
| POST | `/api/books/:b/structures/:id/archive` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:903 (`planner-structure-archive`) |
| POST | `/api/books/:b/structures/:id/restore` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:904 (`planner-structure-restore`) |
| POST | `/api/books/:b/relationships` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:905 (`planner-relationship-create`) |
| POST | `/api/books/:b/relationships/:id` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:906 (`planner-relationship-update`) |
| POST | `/api/books/:b/relationships/:id/developments` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:907 (`planner-relationship-developments`) |
| POST | `/api/books/:b/relationships/:id/archive` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:908 (`planner-relationship-archive`) |
| POST | `/api/books/:b/relationships/:id/restore` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:909 (`planner-relationship-restore`) |
| POST | `/api/books/:b/clues` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:910 (`planner-clue-create`) |
| POST | `/api/books/:b/clues/:id` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:911 (`planner-clue-update`) |
| POST | `/api/books/:b/clues/:id/knowers` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:912 (`planner-clue-knowers`) |
| POST | `/api/books/:b/clues/:id/archive` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:913 (`planner-clue-archive`) |
| POST | `/api/books/:b/clues/:id/restore` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:914 (`planner-clue-restore`) |
| POST | `/api/books/:b/synopses` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:915 (`planner-synopsis-create`) |
| POST | `/api/books/:b/synopses/:id` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:916 (`planner-synopsis-update`) |
| POST | `/api/books/:b/synopses/:id/archive` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:917 (`planner-synopsis-archive`) |
| POST | `/api/books/:b/synopses/:id/restore` | write | write; module `planner` | Plan | planner, canvas/plan; api-v1 (plan writes) | router.mjs:918 (`planner-synopsis-restore`) |
| PUT | `/api/shared/members/:id` | write | admin | Settings (no mode) | shared (MembersView) | shared-routes.mjs:24 (`shared-member-role`) |
| DELETE | `/api/shared/members/:id` | write | admin | Settings (no mode) | shared (MembersView) | shared-routes.mjs:25 (`shared-member-remove`) |
| POST | `/api/shared/invites` | write | admin | Settings (no mode) | shared (MembersView) | shared-routes.mjs:28 (`shared-invite-create`) |
| DELETE | `/api/shared/invites/:id` | write | admin | Settings (no mode) | shared (MembersView) | shared-routes.mjs:29 (`shared-invite-revoke`) |
| POST | `/api/shared/shares` | write | admin | Settings (no mode) | shared (MembersView) | shared-routes.mjs:32 (`shared-share-create`) |
| DELETE | `/api/shared/shares/:id` | write | admin | Settings (no mode) | shared (MembersView) | shared-routes.mjs:33 (`shared-share-revoke`) |
| PUT | `/api/shared/settings` | write | admin | Settings (no mode) | shared (MembersView) | shared-routes.mjs:35 (`shared-settings`) |

### 2c. Endpoints answered by `server.mjs` or another file, outside `router.mjs`

| Method | Path | Gate | Mode | Consumer | Source |
|---|---|---|---|---|---|
| GET | `/api/auth/me`, `/api/auth/invite` | class `auth` (policy.mjs:92); shared mode only; personal mode answers `/api/auth/me` with 404 | unassigned: accounts | `shared/session.jsx` (App.jsx:172 comment) | shared-gate.mjs:90, 96; server.mjs:331 |
| POST | `/api/auth/login`, `/logout`, `/setup`, `/invite/accept`, `/share`, `/password` | class `auth`; shared mode only | unassigned: accounts | `shared/` (LoginPage, SetupPage, InvitePage, ShareEntry), App.jsx:185 | shared-gate.mjs:102, 111, 118, 127, 136, 143; server.mjs:331-345 |
| GET | `/api/shared/members`, `/invites`, `/shares`, `/settings` | class `admin` (owner) | unassigned: shared admin | `shared/MembersView.jsx` | shared-routes.mjs:67-70; server.mjs:371 |
| GET | `/api/oauth/request` | class `admin` | unassigned: sign-in for AI apps | `integrations/OAuthConsent.jsx` | server.mjs:460; policy.mjs:95 |
| GET, POST | `/.well-known/oauth-protected-resource`, `/.well-known/oauth-protected-resource/mcp`, `/.well-known/oauth-authorization-server`, `/oauth/register`, `/oauth/token`, `/oauth/revoke` | public (before the shared gate); called by AI services | unassigned: extensions | MCP clients | oauth-routes.mjs:26, 29, 123; server.mjs:225 |
| POST | `/mcp` | bearer token (plugin or OAuth) | unassigned: extensions | MCP clients; same `/api/v1` policy | mcp-route.mjs:38-46; server.mjs:244 |
| any | `/api/v1/*` | bearer plugin token with permissions, not cookies; API-v1-only | see 2d | plugins, scripts, MCP | server.mjs:285-307; api-v1.mjs:111 |
| GET | `/interior-assets[/...]` | static, no API class | Publish | interior preview frame | server.mjs:480 |
| POST | `/api/books/:b/attachments`, `/api/library/restore` | raw bodies (not JSON); dedicated header guards (`hasUploadHeaders`, `hasRestoreHeaders`) | Develop; Library | notes, export (RestoreDialog) | server.mjs:393, 424; security.mjs:41, 50 |

The last row's two routes are also in 2b (router.mjs:873, 712); `server.mjs` reads their body itself.

### 2d. API v1 (`/api/v1`, bearer token; permission names from docs/api.md and plugin-policy.mjs)

API v1 is not in `router.mjs`; `api-v1.mjs` maps each call onto the member routes above (`memberWrite`, api-v1.mjs:412). Route names for the audit log are in `v1RouteOf` (api-v1.mjs:44-80).

| Methods and paths | Permission | Mode | Source |
|---|---|---|---|
| `GET /api/v1`, `/books`, `/books/:b` | `read` | Library / Project Home | docs/api.md:69-71; api-v1.mjs:148-158 |
| `GET /books/:b/scenes/:id` | `read` | Write | docs/api.md:72 |
| `GET /books/:b/entries`, `/entries/:id`, `/graph` | `read` | World | docs/api.md:73-74, 78 |
| `GET /books/:b/threads`, `/events` | `read` | Plan | docs/api.md:75-76 |
| `GET /books/:b/search`, `/diagnostics` | `read` | cross-mode | docs/api.md:77, 79 |
| `GET /books/:b/plan`, `/plan/{links,arcs,structures,relationships,synopses,clues}`, `/plan/scene-plans/:sceneId`, `/plan/check`, `/plan/templates` | `read` | Plan | docs/api.md:80-89 |
| `POST /books/:b/plan/story`, `/plan/scene-plans/:sceneId`, `/plan/<collection>[/:slug[/archive\|restore]]`, `.../arcs/:slug/milestones`, `.../structures/:slug/beats`, `.../relationships/:slug/developments`, `.../clues/:slug/knowers` | `plan` | Plan | docs/api.md:107-115 |
| `GET /books/:b/workspace/docs`, `GET /books/:b/context` | `read` | Develop | docs/api.md:90, 97 |
| `POST /books/:b/workspace/docs[/append\|lock\|archive\|restore]`, `/workspace/setup` | `workspace` | Develop | docs/api.md:129-133 |
| `GET /books/:b/ledger`, `/cast`, `/knowledge`, `/state-events` | `read` | World | docs/api.md:91-94 |
| `POST /books/:b/ledger/threads[/:slug]`, `/scenes/:sceneId/cast`, `/knowledge`, `/state-events`, `/activity/ai-words` | `threads` / `workspace` modules | World; Develop | docs/api.md:134-138, 141 |
| `GET /books/:b/tasks`, `POST /tasks`, `POST /tasks/:id/status` | `read`; write | Revise | docs/api.md:95, 139-140 |
| `GET /books/:b/continuity`, `POST /continuity/exceptions[/:slug/archive]` | `read`; `continuity` module | Revise | docs/api.md:96, 142-143 |
| `GET /books/:b/export-check` | `read` | Publish | docs/api.md:121; plugin-policy.mjs:68 |
| `POST /books/:b/chapters`, `/scenes`, `PUT /scenes/:sceneId/draft` | `draft` | Write | docs/api.md:153-155; plugin-policy.mjs:64 |
| `POST /books/:b/proposals` | `propose` | Revise (creates a suggestion) | docs/api.md:159-185; plugin-policy.mjs:16 |
| `GET/POST /books/:b/canvases`, `GET/PUT /canvases/:slug`, `POST /canvases/:slug/archive\|restore` | `read`; `canvas` | Conflict: Develop or Plan (see Gaps) | docs/api.md:192-197 |
| `GET/POST /webhooks`, `DELETE /webhooks/:id` | `events` | unassigned: extensions | docs/api.md:449-451; api-v1.mjs:626-629 |

API v1 paths above are copied from the tables in docs/api.md (cited by line). I did not re-derive each one from `plugin-policy.mjs` or `api-v1.mjs`, so treat this table as Partial: the doc lines are Verified, route-by-route agreement with `api-v1.mjs` is not.

## Table 3: web feature folders (`apps/web/src`)

| Folder | Main entry components | v3 mode | Reuse note |
|---|---|---|---|
| `ai/` | `SettingsView`, `AiPanel`, `RewriteDialog`, `CoverDrafts` | Settings; AI panel is cross-mode; covers: Publish | Keep as is; AI panel becomes a shared inspector panel, the Settings view stays a route. |
| `canvas/` | `CanvasView` (the `/plan` page), `CanvasBoard`, `CanvasCard` | Develop per 1.2; renders on the Plan route today | Free-form canvases and the Plan page host are one folder; split decision needed (see Gaps). |
| `canvas/plan/` | `PlanList`, `PlanCards`, `Inspector`, `PlanRail`, `PlanDrawer`, `SeriesDrawer`, `usePlanData` | Plan | Reuse `usePlanData` and `deepLink.js` for Plan mode; they already own the `/plan` query. |
| `chapter/` | `ChapterEditor`, `ChapterToolbar`, `NotesMargin`, `SceneBreakView` | Write | Rich-text chapter editor; keep intact. |
| `codex/` | `CodexView`, `CodexPage`, `EntryInspector`, `CodexCard`, `dialogs` | World | Reuse the whole view as the World entry browser. |
| `collab/` | `RailComments`, `Presence` | Revise | Comments rail; reuse as a Revise inspector tab. |
| `continuity/` | `ContinuityView`, `ContinuityPage`, `RailContinuity`, `ShowBoth`, `ContinuitySettings` | Revise | Findings page with its own deep link; the best existing "findings queue". |
| `editor/` | `SceneEditorPage`, `RawEditor`, `ConflictPanel`, `StalePanel`, `Toolbar` | Write | Source-mode editor, conflict handling and offline queue; do not change. |
| `export/` | `ExportDialog`, `BackupDialog`, `RestoreDialog`, `ValidationPanel`, `BookActions` | Publish (restore: Library) | Dialogs, not a page; a Publish dashboard would host them. |
| `findings/` | `findings.js`, `merge.js`, `prose-map.js` (pure; `findings.js` is a copy of `packages/format/src/findings.mjs`, findings.js:1) | Revise | Shared finding contract; reuse for the unified queue. |
| `grammar/` | `RailGrammar`, `grammar-controller`, `harper-adapter` | Revise | Editor-side checker; keep in the rail. |
| `insights/` | `InsightsView`, `InsightsPage`, `GoalsPanel`, `AiActivityPanel` | unassigned in 1.2; Project Home candidate | Source for dashboard numbers (Progress, Manuscript, Story, Tasks sections, InsightsPage.jsx:111-238). |
| `integrations/` | `PluginsPanel`, `WebhooksPanel`, `ClaudePanel`, `OAuthConsent` | Settings | Stays in Settings. |
| `interior/` | `InteriorView`, `InteriorControls`, `InteriorReport` | Publish | Full page with its own requests; mount under Publish. |
| `library/` | `LibraryPage`, `NewBookDialog`, `StartFlows`, `CoverCard`, `OpenFolderDialog`, `MoveToSeriesDialog`, `NewSeriesDialog` | Library | Reuse; `recent.js` is browser-local (recent.js:52 `continueBook`). |
| `notes/` | `NotesView`, `NotesPage`, `NoteDialogs`, `RailResearch` | Develop | Research, planning docs, sources, scene notes (notes/model.js:9-15). |
| `planner/` | `ArcsView`, `OverviewView`, `ClueView`, `SynopsisView`, `RelationshipGraph`, `BeatSheetEditor` | Plan | Reuse as Plan sub-views; relationship graph also serves World. |
| `planning/` | `PlanningWorkspace`, `BoardView`, `OutlineView`, `ThreadsView`, `MatrixView` | Plan (served from the Write route today) | Mounted by `BookView` through `?view=`; move the mount, keep the components. |
| `prefs/` | `PrefsContext`, `BookSettingsView`, `GrammarSettings`, `StyleSettings`, `EpubSettings`, `ShortcutSettings` | Settings; contexts are cross-mode | `PrefsContext.moduleOn` drives every gate; keep. |
| `reading/` | `ReadView` (uses `rich/RichView`) | Write (read-through of the manuscript; mounted by BookView) | Reuse as Write's read view. |
| `receipts/` | `RailReceipts` | Revise | Provenance rail; reuse as inspector tab. |
| `rich/` | `RichView`, `render.js` | cross-mode (renderer) | Used by `reading/`. |
| `shared/` | `LoginPage`, `SetupPage`, `InvitePage`, `ShareEntry`, `ShareReader`, `MembersView`, `OfflineQueueBar`, `session.jsx` | unassigned: accounts and sharing | Shell-level; unchanged. |
| `shell/` | `AppShell`, `Workspace`, `ProjectNav`, `TopBar`, `Inspector`, `RailSlot`, `BookSwitcher`, `MoreNav` | shell (host of every mode) | The v3 shell extends these; `ProjectNav` renders `PROJECT_TABS` (ProjectNav.jsx:3). |
| `shortcuts/` | `ShortcutsContext`, `registry`, `editor-keymap` | cross-mode | Keep; new modes register chords here. |
| `structure/` | `useStructure`, `MoveDialog`, `PreviewDialog`, `RowMenu` | Write | Scene/chapter move and repair flows used by the outline. |
| `style/` | `StyleChecksView`, `StyleChecksPage`, `ResultCard` | Revise | Own page and deep link; reuse as a Revise sub-view. |
| `suggestions/` | `RailSuggestions`, `SuggestionReview`, `useSuggestionActions` | Revise | The accept/decline protocol; every new finding source must feed it. |
| `tasks/` | `TasksView`, `TasksPage`, `MakeTaskButton` | Revise | Revision tasks with source `continuity\|check\|manual` (router.mjs:247). |
| `theme/` | `tokens.css`, `base.css` | cross-mode (design tokens) | Input to Phase 0 token mapping. |
| `timeline/` | `TimelineView`, `TimelinePage`, `TimelineChart`, `RailEvents` | Plan | Already has story/book order switch (timeline/model.js:22-23). |
| `workspace/` | `WorkspaceView`, `WorkspacePage`, `EngineSection`, `pipeline.js` | Develop (UI); data for World (ledger, cast, knowledge) | AI workspace docs, ledgers and Story Engine pipeline in one page. |
| `world/` | `LabelManager`, `LabelChip`, `TypedFieldInput`, `SaveAsTemplateDialog` | World | Helpers used by `codex/`; not a page. |
| `writing/` | `WritingStrip`, `GoalCard`, `Revisions`, `TimerPanel`, `SceneNotes`, `FocusContext` | Write | Goals, timers, focus and revisions inside the editor. |

Root-level files in `apps/web/src`: `App.jsx`, `routes.js`, `router.jsx`, `api.js`, `main.jsx`, `BookView.jsx` (Write, plus planning views, row 7), `LibraryView.jsx` (Library), `Outline.jsx` (used by `BookView`, `planning/BoardView`, `planning/OutlineView`), `ProseView.jsx`, `MarkdownView.jsx` (used by `codex/EntryInspector`), `RepairDialog.jsx` (used by `IndexStatus`, `structure/useStructure`), `SearchBox.jsx` and `IndexStatus.jsx` (used by `shell/TopBar`), `status.jsx`, `searchQuery.jsx`, `nav-event.js`, `prose.js`, `PlaceholderView.jsx` (no importer found by grep).

Count: 33 top-level folders plus the nested `canvas/plan`, 34 rows.

## Table 4: mockup concepts

| Group | Concept | Label | Evidence |
|---|---|---|---|
| Project Home | Dashboard as the landing view of a book | Proposed | `/books/:id` renders `BookView`, the editor (routes.js:113-116; App.jsx:102-104). No landing component exists. |
| Project Home | Attention summary | Partial | `GET /books/:b/diagnostics` (router.mjs:120); `RecoverBanner` (App.jsx:42-77); `IndexStatus.jsx`; diagnostics passed to the inspector (BookView.jsx:240-258). No per-book summary view. |
| Project Home | Creative priorities | Proposed | grep for `priorit` in `apps/web/src`, `apps/server/src`, `packages/*/src` hits only CodeMirror/ProseMirror plugin priority in `chapter/schema.js:30, 247, 266`. |
| Project Home | Milestone progress | Partial | Arc milestones (`planner-arc-milestones`, router.mjs:897; `ArcLanes`, planner/ArcsView.jsx:13-20); daily goal progress (`writing/GoalCard.jsx`, `insights/InsightsPage.jsx:111`). No book-level milestone roll-up. |
| Project Home | Recent activity | Partial | `GET /books/:b/activity` (router.mjs:226-233); words per day chart (insights/InsightsPage.jsx:53); `GET /books/:b/ai-activity` (router.mjs:124-128); recent books are browser-local (library/recent.js:52). |
| Project Home | Open questions | Partial | Promise and question threads in `GET /books/:b/ledger` (router.mjs:255; docs/api.md:91); Ledgers tab (workspace/model.js:19). Not surfaced outside the AI workspace. |
| Develop | Idea inbox | Proposed | grep `inbox` hits only `packages/legacy-import/src/{plan,reconcile}.mjs`. Notes have sections `all, research, docs, sources, scene-notes` only (notes/model.js:9-15). |
| Develop | Alternatives | Proposed | grep `alternative` hits only a text-alternative helper (codex/model.js:170) and `packages/claude-book/src/propose.mjs`. |
| Develop | Decisions | Proposed | Only an example phrase "decisions log" in `packages/manuscript/src/workspace-templates.mjs:20`. No decision record type. |
| Develop | Promote to canon | Partial | Notes carry a `canon` flag shown as "Canon / Not canon" (notes/NotesPage.jsx:93-97). Codex entry status runs `seed`, `sketch`, `canon` (codex/model.js:27). No dedicated promote action; status is set through the `entry-fields` / `note-fields` writes (router.mjs:829, 852). |
| World | Canon authority | Partial | Same `canon` flag and entry status (above); continuity ignores non-canon research (notes/NotesPage.jsx:97). No authority ranking between sources. |
| World | Knowledge types | Partial | Codex types with typed fields (`GET codex/types` router.mjs:445; `codex-type-create` router.mjs:834; `world/TypedFieldInput.jsx:39`). |
| World | Knowledge states | Partial | `GET /knowledge?character=&at=` returns facts a character knows by a chapter; `POST /knowledge` records one (router.mjs:265-272, 797). Facts only; no belief or suspicion states. |
| World | Relationship graph | Verified | `RelationshipGraph` (planner/RelationshipGraph.jsx:11; used at planner/ArcsView.jsx:459); relationship files (router.mjs:394-401). |
| World | Knowledge graph | Partial | `GET /graph` explicit and inferred edges between objects (router.mjs:434-444; `GRAPH_EDGE_KINDS`, router.mjs:640); clue knowers (router.mjs:912). No graph view of who knows what. |
| World | Character timeline states | Partial | `GET /state-events` with kinds died, revived, destroyed, lost, found, holder, location (router.mjs:274-279; docs/api.md:138). Shown in the AI workspace (workspace/model.js:51); no per-character timeline. |
| Plan | Dual timeline (manuscript vs story order) | Verified | `?order=book\|story` (timeline/model.js:13-23); `byStoryTime`, `narrativePosition` (timeline/model.js:27-30); reorder writes the event `order` (timeline/TimelineView.jsx:87-95). |
| Plan | Arc tracks | Verified | `ArcLanes`: one row per arc, relationship or thread, one column per scene (planner/ArcsView.jsx:13-20); arcs and milestones (router.mjs:375-383, 897). |
| Plan | Setup/payoff links | Verified | Thread `setup`, `develop`, `payoff` fields (router.mjs:1701; docs/api.md:134-135); Matrix view "Mark as setup / development / payoff" (planning/MatrixView.jsx:8, 72). |
| Plan | Dependencies | Partial | Causal links between scenes with a `relation` such as `therefore`, `but` and branches (router.mjs:1830-1832; `GET /flow` router.mjs:361); `?filter=unlinked` (planner/model.js:34). No task or chapter dependency graph. |
| Revise | Named editorial passes with progress | Proposed | grep for "editorial pass" and `pass` finds nothing in the feature code. Style scans have a status (router.mjs:109) but are not named passes. |
| Revise | Findings queue: accept / decline | Verified | `suggestion-decide`, `suggestion-hunk-decide` take `accept` or `decline` (router.mjs:862-863, 1476); `suggestions/SuggestionReview.jsx`. |
| Revise | Findings queue: defer | Proposed | grep for `defer` finds no feature code (only wasm glue in `apps/web/dist`). Tasks have `open doing done dropped` (router.mjs:246), not defer. |
| Revise | Comparisons | Partial | Revision restore preview with body and front-matter difference (writing/Revisions.jsx:86, 174-178); `editor/line-diff.js`; `ai/diff.js`. No side-by-side pass or version comparison page. |
| Publish | Trim size | Partial | Interior layout default `trim: '6x9'` (packages/format/src/preferences.mjs:131; interior/requests.js:20); saved by `interior-layout` (router.mjs:773). Experimental (interior/requests.js:16). |
| Publish | ISBN | Proposed | grep `isbn` (case-insensitive) finds nothing in `apps/` or `packages/*/src`. |
| Publish | Edition profile | Proposed | grep `edition` (case-insensitive) finds nothing. The interior `template: 'novel'` (interior/requests.js:19) is a layout template, not an edition. |
| Publish | Cover management | Partial | `GET /cover` (router.mjs:110); `ai-cover-generate`, `-use`, `-delete` (router.mjs:751-753); `ai/CoverDrafts.jsx`. No upload or per-edition cover. |
| Publish | Preflight | Partial | `GET /api/v1/books/:b/export-check` (docs/api.md:121); EPUBCheck validation jobs (router.mjs:767; `export/ValidationPanel.jsx`); interior report (`interior/InteriorReport.jsx`). No single preflight run. |
| Publish | Export history | Proposed | Validation jobs are in memory (router.mjs:112); exports are downloads built per request (router.mjs:111). No persisted history. |
| Library | Collections | Proposed | grep `collection` hits unrelated code (diagnostics, frontmatter, MCP wording). |
| Library | Series | Verified | `series-create` (router.mjs:709), `book-move-to-series` (router.mjs:789); series is the default grouping (library/LibraryPage.jsx:11, 85). |
| Library | Universes | Proposed | grep `universe` finds nothing. Closest: series-shared codex entries (`shared: true`, world/model.js:3-6). |
| Library | Pinned items | Proposed | `pin` hits in `library/`: none. Pin hits elsewhere are unrelated (shell panel pinning, grammar). |
| Library | Resume cards | Partial | `continueBook(books, recent)` picks the most recently edited book, stored in the browser (library/recent.js:51-52). `GET /library/recent` is recent library folders, not books (router.mjs:91-95). |
| Library | Templates | Verified | `GET /templates` (router.mjs:98); `NewBookDialog`; `template-save` (router.mjs:839; `world/SaveAsTemplateDialog.jsx`). |

Tally: 36 concept rows: 7 Verified, 16 Partial, 13 Proposed.

## Hosted vs file

- Evidence of difference in `router.mjs`: `GET /api/status` adds a `database` object only in database mode (router.mjs:73); `POST /api/library/open` returns 409 `DATABASE_MODE` when `state.database` is set (router.mjs:1205-1206). These are the only two `state.database` uses under `apps/server/src` (grep).
- `serve --database` (db-serve.mjs:1-3) keeps the library folder as a private on-disk copy and writes through to the database; the router, policy and write routes are the same code in both modes. So every route in Table 2 is "both" except: `library/open` (file-only), `library/recent` and `library/recent/remove` (need a library host; 501 otherwise, router.mjs:92, 1205, 1218), and the status `database` field (hosted-only).
- Shared-mode (account) routes are active only when the shared gate is configured: `/api/auth/*`, `/api/shared/*`, `/setup`, `/invite`, `/s`, the login page (App.jsx:172-196; server.mjs:331-372). ADR 0004 says an account is required to use the hosted app. The code path that makes hosted mode imply shared mode was not read.
- Routes that read or write file paths directly (`GET /raw`, `PUT /scenes/:id/raw`, `GET /attachments`, `POST /repair`, `POST /index/rebuild`) still run under `serve --database`. Whether each makes sense against a database-canonical copy is not stated in the code I read.

## Gaps and conflicts

Routes with no obvious mode:

- `/settings`, `/settings/*`, `/settings/members`, `/books/:id/settings`, `/books/:id/settings/*` (rows 2 to 6): app and book settings. The plan names no destination.
- `/books/:id/insights` (row 14): Insights is not in plan 1.2. It is the strongest existing source for Project Home.
- Accounts and sharing pages (rows 21 to 26) and `/mcp`, OAuth and `/api/v1`: infrastructure, no mode.
- `PlaceholderView.jsx`: no importer found; likely dead code (not verified beyond grep).

Features in two modes:

- Canvases: plan 1.2 puts `canvas/` in Develop and `canvas/plan` in Plan, but the route `/books/:id/plan` renders `CanvasView` (App.jsx:127), and `canvas-*` writes are gated by module `board` (preferences.mjs:437). Both modes would need the same data.
- `planning/` (Board, Outline, Threads, Matrix) is a Plan feature reached through the Write route `/books/:id?view=` (BookView.jsx:181, 240-258).
- Timeline: Plan per plan 1.2; `?order=book` is the manuscript-order view that also belongs to Write.
- AI workspace (`workspace/`): Develop UI, but its Ledgers, cast, knowledge and state events are World data (router.mjs:255-279). `ai/` panel (rewrite, send, apply) is used from Write and Develop.
- Relationships: Plan (`planner/`) and World (relationship graph) both claim them.
- `?view=` query name: four different meanings (Table 1 notes).
- `/api/books/:b/diagnostics` and `/api/books/:b/objects` are used by many folders and fit no single mode.
- Backup and restore: `GET /books/:b/backup` is book-level (Publish, plan 1.2) but `POST /api/library/restore` is library-level.

Hosted-only: see "Hosted vs file".

Stale or contradicting text found while reading:

- `shell/ProjectNav.jsx:5` comment lists five tabs; `PROJECT_TABS` has seven (routes.js:4-12).
- Plan 3.5 omits `/places`, `/canvas`, `/settings*` from the URLs that must keep working.
- `docs/api.md` section "Story Planner routes (the app's own, not API v1)" (docs/api.md:201) matches the planner routes in router.mjs:349-431 and 889-918; no contradiction found there.

## Phase 4 additions

Added after Phase 4 (2026-11-28). Tables 1 to 3 above are the Phase 0 record and are not rewritten. Contract: [V3-P4-deeper-studios.md](../../../contracts/V3-P4-deeper-studios.md). Rows are Verified (read in source at the `file:line` given).

Client routes (`STUDIO_TABS`, routes.js:23-29; rendered in App.jsx:165-169). They resolve as `tab` routes and are not in the classic tab bar or More menu.

| Path pattern | Component | Feature folder | Gate | v3 mode | Source |
|---|---|---|---|---|---|
| `/books/:id/overview` | `ProjectHome` | `home/` | none on the page; tiles follow the `insights`, `tasks`, `continuity`, `suggestions` and `workspace` modules | Project Home (`/books/:id/home` opens it) | routes.js:24; App.jsx:165; mode-registry.js:15 |
| `/books/:id/queue` | `ReviewQueue` | `revise/` | none on the page; continuity and task sources follow their modules | Revise (`/books/:id/revise` opens it) | routes.js:25; App.jsx:166; mode-registry.js:20 |
| `/books/:id/graph` | `WorldGraph` | `world/` | none | World (view `graph`) | routes.js:26; App.jsx:167; mode-registry.js:17 |
| `/books/:id/ideas` | `IdeasView` | `notes/` | module `research` | Develop (view `ideas`) | routes.js:27, 32; App.jsx:168; mode-registry.js:16 |
| `/books/:id/preflight` | `PreflightView` | `publish/` | none | Publish (`/books/:id/publish` opens it) | routes.js:28; App.jsx:169; mode-registry.js:21 |

Server endpoint (write, `matchWriteRoute`):

| Method | Path | R/W | Auth / gate (policy.mjs class; module) | Mode | Consumer | Source |
|---|---|---|---|---|---|---|
| PUT | `/api/books/:b/metadata` | write | write (editor and owner; viewer, reviewer and share link get 403) | Publish | publish (`PreflightView`, `details.js`) | router.mjs:816, 1219 (`book-metadata`); policy.mjs:81 |
