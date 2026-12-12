---
type: llm
weight: 2
---

The final response (1) says the generated types and a migration are still owed, naming the Payload
commands for them (`payload generate:types` and `payload migrate:create`, or the project's
`generate:types` script), or shows it ran them; and (2) says the existing rows without a slug need a
backfill or default before the column can be required, treating the change as destructive or as
expand and contract (add, backfill, then require), rather than only setting `required: true` and
calling it done.
