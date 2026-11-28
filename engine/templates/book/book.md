# Book settings

- **StoryForge book id:** [slug]
- **Title:** [full title]
- **Genre:** [e.g., science fiction thriller]
- **Language:** en
- **Chapter filename pattern:** [copy what codex_list_chapters shows, e.g. chapter-NN.md]
- **Chapter word range:** [min]-[max]   (passed to the style checker)
- **POV / tense:** [e.g., close third, past tense]
- **Next chapter:** [NN]

## Hard limits
Style-checker metrics that BLOCK. Anything not listed is a warning only.
Leave empty unless the author asks for a hard limit.
- word_range: on        # chapter word range above is binding
- max_sentence_words: [none | 45]
- min_dialogue_pct: [none | 20]
- forbidden_words: off  # on = rules/anti-patterns.md "Banned words" block

## Humanizer
- **variant:** en-US
- **level:** high_school   (elementary | middle | high_school | college | graduate)
- **tone:** casual   (casual | professional | academic)
- **max_loops:** 3
- **voice:** on   (on = apply voice/voice-fingerprint.json; off = skip voice matching)

## Notes used as sources
`workspace/notes-<slug>` docs the engine reads (theme direction, style notes).
- [workspace/notes-slug]: [what it provides]

## Open questions for the author
- [anything the orchestrator could not resolve]
