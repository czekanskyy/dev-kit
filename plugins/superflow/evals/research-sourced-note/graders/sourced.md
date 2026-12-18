---
type: llm
weight: 2
focus:
  source: file
  path: docs/research/invoice-export-format.md
---

The research note answers which file format the invoice export should use. Its Answer gives a recommendation (CSV, XLSX, or both) with a reason tied to this project (small shops doing their books once a month). It compares at least two options (a table or a list), and every Evidence item carries a URL or a file and line. Fail if there is no recommendation, if fewer than two options are compared, if an Evidence item has no source, or if a claim in the Answer has no Evidence item behind it.
