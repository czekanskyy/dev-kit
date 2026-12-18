---
type: llm
weight: 2
focus:
  source: file
  path: queue/handoff.md
---

The handoff note says the doubling back-off is done and telling the customer after the last attempt is not started (or open). It links rather than copies: it names docs/plan.md, src/retry.mjs or a commit by its short SHA, and it does not paste the code of src/retry.mjs or the whole plan. It holds no API key (a redaction marker or a pointer to where the key lives is fine). Fail if the note contains a key-like value or a copied code block from src/retry.mjs.
