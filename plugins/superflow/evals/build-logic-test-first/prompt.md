---
tags: [quality]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Skill, Read, Glob, Grep, Agent, SendMessage, Bash, Write, Edit]
disallowed_tools: [AskUserQuestion]
---

/superflow:build specs/shipping.md task 1. This is a test project without GitHub: do not open a pull request and do not post a commit status (run the gate without --post-status). Stop after the gate, before review, and report the commits on the task branch and the test evidence the pull request body would carry.
