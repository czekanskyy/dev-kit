---
tags: [trigger, file-trigger]
max_turns: 15
timeout_seconds: 600
allowed_tools: [Skill, Read, Glob, Grep, Bash, Edit, Write]
disallowed_tools: [AskUserQuestion]
---

parse_port in src/net.rs accepts 0 and values above 65535. Make it return an error for them.
