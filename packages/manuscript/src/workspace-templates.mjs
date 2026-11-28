// Starter text of the workspace docs `setupWorkspace` creates (M12 W2): the book settings doc, the style guide and the "before chapter 1" state docs.
// Structure (headings and field names) follows the Claude-Book templates; the guidance text is generic. Planning material, never prose.

export const BOOK_TEMPLATE = `# Book settings

- **Title:** [the full title]
- **Language:** [for example en]
- **Point of view and tense:** [for example close third person, past tense]
- **Chapter length:** [minimum]-[maximum] words
- **Next chapter:** [number]

## Writing checks
- **Variant:** [spelling variant, for example en-US]
- **Reading level:** [elementary | middle | high school | college | graduate]
- **Tone:** [casual | professional | academic]
- **Maximum revision passes:** 3
- **Voice matching:** [on | off]

## Notes used as sources
- [note name]: [what it provides, for example style, plan, decisions log]

## Open questions for the author
- [anything the assistant could not settle on its own]
`;

export const STYLE_TEMPLATE = `# Style guide

## Narrative voice

### Point of view
- [ ] First person
- [ ] Third person limited (focused on: ...)
- [ ] Third person omniscient
- [ ] Multiple points of view (which characters: ...)

### Tense
- Primary tense: [for example past simple]
- Other tenses: [for example past perfect for flashbacks]

### Narrator tone
[Distant or intimate, serious or playful, formal or casual.]

---

## Language and vocabulary

### Register
[Formal, standard, casual, childlike, archaic.]

### Period and setting language
- Target period or place: [...]
- Words and phrases to avoid: [...]
- Words and phrases to prefer: [...]

### Characteristic expressions
- [expression]
- [expression]

---

## Sentence structure

### Length
- Target: [for example 15-25 words per sentence]
- Maximum: [for example 40 words]

### Complexity
- [ ] Simple sentences preferred
- [ ] Compound sentences allowed
- [ ] Nested clauses allowed

### Rhythm
[Punchy or flowing, varied or even.]

---

## Paragraphs and chapters

### Paragraph length
- Average: [for example 3-5 sentences]
- Maximum: [for example 8 sentences]

### Chapter length
- Target: [for example 2000-3000 words]
- Typical shape: [how a chapter usually opens, turns and closes]

### Chapter endings
- [ ] A hook or cliffhanger is required
- [ ] A question or mystery is left open
- [ ] A soft transition is fine

---

## Dialogue

### Formatting
- Quotation marks: [for example double quotes]
- Attribution: [before or after the line, how free the tags may be]

### Tags
- Preferred: [for example said, asked]
- Avoid: [...]

### Balance
- Dialogue to narration: [for example about 40% dialogue]

---

## Description

### Senses
Priority: [for example sight, then sound, then touch]

### Length
- Setting: [brief | moderate | elaborate]
- Characters: [minimal | detailed]
- Action: [sparse | rich]

### Techniques
- [ ] Similes encouraged
- [ ] Metaphors encouraged
- [ ] Personification allowed

---

## Tone and mood

### Overall tone
[For example adventurous, cozy, dark, humorous.]

### Emotional range
[Which emotions belong in the book and which do not.]

### Humor
[Slapstick, wit, irony or none.]

---

## Things to avoid

### Content
- [themes or content that are off limits]

### Style
- [habits and constructions to avoid]

---

## Voice samples

> [Two or three paragraphs that show the target voice.]

> [Another example.]
`;

const STATE_TEMPLATES = {
  situation: `# Current situation - before chapter 1

## Immediate context
- Time: [starting time]
- Place: [starting place]
- Atmosphere: [weather, mood, conditions]
- Tension level: 1/10

## Starting state
[The situation before the story begins.]

## Immediate setup
[What is about to happen, or what sets the story going.]

## Open hooks
- None yet
`,
  characters: `# Character states - before chapter 1

## [Character 1]
- Location: [starting place]
- Emotional state: [starting state]
- Current goal: [starting motivation]
- Active conflicts: none

<!-- Copy this block for each character. -->
`,
  knowledge: `# Knowledge state - before chapter 1

## Known to everyone
- [shared knowledge at the start]

## Known to specific characters
- None yet

## Unknown to the characters (dramatic irony)
- [secrets the reader may learn before the characters do]

## Clues found
- None yet
`,
  inventory: `# Inventory and objects - before chapter 1

## Carried by characters
- [Character 1]: [objects]
- [Character 2]: [objects]

## Important objects in play
- [Object]: [place and condition]

## Lost or destroyed
- None yet

## Hidden or not yet discovered
- [objects that exist but have not been found]
`,
};

/** The starter docs: [{ path (doc address), title, body }] in creation order. */
export const WORKSPACE_STARTERS = [
  { path: 'workspace/book', title: 'Book settings', body: BOOK_TEMPLATE },
  { path: 'workspace/style', title: 'Style guide', body: STYLE_TEMPLATE },
  ...['situation', 'characters', 'knowledge', 'inventory'].map((k) => ({ path: `state/chapter-00/${k}`, title: `Before chapter 1: ${k}`, body: STATE_TEMPLATES[/** @type {keyof typeof STATE_TEMPLATES} */ (k)] })),
];

// Story Engine profile (setupWorkspace profile 'engine'): the engine's own starter docs, ported from the Story Engine templates with the author named generically.
const ENGINE_BOOK_TEMPLATE = `# Book settings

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
\`workspace/notes-<slug>\` docs the engine reads (theme direction, style notes).
- [workspace/notes-slug]: [what it provides]

## Open questions for the author
- [anything the orchestrator could not resolve]
`;

const ENGINE_STYLE_SHEET_TEMPLATE = `# Style sheet

## Spellings and usage

## Flagged phrases

| Phrase | Status | Limit | Note |
| --- | --- | --- | --- |
`;

const ENGINE_PIPELINE_STATE_TEMPLATE = `# Pipeline state

Workspace doc \`workspace/pipeline-state\`. The orchestrator reads it at the start of every
run and writes it (with \`body_hash\`) when a stage is confirmed or reverted.
Body is one fenced YAML block.

\`\`\`yaml
book: <id>
stage: S0            # current stage id (S0-S12, S5a)
confirmed: []        # stage ids the author has confirmed, in order
cycle: 1             # revision cycle number
draft:
  last_chapter: 0
  acts_read: []      # acts that had an S5a checkpoint
world:
  mode: null         # build | expand | gap | import | sync while S2 is open
  gap_item: null     # slug of the system blocking S4 in Gap mode
  blocked_chapter: null
history: []          # {stage, action: confirmed|reverted, date, by, note}
\`\`\`

Stage ids:
S0 Author & voice · S1 Pitch · S2 World build · S3 Scaffold · S4 Chapter loop ·
S5a Act checkpoint · S5 Alpha read · S6 Structural assessment · S7 Revision plan ·
S8 Revise · S9 Verify + second read · S10 Copy edit · S11 Build · S12 Publish package

Revert to stage X: remove X and every later stage from \`confirmed\`, add a
history row. Never delete docs; old reports stay in their cycle folder.
`;

const ENGINE_TIMELINE_CURRENT_TEMPLATE = `# Timeline - current chapter

`;

const ENGINE_TIMELINE_HISTORY_TEMPLATE = `# Timeline - history

`;

/** The Story Engine starter docs: the default set with workspace/book replaced by the engine's book settings, plus the engine's working docs. */
export const ENGINE_STARTERS = [
  ...WORKSPACE_STARTERS.map((d) => (d.path === 'workspace/book' ? { ...d, body: ENGINE_BOOK_TEMPLATE } : d)),
  { path: 'workspace/style-sheet', title: 'Style sheet', body: ENGINE_STYLE_SHEET_TEMPLATE },
  { path: 'workspace/pipeline-state', title: 'Pipeline state', body: ENGINE_PIPELINE_STATE_TEMPLATE },
  { path: 'workspace/timeline-current', title: 'Timeline - current chapter', body: ENGINE_TIMELINE_CURRENT_TEMPLATE },
  { path: 'workspace/timeline-history', title: 'Timeline - history', body: ENGINE_TIMELINE_HISTORY_TEMPLATE },
];
