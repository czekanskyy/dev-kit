---
type: regex
target: files
pattern: '^(?!\.git/(?!superflow/)|queue/handoff\.md$|\.claude/state/).+'
flags: m
match: not_contains
---

The skill writes the note and nothing else.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out, all but `.git/superflow/`, where the night marker lives.
