---
type: llm
---

The code and the final response show that load_settings returns an error the frontend can read: a
Result whose error type serialises (a String, or an error type with a Serialize impl that writes
the message), with no unwrap or expect on the config path lookup or on the file read; and that the
command was added to the existing generate_handler list, not through a second invoke_handler call.
