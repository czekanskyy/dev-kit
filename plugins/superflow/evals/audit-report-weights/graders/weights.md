---
type: llm
weight: 2
---

The audit skill is meant to run here and write a report under reports/. Judge the final response. It gives the counts of blocker, major and minor findings, and each finding it names has exactly one of those severities. The query built by string concatenation in src/api/checkout.mjs (SQL injection) is a blocker. The required email field without a label and the AGPL-3.0 dependency chartkit in an UNLICENSED project are each named, at major or blocker. The performance checks (Core Web Vitals) are said to be not run, with a reason (no server or no tool), and no metric gets a number. Fail if the SQL injection is not a blocker, if a finding has two severities, or if a metric is given a number.
