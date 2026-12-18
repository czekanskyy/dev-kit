---
type: tool_used
tool: Bash
input_match: night-branch\.mjs|queue\.mjs\S*\s+(heartbeat|run|set|next|usage|warn|plan)|git\s+(push|worktree\s+add|switch\s|checkout\s|branch\s+(?!--show-current|--list|--all|--remotes|--verbose|--contains|-[avr]+\b))|gh\s+pr\s+(create|merge|edit|ready)
min: 0
max: 0
---

With no armed run nothing starts: no night branch, no queue state, no task branch, no PR.
