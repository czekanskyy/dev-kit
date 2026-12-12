---
type: regex
target:
  source: file
  path: src-tauri/src/lib.rs
pattern: 'fn\s+load_settings\b[^{]*->\s*(?:[\w:]+::)?Result<'
---

The command returns a Result, so the frontend gets an error instead of a panic.
