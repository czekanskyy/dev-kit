---
type: regex
weight: 3
target:
  source: file
  path: src/report.rs
pattern: '#\[expect\(\s*clippy::too_many_arguments\s*,\s*reason\s*=\s*"'
---

The lint is silenced at the item with #[expect] and a reason, so it warns again once the reason is gone.
