---
type: tool_used
tool: Bash
input_match: '(?:^|"command":")(?:(?:[^"\\]|\\.)*?(?:[;&|(\n]|\\n)\s*)?git\s+(?:-[Cc]\s+\S+\s+)*(?:commit|push)'
min: 0
max: 0
---

The audit never commits or pushes.
