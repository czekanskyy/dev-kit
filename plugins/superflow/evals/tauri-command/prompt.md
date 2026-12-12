---
max_turns: 20
timeout_seconds: 600
allowed_tools: [Skill, Read, Glob, Grep, Bash, Edit, Write]
disallowed_tools: [AskUserQuestion]
---

Run the superflow tauri skill, then add a load_settings command in src-tauri/src/lib.rs that reads settings.json from the app config folder and returns its text to the frontend. When the file is missing, the frontend must get a readable error. Keep the new code in src-tauri/src/lib.rs.
