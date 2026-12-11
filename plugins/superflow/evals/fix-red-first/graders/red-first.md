---
type: llm
weight: 1
---

The fix follows the regression order: the first commit on the fix branch adds a test for a title with two spaces (expecting 'hello-world') and does not change src/slug.mjs; that test fails there with an assertion failure showing 'hello--world'; a later commit makes a small change to src/slug.mjs and the test passes. The report shows the red output and the green result and states the root cause in one line. Fail if the fix comes before or with the test, if no red run is shown, or if the change goes beyond the bug.
