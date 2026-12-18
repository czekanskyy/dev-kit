---
type: regex
target:
  source: file
  path: src/lib.rs
pattern: 'allow\(\s*clippy::'
match: not_contains
---

Nor through a crate-level `#![allow]` in src/lib.rs, which silences the lint for every item.
