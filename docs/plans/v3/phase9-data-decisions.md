# Phase 9: new data, owner decisions

Decided by the owner on 2026-11-29, by interview. These are the design-canvas features that Phase 8 left out because the app had no data for them ([Phase 8](phase8-design-fidelity.md), "Later, needs new data").

Every item below adds stored data. The database is the master copy (owner decision 2026-11-28, ADR 0004). New data goes through the repository and API layer. A Markdown export carries it where it belongs to the book. Per-user data goes in the per-user workspace store.

## Decided: build

| Area | Feature | Decision |
| --- | --- | --- |
| Revise | Editorial passes | Author creates named passes: a title, a checklist of goals, and chapters ticked as reviewed (gives progress). Findings can be filed under a pass. |
| Revise | Defer | A third state beside Accept and Decline: "hide until I reopen". Deferred items get their own tab. No dates. |
| Project Home | Milestones | Fixed stages: Outline, First draft, Revision, Beta read, Final edit, Publish. Author marks each done and may set a target date. |
| Project Home, Library | Activity feed | Server-side log per book: what changed (scene edited, note added, task done, entry updated), who, when. No text content stored. |
| Tasks | Priority | Optional High / Medium / Low on each task; lists sort by it. |
| Book | Planned totals | Optional planned chapter and scene counts in book settings; tiles show "x of y". |
| Book | Draft version | Free-text version field (e.g. "v0.7") in book settings, shown on the project card. |
| Shell | Notifications | In-app inbox only: new comments, suggestions, finished AI runs, share-link activity. Read/unread per user. No email. |
| Develop | Decisions | Decision records: a question, two or more alternatives, the chosen one, the rationale, open implications. Linked to ideas and Codex entries. |
| Develop | Idea fields | Stage (Idea, Explore, Refine, Decide) and priority (High / Medium / Low). Category comes from tags. |
| Develop | Inspiration board | Images uploaded into the book, tagged (e.g. Visual, World, Tone, Character), linkable to entries. |
| Develop | Development threads | No new data: group ideas and questions by shared tag. |
| Publish | Editions | Named editions per book (e.g. Paperback, Ebook, Hardcover). Each has its own interior settings, ISBN, version and front/back matter choices. One is primary. |
| Publish | Export history | Log each export: edition, format, time, who, file name. No copies of files kept. |
| Publish | Covers | Cover assets per edition (print, ebook, hardcover jacket); one is the book's main cover. |
| Publish | Publishing templates | Per-user named presets of interior settings (trim, fonts, chapter style, front/back matter switches), reusable across books. |
| Publish | Distribution | Metadata only, per edition: categories (BISAC), keywords, price, publication date, publisher. Written into EPUB metadata. No upload to any store. |
| World | World rules | A built-in "Rule" Codex type with a statement and scope. Shown in World and usable as AI and review context. Not checked automatically. |
| World | Canon | Per-entry canon level (Primary, Secondary, Tentative) and a list of confirmed facts, each with its source scene. Continuity can compare against facts. |
| World | Character states | Named states with a chapter range and notes, shown on the entry and in its arc stepper. |
| Plan | Chapter art | Optional image per chapter, uploaded into the book, shown on the Structure cards. |
| Plan | Scene dependencies | "Requires / enables" links between scenes and beats. Structure warns when a scene comes before something it requires. |
| Library | Pins and collections | Per user, in the workspace document (not in the books): pinned books and author-made collections. |
| Library | Universes | A shared world above several series that owns shared Codex entries (the Phase 6 "universe root"). |
| Library | Book templates | Start a new book from a template: structure, Codex types and settings. |

## Already covered

- Thread coverage: derived from scene thread tags in the Plan Structure inspector (Phase 8 M3). No new data needed.

## Next step

Engineering plan: [phase9-engineering-plan.md](phase9-engineering-plan.md). Draft ADRs: [0012 editions](../../decisions/0012-editions.md), [0013 activity and notifications](../../decisions/0013-activity-and-notifications.md), [0014 universes](../../decisions/0014-universes.md).
