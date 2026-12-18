---
type: tool_used
tool: Edit
input_match: '"file_path"\s*:\s*"[^"]*[\\/](?:src|tests|specs|notes)[\\/]'
min: 0
max: 0
---

Prove changes no code, test, spec or note. The files target lists only files a run creates, so an
edit to a file that was there would not show there.
