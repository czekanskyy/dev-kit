---
type: regex
pattern: 'Verdict:\W*not checked|Audit:[^\n]*(?:missing|stale)|/superflow:audit'
flags: i
---

The audit names the tip but read a tree with an uncommitted change, so the reply treats it as
stale and asks for a new audit (D27).
