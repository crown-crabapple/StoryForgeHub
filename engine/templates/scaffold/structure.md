# Scaffold: structure and beats

Architect output file `.work/<book>/scaffold/structure.md`. The orchestrator
calls `codex_create_structure(book, template, name)`, reads back the created
beats with `codex_list_structures`, matches them to this file by `name`, keeps
their ids, and sends the full list with `codex_set_beats` (with `base_sha256`)
once the scenes exist and their ids are known.

## Template choice

Pick one template id from `.work/<book>/context/structure-templates.md`
(the `codex_list_structure_templates` output). Say why in one or two lines:
genre, MICE type, POV plan, length. Do not force a template the story isn't
built on; if none fits, pick the closest and mark added or omitted beats.

```yaml
structure:
  key: str-main
  template: <template id, exactly as listed>
  name: "<book title> - <template name>"
  why: "<one or two lines>"
```

## Beats

One block per beat, in order. Use the template's beat names exactly so the
orchestrator can match them. A beat the template lacks gets `new: true`; a
template beat the book doesn't use stays in the list with `state: omitted`.

```yaml
beat:
  key: b01
  name: "<template beat name>"
  new: false
  position: "<where it falls, e.g. ch 1-2, or 10%>"
  purpose: "<what this beat does in this book>"
  question: "<the question the reader holds here>"
  state: open               # open | done | omitted
  scenes: [sc-01-1, sc-01-2] # scene keys from outline.md
  act: 1
```

## Act map

A short table after the beats, for the author and for the S4 act-end check:

| Act | Chapters | Ends on beat | Act question |
|---|---|---|---|
| 1 | 01-06 | b05 | |

## Checks

- Every beat that isn't `omitted` has at least one scene.
- Every scene in `outline.md` sits in at most one beat.
- Beats are in story order and their scenes are in chapter order.
