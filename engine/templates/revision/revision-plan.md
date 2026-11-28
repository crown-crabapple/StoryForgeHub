---
report: plan
book: <id>
chapter: <from>-<to>
verdict: N/A
blocking: <Phase 0 blockers still open>
warnings: <Fix-now rows>
questions: <Ask-the-author rows>
iteration: <cycle number>
---

# Revision plan: <book>, cycle <n> (<date>)

Chapters read: <from>-<to> (<words> words)
Reader report: `development/revision/<cycle>/reader-report`
Dev report: `development/revision/<cycle>/dev-report`
Outside reports: <paths, or none>
Plan status: DRAFT (rows) | ROWS APPROVED | SESSIONS READY

## Start here
<The reader report's "Start here" item and the dev report's top priority, and
why. If they disagree, say so.>

## Keep
<Reader report section 4, quoted. Nothing below may cut or flatten this.>

## Phase 0: author blockers
Nothing in S8 runs until every blocker that a row depends on is answered.

| # | Question | Source | Options (from the source) | Blocks rows | Answer |
|---|---|---|---|---|---|
| B1 | | dev: Questions 2 | | R3, R7 | |

## Rows

Order: structural, then chapter-level, then continuity, then line.

| # | Verdict | Level | Chapters / target | What to change | What a reader will feel after | Source | Blocked by | Approved | Status |
|---|---|---|---|---|---|---|---|---|---|
| R1 | Fix now | structural | 03, 07 | | | reader §14.1; dev roadmap 1 | B1 | | |
| R2 | Hold for payoff | chapter | 02 -> 18 | | | reader A3 | | | |
| R3 | Change the plan | structural | `arc:<slug>`; `scene:<scene_id>` | | | reader A4; dev lens 2 | | | |
| R4 | Ask the author | chapter | | | | reader A5 | B2 | | |
| R5 | Fix now | line | 11 | | | outside: <name> p.4 | | | |

- Verdicts: Fix now / Hold for payoff / Change the plan / Ask the author.
- Level: structural / chapter / continuity / line.
- Change-the-plan targets name planner objects by id: `story-plan`,
  `synopsis:<slug>`, `structure:<slug>` (`beat:<id>`), `scene:<scene_id>`,
  `arc:<slug>`, `relationship:<slug>`, `clue:<slug>`, `thread:<slug>`.
  A row that changes a world fact adds `world: yes` (it goes through S2 W3-W5
  before any chapter changes).
- Approved: yes / no (the author fills this in). Status: open / done / task / rejected.

## Hold-for-payoff checklist
- [ ] After the draft is done: re-read <setup, chapter> against <payoff, chapter>.

## Sessions

Fix-now rows only, after Phase 0 is answered and rows are approved. At most 4
chapters per session. Sessions run in order; a session that needs another's
output names it.

| Session | Chapters | Rows | Mode | Produces | Required by | Notes |
|---|---|---|---|---|---|---|
| S1 | 03, 07 | R1 | writer revision | `handoffs/session-01-change-summary.md` | S2 | structural |
| S2 | 08-10 | R6, R8 | writer revision | — | — | requires S1 |

### Session S1: <title>
**Chapters:** 03, 07 (`manuscript/chapter-03.md`, `manuscript/chapter-07.md`)
**Prior session context:** <none | `handoffs/session-NN-<slug>.md`, produced by SN, contains ...>
**Rows (full text):**
- R1: <what to change, where, why, what the reader should feel after>
**Author decisions:** <B1: answer, only those these rows need>
**Diagnostic context (quoted):** <the exact report excerpts these rows rest on>
**Keep (do not touch):** <the section 4 items in these chapters>
**Instructions:** change only what the rows name; preserve the author's hand edits;
put notes in `.work/<book>/chapter-NN-notes.md`, never in prose.
**Save output:** <none | `handoffs/session-NN-<slug>.md`: what to include, format>

## Possible gaps
<Things Forge noticed that no report raised. Not rows; the author decides.>

## Questions for the author
<Phase 0 blockers in plain words, recommendation first if a source gave one.>
