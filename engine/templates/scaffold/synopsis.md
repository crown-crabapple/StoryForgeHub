# Scaffold: story plan and synopsis

Architect output files `.work/<book>/scaffold/story-plan.md` and
`.work/<book>/scaffold/synopsis.md`. One fenced YAML block per object. The
orchestrator sends each block after the S3 approval.

## story-plan.md -> `codex_save_story_plan`

```yaml
story_plan:
  premise: ""             # 2-3 sentences
  logline: ""             # one sentence: protagonist + want + obstacle + stakes
  theme_question: ""      # a question
  central_conflict: ""    # external vs. internal
  protagonist_goal: ""    # concrete want
  stakes: ""              # outer and inner cost of failure
  protagonist: <entry slug>        # orchestrator resolves to the entry id
  primary_structure: <structure key from structure.md>   # orchestrator swaps in the created slug
notes: |
  MICE type: <milieu | idea | character | event> - <why; when the story ends>
  Engine: <...>
  Pitch differences: <where this plan departs from the approved pitch card, or "none">
```

Fields already set in StoryForge (from S1) are repeated only if the Architect
proposes a change; a changed field gets a line in `notes` under
"Pitch differences".

## synopsis.md -> `codex_create_synopsis`

Two synopses: a `short` one (about 300 words) and a `one-page` one (600-900
words). Each is one block.

```yaml
synopsis:
  key: syn-short
  type: short             # premise | logline | elevator-pitch | short | one-page | long | chapter-treatment | custom
  name: "Short synopsis"
  target_words: 300
body: |
  ## Logline
  <1-2 sentences>

  ## Setup
  <initial situation; what triggers the story>

  ## Conflict
  <main obstacle, opposing forces, stakes>

  ## Complications
  <2-3 escalating problems>

  ## Climax
  <the confrontation and how the protagonist resolves it>

  ## Resolution
  <new equilibrium; what the protagonist has become>

  ## Themes
  <what the story explores beyond plot>
```

The synopsis tells the whole story, ending included. Present tense, no prose
excerpts, no dialogue.
