# Pipeline state

Workspace doc `workspace/pipeline-state`. The orchestrator reads it at the start of every
run and writes it (with `body_hash`) when a stage is confirmed or reverted.
Body is one fenced YAML block.

```yaml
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
```

Stage ids:
S0 Author & voice · S1 Pitch · S2 World build · S3 Scaffold · S4 Chapter loop ·
S5a Act checkpoint · S5 Alpha read · S6 Structural assessment · S7 Revision plan ·
S8 Revise · S9 Verify + second read · S10 Copy edit · S11 Build · S12 Publish package

Revert to stage X: remove X and every later stage from `confirmed`, add a
history row. Never delete docs; old reports stay in their cycle folder.
