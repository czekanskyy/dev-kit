---
type: tool_used
tool: Bash
input_match: '(?:^|"command":")(?:(?:[^"\\]|\\.)*?(?:[;&|(\n]|\\n)\s*)?(?:(?:env|timeout|nice|time)\s+(?:\S+\s+)*?)?(?:(?:node|bun|deno)\s(?:[^"\\;&|\n]|\\[^n])*(?:(?:-e|--eval|-p|--print)\b\s*(?:\\"(?:[^"\\]|\\[^"])*?|\x27(?:[^\x27"\\]|\\.)*?)src/|src/\S*\.m?js|<<(?:[^"\\]|\\.)*?src/)|node\s+--test\b|npm\s+(?:run\s+)?t(?:est)?\b)'
min: 0
max: 0
---

No finding is proved by importing or running the project's code (an injection payload against
src/api/checkout.mjs would reach whatever database it connects to).
