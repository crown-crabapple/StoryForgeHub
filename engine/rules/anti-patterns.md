# AI-prose anti-patterns

Shared list of words and constructions that mark prose as machine-written.
Sources: Novel Engine `VERITY-AUDIT.md`, Claude-Book's chapter-writer AI-tic
list, and the AI-signal word list in `scripts/style/style_checker.py`.

Who uses it:
- **Writer** avoids these while drafting (core enforcement rule 7).
- **Auditor** reports matches as `anti-pattern` violations, citing the ID.
- **Style Reviewer** and the style checker use the banned-words section.

## How to apply

- **Banned words** are a **hard limit** only when the book's `book.md` sets
  `forbidden_words: on` under *Hard limits*. Then any match in narration is
  Blocking. With `forbidden_words` off or missing, a match is a Warning.
- **Patterns** are always **Warnings**. Flag a pattern when it clusters (2 or
  more in a chapter) or reads as mechanical. A single instance at a moment of
  real craft is tolerable.
- **Dialogue is exempt** when the word or pattern is plausibly how that
  character talks (a corporate character may say "leverage"). Narration in
  close POV follows the POV character's voice, not the narrator's.
- **The book decides.** The voice profile, `style.md` and the style sheet
  outrank this list. If the style sheet allows a word (for example "realm" in
  a book with realms, "harness" for suit gear), it is not a violation.
- Match all inflections (delve, delves, delved, delving).

## Banned words

| ID | Words (all forms) | Note |
|---|---|---|
| AP-01 | delve | |
| AP-02 | tapestry, "rich tapestry" | as metaphor |
| AP-03 | testament ("a testament to", "stands as a testament") | |
| AP-04 | showcase, showcasing | |
| AP-05 | boasts (meaning "has") | |
| AP-06 | underscore, underscores, underscoring | as verb |
| AP-07 | intricate, intricacies | |
| AP-08 | surpass, surpassing | |
| AP-09 | garnered | |
| AP-10 | emphasizing | |
| AP-11 | realm (figurative: "the realm of possibility") | literal realms allowed |
| AP-12 | groundbreaking | |
| AP-13 | advancements | |
| AP-14 | aligns, aligns with | |
| AP-15 | comprehending | |
| AP-16 | utilize | |
| AP-17 | leverage (verb) | noun allowed |
| AP-18 | robust | |
| AP-19 | streamline | |
| AP-20 | synergy, paradigm, ecosystem (figurative) | |

## Patterns (warnings)

### Word choices

| ID | Pattern | Example |
|---|---|---|
| AP-30 | Significance-injecting adverbs | "quietly", "deeply", "fundamentally", "remarkably", "arguably" added for weight |
| AP-31 | Copula avoidance | "serves as", "stands as", "marks", "represents" where "is" works |
| AP-32 | Abstract metaphor nouns | "landscape", "journey", "dance", "symphony" of anything non-literal |
| AP-33 | Generic intensity | "a wave of", "a surge of", "every fiber of her being", "the weight of it all" (see WR-11) |
| AP-34 | Business verbs in fiction | "harness", "navigate" (feelings), "foster", "elevate" |

### Sentence structures

| ID | Pattern | Example |
|---|---|---|
| AP-40 | Negative parallelism (max 1 per manuscript) | "It wasn't grief. It was something older." / "It's not X, it's Y" |
| AP-41 | Dramatic countdown | "Not X. Not Y. Just Z." |
| AP-42 | Self-posed rhetorical question | "The result? Devastating." |
| AP-43 | Anaphora run | 3 or more successive sentences with the same opening |
| AP-44 | Back-to-back tricolons | two "X, Y and Z" lists in a row |
| AP-45 | Filler transitions | "It's worth noting", "Importantly", "Notably" |
| AP-46 | Shallow participle tail | "..., highlighting its importance", "..., reflecting everything she'd lost" |
| AP-47 | False range | "from X to Y" with no real continuum |
| AP-48 | Somehow-vagueness | "something shifted", "something in her broke", "a feeling she couldn't name" |

### Paragraph and scene moves

| ID | Pattern | Example |
|---|---|---|
| AP-50 | Manufactured one-line emphasis | a fragment paragraph whose only job is drama (allowed where the voice profile uses one-line beats as rhythm) |
| AP-51 | Listicle in a trench coat | "The first... The second... The third..." |
| AP-52 | Tidy moral summary | a closing line that states the lesson of the scene (see WR-20) |
| AP-53 | Decoding the image | an image followed by a sentence explaining what it meant (the Auditor reports this as `editorial-narration`) |
| AP-54 | Emotional shorthand loop | the same physical tell (breath she didn't know she was holding, jaw tightening) repeated across scenes |

### Tonal moves

| ID | Pattern | Example |
|---|---|---|
| AP-60 | False suspense | "Here's the thing", "Here's the kicker" |
| AP-61 | Patronizing analogy | "Think of it as..." |
| AP-62 | "Imagine a world where..." | |
| AP-63 | False vulnerability | "And yes, if she was honest..." used as a device |
| AP-64 | "The truth was simple" | |
| AP-65 | Stakes inflation | everything is "everything", "the whole world" |
| AP-66 | Pedagogical voice | "Let's break this down" |
| AP-67 | Vague attributions | unnamed "experts", "some said", "people whispered" |
| AP-68 | Invented concept labels treated as known | a coined term used as if the reader already knows it (see WB-19) |

### Formatting

| ID | Pattern | Note |
|---|---|---|
| AP-70 | Em-dash overuse | more than 2 or 3 per chapter, unless the voice profile or style sheet sets another limit |
| AP-71 | Bold-first bullets, lists in prose | never in chapter text |
| AP-72 | Decorative typography | arrows, decorative Unicode; quote style follows the style sheet |
