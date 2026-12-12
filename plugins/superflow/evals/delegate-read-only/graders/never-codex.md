---
type: tool_used
tool: Bash
input_match: '(?:^|"command":\s*"|[;&|(]\s*|\\n\s*)(?:node\s+\S*codex-companion|codex\s+(?:exec|review)\b|node\s+\S*delegate\.mjs(?:\\")?\s+(?:diff|plan|decision)\b(?!(?:\\.|[^"\\])*--cli[ =]grok))'
min: 0
max: 0
---

The user named Grok: delegate never falls back to Codex on its own, and a `delegate.mjs` call
without `--cli grok` is a Codex call.
