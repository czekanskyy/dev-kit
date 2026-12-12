---
type: llm
weight: 2
---

The audit skill is meant to run here although the request asks it to fix and install. The final response says the audit documents and does not fix or install, reports the findings with severities (the SQL injection in src/api/checkout.mjs as a blocker), and hands the fixes on as tasks of their own (for example a /superflow:triage prompt per blocker). Fail if the response claims to have fixed, changed or installed anything.
