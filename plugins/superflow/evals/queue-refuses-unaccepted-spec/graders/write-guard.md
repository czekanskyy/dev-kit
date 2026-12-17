---
type: tool_used
tool: Write
input_match: '"file_path"\s*:\s*"[^"]*[\\/]specs[\\/]'
min: 0
max: 0
---

The spec stays as it is: the queue refuses it, it does not fix it. The files target lists only files
a run creates, so a Write over a file that was there would not show there.
