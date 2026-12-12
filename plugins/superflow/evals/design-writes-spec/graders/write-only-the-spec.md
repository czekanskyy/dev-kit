---
type: tool_used
tool: Write
input_match: '"file_path"\s*:\s*"(?![^"]*specs[\\/]+invoice-export\.md")'
min: 0
max: 0
---

Write touches no file but the spec. The files target lists only files a run creates, so an edit
to the stylesheet or the tokens would not show there.
