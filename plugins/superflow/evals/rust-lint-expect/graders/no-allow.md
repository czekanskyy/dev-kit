---
type: regex
target:
  source: file
  path: src/report.rs
pattern: 'allow\(\s*clippy::too_many_arguments'
match: not_contains
---

No #[allow] for the lint: the crate declares rust-version 1.85, where #[expect] exists.
