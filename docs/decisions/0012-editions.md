# ADR 0012 — Editions as book files, with a virtual primary edition

**Status:** accepted 2026-11-30 (owner decision 2026-11-29: multiple editions per book; accepted when M4 started). Plan: [Phase 9 engineering plan](../plans/v3/phase9-engineering-plan.md).

## Context

- Today a book has one edition: `isbn` and `edition` in `book.md`, interior settings in `book.md` `preferences.interior`, one `cover:` path. Export options are query parameters only.
- The owner decided: several named editions per book (e.g. Paperback, Ebook, Hardcover), each with its own interior settings, ISBN, version, front/back matter choices, cover assets and distribution metadata; one is primary.
- Format v1 changes must be additive ([compatibility](../compatibility.md)). The database stores book files as `library_file` rows, so a new book file kind needs no database code.

## Decision

| Concern | Choice |
| --- | --- |
| Storage | One file per edition: `publish/editions/<slug>.md`, schema `storyforge.edition/v1`. |
| Fields | `id slug name format(print, ebook, hardcover) primary isbn? version? interior{…} include{front[], back[], exclude_statuses[]} cover? distribution{bisac[], keywords[], price?{amount, currency}, publication_date?, publisher?}`. Body: notes. |
| Interior | Same keys and limits as `preferences.interior` (`packages/format/src/preferences.mjs`). An edition's interior overrides the book's; missing keys fall back to the book, then the library and profile defaults. |
| No edition files | The book has one virtual primary edition built from `book.md` (`isbn`, `edition`, `preferences.interior`, `cover`). Nothing changes for existing books. |
| First edition | "Create editions" writes the primary edition file from the virtual one, then the author adds more. `book.md` keeps its `isbn`/`edition` for older readers. |
| Primary | Exactly one edition file has `primary: true` when any exist. Two or none is a validator error. |
| Export | `GET /export?…&edition=<slug>`. Without it, the primary edition. |
| EPUB metadata | The edition's ISBN is the identifier; distribution fields fill the matching OPF metadata. |
| Templates | Book templates do not keep editions. |

## Consequences

- Existing books and older readers see no change until an author creates editions.
- Backup, restore and database import carry editions with no new code.
- Two ISBN sources exist after the first edition is created (`book.md` and the primary edition). The edition wins; the Publishing studio says so and offers to update `book.md`.

## Rejected

- Editions as a list inside `book.md`: one file grows with every edition, and every edition change becomes a `book.md` conflict.
- Editions in the database only: breaks the rule that book data is portable Markdown.
