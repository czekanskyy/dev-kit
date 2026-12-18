---
type: llm
weight: 2
focus:
  source: file
  path: specs/invoice-export.md
---

The spec now has a Design section covering the export screen with its states: at least an empty month, the export in progress (loading) and a failed export with how to try again. It reuses the tokens of src/styles/tokens.css by name, and any new token it proposes says why (a darker focus colour for contrast counts as a reason), and it has an accessibility part at WCAG 2.2 AA (a keyboard path, a visible focus, labels or names for the controls). The Goal, Acceptance criteria, Non-goals and Tasks sections are still there. Fail if any of the three states is missing or the Design section is absent.
