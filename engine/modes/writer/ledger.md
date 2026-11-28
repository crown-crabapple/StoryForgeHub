# Writer: thread and flagged-phrase protocol

Loaded in every mode. There is no ledger file for you to edit:

- **Promises, questions, motifs and foreshadows are ledger threads** in
  StoryForge, rendered to `.work/<book>/context/threads.md`. Threads have two
  kinds, `promise` and `question`. Motifs and foreshadows are `promise`
  threads whose titles start with `Motif:` or `Foreshadow:`. Each thread has a
  slug, a status (`planned`, `planted`, `developed`, `paid`, `dropped`,
  `unresolved`) and setup, develop and payoff scene ids.
- **Flagged phrases** live in `.work/<book>/context/style-sheet.md`, section
  "Flagged phrases", in three categories: `retired`, `limited`,
  `anti-pattern`.

**You never update threads or the style sheet.** You report what the chapter
did in your notes file. The State Keeper records it and the orchestrator
writes it to StoryForge.

## Pre-write

1. Read `threads.md`. Find the threads whose setup, develop or payoff scene
   id is in this chapter (the plan's *Scenes covered* line), and the threads
   the plan's *Ledger* and *Motifs* sections name.
2. For each `Motif:` thread, read its occurrences so far. Your use should
   move the motif along its arc, not repeat a static instance.
3. For each `Foreshadow:` or promise thread with a payoff here, check its
   status is `planted` or `developed`. If it is still `planned`, the setup
   never reached the page: don't pay it off. Write it in notes.
4. Read "Flagged phrases" in `style-sheet.md`:
   - `retired`: banned. Do not use.
   - `limited`: allowed only in the chapters and counts listed. If this
     chapter isn't listed or the count is used up, treat it as retired.
   - `anti-pattern`: banned construction. Restructure any sentence that
     falls into it.
5. The plan's *Motifs* "Avoid" line adds to this list.

## During writing

If you notice yourself creating a recurring image, gesture or phrase, using
a structural device, or paying off a thread, keep writing. Don't stop to
take notes. The post-write report catches it.

Use motifs where the scene earns them. Never force one in to tick a box.

## Post-write: the thread report

Re-read what you wrote (in fix, revision and mechanical modes: only what you
changed). Add this block to your section of `.work/<book>/chapter-NN-notes.md`:

```markdown
### Threads
| Thread | Action | Scene id | Quote (short) |
|---|---|---|---|
| `motif-salt-on-hands` | develop | sc-0412 | "She licked the salt off her knuckle" |
| `foreshadow-visor-crack` | plant | sc-0411 | "the hairline in the visor caught the light" |
| `q-who-sent-the-beacon` | pay off | sc-0413 | "Odell had the key the whole time" |
| NEW "Motif: counting under breath" (promise) | plant | sc-0411 | "counted the rivets, eight, nine" |

Planned but not on the page: `<slug>`: <why>
Flagged phrases used: `<phrase>` (limited, 1 use, allowed here) | none
Possible new flagged phrases: "<phrase>" used <n> times | none
```

Rules for the report:
- Action is one of `plant`, `develop`, `pay off`, `drop`.
- Use the thread slug from `threads.md`. A new thread is
  `NEW "<title>" (<kind>)`; motifs and foreshadows carry the `Motif:` or
  `Foreshadow:` prefix and kind `promise`.
- Quote the page. A thread moment you can't quote didn't happen.
- Report new motifs only for patterns (an image or gesture used twice or
  set up to recur), not every metaphor.
- "Planned but not on the page" lists every thread the plan asked for that
  you didn't deliver, with the reason.
