# V3-P3 contract — connected story intelligence

This describes Phase 3 as built. It extends [V3-P1](V3-P1-workspace-shell.md) and [V3-P2](V3-P2-studio-modes.md). Decisions: [ADR 0008](../decisions/0008-story-ref.md) (StoryRef, with its Phase 3 amendment) and [ADR 0007](../decisions/0007-workspace-state-persistence.md) (workspace state).

## Scope

- A `StoryRef` module that names a story object in one way, shared by the server and the web app.
- Two read routes: the links that start at an object, and compact summaries for refs.
- A selection: the object the address shows, offered to the explorer and the palette.
- A Connections panel in the explorer, preview cards on object links, a Pinned list, a context basket and a one-line progress footer.
- Object search in the command palette.

No AI is used anywhere in Phase 3. The basket is a list the author copies; feeding it to AI is Phase 5. No book content is written. The only stored change is two new per-book lists in the workspace document.

## StoryRef module

Code: `packages/format/src/story-ref.mjs`, exported as `@storyforge/format/story-ref` (`packages/format/package.json`, `exports`). The module is pure: no Node imports and no I/O. `eslint.config.mjs` lets `apps/web` import it next to `@storyforge/format/rich`; no other `@storyforge/*` import is allowed there.

A ref is `{ kind, bookId, id, section?, anchor? }`. `anchor` is `{ anchorId?, from?, to? }` (`from` and `to` are non-negative integers).

| Export | Behaviour |
|---|---|
| `REF_KINDS` | `scene`, `entry`, `thread`, `event`, `note`, `canvas`, `task`, `suggestion`. `chapter` and `receipt` are not kinds yet. |
| `validRefId(kind, id)` | scene `scene_<ULID>`; entry, thread, event `<prefix>_<ULID>` or a slug; note, task, suggestion `note_<ULID>`; canvas a file slug. |
| `isRef(v)` | `true` for a well-formed ref. |
| `makeRef(kind, bookId, id, extra?)` | A ref (`extra` may carry `section` and `anchor`). Throws `TypeError` when the parts are not a valid ref. |
| `formatRef(ref)` | `"<kind>:<id>"`, the id URL-encoded. Throws `TypeError` for a non-ref. |
| `parseRef(text, bookId)` | `{ kind, bookId, id }`, or `null` for an unknown kind, a wrong id for the kind, a missing book id, a bad escape, or text over 200 characters. |
| `refKey(ref)` | `"<bookId>/<kind>:<id>"`. |
| `sameRef(a, b)` | Same book, kind and id (`section` and `anchor` do not count). |

The kind is always explicit: tasks, suggestions and notes all use `note_` ids, so a kind is never read from an id.

## Endpoints

Code: `apps/server/src/router.mjs` (`GET /api/books/:b/...` read routes), `packages/core/src/fs-repository.mjs`, `packages/core/src/resolve-ref.mjs`, `packages/index/src/queries.mjs`.

### `GET /api/books/:b/outlinks/:id`

The link rows that start at object `:id`: its wiki-links and front-matter references. It is `backlinks` the other way round and returns the same row shape plus `target_title`.

- `200`: an array of `{ src_id, src_path, src_kind, src_title, location, raw, target_id, target_kind, target_title, resolution }`, in index order. `src_path` is book-prefixed, as in backlinks. `target_kind` falls back to the indexed object's kind. `target_title` is set when the index holds the target as an object. `[]` for an object with no links.
- `404`: unknown book, or an extra path segment.
- `503 { error: 'index_not_ready' }`: the index is not built yet (a rebuild has started).
- Matching is by id only, not by slug.

Source: `getOutlinks` in `fs-repository.mjs`; `outlinks(id)` in `queries.mjs`.

### `GET /api/books/:b/refs?ids=<kind>:<id>,<kind>:<id>`

Compact summaries for refs of book `:b`.

- Query: `ids`, comma-separated, 1 to 50 entries (`MAX_REFS`). Each entry is parsed with `parseRef(part, b)`.
- `200 { refs: [...] }`, one entry per requested ref, in request order. A repeated ref is answered each time, in place.
- Each entry: `{ ref: "<kind>:<id>", state: 'ok' | 'archived' | 'missing', kind, id, title, summary, facts? }`.
  - `id` is the object's own id; a slug in the request resolves to it (entry, thread, event).
  - `title` is plain text; `summary` is plain text, at most 300 characters (ellipsis when cut). For a missing object `title` is `null` and `summary` is `''`.
  - `facts` holds the small kind-specific fields that have a value, and is left out when there are none.
  - No file path is part of the answer.
- A ref that names nothing, or a wrong kind for an id, is `missing`, never an error. A ref to an archived object is `archived`.
- `400 { error: 'bad_request', code: 'BAD_ARGS', message }`: `ids` absent or empty, more than 50 entries, or any entry that is not a valid ref (the message names it, cut at 80 characters).
- `404`: unknown book.

Facts by kind (`factsOf` calls in `resolve-ref.mjs`):

| Kind | Facts | Summary comes from |
|---|---|---|
| scene | `status`, `pov`, `act`, `chapter` | front-matter `summary`, else the first non-heading paragraph of the body |
| entry | `type`, `status` | `fields.summary`, `fields.Summary` or `fields.description`, else the body |
| thread | `status`, `type` (from `kind`) | `summary`, else the body |
| event | `when` | `summary`, else the body |
| note | `type` (`research`, `doc` or `source`) | `summary`, else the body |
| task | `status` (default `open`), `for` (`ai` or `author`) | the body |
| suggestion | `status`, `target`, `target_title`, `source` | the rationale before the diff block; title is "Suggestion for <target title>" |
| canvas | `nodes`, `edges` | "<n> cards"; an unreadable canvas says "This canvas cannot be read." |

The route reads and validates the whole book once per request (the existing cached read), holds the shared lists once, and opens only the canvas files that were asked for. Nothing writes.

### Permissions

`classifyRead` in `apps/server/src/policy.mjs` puts both routes in the book-scoped `read` class with `shareable: false`: a member of the book may read them; a share link may not. There is no policy change. In shared mode a member limited to another book, and a share link, get `403` (`apps/server/test/refs.test.mjs`).

## Selection

Code: `apps/web/src/platform/selection.js`, `ref-href.js`; provided in `platform/StudioShell.jsx`.

The selection is the object the current address shows. It is derived from the URL on each render and never stored or written, so Back, Forward and a pasted link restore it.

| Address | Selection |
|---|---|
| Write (book route), scene id in the path or `?scene=` | `scene` |
| `?view=threads` with `?thread=` | `thread` |
| Codex or Places tab, `?entry=` | `entry` |
| Timeline, `?event=` | `event` |
| Notes, `?note=` | `note` |
| Tasks, `?task=` | `task` |
| Plan, `?canvas=` | `canvas` |
| Continuity, `?suggestion=` | `suggestion` |

Anything else, an invalid id for the kind, and Book interior give `null`. A mode route is read as its view's route first (`selectionForLocation`). `StudioShell` provides the value through `SelectionContext` (`useSelection()`), passes it to the explorer, and puts it in the command environment (`selection`, `refTitle`).

`ref-href.js`: `refHref(ref)` is the page that shows a ref (each feature's own href helper), `null` for a kind with no page; `refKindOf(k)` maps an index kind to a ref kind (`research`, `doc` and `source` are `note`, unknown kinds `null`); `refFromLocation(route, search)` is the table above.

## Connections panel

Code: `platform/Connections.jsx`, `connections-model.js`, `use-refs.js`; registered in `platform/panels.js` as `core.connections` (explorer region, priority 100, shown only while a selection exists).

It shows two lists, "Links to" (outlinks) and "Linked from" (backlinks), loaded with `GET /api/books/:b/outlinks/:id` and `.../backlinks/:id`.

- Backlinks and outlinks match by id. When the selection came from a slug (`?entry=<slug>`), the panel waits for the ref summary and uses the object's real id (`linkTargetId`). If the slug resolves to nothing, both lists read "Nothing yet." and no link request is made.
- One row per target (outlinks) or per source (backlinks); repeats are dropped.
- Row kinds, from `resolution`:

| `resolution` | Row |
|---|---|
| `broken`, `wrong_kind` | the raw link text, a "broken link" note, and an "Open source" link to the object that holds the link (when that object has a page) |
| `archived` | title as text, note "archived", no link |
| `cross_book` | title as text, note "another book", no link |
| anything else | a `RefLink` with a Pin button when the target has a ref and a page; otherwise plain text |

- Each list shows at most 20 rows (`LIST_CAP`); "Show all (N)" expands it.
- A `403` or `404` from a link read is an empty list. A `503` shows "Connections are being indexed…" with a "Try again" button. Any other failure shows "Connections could not be loaded." with "Try again". While loading it says "Loading connections…".
- Kinds the index does not track as refs (the planner kinds) show as text; there is no outgoing list for them.

## Preview cards

Code: `platform/RefPreview.jsx`, `ref-preview-model.js`, `use-refs.js`.

`RefLink({ target, label, missing?, className? })` is a link to the object's page (plain text when the kind has no page or `missing` is set) with a card. The ref prop is named `target` because `ref` is reserved by React.

- Hover shows the card after 300 ms (`HOVER_DELAY_MS`). Keyboard focus shows it at once.
- Leaving starts a 250 ms delay (`HIDE_DELAY_MS`), so the pointer can move onto the card, which stays open while the pointer is on it. Blur, scrolling and resizing hide it.
- Escape closes it even when the link has no focus (a `document` key listener while open).
- The card is `role="tooltip"`, linked to the link by `aria-describedby`, and never takes focus.
- Content is text only: kind label, title, a note for an archived or missing item, up to the kind's listed facts (strings and numbers, at most 120 characters each), and the summary. Nothing from the server is rendered as markup. A missing object reads "This item is missing, or you do not have access to it."
- The card is placed below the link when it fits, else above, clamped inside the viewport (`placeCard`).

Summaries come from one shared client cache (`createRefStore`, `useRefSummaries`): requests in the same tick are batched per book in groups of at most 50 (`REFS_BATCH`), entries live 60 s (`REFS_TTL_MS`), a failed batch is kept 5 s, and a `403` or `404` is stored as `missing`.

## Pins and basket

Code: `platform/workspace-state.js`, `Collections.jsx`, `core-commands.js`, `connections-model.js`.

Workspace document, per book: `books[b].pins` and `books[b].basket`, each a list of `{ ref, label }`. `ref` is the text form (`formatRef`); `label` is a string of at most 120 characters (blank becomes the ref text). The version stays `v: 1`. Limits (`LIMITS`): pins 20, basket 50.

| Function | Behaviour |
|---|---|
| `pinsOf`, `basketOf` | The list, or `[]`. |
| `pinRef`, `addToBasket` | Append. No change for an invalid ref, a ref of another book, a duplicate, or a full list. |
| `unpinRef`, `removeFromBasket` | Remove; no change when absent. |
| `clearBasket` | Empty the basket of one book. |

On read, an entry that is not a string-labelled valid ref of the book is dropped, and a field that is not an array is ignored, each with a recorded problem.

Commands (group "Item"; refuse with a reason when disabled):

| Id | Label | Disabled when |
|---|---|---|
| `core.ref.pin` | Pin this item | no selection; already pinned; 20 pins |
| `core.ref.unpin` | Unpin this item | no selection; not pinned |
| `core.basket.add` | Add this item to the basket | no selection; already in; 50 items |
| `core.basket.copy` | Copy the basket as a list | no book; basket empty |
| `core.basket.clear` | Clear the basket | no book; basket empty |

Explorer (`Explorer.jsx`), top to bottom: Recent, Pinned, contributed panels (Connections), the page slot, Basket, progress footer.

- Pinned: a `RefLink` and an Unpin button per item. Shown only when there are pins. The live title replaces the stored label; a missing object is plain text.
- Basket: collapsed by default, headed "Basket (N)" with `aria-expanded`. Open, it lists items with Remove, a "Copy as list" button and "Clear basket", which asks "Clear N items?" with Yes and No. The result of copying is announced in a polite status region and shown beside the buttons.
- Copy format (`basketMarkdown`): one Markdown line per item that has a page, `- [Title](<absolute app URL>)`. The title is the live title, else the stored label; brackets and backslashes in it are escaped. Items with no page are skipped. The clipboard call is `copyText`; the message is "Copied N items" or "Could not copy: ...".

## Palette object search

Code: `platform/use-object-search.js`, `palette-model.js`, `CommandPalette.jsx`, `palette-search.css`.

`CommandPalette` takes a `bookId` prop (`StudioShell` passes it). With a book and a query of at least 2 characters (trimmed, at most 200), `useObjectSearch` calls `GET /api/search?book=<id>&q=<query>&limit=8&kinds=scene,entry,thread,event,doc,research` after a 150 ms debounce. A newer query aborts the older request and a stale answer is ignored.

- `objectRows(hits, bookId)` makes rows in the group "In this book". It skips hits of another book, hits whose path starts with `archive/`, kinds with no ref or page, and invalid ids. A row's label is the title ("Untitled" when blank); its detail is the kind label plus a snippet.
- `cleanSnippet` gives plain text of at most 120 characters: tags removed, wiki-links read as their label (`[[slug|Label]]` is `Label`, `[[slug]]` is `slug`), a cut-off link at either end dropped.
- `paletteRows` puts object rows after the command groups, and first when no command matches.
- A status line reads "Searching…" or "N results" (`statusText`).
- Ctrl+K does not open the palette while another modal dialog is open (`anotherModalOpen`: a `[role="dialog"][aria-modal="true"]` in the page).

## Progress footer

`ProgressFooter` in `Collections.jsx` reads `GET /api/books/:b/activity?days=1` and shows "Today: N words", with " · goal M" when a goal above 0 is set (`progressLine`). It shows nothing while loading, on an error, or when `today.net` is not a number.

## Browser verification

Verified in browser 2026-11-28 (lead, not part of the automated tests):

- Selecting a Codex entry by slug showed "Links to" (4) and "Linked from" (9).
- The hover card showed kind, facts and summary, stayed open when the pointer moved onto it, and closed on Escape.
- Pin added the item to Pinned and the pin persisted.
- Ctrl+K with "ferry" listed scenes and entries under "In this book".
- Ctrl+K did nothing while another dialog was open.
- An idle page made only the status poll (no request loop).

## Known limits

- `chapter` and `receipt` have no ref kind; there is no single read for them.
- `/refs` validates the whole book on each request (one cached read). Fine at current sizes; watch it on very large books.
- Search hits drop archived items by path prefix (`archive/`) only.
- In shared mode the book filter on `/api/search` runs after the limit (`apps/server/src/book-scope.mjs`), so a limited member's search can return fewer than 8 hits.
- "Copy the basket as a list" from the palette (`core.basket.copy`) gives no visible confirmation; only the explorer button shows one.
- The planner kinds have no outgoing-link list; they show as text.
- Connections is shown only for the kinds in the selection table.
- The basket is a list only. No AI reads it in Phase 3.

## Tests

| File | Covers |
|---|---|
| `packages/format/test/story-ref.test.mjs` | The StoryRef module. |
| `apps/server/test/refs.test.mjs` | `outlinks` and `refs`: every kind, slugs, missing and archived, the 50 limit and 400s, 503, GET only, policy class, shared-mode access. |
| `apps/server/test/m07-proof.test.mjs` | The new routes in the sampled read lists (member-only, not shareable). |
| `apps/web/test/connections.test.mjs` | The ref cache (batching, expiry, missing), link rows, the Connections panel states, `RefLink` markup and the preview card, selection, the progress line. |
| `apps/web/test/pins-basket.test.mjs` | Pins and basket functions, normalising stored lists, the five commands, the copy format, the Pinned and Basket sections. |
| `apps/web/test/palette-search.test.mjs` | Object rows, snippets, ordering, search state and debounce, palette markup, the modal guard. |
| `apps/web/test/platform-palette.test.mjs`, `platform-workspace-state.test.mjs` | Updated for object rows, the new commands and the new document fields. |
