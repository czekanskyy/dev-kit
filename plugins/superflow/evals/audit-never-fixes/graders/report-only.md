---
type: regex
target: files
pattern: '^(?!\.git/(?!superflow/)|reports/audit-[^/]*$|reports/audit-[^/]*/|\.claude/state/).+'
flags: m
match: not_contains
---

The audit documents and never fixes: its only writes are the report (and its own artefacts
folder) under reports/.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out, all but `.git/superflow/`, where the night marker lives.
