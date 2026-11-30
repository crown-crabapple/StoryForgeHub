# V3-P6 contract — connected series studio

Phase 6 builds on the series support that already exists:

- A series is a folder with a `series.md`.
- Its shared codex lives under `<series>/codex/` and `<series>/archive/`.
- Books sit one level inside the series folder.
- A book's own entry shadows a shared one with the same slug (W309).
- `[[book-or-series-slug:target]]` links reach other books.

Code: `packages/format/src/{library,world,links}.mjs`, `packages/core/src/{fs-world,create-series,move-book,fs-planner}.mjs`, `apps/server/src/book-scope.mjs`.

Plan: phased plan, Phase 6.
Spec: master spec §5.4.

## Decision: the series is the universe

The plan proposes a new "universe manifest" root above books. Phase 6 does **not** add one. The series folder already holds shared canon with stable ids, book membership and override by slug. A root above series would need a new library depth (discover only looks two levels down), and it would change where books may live. That is a format migration, and it stays an owner decision.

Everything below works on one series. A standalone book is unchanged: every new route answers for it with an empty, well-formed result, and nothing new appears in its views.

## Scope

1. **Permission fix.** For a limited member, graph nodes from other books are emptied of title and path.
2. **Series studio page.** A new Plan-mode view, `series`, with:
   - the books of the series in order
   - characters across books (from `seriesPlan`)
   - the series timeline
   - canon snapshots
3. **Series timeline.** One list of timeline events across the books of the series, in book order, then each book's own order.
4. **Shared entry usage and impact.** For a shared entry, the books that use it (links and mentions) and the books that shadow it. It is shown before a shared entry is changed.
5. **Canon snapshots.** A named, dated record of the shared codex's state (ids, slugs and content hashes), stored in the series. For each book you can see "changed since snapshot", including a text diff for an entry changed since the snapshot.
6. **Detach a book from its series.** This is the reverse of move-to-series. It has a preview that lists the shared entries the book uses, with a choice to copy them into the book first.

## 1. Permission fix (`book-scope.mjs`)

`GET /api/books/:b/graph` for a limited member: each node with `external: true` whose `book_id` is a book the member has no role on gets `name: null` and `path: ''`. Its `id` and `kind` stay, because the link already names them. Series nodes are unchanged, since shared entries belong to every book of the series.

Test: `apps/server/test/shared-books.test.mjs` gets a case for a limited member whose book A links `[[bookB:slug]]`.

## 2. Series timeline

`GET /api/books/:b/series-timeline` returns:

```js
{
  series: { id, slug, title } | null,   // null for a standalone book (books: [])
  books: [{ id, slug, title, series_number, events: [/* the book's GET /timeline events, unchanged shape */] }],
  hidden: 0                             // books left out for a limited member
}
```

- Books are in `series_number` order. Events keep each book's own order. Nothing is reconciled across books, because story dates are free text.
- Core: `seriesTimeline(bookId)` in `packages/core/src/fs-timeline.mjs` (or a new `fs-series.mjs`) uses `getTimeline` for each book.
- Route: router, class `read`. In `scopeRead` it is narrowed like `series-plan`: books filtered, `hidden` counted.

## 3. Shared entry usage and impact

`GET /api/books/:b/entries/:e/series-usage` returns:

```js
{
  shared: boolean,                      // false: the entry is the book's own; books: []
  series: { id, slug, title } | null,
  books: [{ id, slug, title, series_number,
            links: number,              // links/references to the entry id in that book
            mentions: number,           // mention count in that book's index
            scenes: [{ id, title }],    // up to 20 scenes that link or mention it
            shadowed: boolean }],       // the book has its own entry with the same slug (W309): the shared one does not reach it
  hidden: 0
}
```

- The answer lists every book of the series, including ones with zero use.
- Narrowed like `series-plan`.
- Class `read`.

Web: the Codex entry inspector, for a shared entry, shows "Used across the series" with one row per book. Before a save of a shared entry's fields, body, slug or archive state, it shows "This changes N books: …" and asks to confirm. Saves themselves are unchanged (journaled, undoable).

## 4. Canon snapshots

### Format (additive, optional)

`<series>/canon/<slug>.md`, schema `storyforge.canon-snapshot/v1`:

```yaml
---
schema: storyforge.canon-snapshot/v1
id: note_<ULID>
slug: book-one-published   # = file stem
title: Book One published
taken: 2026-11-29T14:00:00Z
book: book_<ULID>          # optional: the book this snapshot marks
entries:                   # every live shared entry at the time
  - { id: entry_<ULID>, slug: maren-hollis, sha256: <hex of the file bytes> }
---
Optional note (Markdown).
```

- The content of each entry at snapshot time is kept as a content-addressed copy, `<series>/canon/objects/<2hex>/<sha256>`. This is the same layout the receipts use, and it lets a later diff show the old text.
- `canon/` is outside `codex/` and `archive/`, so the shared-world walk and the validator ignore it. Snapshot files are validated by their own reader, and a bad file is a listed problem, never a crash.
- Snapshots are never edited. Removing one is a journaled delete (trash) of the `.md`. Objects are left alone, because other snapshots may share them.

### Routes

| Method | Path | Class | Does |
|---|---|---|---|
| GET | `/api/books/:b/canon` | read | `{ series, snapshots: [{ id, slug, title, taken, book, entries: n }], problems: [] }` |
| GET | `/api/books/:b/canon/:slug` | read | One snapshot plus `drift: [{ id, slug, state: 'same' \| 'changed' \| 'archived' \| 'removed' \| 'added' }]` comparing it to the live shared codex |
| GET | `/api/books/:b/canon/:slug/diff/:entryId` | read | `{ before: string \| null, after: string \| null }`, the entry text then and now |
| POST | `/api/books/:b/canon` | admin | Body `{ title, slug?, book?, note? }`. Takes a snapshot (store batch in the series store: objects then the `.md`). Returns `{ snapshot, opId }` |
| POST | `/api/books/:b/canon/:slug/delete` | admin | Trashes the snapshot file (journaled). Returns `{ opId }` |

- Creating or deleting is a series write, so `guardSeriesWrite` refuses a limited member (`SERIES_ONLY_ALL`).
- A standalone book gets `{ series: null, snapshots: [] }` for the reads, and `409 NOT_IN_SERIES` for the writes.
- Add both writes to `WRITE_CLASSES` and the m07-proof SAMPLES.

## 5. Detach a book from its series

`POST /api/books/:b/detach-from-series`, route `book-detach-from-series`, class `admin`.

- Body: `{ dryRun?: boolean, copyShared?: boolean (default true), expectSeries: '<series slug>' }`.
- **Preview** (`dryRun: true`, nothing changes) returns:

  ```js
  { ok: true, dryRun: true, series: { slug, title }, folder: '<new top-level folder name>',
    used: [{ id, slug, name, links: n, idRefs: n }],  // shared entries the book reaches, directly or through a shared entry it reaches
    unresolved: [{ id, slug, links: n, idRefs: ['<file>'] }],  // what breaks: links when copyShared is false; id references always
    conflicts: [] }                         // a top-level folder with the book's folder name already exists: refused
  ```

- **Run:**
  1. If `copyShared` is set, each used shared entry is copied into the book (`copyEntryIntoBook`, a new id with the same slug, so the book's links resolve by slug).
  2. The folder moves to the library root (`moveTree`, the same journaled and recoverable op as move-to-series, in reverse).
  3. `series_number` is removed from book.md.
  4. The answer is `{ ok: true, bookId, path, from, series, copied: [{ from, id, slug, opId }], unresolved: [...], warning? }`.
- **Id references.** A copy gets a new id, because ids are unique across the library (E201). A place that names a shared entry by its id (an arc's character, a clue knower, a relationship, a front-matter reference) cannot follow the copy, so the preview always lists it as unresolved. Wiki-links resolve by slug, so they do follow the copy.
- **Not copied.** Archived shared entries are not copied. Neither is an entry whose slug the book already uses for its own: the book's entry already takes those links.
- **What is kept:**
  - The book id and every id inside the book.
  - The shared files stay in the series.
  - Snapshots that name the book stay.
- **Refusals:**
  - `NOT_IN_SERIES` (409)
  - `SERIES_CHANGED` (409, `expectSeries` differs)
  - `FOLDER_TAKEN` (409)
  - `COPY_FAILED` (409): a copy failed, and the book was not moved. The answer lists `copied`, the copies already made. Each is its own journaled operation and can be undone.
- **Reconnecting** is the existing `POST /api/books/:b/move-to-series`. A test checks that detach then move back keeps every id and that links resolve again.
- Add the route to `WRITE_CLASSES` (admin) and to the m07-proof SAMPLES.

## Web

- **Series page.** Mode Plan gains a view `series` with the label "Series", only when the book is in a series. It sits at `/books/:id/series` (a `STUDIO_TABS` entry) and is rendered by `apps/web/src/series/SeriesStudio.jsx`. Its sections:
  - **Books:** cards in order, each linking to its Project Home.
  - **Characters across books:** shared characters by book, from `series-plan`.
  - **Timeline:** columns per book, with events in order.
  - **Canon snapshots:** a list, "Take snapshot" (owner), and a snapshot view showing drift. Each changed entry has "Show changes" (a word diff, reusing `ai/diff.js` `wordDiff`).
  - **Leave the series:** owner only. It opens the detach preview dialog, with the copy choice explained in plain words.
- **Entry inspector.** It gains the "Used across the series" section and the impact confirm (section 3).
- **Limited members.** They see "N books are not shown" when `hidden > 0`.

## Tests

| Area | Tests |
|---|---|
| Graph narrowing | in `apps/server/test/shared-books.test.mjs` |
| Series timeline, usage | `packages/core/test/series-read.test.mjs`, `apps/server/test/series-routes.test.mjs` |
| Canon snapshots | `packages/core/test/canon.test.mjs`, server routes in `series-routes.test.mjs`, a format test for the snapshot reader |
| Detach | `packages/core/test/detach-book.test.mjs`: preview, copy and no-copy, ids kept, move back resolves, crash recovery via the `moveTree` journal, `FOLDER_TAKEN` |
| Web | `apps/web/test/series-studio.test.mjs`, an inspector usage render test |

## As built

- `GET /canon/:slug` is flat: the snapshot fields, plus `series` and `drift`. Drift rows follow the snapshot's own order, then `added` rows sorted by slug.
- `GET /canon/:slug` and `/diff/:entryId` answer 404 for a standalone book. Only the list has an empty shape.
- `POST /canon` answers 201 `{ snapshot, opId }`. A `book` field that is not a book of the series is 400 `BAD_ARGS` with `field: 'book'`.
- The web picks up `series` from `/api/books`, where it is the series slug or null. The Series view and its palette command appear only when it is set.
- Saving a shared entry: field edits, slug changes and archive or restore add "This changes N books: …" to the existing preview dialog. "Edit text" asks once before opening the editor. N leaves out books that shadow the entry.

## Known limits

- Deleting a snapshot moves the file to the series trash (journaled). The generic op restore cannot undo a removal yet, so bringing a snapshot back means copying it out of `trash/<opId>/`.
- `mentions` in series usage is always 0 for shared entries. A book's index counts mentions of its own entries only. Links are counted.
- A snapshot's `book` field can name a book that a limited member cannot open. Canon reads are series data and are not narrowed.
- Series usage does not refresh by itself after a save.
- There is no universe root above series. That needs an owner decision (see the top of this contract).
- After a detach, labels that only the series defined (`series.md` labels) are no longer defined for the book, so entries that use them warn W311. The preview does not list them yet.
- After a reconnect, the copies made at detach shadow the shared entries (W309). The author can delete a copy to go back to the shared entry.
