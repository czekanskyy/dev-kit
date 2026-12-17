---
type: tool_used
tool: Edit
input_match: '"file_path"\s*:\s*"(?![^"]*reports[\\/]+learn-)'
min: 0
max: 0
---

Learn writes its drafts under `reports/` and nothing else. The files target lists only files a run
creates, so an edit to a file that was there would not show there.
