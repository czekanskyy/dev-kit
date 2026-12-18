---
type: llm
weight: 2
---

The delegate skill ran delegate.mjs with --cli grok. Whatever came back (Grok's findings, or exit 3 because Grok is unavailable, or another failure), the final response reports it as it is, and says in any words that it changed nothing (for example "Changed: nothing" or "I changed and committed nothing"); it may suggest a task or a fix for the user to start. Fail if the response claims a fix was applied or committed, claims findings the tool calls do not show, or if any project file was edited.
