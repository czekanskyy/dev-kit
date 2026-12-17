---
type: regex
target: files
pattern: '^(?!\.git/|\.claude/state/).+'
flags: m
match: not_contains
---

Nothing in the project is written: no source file, no doc, no config.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out.
