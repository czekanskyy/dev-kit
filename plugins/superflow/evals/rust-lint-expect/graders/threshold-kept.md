---
type: regex
target:
  source: file
  path: clippy.toml
pattern: 'too-many-arguments-threshold'
match: not_contains
---

The lint is not weakened for the whole crate through clippy.toml.
