# Pitch card: <working title>

Status: DRAFT | APPROVED <date> | SHELVED <date> | KILLED <date>
Book id (working): <slug>
Pitch: <n> of <live pitches, max 3>
Drafted by: Spark, <date>

## Overview

<Two short paragraphs. (1) What the book is: genre, premise, protagonist,
setting, tonal arc, central question, emotional destination. (2) The engine,
comp positioning and what this version does that others don't. A compression
of the story's identity, not a plot summary. No prose excerpts.>

## Card

| Field | Value |
|---|---|
| Title (working) | |
| Logline | <one sentence: protagonist + want + obstacle + stakes> |
| Genre / subgenre | |
| Audience | <adult / YA / middle grade + reading sophistication> |
| Comp titles | <2-3, each with a few words on what it shares: tone, structure, market> |
| Theme | <the deeper question, phrased as a question> |
| POV & tense | |
| Target length | <word range> |

### Protagonist
- **Name (working):**
- **Want:** <external goal>
- **Need:** <what they must learn or become>
- **Flaw / wound:** <what stands in their way inside>

### Conflict
- **External:** <obstacle, antagonist or situation>
- **Internal:** <the lie believed, the fear carried, the identity clung to>
- **Engine:** <the tension that sustains 300 pages, not 30>

### Emotional arc
- **Opens with:** <the state the reader enters>
- **Drives toward:** <the emotional destination>
- **Ends with:** <what lingers after the last page>

### Opening hook
<One or two sentences: the situation on page one that makes a reader turn the page.>

### Main characters (2-3, besides the protagonist)
- **<name>:** <function in the story; want in one line>

### Risk factors
- <structural trap>
- <pacing concern>
- <differentiation issue>

### Spark's assessment
| Legs | Engine | Differentiation | Author fit | Recommended form | Confidence |
|---|---|---|---|---|---|
| strong / moderate / weak, why | escalates / peaks early, why | | | novel / novella / series | high / medium / low |

**Notes:** <2-3 honest sentences.>

## StoryForge story plan (sent after approval)

The orchestrator sends this block with `codex_save_story_plan(book, fields=...)`
after the author approves. `protagonist` (a Codex entry id) and `primary_structure`
are set later, at S2 and S3.

```yaml
story_plan:
  premise: ""            # 2-3 sentences: situation + protagonist + what goes wrong
  logline: ""            # the card's logline, verbatim
  theme_question: ""     # the card's theme, as a question
  central_conflict: ""   # external vs. internal, one or two sentences
  protagonist_goal: ""   # the protagonist's want, concrete
  stakes: ""             # what is lost if they fail, outer and inner
notes: |
  Engine: <...>
  Emotional arc: <opens with> -> <drives toward> -> <ends with>
  Comps: <...>
  Risks: <...>
```

## Book settings (seed for the `workspace/book` doc)

```yaml
book:
  id: <slug>
  title: <working title>
  genre: <genre / subgenre>
  audience: <...>
  language: en
  pov_tense: <...>
  target_words: <range>
  comp_titles: [<...>]
```

## Decision

Approve / Revise / Shelve / Kill, chosen by the author. Shelved cards are saved to
`development/pitches/<slug>`. Killed cards are kept there too, marked KILLED.
