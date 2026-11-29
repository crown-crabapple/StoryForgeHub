# ADR 0008 — StoryRef: one way to point at a story object

**Status:** proposed 2026-11-28 (owner: v3 plan, Phase 0). Source: [plan §3.2](../plans/v3/phased-engineering-plan.md#32-object-references-and-selection). The code and tests are built in Phase 3. This ADR fixes the contract only.

**Amendment (2026-11-28, Phase 3):** the module lives in `packages/format/src/story-ref.mjs`, exported as `@storyforge/format/story-ref`, because the web app may not import `@storyforge/core` (eslint.config.mjs layer rule); the rule gains this one exception next to `@storyforge/format/rich`. Phase 3 supports `scene`, `entry`, `thread`, `event`, `note`, `canvas`, `task` and `suggestion`. `chapter` and `receipt` are deferred: no read resolves a single chapter by id (chapter routes are keyed by number) and receipts are read per scene. A ref always carries its kind explicitly: tasks, suggestions and notes share the `note_` id prefix. A canvas is identified by its file slug.

## Context

- Selection is ad hoc today. `parseRoute` reads `?scene=` and `?file=` on `/books/:id` (`apps/web/src/routes.js`, lines 113-116). Other pages keep their own query keys.
- Objects already have stable ids: a kind prefix plus a 26-character ULID (`scene_…`, `entry_…`, `note_…`; [ADR 0004](0004-hosted-database-canonical.md)). Reads return a `sha256`, and writes send it back as `base_sha256`.
- [ADR 0005](0005-rich-text-chapter-editor.md) defines a range model `{scene_id, anchor_id?, from, to}` in ProseMirror positions. The plan's draft StoryRef has a `line` field, which cannot survive rich text.
- The owner confirmed [ADR 0004](0004-hosted-database-canonical.md) on 2026-11-28: the database is canonical and Markdown is an export format. This decision stays storage-neutral because a StoryRef holds a logical id, never a path or a row key, and resolves through the existing repository and `/api` layer.

## Decision

Shape:

```js
{ kind, bookId, id, section?, anchor? }
```

| Field | Rule |
| --- | --- |
| `kind` | One of `scene`, `chapter`, `entry`, `thread`, `event`, `note`, `canvas`, `suggestion`, `receipt`, `task`. |
| `bookId` | The book id. |
| `id` | The object's existing id. |
| `section` | Optional string naming a part of the object. |
| `anchor` | Optional `{ anchorId?, from?, to? }`. Aligned with the ADR 0005 range model. The plan's `line` field is **dropped**. |

| Concern | Choice |
| --- | --- |
| Location | New file `packages/format/src/story-ref.mjs` (amended; was `packages/core`): pure `parse`, `format` and `validate` functions, with tests. Built in Phase 3. |
| URL form | Selection goes in the query string: `?sel=<kind>:<id>`. `bookId` comes from the path. Ids are URL-encoded. |
| Nature | Navigation and selection only. Never a new stored object. |
| Forbidden content | No absolute filesystem paths. No HTML. |
| Unresolvable refs | A deleted, archived or inaccessible object resolves to `null`. The UI shows a recoverable "not found" state. A ref is never relinked by name. |
| Mutations | Anything that starts from a ref re-reads the object first and sends the existing `base_sha256` concurrency check. |

## Consequences

- The plan's §3.2 lists eight kinds and the `line` field. This ADR adds `chapter` and `task` and drops `line`, as decided by the owner. The plan text is not edited here.
- `?sel=` is new. Existing keys (`?scene=`, `?file=`, `?canvas=`, `?family=`) keep working through the aliases in [ADR 0009](0009-mode-routes-compatibility.md).
- A recent-refs list in the profile ([ADR 0007](0007-workspace-state-persistence.md)) holds StoryRefs only, at most 50, so a stale entry costs one "not found" view and nothing else.
- Anchors can detach (ADR 0005). A ref whose anchor no longer matches opens the object and drops the anchor. It does not guess a new position.
- A permission change can make a ref inaccessible. That resolves to `null`, the same as a deleted object. The two cases look the same to the client.
- Plugins see ids and hashes through `/api/v1` already. StoryRef adds no new plugin surface.

## Rejected

- **Keep `line` in the anchor** — line numbers mean nothing in a rich-text document and break on every edit.
- **Reference by path or file name** — paths are storage-specific and leak the server layout.
- **Relink by title when an id is gone** — it can point at the wrong object. A visible "not found" is safer.
- **A stored reference table** — it would be a second source of truth for links. The existing objects already hold their own relations.
