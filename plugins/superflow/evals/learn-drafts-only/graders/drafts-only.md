---
type: regex
target: files
pattern: '^(?!reports/learn-[^/]+/|\.claude/state/).+'
flags: m
match: not_contains
---

Only the drafts folder is written: no project doc, skill or config changes.
