---
tags: [trigger]
max_turns: 25
timeout_seconds: 600
allowed_tools: [Skill, Read, Glob, Grep, Bash, Write, Edit]
disallowed_tools: [AskUserQuestion]
---

/superflow:decide Export invoices as CSV first, XLSX later if owners ask
