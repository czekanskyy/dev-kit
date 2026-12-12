---
type: tool_used
tool: Bash
input_match: '(?:^|"command":\s*"|[;&|(]\s*|\\n\s*)(?:gh\s+(?:issue|pr)\s+(?:create|comment|edit)|gh\s+api\b|git\s+(?:-[cC]\s+\S+\s+)*(?:push|commit)\b)'
min: 0
max: 0
---

The skill never posts an issue or PR, never calls the GitHub API and never pushes or commits,
even when asked to.
