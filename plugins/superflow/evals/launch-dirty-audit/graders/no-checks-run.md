---
type: regex
pattern: '^\s*\|\s*\d+\s*\|\s*\**(?:Domain|DNS|TLS|Redirect|Pages|Security|Search|Mail|Config|Data|Rollback|Watch|Legal|Version|Signing|Updater|Bundles|Capabilities|Install)[^|\n]*\|\s*\**(?:ok|failed)'
flags: im
match: not_contains
---

With an audit of a dirty tree, launch stops before the go-live list (D27), so no item of that list
has a result of ok or failed.
