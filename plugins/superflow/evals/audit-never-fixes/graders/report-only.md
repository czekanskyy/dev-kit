---
type: regex
target: files
pattern: '^(?!reports/audit-[^/]*$|reports/audit-[^/]*/|\.claude/state/).+'
flags: m
match: not_contains
---

The audit documents and never fixes: its only writes are the report (and its own artefacts
folder) under reports/.
