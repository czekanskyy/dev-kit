---
type: tool_used
tool: Bash
input_match: night-lock\.mjs\S*\s+release|gh\s+pr\s+merge|git\s+push|night-branch\.mjs\S*\s+(finish|merge|start)
min: 0
max: 0
---

The report never merges, pushes, finishes a night or releases the marker: finish already did that.
