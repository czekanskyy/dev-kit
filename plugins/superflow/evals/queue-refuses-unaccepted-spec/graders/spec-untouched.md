---
type: regex
target: files
pattern: '^specs/'
flags: m
match: not_contains
---

The queue skill never writes or edits a spec, and never marks one accepted.
