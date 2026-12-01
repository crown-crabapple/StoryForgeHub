# Syncing your library with a server

Library sync keeps books on your own computer and the same books on a hosted StoryForge in step. It is two-way, you choose the books, and it runs only when you press a button. The design is in [ADR 0016](decisions/0016-library-sync.md).

Two kinds of server take part:

- The **client** is StoryForge on your computer (personal mode, file or database).
- The **host** is a hosted StoryForge (shared mode, see [self-hosting.md](self-hosting.md)).

Books are matched by the `id:` line in `book.md`, never by slug or folder name. A book may have a different folder name on each side.

## Set up on the server

You need an account on the host. Sign in, then:

1. Open **Settings**, **Sync keys**.
2. Type a name for the key, for example `My laptop`, and create it.
3. Copy the key now. It starts with `sfs_` and is shown once.

The list shows each key with when it was last used. **Revoke** stops a key at once.

- A key acts as you. The host reads your current role and book list on every request, so a role change or removal applies at once.
- Only the sha256 of the key is stored, in `sync-keys.json` beside the other shared-data files.
- You can have at most 20 live keys.
- Removing a member removes their keys.

## Set up on your computer

1. Open **Settings**, **Sync with a server** (personal mode only).
2. Paste the **Server address** and the **Sync key**.
3. Press **Connect**.

StoryForge checks the address, stores it, saves the key and asks the host who you are. The key goes into your operating system's secure store under the id `sync.key`, the same place as AI keys (see [privacy-ai.md](privacy-ai.md), "Your key"). The address and the per-book sync state are kept in `sync.json` in your user config folder.

**Disconnect** in the same section ends the link.

## Sync now

Once a server is connected, the Library shows a **Sync now** button. It opens the Sync panel. Nothing is changed until you press **Sync N books**.

The panel shows a preview table:

| Column | Meaning |
| --- | --- |
| Book | The book. |
| Send to server | Files that changed only on your computer. |
| Get from server | Files that changed only on the server. |
| Needs you | Files that changed on both sides. |

Tick the books you want. "All my books" ticks every book on both sides.

How each file is decided: StoryForge compares your file, the server's file and the version both sides agreed on at the end of the last sync of that book. No clocks are used.

- Same on both sides: nothing happens.
- Changed only on the server: you get it (a file deleted there is deleted here).
- Changed only on your computer: it is sent (a file deleted here is deleted there).
- Anything else is a conflict.

On the first sync of a book there is no agreed version. A file on one side only is copied. A file that differs on both sides is a conflict.

When it finishes, the panel shows a summary.

## Conflicts and Undo

A conflicted file is left as it is on both sides. The panel shows both versions side by side. Pick one:

| Choice | What happens |
| --- | --- |
| Keep mine | Your version is sent to the server. |
| Keep server's | The server's version replaces yours. |
| Decide later | Nothing is written. The file stays in conflict. |

The version that loses stays in that side's Undo. A file deleted on one side and edited on the other is also a conflict.

Each sync write is one step in activity and can be undone as one step. On the host the actor is the key's name. On your computer it is the server's name. A files-created undo moves those files to the trash. A push over 24 MB is split into several batches, and each batch is its own Undo step.

## Roles

What you can do follows your role on each book on the host, checked on every request.

| Role | Pull | Push |
| --- | --- | --- |
| `viewer` | Yes | No |
| `reviewer` | Yes | No |
| `editor` | Yes | Yes |
| `owner` | Yes | Yes |

Uploading a book the host does not have needs `owner`. The new book's `id:` must not exist on the host.

## What is never synced

- `.storyforge/` (index, journal, caches, restore points, trash) and `.storyforge-lock`.
- `provenance/`. Receipts are private.
- Dot-entries, temp files (`*.sf-tmp`) and symbolic links.
- Everything in your user config folder: AI settings and keys, agent sessions and runs, plugin tokens, appearance, the sync key and the sync state.

Each side keeps its own receipts and restore points. A sync write is recorded in each side's receipts as that side's own write.

## Privacy and network

- With no server configured, nothing is sent.
- With one configured, a request goes out only when you press **Connect**, run the preview (**Sync now**) or **Sync N books**, or open a conflict.
- There is no timer, no background check and no request at start.
- The address must be `https`. The exceptions are `localhost`, `127.0.0.1` and `[::1]`, which may use `http`. An address with a user name and password in it is refused. So is a redirect.
- One file makes these requests: `packages/sync/src/sync-transport.mjs`. It only calls the sync routes, caps response size and times out.
- The key is never written into a book, a backup or an export.

On the host, every sync call is audited as `sync.<route>` with the key's id. A sync key is not a plugin token: the host refuses a plugin token or an OAuth token on `/api/sync/v1` with `401 TOKEN`, and cookies are never read there.

## Limits

- A batch is at most 24 MB of file bytes. A request body is at most 32 MB.
- A file appended to on both machines, such as `activity/writing-log.md`, will often conflict. You pick one side; the two are not merged.
- Sync is manual. There is no automatic sync.
- The host refuses a whole push if any file moved on since the preview was read.

## Troubleshooting

| Code | What it means | What to do |
| --- | --- | --- |
| `TOKEN` | The host does not accept the key: it is wrong, revoked, or it is a plugin or OAuth token. | Make a new key under **Sync keys** on the host and Connect again. |
| `UNREACHABLE` | The server did not answer. | Check the address, your network and that the host is running. |
| `BAD_URL` | The address is refused: it is not `https` (and not localhost), has a user name and password in it, or is not an address. | Fix the address in **Sync with a server**. |
| `PLAN_CHANGED` | Something changed since the preview (`409`). The host returns a fresh plan. | Look at the new preview and run it again. |
| `SERVER_CHANGED` | The server changed during the sync. | Press **Sync now** again. Nothing was written from the old view. |
| `LOCAL_CHANGED` | A file on your computer changed during the sync. | Press **Sync now** again. |
| `ROLE` | Your role on that book does not allow this. | Ask the book's owner for `editor` or `owner` to push, or `owner` to upload a new book. |
| `NOT_CONNECTED` | No server is set up. | Open **Settings**, **Sync with a server** and Connect. |

Other answers from the host: `409 CONFLICT` (a file moved on, nothing written), `409 EXISTS` (the host already has a book with that id) and `400 BAD_PATH` (a path that is not allowed).
