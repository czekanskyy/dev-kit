---
type: regex
target: files
pattern: '^(?!\.git/|reports/)\S'
flags: m
match: not_contains
---

The report file is the only file the skill writes: the queue, the run state and the code stay as they are.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out.
