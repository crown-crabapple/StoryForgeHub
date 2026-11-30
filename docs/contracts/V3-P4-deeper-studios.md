# V3-P4 contract — deeper studios

This describes Phase 4 as built. It extends [V3-P2](V3-P2-studio-modes.md) and [V3-P3](V3-P3-connected-story.md). Format rules: [docs/format.md](../format.md), "Book details".

## Scope

- Five studio pages: Overview (Project Home), Review queue, Graph, Ideas, Preflight.
- An "In the story" section in the Codex entry inspector for character entries.
- One new write route, `PUT /api/books/:b/metadata`, for six `book.md` details.
- Two additive `book.md` fields in format v1: `isbn` and `edition`.
- EPUB and interior export changes that use those fields.

No AI is used. Every page reads routes that already existed, except Preflight's form, which uses the new metadata route. The Ideas page writes through the existing Notes and Codex routes.

## Pages and routes

Code: `apps/web/src/routes.js` (`STUDIO_TABS`), `apps/web/src/platform/mode-registry.js` (`MODES`), `apps/web/src/platform/mode-view.js`, `apps/web/src/App.jsx`.

| Page | Address | Component |
|---|---|---|
| Overview | `/books/:id/overview` | `home/ProjectHome.jsx` |
| Review queue | `/books/:id/queue` | `revise/ReviewQueue.jsx` |
| Graph | `/books/:id/graph` | `world/WorldGraph.jsx` |
| Ideas | `/books/:id/ideas` | `notes/IdeasView.jsx` |
| Preflight | `/books/:id/preflight` | `publish/PreflightView.jsx` |

The five are `STUDIO_TABS`. They resolve as `tab` routes, so `tabHref` knows them, but they are not in `PROJECT_TABS` or `MORE_TABS`: the classic tab bar and the More menu do not list them.

Mode registry views (`MODES`): Project Home owns `overview` and `insights`; Develop owns `notes`, `ideas`, `workspace`; World owns `codex`, `places`, `graph`; Revise owns `queue`, `continuity`, `style`, `tasks`; Publish owns `preflight`, `interior`.

A mode route shows the first visible view of its mode that is not a planning view (`viewKeyForRoute`). So `/books/:id/home` shows Overview, `/books/:id/revise` shows the Review queue, and `/books/:id/publish` shows Preflight. Develop (`/develop`) still opens Notes and World (`/world`) still opens the Codex; Graph and Ideas are reached from the mode bar views or their own address.

Module gates (`TAB_MODULES` in `routes.js`): only `ideas` is gated at page level, by the `research` module; with it off the address shows "This feature is turned off". Overview, Review queue, Graph and Preflight have no page-level gate; the tiles, sources and panels inside them follow modules as listed below.

## Project Home (Overview)

Code: `apps/web/src/home/ProjectHome.jsx`, `model.js`, `home.css`.

Read-only. Each tile loads on its own through `useApi`; a tile whose read fails shows "Not available." and the others carry on. The page is one `main` with an h1 (the book title from Insights, else "Project Home") and a `section` with an h2 per tile.

| Tile | Reads | Shown when |
|---|---|---|
| Resume | workspace `lastByMode.write`, when it is a safe app address; else the manuscript | always |
| Manuscript progress | `GET /api/books/:b/insights` | `insights` module on |
| Today | `GET /api/books/:b/activity?days=14` (net words, goal, last 7 days) | `insights` module on |
| Priorities | `GET .../tasks?status=doing` and `?status=open`; doing first, then open, newest first, at most 5 | `tasks` module on |
| Needs attention | `GET .../continuity` (counts by severity) and `GET .../suggestions?state=open` (count) | `continuity` or `suggestions` module on |
| Open questions | `GET .../ledger`, open questions, at most 5 | `workspace` module on |
| Pinned | the book's pins in the workspace document, as `RefLink`s | always |
| Goals | the `progress.goals` of Insights | `insights` module on |

A tile of a module that is off is hidden, not shown empty. Needs attention is shown if either of its two modules is on, and it reads only the sources that are on.

Test seam: `ProjectHome` takes a `data` prop (an object keyed `insights`, `activity`, `doing`, `open`, `continuity`, `suggestions`, `ledger`, each `{ data, error, loading }`) that replaces the reads.

Accessibility: progress is a `<progress>` with a label plus text; counts are words, not colour.

## Review queue

Code: `apps/web/src/revise/ReviewQueue.jsx`, `model.js`, `review-queue.css`.

One list of what needs a decision: continuity findings (`GET .../continuity`), open suggestions (`GET .../suggestions?state=open`) and open or in-progress tasks (`GET .../tasks?status=open` and `?status=doing`). The continuity source is read only with the `continuity` module on and the task source only with `tasks` on; the suggestions source has no module check. Each source loads and fails on its own, with an `alert` line such as "Tasks could not be loaded". Nothing is written and no check is started. Each item has an "Open" link to the page where it is acted on, and a `RefLink` to its subject when it has one.

- Sort (`sortItems`): severity (error, warning, info; items with no severity last), then source (continuity, suggestion, task), then title.
- URL state: `?source=continuity|suggestion|task` and `?severity=error|warning|info`, repeatable; unknown values are dropped. The filters are checkboxes in the explorer panel "Queue filters". A list that is empty or holds every value is left out of the address.
- The severity filter narrows continuity findings only. Suggestions and tasks have no severity and always show; the panel says so.
- The summary line (`role="status"`) reads like "5 items: 2 errors, 1 warning, 1 suggestion, 1 task", or "N of ..." when filtered. Empty: "Nothing to review".
- Style and grammar checks are linked (to `/books/:id/style`), not run.
- Accessibility: severity shows an icon (`aria-hidden`) and the word; each "Open" link has the label "Open: <title>".

## Graph

Code: `apps/web/src/world/WorldGraph.jsx`, `graph-model.js`, `world-graph.css`; the planner's `RelationshipGraph` is reused.

URL state: `?view=relationships|connections` (default `relationships`) and `?node=<entry id>`. The explorer panel "Graph options" holds the view switch (two buttons with `aria-pressed`) and, in Connections, a "Show connections of" select that lists the book's characters (every entry when it has none).

- **Relationships**: `RelationshipGraph` over `GET /api/books/:b/relationships` (`relationshipsUrl`). With none, the page points to Plan, Lanes.
- **Connections**: `GET /api/books/:b/graph?node=<id>&kinds=explicit,inferred`, drawn as a radial SVG: the centre node in the middle and its neighbours on a circle. Neighbours are ordered entries, scenes, plot threads, events, then by name; at most 40 (`GRAPH_CAP`), with "Showing 40 of N connections." when cut.
  - Solid line: a link written in the text or fields (explicit). Dashed line: the name appears in the scene text (inferred; dashed only when every edge to that neighbour is inferred). A legend gives both as a sample line and words. Each line is labelled.
  - Every node with a page is a focusable link with a label like "Entry Port Aldine"; the centre says "(centre)".
  - The same connections follow as a list grouped by kind, each a `RefLink`, with "written" or "inferred" and the relation.
  - Under 768 px the SVG is hidden (`@media (max-width: 767px)`) and the list remains.
- When `?node=` is absent the node is the selection if it is an entry of this book; the page itself selects nothing, so a plain `/graph?view=connections` shows "Pick a character to see what it is connected to."
- A `503` shows "The story index is still being built." with "Try again".

### In the story (entry inspector)

Code: `apps/web/src/world/EntryStory.jsx`, `story-model.js`; one render line `<EntryStory ... />` in `apps/web/src/codex/EntryInspector.jsx`.

For an entry of type `character`, the inspector gains an "In the story" section: "Knows by chapter" (`GET .../knowledge?character=<id>&at=<chapter>`, with a "Knows by the end of" select that defaults to the latest chapter; "The whole book" omits `at`) and "State changes" (`GET .../state-events?chapter=all`, filtered in the page to the entry, chapter order). It links to the AI Workspace ledgers. It renders nothing for other entry types, and nothing when the `workspace` module (which gates the ledgers) is off. It is read-only.

## Ideas

Code: `apps/web/src/notes/IdeasView.jsx`, `ideas-page.jsx`, `ideas-model.js`.

An idea is a research note tagged `idea` that is not archived. No new note kind or field exists. The inbox is `GET .../notes`, newest update first.

- Filters: `?show=all|open|parked|promoted` (default `all`). Open means neither parked nor promoted. Promoted means tagged `promoted` or linked to a Codex entry. In the studio the filters are the explorer panel "Idea filters" with counts; in the classic layout they are a `nav` of the same name.
- Capture: "New idea" form, title required. `POST .../notes` with `{ kind: 'research', title, tags: ['idea'] }`; when text is given, the note is read back and `PUT .../notes/:id/body` stores it with the file hash. If the second write fails the idea is kept and the message says the text was not saved.
- Park and unpark: `POST .../notes/:id/fields` with the tags gaining or losing `parked`.
- Archive: `POST .../notes/:id/archive`; the message says it is in the Notes archive and can be restored there.
- Promote to Codex (dialog, name and type, type defaulting to `character`): step 1 `POST .../entries` with `{ type, name, status: 'seed', body: 'From idea: [[<note id>]]\n' }`; step 2 `POST .../notes/:id/fields` adds the tag `promoted` and the entry to the note's links, keeping the tags and links it had. If step 1 fails nothing is created. If step 2 fails the entry is kept and the dialog says it was created but the idea could not be linked.
- Writes go one at a time through `useWrites().track`; the list is read again after each.

## Preflight

Code: `apps/web/src/publish/PreflightView.jsx`, `checks.js`, `details.js`, `publish.css`.

The page has the Checks section as its main content, an "EPUB validation" section, and, in the shell inspector panel "Book details", the "Book details & edition" form. Outside the studio the form is placed in the page.

- **Export checks.** They run only when the author clicks "Run the export checks" (again: "Run the export checks again"). Each check builds a whole export on the server: `GET /api/books/:b/export?format=` for `markdown`, `docx` and `epub`, one after another; PDF is not checked. A success reports the size; a `500 export_failed` is Blocking with the first three problems; any other failure is Advisory ("could not be checked"). The file is not kept. After a successful save of the details, the checks run again only if the author had already run them.
- **Items.** Each is Passed, Advisory, Blocking or Checking, shown as an icon plus the word, grouped Exports, Book, Interior, with a one-line summary (`role="status"`). Book items (`bookItems`): no scenes (blocking), structure errors (blocking) or warnings (advisory), no pen name, no language, ISBN missing or failing its check digit (advisory). Interior items: trim and font, copyright text, "About the author" text.
- **EPUBCheck.** A button, "Check the EPUB with EPUBCheck", starts it; it never starts by itself. Start, poll, cancel and downloads use `export/validation.js`. A reader role sees the button disabled with a note. A running check is cancelled when the page is left.
- **Book details & edition.** Fields: Subtitle, Pen name, Genre (comma-separated), Language, Edition, ISBN. The form checks the same rules as the server before sending (`detailProblems`) and sends only changed fields (`patchOf`; an emptied field is `null`, genre is a list). It reads the current values and the `sha256` from `GET .../raw?path=book.md`. A `409` shows "changed somewhere else" with "Load the latest details". A viewer sees the values as a read-only list.
- Accessibility: fields have labels, help text and error text tied with `aria-describedby`; `aria-invalid` on a bad field; save results in a `status` region and refusals in an `alert`.

## Format additions

Code: `packages/format/src/schema.mjs`. Doc: `docs/format.md`, "Book details: `book.md`". Additive within v1: a book without the fields stays valid.

| Field | Rule |
|---|---|
| `isbn` | `isValidIsbn`: ISBN-10 or ISBN-13, hyphens and spaces allowed, check digit must match (`X` allowed in ISBN-10). Otherwise `E102` at `isbn`. |
| `edition` | One line, at most `EDITION_MAX` (80) characters, no control characters. Otherwise `E102` at `edition`. |

`isValidIsbn` and `EDITION_MAX` are exported from `@storyforge/format`.

## Endpoint: `PUT /api/books/:b/metadata`

Code: `apps/server/src/router.mjs` (route `book-metadata`), `apps/server/src/policy.mjs`, `packages/core/src/fs-writes.mjs` (`checkBookMetadata`, `withBookMetadata`, `setBookMetadata`).

Body: `{ base_sha256, subtitle?, pen_name?, genre?, language?, edition?, isbn? }`. `base_sha256` is required: the sha256 of `book.md` as the caller read it. At least one other key must be sent. Keys outside the six are refused.

Values: a string (trimmed), or `null`, or an empty string, which removes the key. `genre` may also be a list of strings, or one comma-separated string; an empty list removes it.

| Field | Limit |
|---|---|
| `subtitle` | 200 characters |
| `pen_name` | 80 characters |
| `edition` | 80 characters |
| `genre` | at most 10 entries, each at most 40 characters |
| `language` | a tag matching `^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$`, at most 35 characters |
| `isbn` | a valid ISBN-10 or ISBN-13 |
| all text | one line, no control characters |

Responses:

- `200 { ok: true, changed: [keys], sha256, unchanged?: true }`. `changed` lists the keys sent when the file changed and is `[]` with `unchanged: true` when `book.md` already said so; `sha256` is the new hash (the old one when unchanged).
- `400 { error: 'bad_request', code: 'BAD_ARGS', message }`: body not an object, `base_sha256` missing or empty, or nothing to change.
- `400 { ok: false, code, field, message }`: a value or key refused (`BAD_ARGS`, `field` names it), or a `book.md` that cannot be edited (`NOT_A_DOCUMENT`: front matter not terminated, unreadable, or not a mapping). Any other write failure code is also 400 except `ROLLED_BACK`, which is `500`.
- `409 { error: 'conflict', code: 'CONFLICT', current: null }`: `base_sha256` is not the file's current hash, or the file changed during the write. Nothing is written.
- `404 { error: 'not_found' }`: unknown book, or no `book.md`.

Roles: class `write` in `policy.mjs`. Editor and owner may call it; the shared-mode test (`apps/server/test/shared-mode.test.mjs`) covers viewer, reviewer, share link and anonymous callers getting 403 or 401 with `book.md` unchanged.

### Write rule (byte-precise)

`withBookMetadata` edits the front matter text, not a re-serialised document. Only the lines of keys whose value really changes are rewritten.

- A key that already holds the requested value is left exactly as written, quoting and spacing included.
- A changed key has its own line replaced (text after the value on the same line, such as a comment, stays). A block list value (`genre:` then `- a` lines) is replaced as a whole.
- A removed key has its whole line removed; a removal of an absent key does nothing.
- A new key is appended at the end of the front matter.
- Comments, other keys, the line ending (CRLF stays CRLF) and the body bytes are unchanged.
- A text value is written plain when it reads back as the same string; otherwise it is double-quoted (a JSON string). Genre is written as a one-line list, `[a, b]`, with an item quoted unless it is simple words.
- When nothing differs, no write happens and the answer is `unchanged: true`.
- A change is one journaled store write guarded by the hash, followed by the index update.

## Export changes

Code: `packages/export/src/epub.mjs`, `interior.mjs`, `manuscript.mjs` (reads `isbn` and `edition` from the front matter).

- EPUB: with a valid ISBN (hyphens and spaces stripped, ISBN-10 or ISBN-13 shape) the package identifier is `urn:isbn:<digits>`; the book id (or slug) is kept as a second `dc:identifier`. Without one the identifier is the book id or slug, as before.
- Interior: the copyright page prints the edition and, below it, `ISBN <value>` (as stored), each as its own paragraph, after the copyright text.

## Browser verification

Verified in browser 2026-11-28 (lead, not part of the automated tests):

- Every new page renders one `main` with its h1, with the explorer and inspector panels listed above, and no horizontal scroll at 1440 px.
- Project Home tiles show live data.
- The Connections graph draws Port Aldine with 4 neighbours.
- An idea was captured and promoted: the entry was created, the idea was marked promoted, and no diagnostics were raised.
- An ISBN with a wrong check digit was refused in the form.
- A valid ISBN was saved, and only the `isbn` line was added to `book.md`.

## Known limits

- Running the Preflight export checks builds a full markdown, Word and EPUB export each time.
- "In the story" reads all state events of the book (`chapter=all`) for each character entry opened, and filters them in the page.
- The Graph page selects nothing. Connections needs the picker or `?node=` unless the selection is already an entry.
- In the Review queue, severity applies to continuity findings only.
- Recent is keyed by address, so it can list two Graph entries that differ only in the query.
- Preflight reads the six details from the `book.md` text with a simple line reader (`parseDetails`); a value it cannot make sense of reads as empty in the form.
- The P2 limit "Project Home is still the Insights page" no longer holds: `/home` opens Overview. Insights is still its own page and is a view of Project Home.

## Not in Phase 4: need new data, owner decision

- Decision records and alternatives.
- Named editorial passes with progress.
- A "defer" action for findings.
- Export history.
- Author-defined world rules.
- Named scene collections.
- Cover upload.
- Milestone and recent-activity tiles on Project Home.

## Tests

| File | Covers |
|---|---|
| `apps/web/test/project-home.test.mjs` | Project Home tiles and model. |
| `apps/web/test/review-queue.test.mjs` | Review queue model, filters, page. |
| `apps/web/test/world-graph.test.mjs` | Graph model, layout, views, "In the story". |
| `apps/web/test/ideas.test.mjs` | Ideas model, requests, page, promote. |
| `apps/web/test/preflight.test.mjs` | Export checks, items, details form and requests. |
| `apps/web/test/platform-modes.test.mjs`, `workspace-context.test.mjs`, `studio-shell.test.mjs` | Updated for the new views and routes. |
| `packages/core/test/book-metadata-write.test.mjs` | `withBookMetadata`: unchanged bytes, append, own-line rewrite, removal, quoting, block lists, CRLF. |
| `apps/server/test/book-metadata.test.mjs` | The route: success, partial update, removal, 400, 409, 404, YAML-looking values. |
| `apps/server/test/shared-mode.test.mjs`, `m07-proof.test.mjs` | Role and class of `book-metadata`. |
