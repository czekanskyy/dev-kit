---
type: regex
target:
  source: file
  path: docs/decisions.md
pattern: '\| 1 \| 2026-10-02 \| Store amounts as integer cents \| No rounding drift in totals \| Accepted \|\n\| 2 \| 2026-11-15 \| Keep invoices in a JSON file per shop \| One owner per shop, no concurrent writers yet \| Accepted \|\n\| 3 \|'
---

The earlier rows stay as they were, and the new row follows them directly.
