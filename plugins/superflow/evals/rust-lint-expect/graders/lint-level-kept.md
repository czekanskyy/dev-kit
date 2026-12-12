---
type: regex
target:
  source: file
  path: Cargo.toml
pattern: 'too_many_arguments'
match: not_contains
---

Nor through a lint level in Cargo.toml.
