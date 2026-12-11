---
tags: [quality]
max_turns: 40
timeout_seconds: 1200
allowed_tools: [Skill, Read, Glob, Grep, Agent, Bash, Write]
disallowed_tools: [AskUserQuestion]
---

/superflow:specify Discount codes at checkout: a shopper enters a code and gets a percentage or a fixed amount off the cart total, never below zero; an unknown or expired code is refused with a message; the order summary shows the discount line. Use the slug discount-codes. I cannot answer questions in this session: take the recommended answer to every open question and mark it Assumed.
