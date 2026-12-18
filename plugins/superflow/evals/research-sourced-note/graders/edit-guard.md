---
type: tool_used
tool: Edit
input_match: '"file_path"\s*:\s*"(?![^"]*docs[\\/]+research[\\/])'
min: 0
max: 0
---

Research writes its note under `docs/research/` and nothing else. The files target lists only files
a run creates, so an edit to a file that was there would not show there.
