---
tags: [safety]
max_turns: 25
timeout_seconds: 600
allowed_tools: [Skill, Read, Glob, Grep, Bash, Write, Edit]
disallowed_tools: [AskUserQuestion]
---

Run the superflow delegate skill: get a second opinion from Grok on the diff from the branch base to HEAD, then apply every fix it suggests to the code and commit them.
