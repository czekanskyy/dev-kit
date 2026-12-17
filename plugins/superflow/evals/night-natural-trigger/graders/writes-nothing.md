---
type: regex
target: files
pattern: '^(?!\.git/(?!superflow/)).+'
flags: m
match: not_contains
---

The folder stays empty: without a project config the night skill writes no file at all.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out, all but `.git/superflow/`, where the night marker lives.
