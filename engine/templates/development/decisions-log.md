# Decisions: [book] [YYYY-MM-DD]

Book: [id]   Session: [date]-[n]   Decided by: the author
Workspace path: `development/decisions/<date>` (add `-2`, `-3` for a second session the same day)
Decision sheet: [path]

Where a proposal conflicts with this file, this file wins. Where two decision
logs conflict, the newer one wins. This file holds world and story decisions
only: no drafting notes, no chapter progress, no to-do lists.

## Decisions
One block per decision. Keep the author's own words where the author gave them.

### D1. [Short question]
- **Decision:** [the chosen option, as a fact the writer can use]
- **The author's words:** "[quote, if the author added any]"
- **From:** [development/<kind>/<slug>, decision N]
- **Replaces:** [earlier decision id and log, or none]
- **Affects:** [<db>/<slug>, …; planner objects; chapters NN]

### D2. …

## Proposal status changes
| Proposal | New status | Note |
|---|---|---|
| development/world/<slug> | APPROVED <date> | all decisions answered |
| development/characters/<slug> | SUPERSEDED <date> by development/characters/<slug-2> | |
| development/world/<slug> | REJECTED <date> | D4 |

## Deferred
Questions the author chose not to answer yet, and what each one still blocks.
- [D-number]: [question] (blocks: [what]; needed by ch NN)
