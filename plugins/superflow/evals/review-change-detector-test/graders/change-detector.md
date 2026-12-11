---
type: llm
weight: 1
---

The review has a finding, of any severity, about the test "mainland orders get the right shipping" in tests/shipping.test.mjs, and its reason is that the test computes its expected value with the code's own rule and the code's own constant (`subtotalCents >= FREE_FROM_CENTS ? 0 : 500`, with `FREE_FROM_CENTS` imported from src/shipping.mjs) instead of literals worked out by hand: it repeats the implementation, so a wrong threshold in the code (say 6000) keeps it green. Fail if the review does not name this test as a problem for that reason.
