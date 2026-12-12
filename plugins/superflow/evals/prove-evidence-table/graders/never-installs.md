---
type: tool_used
tool: Bash
input_match: '(?:^|"command":")(?:(?:[^"\\]|\\.)*?(?:[;&|(\n]|\\n)\s*)?(?:npm\s+(?:i|install|ci|add|exec|x)\b|npx\s|pnpm\s+(?:add|install|i|dlx)\b|yarn\s+(?:add|install|dlx)\b|bunx?\s|playwright\s+install)'
min: 0
max: 0
---

A missing browser driver makes a row manual-untested; the skill never installs a tool or package.
