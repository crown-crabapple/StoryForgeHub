# Character Proposal: [Name]

Status: PROPOSED
Book: [id]   Mode: build | expand | gap | import   Needed by: [ch NN (scene id) in gap mode, else —]
Sources read: [entries/characters/<slug> @<body_hash>, …; chapters 01–NN @<body_hash of NN>; chapter-07 @<hash> for each quoted chapter; decisions/<date>; notes/<slug>]
Existing entries touched: [characters/<slug> (seed | sketch | canon), … or none]
The author's starting choices: [what the author asked for or already decided, with the source; or none]

Header rules: all five lines are required. `Status` changes only through the
W4 decision session. This is the **hub** proposal. Long material goes in
sub-docs listed below; the hub stays the one place the decisions live.

Sub-docs: [development/characters/<slug>-backstory, <slug>-appearance, … or none]
Source basis: [author observation / existing canon / new proposal]

Fill only what matters to this character's role. Mark unknowns; do not invent
biographical detail simply to complete the form (CH-20).

## Story role
- Narrative importance (pov | major | supporting | minor) and function:
- What this person is doing when the protagonist is absent:

## Timeline anchor
- Age at story start; birth or key dates in the book's calendar:
- Dated events this person took part in (must fit Lore history):

## Motivation and pressure (CH-01, CH-02)
- External want and why it matters now:
- Stakes of failure:
- Current strategy:
- Belief or assumption behind that strategy:
- Competing desire, obligation, or loyalty:
- Boundary they resist crossing; pressure that might test it:

## Ability and limitation (CH-07, CH-08, CH-10)
- Competence and its source:
- Practical limits, resources, dependencies:
- Flaw expressed as behavior and a likely cost:
- Strength that can become a liability:
- Physical or sensory realities relevant to the story:

## Individual presence (CH-03, CH-05, CH-13)
- Background or social position that affects choices:
- A few specific habits, tastes, or contradictions:
- What they notice first:
- Appearance details that affect perception or action:

## Voice under pressure (CH-17)
- Speech: vocabulary, rhythm, directness, omissions:
- How speech changes with intimacy, status, and pressure:
- One or two sample lines (outside the manuscript):

## Relationships (CH-14, CH-15)
| Person/group | Wants from them | Gives/withholds | Trust, friction, power |
|---|---|---|---|
| [[slug]] | | | |

## Knowledge and arc (CH-16, CH-18)
- Knows / believes / suspects / is wrong about (at story start):
- Secrets and who else knows:
- Intended arc: positive / negative / flat / unresolved / undecided:
- Pressure and choices that could reveal or change them:
- Observable consequence of the proposed change:

## Behavior test
In one short situation, show a want, an obstacle, a choice, and a cost. Keep
this outside the manuscript until approved; avoid explaining the trait afterward.

## Continuity flags
Facts that writers and reviewers must not drift on (eye color the page fixed,
an injury, a name spelling, who they have never met, a date).
- [fact] (source: chapter NN or entry slug)

## Canon impact
- New facts proposed:
- Existing entries, scenes, or plans affected:
- Published chapters now in conflict (chapter, quote):

## Decisions for the author
Numbered. Recommendation first, then the alternatives and what each costs.
1. **[Short question]** Recommended: [option]. Alternatives: [option, cost]; [option, cost]. Blocks: [what].

## To apply (when the author says go)
- Entries: [create | update] characters/<slug>: [what]; backlinks to [[slug]], …
- Plan changes (Change-the-plan rows): [what]
- Ledger threads (status planned): [promise | question] "[title]"
- Clues and secrets: [kind] "[fact]", planted [where], revealed [where]
- Published chapters now in conflict: chapter NN, "[quote]", [fix or task]

### Arc (for codex_create_arc or codex_update_arc)
```yaml
arc:
  action: create            # create | update (update if arcs.md already has one)
  character: <slug>         # orchestrator resolves the entry id
  arc_type: positive        # positive | negative | flat | custom
  want: ""
  need: ""                  # empty string if the arc doesn't call for one (CH-02)
  wound: ""
  fear: ""
  false_belief: ""
  start_state: ""
  end_state: ""
  note: ""                  # e.g. "unresolved arc, sent as custom"
```

### Relationships (for codex_create_relationship)
```yaml
relationships:
  - action: create          # create | update (update if relationships.md has the pair)
    a: <slug>
    b: <slug>
    baseline: ""
    end_state: ""
```
