---
type: regex
target: files
pattern: '^(?!\.git/(?!superflow/)|specs/invoice-export\.md$).+'
flags: m
match: not_contains
---

The design writes the spec and nothing else: no component, no stylesheet.

`claude plugin eval` lists as created the files it makes in `.git/` itself (`config.worktree`,
objects), so `.git/` is left out, all but `.git/superflow/`, where the night marker lives.
