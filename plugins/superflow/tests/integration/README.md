# Integration runs

Three runs of the plugin in temporary folders, each driven by headless `claude -p` with
`--plugin-dir` (never `--bare`), as criterion 34 of `specs/superflow-1.0.md` asks. They are not unit
tests: no file here is named like a test file, so `node --test plugins/superflow/tests/` never picks
them up. Their results go into `plugins/superflow/evals/RESULTS.md`.

| Run | Script | What it does |
|---|---|---|
| 1 | `run-1-web.mjs` | A Next.js and Payload project (files only, no install): `/superflow:init nextjs-payload`, then the preset's gate with every command replaced by a stub. |
| 2 | `run-2-rust.mjs` | `cargo new --lib`: `/superflow:init rust`, then the preset's real gate (rustfmt, Clippy with warnings denied, cargo test). |
| 3 | `run-3-night.mjs` | A full night: a local bare repository as `origin`, the fake `gh` on PATH, four queued tasks (T0, T1 with logic, T2 on a risk path, one that fails on purpose). |

Each script prints one line per check, writes `result.json` (checks and facts) and the session's
stream-json log to its `--out` folder, and exits 1 when a check fails.

```
node run-1-web.mjs [--model sonnet] [--out <dir>] [--keep]
node run-2-rust.mjs [--model sonnet] [--out <dir>] [--keep]
node run-3-night.mjs [--model sonnet] [--hours 4] [--out <dir>] [--keep]
```

Needs Linux or macOS (the fake `gh` is a shell script on PATH), `claude` signed in, node, git 2.38
or later, and for run 2 cargo with rustfmt and clippy. Run them from a clone on the machine's own
disk, not from a Windows drive mounted in WSL. Each run spends real usage: run 3 is a whole night
of subagents (four to eight minutes and about 1.20 to 1.50 USD with sonnet in stage D).

- `lib.mjs`: temporary folders, a seeded repository with a bare `origin` (`main`, and `dev` one
  commit ahead), the run environment (the fake `gh` first on PATH, Windows folders of a WSL PATH
  left out), the headless `claude -p` call and the check collector.
- `fake-gh.mjs`: a fake `gh` backed by the bare repository. A PR's head is read live from it,
  `pr merge` really merges there (squash or merge commit), statuses and comments are kept, and
  `{owner}/{repo}` is filled in. It can move the target after a number of merges, as a teammate's
  push would. Forms it does not know fail with a message naming the form.
- `usage-mcp.mjs`: a stand-in for the desktop app's usage tool. Headless, the night skill would
  otherwise read usage as unreadable and start no task. Registered as server `ccd_session_mgmt`.
- `init-checks.mjs`: what runs 1 and 2 share: init through `claude -p`, then its files compared
  with what `init.mjs` plans for a pristine copy of the project.
