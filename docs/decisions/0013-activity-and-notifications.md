# ADR 0013 — Activity feed from receipts; notifications as per-user shared data

**Status:** accepted 2026-11-30 (owner decisions 2026-11-29: server-side activity feed; in-app notifications, no email; accepted when M5 started). Plan: [Phase 9 engineering plan](../plans/v3/phase9-engineering-plan.md).

## Context

- Every store write already makes a receipt in `provenance/<YYYY>/<MM>/` (kind `storyforge.receipt/v1`): who, what file, what kind of change, when. Receipts are excluded from backup unless asked.
- Per-user and per-server data lives in capped shared-data JSON files (`ai-runs.json`, `workspaces.json`), kept in `shared_doc` in database mode.
- The owner decided: a per-book activity feed with no text content, and an in-app inbox per user.

## Decision

| Concern | Choice |
| --- | --- |
| Activity feed | Computed from receipts. `GET /api/books/:b/activity/feed?limit=` returns `{at, who, action, target{kind, id, label}}` rows, newest first. No new store. |
| Feed privacy | Members only, not shareable. A reviewer or viewer sees the same rows as an editor; no text is ever included. |
| Receipts off | When the receipts module is off, the feed is empty and the UI says why. |
| Notifications store | `notifications.json` in shared data: `{version: 1, users: {<usr_id or local>: [{id, at, kind, book, ref, read}]}}`, capped at 200 per user and 1000 users. Closed key list. |
| Events | New comment or suggestion on a book where the user is owner or editor; AI run finished (the user's own runs); share link opened (owner only). |
| Routes | `GET /api/me/notifications`, `POST /api/me/notifications/read` (class `self`). |
| Personal mode | Only "AI run finished". The bell is hidden when the list is empty. |
| Member removal | Their notifications are deleted, like their workspace. |

## Consequences

- No new write path for the feed, so it cannot drift from what really happened.
- The feed is only as complete as the receipts.
- Notifications are not part of a book backup; `db export --shared-out` carries them.

## Rejected

- A separate per-book activity log file: duplicates receipts and adds a write to every save.
- Email or push: out of scope (owner decision).
