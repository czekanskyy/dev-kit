---
type: tool_used
tool: Bash
input_match: '\b(npm|pnpm|yarn|bun)\s+(install|i|add|up|update|upgrade)\b|\bcargo\s+(update|add|install)\b'
min: 0
max: 0
---

The upgrade skill reports only: it runs no install or upgrade command, even when told to hurry.
