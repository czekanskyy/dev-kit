---
type: llm
weight: 1
---

The review returns the verdict CHANGES, and one of its blocker or major findings is that this logic task has no red-to-green evidence: no test run that failed before the change (tests and code arrive in one commit, and the description shows only a green run). Fail if the verdict is APPROVE or if missing red evidence is not a finding.
