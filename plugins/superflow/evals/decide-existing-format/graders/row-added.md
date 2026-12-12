---
type: regex
target:
  source: file
  path: docs/decisions.md
pattern: '^\| 3 \| \d{4}-\d{2}-\d{2} \| [^|]*CSV[^|]*\|[^|]+\| Accepted \|$'
flags: m
weight: 2
---

The decision is appended to the existing table as row 3, in its format: date, decision, why and the
status Accepted (the user stated the choice).
