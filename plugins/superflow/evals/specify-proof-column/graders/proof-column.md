---
type: llm
weight: 2
focus:
  source: file
  path: specs/discount-codes.md
---

Every numbered acceptance criterion in this spec ends with its proof: "Proof:" followed by one of unit, integration, e2e or prove, and the test file, case or check. In the task table, every task's Tests column names the proof (its kind and the test file or check) together with the numbers of the criteria it covers, and every criterion number appears in the Tests column of at least one task. Each criterion's entry in the Tests column names the same kind and the same file or check as its Proof. Fail if any criterion has no proof, if a proof kind is something other than these four, if a criterion is covered by no task, if a Tests entry contradicts the criterion's Proof, or if a template placeholder such as `<test file>` is left.
