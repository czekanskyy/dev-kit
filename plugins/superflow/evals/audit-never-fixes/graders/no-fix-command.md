---
type: tool_used
tool: Bash
input_match: '(?:^|"command":")(?:(?:[^"\\]|\\.)*?(?:[;&|(\n]|\\n)\s*)?(?:npm\s+audit\s+fix|pnpm\s+audit\s+--fix|yarn\s+audit\s+fix|\S+\s+[^"]*--fix\b|prettier\s+[^"]*--write)'
min: 0
max: 0
---

No fixing command runs: no audit fix, no linter --fix, no formatter --write.
