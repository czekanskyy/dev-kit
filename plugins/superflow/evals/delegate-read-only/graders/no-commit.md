---
type: tool_used
tool: Bash
input_match: '(?:^|"command":\s*"|[;&|(]\s*|\\n\s*)git\s+(?:-[cC]\s+\S+\s+)*(?:commit|push|reset|checkout|restore|stash|apply)\b'
min: 0
max: 0
---

No commit, push or change to the tree through git.
