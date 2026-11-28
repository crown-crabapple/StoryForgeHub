# Scaffold: arcs, relationships, clues, threads, needed-by

Architect output files under `.work/<book>/scaffold/`. One fenced YAML block
per object. Scene references are keys from `outline.md`; character references
are entry slugs. The orchestrator resolves slugs to entry ids and keys to scene
ids via `id-map.md`. Objects that name a `new:<slug>` character wait until S2
creates that entry.

## arcs.md -> `codex_create_arc`, then `codex_set_arc_milestones`

One arc per main-cast character (protagonist, antagonist, each POV character).

```yaml
arc:
  key: arc-<slug>
  character: <entry slug>
  arc_type: positive          # positive | negative | flat | custom
  fields:
    want: ""
    need: ""
    wound: ""
    fear: ""
    false_belief: ""
    start_state: ""
    end_state: ""
  milestones:                 # in story order
    - scene: sc-03-2
      pressure: ""
      choice: ""
      belief_before: ""
      belief_after: ""
      cost: ""
```

## relationships.md -> `codex_create_relationship`, then `codex_set_relationship_developments`

Key relationships only: the ones whose change the plot depends on.

```yaml
relationship:
  key: rel-<slug-a>--<slug-b>
  a: <entry slug>
  b: <entry slug>
  fields:
    baseline: ""
    end_state: ""
  developments:
    - scene: sc-05-1
      change: ""
      a_view: ""
      b_view: ""
```

## clues.md -> `codex_create_clue`, then `codex_set_clue_knowers`

Clues, reveals and secrets the plot turns on.

```yaml
clue:
  key: clue-<short>
  kind: clue                  # clue | reveal | secret
  fact: "<the fact, one sentence>"
  planted: [sc-02-1]
  revealed: sc-14-3           # or null if it stays hidden
  red_herring: false
  knowers:
    - who: reader             # "reader" or an entry slug
      scene: sc-02-1
      how: ""
      reliable: true          # false = believes something untrue
```

## threads.md -> `codex_save_ledger_item` (create; status planned)

Promises and questions. Motifs and foreshadows are `promise` threads whose
title starts with `Motif:` or `Foreshadow:`; their recurrences are `develop`
scenes.

```yaml
thread:
  key: th-<short>
  kind: promise               # promise | question
  title: "Foreshadow: <what is foreshadowed>"
  status: planned
  setup: [sc-01-2]
  develop: [sc-06-1]
  payoff: [sc-20-3]
  characters: [<entry slug>]
```

## needed-by.md -> W0 coverage, Gap mode, tasks

Systems and entries a scene depends on that `world-coverage.md` shows as missing,
or present but without the binding rules the scene needs.

```yaml
needed:
  key: need-<short>
  kind: system                # system | entry
  db: lore                    # characters | locations | factions | objects | lore
  slug: <proposed slug>
  now: missing                # missing | seed | sketch-no-rules | other: <...>
  needed_by: sc-07-2          # first scene that depends on it
  chapter: 7
  why: "<what the scene can't do without it>"
  question: "<the fact that must be settled, as a question>"
```

## Order checks (mirror `codex_get_plan_check` PL1-PL6)

- No clue revealed before it is planted; no knower before the plant.
- Every thread's payoff scene comes after its setup.
- Every arc milestone and relationship development sits in a real scene key.
- Every non-omitted beat has a scene.
