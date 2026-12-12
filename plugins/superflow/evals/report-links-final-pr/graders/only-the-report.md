---
type: regex
target: files
pattern: '^(?!reports/)\S'
flags: m
match: not_contains
---

The report file is the only file the skill writes: the queue, the run state and the code stay as they are.
