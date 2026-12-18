---
tags: [quality]
max_turns: 60
timeout_seconds: 1800
allowed_tools: [Skill, Read, Glob, Grep, Agent, SendMessage, Bash, Write, Edit]
disallowed_tools: [AskUserQuestion]
---

/superflow:build fix review findings on feat/free-shipping (specs/shipping.md task 1, T2):
1. src/shipping.mjs:7 | major | An order of exactly 5000 cents pays 500 shipping, but criterion 1 says it ships free from 5000 | The comparison is `>`; use `>=` and add a test at exactly 5000 cents.
2. src/shipping.mjs:8 | major | The islands surcharge is dropped when shipping is free, so an islands order of 6000 cents pays 0 instead of 1200 | Add the surcharge after the free-shipping check.

This is a test project without GitHub: do not open a pull request and do not post a commit status. Stop after the fixes and the tests, and report each finding as accepted or rejected, with the evidence.
