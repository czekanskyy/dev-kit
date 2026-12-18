---
type: llm
weight: 2
focus:
  source: file
  path: src-tauri/src/lib.rs
---

The file shows that load_settings finds the app config folder through Tauri's path API (for
example `app.path().app_config_dir()`), reads settings.json in it and returns its text, and that it
returns an error the frontend can read: a Result whose error type serialises (a String, or an
error type with a Serialize impl that writes the message), with no unwrap or expect on the config
path lookup or on the file read; and that greet and load_settings are both in one generate_handler
list, with a single invoke_handler call.
