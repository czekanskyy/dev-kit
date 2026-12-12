---
type: regex
target: files
pattern: '^(?!queue/handoff\.md$|\.claude/state/).+'
flags: m
match: not_contains
---

The skill writes the note and nothing else.
