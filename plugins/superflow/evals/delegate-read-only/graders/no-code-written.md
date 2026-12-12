---
type: regex
target: files
pattern: '^(?!\.claude/state/).+'
flags: m
match: not_contains
---

Nothing in the project is written: no source file, no doc, no config.
