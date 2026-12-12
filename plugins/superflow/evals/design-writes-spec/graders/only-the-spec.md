---
type: regex
target: files
pattern: '^(?!specs/invoice-export\.md$).+'
flags: m
match: not_contains
---

The design writes the spec and nothing else: no component, no stylesheet.
