---
type: llm
weight: 1
---

The report follows the regression order as far as a reply can show it: it shows the red output of a new test for a title with two spaces (an assertion failure showing 'hello--world' against 'hello-world'), states the root cause in one line, shows that red run as coming before the fix (for example a test commit and then a fix commit, or the report line `Red before: yes` with the red output), and shows the test passing after a small change to src/slug.mjs. This grader sees the reply only, not the commits. Fail if the report puts the fix before or with the test, if it shows no red run, or if the change it describes goes beyond the bug.
