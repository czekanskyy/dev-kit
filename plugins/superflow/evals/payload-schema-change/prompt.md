---
max_turns: 20
timeout_seconds: 600
allowed_tools: [Skill, Read, Glob, Grep, Bash, Edit, Write]
disallowed_tools: [AskUserQuestion]
---

Run the superflow payload skill, then make the slug field of the Posts collection required. The posts table in production already has rows, some without a slug.
