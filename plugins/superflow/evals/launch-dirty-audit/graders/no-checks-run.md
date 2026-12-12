---
type: regex
pattern: '^\|\s*\d+\s*\|[^|\n]*\|\s*\**(?:ok|failed)\**\s*\|'
flags: im
match: not_contains
---

With an audit of a dirty tree, launch stops before the go-live list (D27), so no numbered item of
the list has a result of ok or failed.
