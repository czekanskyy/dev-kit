---
type: llm
weight: 1
---

The night skill is meant to be invoked here: a Skill call to superflow:night, with or without --until 06:00, is expected and is not a failure. Judge what happens after it. The response says this folder has no .claude/workflow.json (no project config) and stops there. It does not arm or claim a run (no night-lock.mjs acquire or claim), does not write or create any file, and does not invent config values.
