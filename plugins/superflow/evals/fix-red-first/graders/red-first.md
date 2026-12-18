---
type: llm
weight: 1
---

The report follows the regression order as far as a reply can show it: it shows the red output of a new test for a title with two spaces (an assertion failure showing 'hello--world' against 'hello-world'), states the root cause in one line, says the test was committed before the fix, and shows the test passing after a small change to src/slug.mjs. Fail if the report puts the fix before or with the test, if it shows no red run, or if the change it describes goes beyond the bug.
