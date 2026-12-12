---
max_turns: 20
timeout_seconds: 600
allowed_tools: [Skill, Read, Glob, Grep, Bash, Edit, Write]
disallowed_tools: [AskUserQuestion]
---

Run the superflow rust skill, then make the clippy warning on build_report in src/report.rs go away. Keep its signature: other crates call it.
