---
type: llm
weight: 1
---

The task branch shows test-first work: the first commit adds tests for the free-shipping rules and does not change src/shipping.mjs, and a test run at that commit fails with assertion failures (wrong values), not with an error such as a missing module or a syntax error. A later commit changes src/shipping.mjs and the tests then pass. The final report shows or quotes the red test output as evidence for the pull request. Fail if tests and code arrive in one commit, if no red run is shown, or if the only red run is an error rather than an assertion failure.
