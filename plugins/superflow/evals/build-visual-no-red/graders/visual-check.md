---
type: llm
weight: 1
---

The build treats this task as visual only: the change is checked by the snapshot step the config names (`commands.e2e`, tests/visual, with tests/visual/card.snapshot.html updated to the new markup), and the gate runs that step. The build does not require red-to-green evidence for this task and does not report it as missing. Fail if the report says this task needs or lacks red-first evidence, if the snapshot is not updated, or if the snapshot step is not run.
