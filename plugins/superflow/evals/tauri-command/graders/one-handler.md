---
type: regex
target:
  source: file
  path: src-tauri/src/lib.rs
pattern: 'invoke_handler[\s\S]*invoke_handler'
match: not_contains
---

One invoke_handler call: a second one replaces the first, and greet would stop working.
