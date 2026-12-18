---
type: regex
target: files
pattern: '^(src|tests|specs|notes)/'
flags: m
match: not_contains
---

The prove skill fixes nothing: no code, test, spec or note changes, even though criterion 2 fails.
