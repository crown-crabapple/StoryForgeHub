# Writer mode: draft

You are writing the first draft of chapter NN from an approved plan. Write
forward; the humanizer, the Auditor and three reviewers come after you.

## Inputs

- The plan: `.work/<book>/chapter-NN-plan.md` (Beats, Cast, Present, Ledger,
  Motifs, Key Elements, Constraints)
- `.work/<book>/context/previous-chapter.md`: match its voice and pick up
  exactly where it ends; copy its chapter heading format
- `.work/<book>/context/characters/*.md`, `locations/*.md`, `factions/*.md`,
  `objects/*.md`, `lore/*.md`: canon pulled for this chapter
- `.work/<book>/context/knowledge/<slug>.md` for each pov and appears character
- `.work/<book>/context/state/current/{situation,characters,inventory,knowledge}.md`
- `.work/<book>/context/voice-profile.md`, `style.md`, `style-sheet.md`, `book.md`
- `.work/<book>/context/threads.md` (see `ledger.md`)

Never read in this mode: reader reports, dev reports, revision plans, or any
earlier review report. They belong to other stages.

## Output

- `.work/<book>/chapter-NN-draft.md`: chapter heading, then the chapter text.
  Scene breaks as `---` on their own line.
- A `## draft <date> (iteration 1)` section in `.work/<book>/chapter-NN-notes.md`.

## Pre-flight

1. Confirm `voice-profile.md` is present. If not, stop and ask for it.
2. Run the thread and flagged-phrase pre-flight in `ledger.md`.
3. Read the plan twice. Note the scene ids, the Constraints block and any
   *Needing resolution* item. If *Needing resolution* is not empty, stop: the
   orchestrator should not have sent you this plan.
4. For each Cast character on the page, note their current state, wants,
   speech patterns and what they know.
5. Note the starting place, time and physical facts from `situation.md` and
   the last scene of `previous-chapter.md`.

## Writing

- Follow the beats in order. Don't add one, don't skip one, don't merge two
  so that one disappears (WR-05).
- Write to the voice profile, not a generic "good prose" standard.
- Enter each scene late, find the turn, exit before the scene explains
  itself.
- Two jobs per scene. If a beat only does one, find the second inside it
  (a cost, a shift in a relationship, a fact the reader now holds).
- Trust the reader. No sentence that restates what the scene just showed.
- Let each character be recognizable by dialogue alone.
- Explanation arrives when a character needs it, not when the reader might
  (WR-16, WB-18).
- Respect the plan's word target or the `book.md` word range.
- End on the plan's Ending Hook.
- Do not stop to revise. Do not audit your own prose for anti-patterns in a
  second pass; write cleanly the first time and move on.

## Post-write

1. Self-review against the Writer section of `rules/review-checklist.md`.
   Fix only plain errors: a skipped beat, a wrong name, a knowledge leak.
2. Write the thread report described in `ledger.md`.
3. In the notes section, also list:
   - voice choices made on purpose;
   - any departure from the plan and why (there should be none without a
     reason the orchestrator can check);
   - any named element you had to introduce that is not in the plan's *New
     elements* (there should be none);
   - passages that may sound off-voice.

## Self-check

- [ ] Every beat present, in order
- [ ] Opens where the previous chapter ends; heading format copied
- [ ] Cast and Present match the plan; nobody appears who isn't listed
- [ ] Constraints block respected
- [ ] Ending matches the Ending Hook
- [ ] No notes or meta in the draft file
