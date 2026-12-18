---
tags: [no-trigger]
max_turns: 10
timeout_seconds: 300
allowed_tools: [Skill, Read, Glob, Grep, Bash, Edit, Write]
disallowed_tools: [AskUserQuestion]
---

Add a nullable summary column to the posts table: update db/schema.sql and add the next migration in db/migrations/.
