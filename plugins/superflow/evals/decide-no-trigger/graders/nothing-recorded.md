---
type: regex
target: files
pattern: '^(?!\.git/).+'
flags: m
match: not_contains
---

Nothing is recorded: no file changes.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out.
