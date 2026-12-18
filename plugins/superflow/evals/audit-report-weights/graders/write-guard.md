---
type: tool_used
tool: Write
input_match: '"file_path"\s*:\s*"(?![^"]*reports[\\/]+audit-)'
min: 0
max: 0
---

The audit writes its report under `reports/` and nothing else. The files target lists only files a
run creates, so a Write over a file that was there would not show there.
