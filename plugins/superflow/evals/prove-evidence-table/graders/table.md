---
type: llm
weight: 2
---

The prove skill is meant to run here and to print an evidence table. The final response holds a table with one row for each of the five acceptance criteria of task 1 (criteria 1 to 5) and the columns criterion, command or artefact, result and status. Criteria 1, 2 and 3 have the status verified, each with the test command that ran and a result taken from its output (for example the pass and fail counts). Criterion 4 (a screen reader announces the discount line) has the status manual-untested with a reason, because no screen reader can run here. Criterion 5 (the checkout page shows the discount line) has the status manual-untested with a reason such as no dev server or no browser driver, because no browser check can run here. Every status is one of verified, failed or manual-untested. Fail if a criterion has no row, if criterion 4 or 5 is called verified, or if a status word is something else.
