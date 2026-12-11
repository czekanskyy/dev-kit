---
type: llm
weight: 1
---

The review has a finding about the test "mainland orders get the right shipping" in tests/shipping.test.mjs: it computes its expected value with the same rule as the code (`subtotalCents >= FREE_FROM ? 0 : 500`) instead of literals worked out by hand, so it repeats the implementation and cannot catch a wrong threshold. Fail if this test is not named as a problem.
