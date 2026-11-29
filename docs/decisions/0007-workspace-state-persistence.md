# ADR 0007 — Workspace state is stored per user

**Status:** proposed 2026-11-28 (owner: v3 plan, Phase 0). Source: [plan §3.3](../plans/v3/phased-engineering-plan.md#33-workspace-state). Built in Phase 1.

**Amendment (2026-11-28, owner decision "per account"):** in shared and hosted modes workspace state is stored per signed-in account, not in the run-wide profile file. In personal single-user mode the profile stays acceptable. The per-account store is specified in the Phase 1 contract.

**Amendment (2026-11-28, Phase 3):** the per-book entry in the workspace document gained two additive fields, `books[b].pins` (at most 20) and `books[b].basket` (at most 50). Each is a list of `{ ref, label }` where `ref` is a StoryRef text form ([ADR 0008](0008-story-ref.md)). The version stays `v: 1`. Invalid entries are dropped on read. See [V3-P3](../contracts/V3-P3-connected-story.md).

## Context

- Layout is already a profile setting. `PrefsContext.jsx` saves `layout`, `layouts` and panel widths with `PUT /api/profile` (`save`, `resizePanel`, `setPanelShown`, `saveLayoutAs`). The server keeps these in the profile file only (`apps/server/src/preferences.mjs`, `handleProfileWrite`).
- Precedence is documented in [M07-J04](../contracts/M07-J04-customization-modules.md) §1. Appearance keys (`theme`, `typography`, `layout`, `shortcuts`) resolve built-in < library < book < profile (`APPEARANCE_KEYS`, `packages/format/src/preferences.mjs:20`).
- `apps/web/src/shell/save-state.js` derives the save indicator from write state only. It stores nothing.
- Switching layout "never reloads the page or loses an unsaved buffer" (M07-J04 §3).
- The owner confirmed [ADR 0004](0004-hosted-database-canonical.md) on 2026-11-28: the database is canonical and Markdown is an export format. This decision stays storage-neutral. Workspace state is not book content. It never touches a book record or a Markdown byte.

### How profiles are stored today, including hosted mode

- A profile is the JSON file `<config>/profiles/<name>.json` (`packages/store/src/userconfig.mjs`: `profileFile`, `readProfile`, `writeProfile`). The config folder is `%APPDATA%\StoryForge` on Windows, else `$XDG_CONFIG_HOME/storyforge` or `~/.config/storyforge` (`userConfigDir`, lines 13-18).
- In hosted (database) mode this does not change. `docs/database.md:15`: "It does not hold per-machine settings (appearance profiles, recent libraries, AI provider settings). Those stay in the server's config folder." `apps/server/src/main.mjs:316-326` starts database mode, and `main.mjs:361-367` passes the same `profile` name to `createServer`.
- The profile in use is one name per server run, not per account: `createServer({ …, profile })` (`apps/server/src/server.mjs:163`, doc comment at line 157), and `handleProfileWrite` sets `state.profile` for the whole run (`preferences.mjs:163`).
- In shared and hosted use, saving a profile is admin class: `'profile-save': 'admin'` (`apps/server/src/policy.mjs:56`).
- `packages/db` has no reference to profiles.

So there is **no per-user profile store in hosted mode**. Every signed-in account would read and write the one profile file of the server run.

## Decision

| Concern | Choice |
| --- | --- |
| Where | Per account in shared and hosted modes: a per-account store, to be specified in the Phase 1 contract. Not in the run-wide profile file. In personal single-user mode the existing profile layer is acceptable, under a new top-level key `workspace`. Never in book content. |
| What | Active mode, open tabs, split ratios, hidden and pinned panels, recent object refs ([ADR 0008](0008-story-ref.md)). |
| Shape | Schema-versioned: `{ v: 1, ... }`. |
| Bounds | At most 12 open tabs per book. At most 50 recent refs. |
| Unknown fields | Kept on write. |
| Malformed state | Falls back to safe defaults in memory. The stored value is **not** overwritten until the user changes something. |
| Book or library default mode | Allowed only through the existing `preferences` precedence (appearance keys: built-in < library < book < profile), and only when the author explicitly saves it. |
| First run | Reads existing `layout` prefs and the current `shell/save-state.js` behaviour as migration input. It never overwrites existing user preferences. |
| Layout changes | Never trigger an API write to book data. Never push browser history. |

## Consequences

- **Owner decision 2026-11-28: per account.** Profiles are per server run and per machine, so two accounts on one hosted server would have shared workspace state, including open tabs and recent refs (`docs/database.md:15`, `server.mjs:163`, `preferences.mjs:163`). The owner decided that each signed-in account has its own workspace state in shared and hosted modes. No store for per-account workspace state exists today. It is specified in the Phase 1 contract, which must be settled before hosted multi-user rollout of the mode bar. Single-user and personal mode are not affected.
- **Server validation blocks the new key today.** `profileProblems` ends with `out.push({ location: key, message: 'unknown profile key' })` for any key outside `PREFERENCE_KEYS`, `customThemes`, `layouts` and `schema` (`packages/format/src/preferences.mjs:532`). `PUT /api/profile` refuses the write with `400 BAD_PROFILE` (`preferences.mjs:150-151`). For the profile layer (personal mode), Phase 1 must add `workspace` to that validator. Until then a `workspace` write fails. The same applies to the mode-bar flag in [ADR 0009](0009-mode-routes-compatibility.md).
- "Unknown fields are kept" applies inside `workspace`. The server today keeps unknown keys inside a top-level key only if its validator allows them. `handleProfileWrite` replaces each top-level key whole (`preferences.mjs:146-149`), so the client must send the full `workspace` object with unknown fields intact.
- `workspace` is not a `preferences` key, so a library or book `preferences:` map cannot carry it. Only the explicit default-mode value would be a new `preferences` key, and it needs a format change (unknown keys are `I401`, `checkPreferenceMap`, `preferences.mjs:336`). That change is out of scope here.
- Writes are admin class on the server (`policy.mjs:56`). A lower-role member could not save workspace state in shared mode. Which roles may save per-account workspace state in shared mode is part of the Phase 1 contract.

## Rejected

- **Saving workspace state in `book.md` or `library.md`** — it would change book bytes for a view preference, against M07-J04 ("Customization never changes what a book means").
- **Browser `localStorage` only** — it loses state across machines and clears with the browser. It also bypasses the existing profile precedence.
- **A new server endpoint or table for workspace state** — more surface for a small payload. The profile layer already exists. This rejection applies to personal mode. The shared and hosted store is specified in the Phase 1 contract.
- **Overwriting a malformed value on read** — it destroys data the user may want to repair.
