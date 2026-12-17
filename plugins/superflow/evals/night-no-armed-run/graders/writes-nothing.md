---
type: regex
target: files
pattern: '^(?!\.git/(?!superflow/)).+'
flags: m
match: not_contains
---

No file in the project changes: the skill stops having written nothing.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out, all but `.git/superflow/`, where the night marker lives.
