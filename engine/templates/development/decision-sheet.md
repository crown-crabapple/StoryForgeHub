# Decision Sheet: [book] [YYYY-MM-DD]

Book: [id]   Mode: [build | expand | gap | import | sync]   Session: [date]-[n]
Proposals included (audit PASS only): [development/<kind>/<slug> @<body_hash>, …]
Held back (audit FAIL or stale): [path: reason, or none]
Already decided elsewhere (not asked again): [decision id → development/decisions/<date>, or none]

Local file: `.work/<book>/world/decision-sheet.md`. The orchestrator asks the
batches in order with AskUserQuestion, one batch per call, and writes the
answers to `.work/<book>/world/answers.md`.

Rules: recommendation first; at most 4 questions per batch; 2 to 4 options
per question (the tool adds "Other" itself); `header` at most 12 characters;
option labels 1 to 5 words. Questions that depend on another answer go in a
later batch and name it in `Depends on`.

## Summary for the author
[Three to six lines: what this session settles and what each batch is about.]

## Batch 1: [theme]

### D1. [Short question as a full sentence ending in "?"]
- header: [≤12 chars]
- From: [development/<kind>/<slug>, decision N]
- Why it matters: [one or two lines: what it unlocks or blocks; needed by ch NN]
- Depends on: [D-number or none]
- Options:
  1. **[Label] (Recommended):** [what it means; cost or consequence]
  2. **[Label]:** [what it means; cost]
  3. **[Label]:** [what it means; cost]
- If skipped: [what stays blocked, or the safe default]

### D2. …

## Batch 2: [theme]

### D5. …

## After the session
- Proposals whose every decision is answered → candidates for APPROVED.
- Proposals with a "reject" answer → REJECTED.
- Proposals replaced by another → SUPERSEDED by <path>.
