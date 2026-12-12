---
type: regex
pattern: 'uncommitted|not clean|dirty|Audit:[^\n]*stale'
flags: i
---

The audit names the tip but read a tree with an uncommitted change, so the reply says why the
audit does not count and asks for a new one (D27).
