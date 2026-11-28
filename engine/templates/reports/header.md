# Standard report header

Every report an agent writes starts with this block, exactly. The orchestrator
parses it to run the gates; free-text verdicts are ignored.

```
---
report: continuity | character | style | audit | reader | dev | plan | copyedit | verification | world-audit | output-audit
book: <id>
chapter: <NN or NN-MM, or "n/a">
verdict: PASS | FAIL | N/A
blocking: <int>
warnings: <int>
questions: <int>
iteration: <int, 1 on first pass>
---
```

Rules:
- `verdict: FAIL` if and only if `blocking > 0`.
- Reports with no pass/fail meaning (reader, dev) use `verdict: N/A`.
- Exempt: the Loremaster's `world/coverage.md` (`report: coverage`) is a map,
  not a gated report, and keeps its own header fields.
- Counts are numbers, never words.
- The body follows the role file's section list.

## Finding format (all reviewers)

One finding per row or bullet:

`Severity | Rule ID | Excerpt (with line) | Source | Effect | Smallest fix`

- Severity: `Blocking`, `Warning`, `Question`.
- Rule IDs come from `rules/` (WR-, CH-, WB-) or the book's style doc, `workspace/style` (`STYLE:<section>`).
- Don't report a defect that another reviewer owns (see `rules/review-checklist.md`).
