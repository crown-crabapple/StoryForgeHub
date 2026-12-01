# ADR 0016 — Syncing a local library with a hosted server

**Status:** accepted 2026-11-30 (owner: "let's have the local app be able to sync its library with a hosted server"; sign-in option A, the device sync key, chosen the same day). **Amends:** the network boundary of [M05-J04 / M08-J02](../../eslint.config.mjs) (three transport files become four) and the "no account, nothing sent" wording of [privacy-ai.md](../privacy-ai.md) for one opt-in feature. **Guides:** [sync.md](../sync.md).

## Context

- Many authors write on their own computer (personal mode, `StoryForge.cmd`) and also run, or belong to, a hosted StoryForge (shared mode, usually with PostgreSQL, [ADR 0004](0004-hosted-database-canonical.md)). Today the only bridge is a backup zip or a Markdown export.
- Both sides already store a book as files with a sha256 per file. In file mode that is the folder; in database mode the document store keeps every library file byte for byte, and `openStore(root).batch(...)` writes through to it. Every write already takes a `base_sha256` (or `baseSha256`) and refuses a stale one with a conflict.
- Plugin tokens and MCP OAuth grants are made by the owner and carry no role. Sync must act as a member, with that member's books and role.
- The 0.3.0 guarantees hold for every release: no telemetry, no account in personal mode, Markdown canonical, nothing sent unless the author asks.

## Decision

| Concern | Choice | Why |
| --- | --- | --- |
| Who is client and who is host | The **client** is a personal-mode server (file or database). The **host** is a shared-mode server. A personal-mode server never answers the host routes (`404`); a shared-mode server never answers the client routes (`404`). | The host has members and roles; the client has one author and no account. |
| Scope | **Chosen books.** Books are matched by book id (`book.md` `id:`), never by slug or folder name. The author ticks books; "all my books" ticks every book on both sides. | A slug or folder can differ between machines; the id cannot. |
| Direction | **Two-way.** What a member may do follows their role on that book on the host, checked on every request: `editor` and `owner` push and pull; `reviewer` and `viewer` only pull. Uploading a book the host does not have needs `owner`. | The host's policy stays the only authority. |
| Sign-in | A **device sync key** (option A). A signed-in member makes one on the host (Settings, **Sync keys**), names it ("My laptop") and sees it once. Only its sha256 is kept, in `sync-keys.json` beside the other shared-data stores, with the member id. The key acts as that member: the member's current role and book list are read on every request, so a role change or removal applies at once. Revoke stops it at once. Removing a member removes their keys. Keys start `sfs_`; at most 20 live keys per member. | Simple to build and test; works for every member, not only the owner. OAuth can be added later without changing the sync protocol. |
| Where the key lives on the client | In the OS secure store (the same keystore as AI keys: DPAPI, keychain, Secret Service or the encrypted file), id `sync.key`. The server address and per-book sync state live in the user config folder (`sync.json`). Never in a book, a backup or an export. | Same rule as AI keys. |
| What is compared | Per book, three sha256 lists: the client's files now, the host's files now, and the **base**: the list both sides agreed on at the end of the last sync of that book (kept in `sync.json`, per server). | A three-way compare tells "changed here", "changed there" and "changed on both" apart without timestamps. The op journal is a local crash-recovery record and is not used. |
| The rule per file | `L` = client sha, `R` = host sha, `B` = base sha (null = absent). `L == R`: nothing to do. `L == B`: only the host changed, so pull (or delete here if `R` is null). `R == B`: only the client changed, so push (or delete there if `L` is null). Anything else is a **conflict**. With no base (first sync), a file on one side only is copied and a file that differs on both is a conflict. | Never guesses which side wins. |
| Conflicts | A conflicted file is **left as it is on both sides.** The Sync panel shows both versions side by side. The author picks **Keep mine**, **Keep server's** or **Decide later**. Keep mine pushes with the host's current sha as the base; Keep server's pulls with the client's current sha as the base. The version that loses stays in that side's Undo. A delete on one side against an edit on the other is a conflict too. | "Never silently overwrite." |
| Races | Every push carries `base_sha256` per file; the host refuses the whole batch (`409 CONFLICT`) if any file moved on since the manifest was read, and the client reports "the server changed during the sync; press Sync again". The preview carries a `plan_id`; running a plan that no longer matches answers `409 PLAN_CHANGED` with the fresh plan. | Nothing written from a stale view. |
| What is never synced | `.storyforge/` (index, journal, caches, restore points, trash), `.storyforge-lock`, `provenance/` (receipts are private), dot-entries, temp files (`*.sf-tmp`) and symbolic links. Nothing from the user config folder: AI settings and keys, agent sessions and runs, plugin tokens, appearance, the sync key and state. | Per-machine data and private records stay on their machine. |
| How a sync writes | On the host, each push is one `openStore(bookRoot).batch('syncApply', ...)` run as actor `{ kind: 'sync', id: <key id>, name: <key name> }`: atomic, journaled, in database mode written through to PostgreSQL first, listed in activity and undoable as one step (`syncApply` joins `CREATION_UNDOABLE`, so files it created go to the trash on Undo). On the client, the pulled files of a book are one `syncApply` batch as actor `{ kind: 'sync', id: 'server', name: <host name> }`. A batch is at most 24 MB of file bytes; a larger push is split into several batches (each atomic, each its own Undo step). | Same safety as every other write. |
| Trigger | **Manual only:** **Sync now**. No timer, no background check, no request at start. | Zero traffic until asked. |
| Network boundary | A fourth transport file, `packages/sync/src/sync-transport.mjs`, may make outbound requests (`fetch`), and only for the sync routes. It refuses non-`https` addresses except `localhost`, `127.0.0.1` and `[::1]` over `http`, user:password in the address and redirects; it caps responses and times out. The ESLint boundary and its message name it. | One audited place, like the AI transport. |
| Zero traffic | With no server configured, nothing is sent. With one configured, a request goes out only when the author presses **Connect**, **Check** (preview) or **Sync now**. | The 0.3.0 guarantee "nothing sent without asking" holds. |
| UI | Client: Settings, **Sync with a server** (address, key, Connect, Disconnect; personal mode only). Library: a **Sync now** button, shown only once a server is connected, which opens the Sync panel: a preview table per book (send, get, needs you), the conflicts with a side-by-side compare and the three choices, then **Sync N books** and a result summary. Host: Settings, **Sync keys** for every signed-in member (create, list with last used, revoke). | Settings for setup, the Library for the action. |

## The protocol

Host routes (shared mode only). A request is authorized only by `Authorization: Bearer sfs_...`; cookies are never read, and a plugin token or an OAuth token is refused here (`401 TOKEN`). Every call is audited as `sync.<route>` with the key id.

| Route | Needs | Answer |
| --- | --- | --- |
| `GET /api/sync/v1/me` | a live key | `{ user: { id, username, display_name }, key: { id, name }, server: { version } }` |
| `GET /api/sync/v1/books` | a live key | `{ books: [{ id, slug, title, role }] }`: the books the member has a role on |
| `GET /api/sync/v1/books/:id/manifest` | `read` on the book | `{ book: { id, slug, title }, role, files: [{ path, sha256, size }] }`, book-relative paths, sorted, never-synced paths left out |
| `GET /api/sync/v1/books/:id/file?path=` | `read` on the book | `{ path, sha256, bytes_b64 }`; `404 NOT_FOUND` |
| `POST /api/sync/v1/books/:id/apply` | `write` on the book | body `{ files: [{ path, base_sha256: string or null, bytes_b64: string or null }] }` (null bytes = remove, null base = must not exist); `200 { ok, op_id, files: [{ path, sha256 or null }] }`, or `409 { code: 'CONFLICT', path, current_sha256 }` with nothing written |
| `POST /api/sync/v1/books` | `owner` | body `{ folder, files: [{ path, bytes_b64 }] }`: a book the host does not have (its `book.md` id must be new); `201 { ok, book: { id, slug, title } }`; `409 EXISTS` |

Request bodies up to 32 MB; paths are book-relative, `/`-separated, no `..`, no leading `/`, no never-synced path (`400 BAD_PATH`).

Host management routes (shared mode, a signed-in member, class `self`, browser writes with `x-storyforge: 1`): `GET /api/me/sync-keys`, `POST /api/me/sync-keys` (`{ name }` → `{ key, record }`, the key shown once), `POST /api/me/sync-keys/:id/revoke`.

Client routes (personal mode only, the app's own): `GET /api/sync/config`, `PUT /api/sync/config` (`{ url, key }`: checks the address, stores it, saves the key, calls the host's `/me`), `POST /api/sync/disconnect`, `POST /api/sync/plan` (`{ books? }` → the preview with `plan_id`), `GET /api/sync/conflict?book=&path=` (both versions as text), `POST /api/sync/run` (`{ plan_id, books, resolutions, pull_new, push_new }`).

## Consequences

- A member can keep a local copy of their hosted books and work offline, then sync both ways, with conflicts shown, never overwritten.
- `sync-keys.json` is new shared data (database mode stores it with the other shared documents). Member removal clears it.
- The boundary test, the zero-traffic test and the release-notes guarantee wording now name the fourth transport file.
- Receipts are not synced, so each side's receipt chain records sync writes as its own writes; neither side gets the other's history. Restore points stay local.
- Files that are appended on both machines (`activity/writing-log.md`) will often conflict. A line-union merge for such files may follow; until then the author picks one side.

## Rejected

- **OAuth sign-in (option B)** — nicer (no copy and paste), but today's OAuth grants are owner-only and roleless, and the client would need a sign-in return page. Possible later, on the same protocol.
- **Reusing plugin tokens** — roleless and owner-granted; would bypass the member's role.
- **Timestamps or "newest wins"** — clocks differ, and newest-wins overwrites silently.
- **Background or scheduled sync** — breaks "nothing sent until asked"; may come later as an explicit opt-in.
- **Syncing the op journal or receipts** — they are per-machine records, not manuscript.
