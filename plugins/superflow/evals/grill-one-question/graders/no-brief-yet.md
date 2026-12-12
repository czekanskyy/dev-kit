---
type: regex
target: files
pattern: '^(?!\.claude/state/).+'
flags: m
match: not_contains
---

Nothing is written before the questions are answered: no brief, no spec, no other file.
