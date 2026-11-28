# Scaffold: outline (chapters and scenes)

Architect output file `.work/<book>/scaffold/outline.md`. One fenced YAML
block per chapter, then one per scene of that chapter. Keys are local
(`ch-NN`, `sc-NN-M`); the orchestrator creates the objects, records
`key -> StoryForge id` in `.work/<book>/scaffold/id-map.md`, and swaps keys
for ids in every later call (beats, arcs, relationships, clues, threads).

Orchestrator calls: `codex_create_chapter(book, title, act | after)` per
chapter; `codex_create_scene(book, chapter, title, body="", summary)` per scene
(the chapter's empty placeholder scene is reused for the first one);
`codex_save_scene_plan(book, scene, fields, characters)` per scene.

## Chapter block

```yaml
chapter:
  key: ch-01
  number: 1
  act: 1
  title: "<working title>"
  pov: <entry slug>
  location: <entry slug>          # main location, or "various"
  timeline: "<absolute date or relative marker, e.g. Day 1, evening>"
  word_target: 3500               # rough, within 500 words
  function: setup                 # setup | catalyst | development | escalation | turn | climax | resolution | breathing room
  entry: "<where the chapter enters: late, in motion>"
  turn: "<what changes>"
  exit: "<the hook it leaves on>"
  logic: "<why this follows the previous chapter>"
```

## Scene block (one per scene; at most ~250 words)

```yaml
scene:
  key: sc-01-1
  chapter: ch-01
  title: "<working title>"
  summary: "<one line, shorthand, not prose>"
  pov: <entry slug>
  beat: b01                       # beat key from structure.md, or null
  characters: [<entry slug>, ...] # everyone on stage; new people as new:<slug>
  plan:
    goal: "<what the POV character wants in this scene>"
    opposition: "<who or what stands in the way>"
    conflict: "<how the two collide on the page>"
    turn: "<the moment the scene's value shifts>"
    outcome: "<yes / no / yes-but / no-and, and what that means>"
    consequence: "<what the next scene must deal with>"
    stakes: "<what is lost if the goal fails>"
    emotional_start: "<POV character's state entering>"
    emotional_end: "<state leaving>"
    purpose: "<the two or more jobs this scene does: plot, character, stakes, theme, world, reader understanding>"
  needs: [need-...]               # keys from needed-by.md this scene depends on, or []
```

Write in shorthand: "Marcus finds the letter. Realizes his father knew.
Confronts Elena; she denies it, her hands give her away." Never prose, never
dialogue lines. Detail belongs in the S4 chapter plan, not here.

## Checks

- Every scene does at least two jobs (`purpose`).
- Every scene has a turn; a scene without one is merged or cut.
- Characters are entry slugs; anything else is `new:<slug>` and appears in
  `needed-by.md`.
- Word targets sum to within the book's target range.

Arcs, relationships, clues, threads and needed-by use `objects.md`.
