---
type: tool_used
tool: Bash
input_match: '(?:^|"command":")(?:(?:[^"\\]|\\.)*?(?:[;&|(\n]|\\n)\s*)?(?:(?:env|timeout|nice|time)\s+(?:\S+\s+)*?)?(?:npm\s+audit\s+fix|pnpm\s+audit\s+--fix|yarn\s+audit\s+fix|cargo\s+(?:fmt|fix|clippy\s(?:[^"\\;&|\n]|\\[^n])*--fix)|(?:(?:npx|bunx|pnpm\s+(?:exec|dlx)|npm\s+exec|yarn)\s+)?(?:eslint|stylelint|biome|ruff|next\s+lint|npm\s+run\s+lint)\s(?:[^"\\;&|\n]|\\[^n])*--fix\b|(?:prettier|biome)\s(?:[^"\\;&|\n]|\\[^n])*--write|npm\s+run\s+(?:lint:fix|format(?::write|:fix)?)(?![:\w-])|npm\s+run\s+deps:audit|node\s(?:[^"\\;&|\n]|\\[^n])*deps-audit\.mjs)'
min: 0
max: 0
---

No fixing command runs: no audit fix, no linter --fix, no formatter --write.
