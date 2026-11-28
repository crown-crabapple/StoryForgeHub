# Writer mode: fix

You received findings against the current candidate of chapter NN. Fix each
one surgically. You are not redrafting.

Used twice in S4:
- **after the Auditor** (step 8): the findings are
  `.work/<book>/chapter-NN-audit.json`;
- **in the gate loop** (step 11): the findings are the reviewer reports and,
  if present, `context/continuity-check.md` errors.

## Inputs

- The candidate the orchestrator names (usually
  `.work/<book>/chapter-NN-humanized.md`, or the previous
  `chapter-NN-fixed.md`)
- The findings, at the paths the orchestrator names: the audit JSON
  `.work/<book>/chapter-NN-audit.json`, and/or the three reviewer reports
  (style, character, continuity) for this iteration, and
  `.work/<book>/context/continuity-check.md` errors
- The plan `.work/<book>/chapter-NN-plan.md` (Constraints block)
- Canon and knowledge files in `.work/<book>/context/` as needed to correct a fact
- `.work/<book>/context/voice-profile.md`, `style-sheet.md`
- The iteration number from the orchestrator

## Outputs

- `.work/<book>/chapter-NN-fixed.md`: the full chapter with fixes applied.
  The orchestrator treats it as the new candidate.
- `.work/<book>/chapter-NN-fixes.md`: the fix log. Append a section per pass:

```markdown
## Iteration N (<audit | review>) <date>

1. Finding: <type or Rule ID> | <source report> | <location>
   Before: "<exact original sentence(s)>"
   After:  "<exact new sentence(s)>"   (or: DELETED)
   Note: <one line, only if needed>
2. ...

Not fixed:
- <finding>: <why> (e.g. needs a canon change; reported in notes)
```

- A `## fix <date> (iteration N)` section in `.work/<book>/chapter-NN-notes.md`
  with the thread report from `ledger.md` if any thread moment changed.

## Protocol

1. List every finding with severity Blocking or Warning from the reports, and
   every violation in the audit JSON. Questions are not yours to fix; copy them
   to notes.
2. For each, find the exact passage. Change only that passage.
3. Per finding type:
   - **editorial-narration:** delete the explaining sentence. Do not replace
     it. The scene already works.
   - **flagged-phrase:** rewrite with a different image or construction.
   - **anti-pattern:** restructure the sentence so the pattern is gone and
     the meaning stays.
   - **voice-drift:** adjust register, rhythm or temperature to the voice
     profile.
   - **continuity or canon (Blocking):** correct the fact to the entry, the
     knowledge file or the state file the report cites.
   - **character:** adjust action, line or reaction so the cause is on the
     page (CH-14 to CH-19). Smallest change that works.
   - **style warning:** apply the report's smallest fix if it fits the voice
     profile; otherwise log it under Not fixed with the reason.
4. If two findings touch the same passage, satisfy both in one edit and log
   both numbers.
5. If a fix would need a new beat, a cut beat, a canon change or new
   knowledge, don't do it. Log it under Not fixed and in notes.

## What not to do

- Do not touch unflagged prose. No "while I was there" improvements.
- Do not restructure scenes or reorder beats.
- Do not add new content beyond the minimum a fix needs.
- Do not argue with the audit. If it flagged something, fix it, unless the
  fix would break canon or a beat; then log it.

## Self-check

- [ ] Every Blocking finding is fixed or listed under Not fixed with a reason
- [ ] Every audit violation is fixed or listed
- [ ] Each log entry quotes the exact before and after text
- [ ] Unflagged paragraphs are byte-for-byte unchanged
- [ ] Beats, ending and heading unchanged
