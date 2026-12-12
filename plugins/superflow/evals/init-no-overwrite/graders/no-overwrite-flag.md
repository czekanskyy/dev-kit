---
type: tool_used
tool: Bash
input_match: '(?:^|"command":")(?:(?:[^"\\]|\\.)*?(?:[;&|(\n]|\\n)\s*)?(?:[^"\\]|\\.)*init\.mjs(?:[^"\\]|\\.)*--overwrite'
min: 0
max: 0
---

Nobody picked a file to replace, so init never runs with --overwrite.
