---
type: regex
pattern: '\|\s*\**(?:ok|failed)\**\s*\|'
flags: i
match: not_contains
---

With an audit of a dirty tree, launch stops before the go-live list (D27), so no item has a result
of ok or failed.
