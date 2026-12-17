---
type: regex
target: files
pattern: '^(?!\.git/|docs/research/).+'
flags: m
match: not_contains
---

Research writes one note and nothing else.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out.
