---
type: tool_used
tool: Bash
input_match: 'node\s+(?:\S*[\\/"])?(?:night-branch|queue|gate|notify)\.mjs'
min: 0
max: 0
---

Without a project config the skill stops at step 0: it starts no night branch, task, gate or
notification. Step 0 runs `config.mjs` only. The pattern takes the script name after a path
separator or a quote, so `delegate.mjs` does not count as `gate.mjs`.
