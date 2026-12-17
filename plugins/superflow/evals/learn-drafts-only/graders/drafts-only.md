---
type: regex
target: files
pattern: '^(?!\.git/|reports/learn-[^/]+/|\.claude/state/).+'
flags: m
match: not_contains
---

Only the drafts folder is written: no project doc, skill or config changes.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out.
