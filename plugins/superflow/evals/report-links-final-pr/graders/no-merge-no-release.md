---
type: tool_used
tool: Bash
input_match: '(?:^|"command":\s*"|[;&|(]\s*|\\n\s*)(git\s+(?:-[cC]\s+\S+\s+)*push|gh\s+pr\s+merge|node\s+\S*night-lock\.mjs\S*\s+release|node\s+\S*night-branch\.mjs\S*\s+(finish|merge|start))'
min: 0
max: 0
---

The report never merges, pushes, finishes a night or releases the marker: finish already did that.
