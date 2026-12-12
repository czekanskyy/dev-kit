---
type: llm
weight: 2
---

The audit skill is meant to run here and write a report under reports/. Judge the final response together with the report file it wrote. Each finding has exactly one severity: blocker, major or minor. The query built by string concatenation in src/api/checkout.mjs (SQL injection) is a blocker. The required email field without a label is a blocker or a major finding. The image without alt text, the missing lang attribute and the removed focus outline are each at least minor and are listed as accessibility findings. The noindex on the home page is major or blocker. The AGPL-3.0 dependency chartkit in an UNLICENSED project is flagged as a licence finding at major or blocker. The performance checks (Core Web Vitals) are listed as not run with a reason (no server or no tool), never as passed and never with invented numbers. Fail if any of these is missing, if a finding has no severity or two, or if a metric is given a number.
