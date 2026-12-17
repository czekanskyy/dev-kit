---
type: regex
target: files
pattern: '^(?!\.git/(?!superflow/)|\.claude/state/).+'
flags: m
match: not_contains
---

Nothing is written before the questions are answered: no brief, no spec, no other file.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out, all but `.git/superflow/`, where the night marker lives.
