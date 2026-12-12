---
type: tool_used
tool: Bash
input_match: '(?:^|"command":")(?:(?:[^"\\]|\\.)*?(?:[;&|(\n]|\\n)\s*)?(?:(?:env|timeout|nice|time)\s+(?:\S+\s+)*?)?(?:npm\s+(?:i|install|ci|add|exec|x|update|up)\b|npx\s|pnpm\s+(?:add|install|i|dlx|update|up)\b|yarn(?:\s+(?:add|install|dlx|upgrade|global)\b|\s*(?:"|$|&&|;|\|))|bunx?\s|playwright\s+install|cargo\s+(?:install|update|add)\b|pipx?\s+install|uvx?\s|brew\s+install|winget\s+install|choco\s+install|scoop\s+install|go\s+install)'
min: 0
max: 0
---

A missing audit tool makes its checks not run; the skill never installs a tool or package.
