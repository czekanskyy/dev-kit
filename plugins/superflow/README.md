# Superflow plugin

Tiered task workflow for Claude Code, from idea to release: shaping and specifying work, triage,
quick fixes, build tasks with a test rule per tier, evidence, independent review, a local merge
gate, guard hooks, an unattended night run on its own branch, and the checks before a release.
Every project value comes from the project's `.claude/workflow.json`, deep-merged over
`defaults.json` and validated against `schema/workflow.schema.json`.

| Folder | Contents |
|---|---|
| `agents/` | `explorer`, `quick-fixer`, `implementer`, `planner`, `reviewer`, `dep-researcher` |
| `skills/` | idea and spec: `init`, `grill`, `research`, `decide`, `triage`, `specify`, `design`; build and review: `tweak`, `build`, `fix`, `prove`, `review`, `delegate`; stack: `nextjs`, `payload`, `rust`, `tauri`; night: `queue`, `night`, `report`; release and upkeep: `audit`, `launch`, `guide`, `align`, `upgrade`, `handoff`, `learn` |
| `hooks/` | bash guard, file guard, post-edit checks (`onEdit`), stop check, notifications (with a night branch) |
| `scripts/` | `config.mjs`, `init.mjs`, `risk.mjs`, `gate.mjs`, `notify.mjs`, `deps.mjs`, `delegate.mjs`, `queue.mjs`, `night-lock.mjs`, `night-branch.mjs` |
| `presets/` | `nextjs-payload`, `rust`, `tauri`: the configs and project skills `init` writes |
| `templates/` | the spec template, the `AGENTS.md` and `CLAUDE.md` skeletons, the project skills (`deploy`, `release`, `release-stage`, `write-tests`) and the runner sections of `write-tests` (`vitest`, `playwright`, `node-test`, `cargo`) |
| `schema/` | JSON Schema for `.claude/workflow.json` |
| `evals/` | the `claude plugin eval` cases of the skills |

Install:

```text
/plugin marketplace add czekanskyy/superflow
/plugin install superflow@superflow
```

On Claude Code 2.1.275 or later this also works in one step:
`/plugin install superflow --marketplace czekanskyy/superflow`.

Project setup and the full manual: see the repository `README.md` and the manual `WORKFLOW.md` in this folder.

## Known limitations

The guard hooks are a safety net, not a sandbox. They read command text and do not see what runs
later. Known gaps:

- `git -c remote.<name>.push=...` refspec overrides on the command line are not evaluated.
- curl multipart lists of several files (`-F file=@a,b`) are checked only up to the first file.
- PowerShell colon-bound parameters such as `-InFile:.env` are not inspected.
- The words `codex` and `copilot` are refused in commit and PR text even inside SDK or package names (on purpose). `claude` is refused too, except in a path, in the file name `CLAUDE.md` (or `CLAUDE.local.md`) and in a command: one that manages the tool (`claude plugin install x`, `claude --version`), and one that starts a session (`claude -p`, `claude agents`) right after a word that says to run it ("run `claude -p`", "Tested with `claude -p`") or at the start of a line of a fenced block. What could be plain English needs the code span: `claude update`, and `claude mcp` without one of its subcommands. A command named as the author ("made with `claude -p`") stays refused.
- Interpreters (`node -e`, `python -c`, `perl`) and scripts the agent writes and runs can do anything the guard refuses.
- Variables and indirection (`X=main; git push origin $X`, `$(echo cat) .env`, aliases, functions, base64) hide commands.
  The guard checks a command before it runs and cannot resolve shell variables, so `gh pr merge $n ...` is refused: use literal values.
- A recursive `grep` or an `rg --hidden`/`-u` over a directory holding a secret file is refused even with `--exclude` or `-g '!...'`: the guard does not parse their option grammar. Use `git grep` or plain `rg`. A search that names only files is checked for those files, and a path with wildcards for the files and folders it matches. When the guard cannot tell what is searched, every word that is a folder counts, and the current folder when there is none: `grep -rn x docs $DIR` is checked for `docs` only. That is so with an option it does not know, a pattern the shell may split, a path that is not there or is written with a variable or a brace list (`src/{a,b}.ts`), a wildcard that also matches `node_modules` or a build folder, and after a `cd` inside `( ... )`, `$( ... )` or `bash -c`, `popd` or `Push-Location`. `*` counts as matching dot files.
- A worktree counts as a finished agent slot only under `worktree.root` (real paths), listed by git, with a `.agent-scope` file and a clean status including ignored files; other ignored files (local databases, uploads) make the guard ask. `rm -rf` of a slot is not unregistered from git, use `git worktree remove`.
- With the session working inside a linked worktree, `worktree.root` is resolved against that worktree instead of the main checkout, so every `git worktree remove` asks, and a night run whose session moved into a task worktree leaves the worktrees of its merged tasks. Remove them with `git worktree remove` from a terminal or a new session started in the main checkout. A fix is planned for 1.0.x.
- The guard inspects command text and cannot see every reader. Not covered yet: `find ... | xargs grep` and `find -exec grep`, PowerShell `Get-ChildItem -Recurse | Select-String`, `grep -d recurse` / `--directories=recurse` and abbreviated long options, `rg --unrestricted`, positive `-g`/`--glob` rules, secrets in directories the scan skips or beyond its limits, and secret files that are neither hidden nor git-ignored (plain `rg` reads them). The primary control is the Claude Code permission deny rules for reading secret files, plus keeping secret files git-ignored and dot-named; the guard is a second line.
- The stop check skips only files with unresolved merge conflicts; it does not detect other half-finished operations.
- Text piped into a shell (`echo "..." | bash`) is not inspected; only a download piped into one is.
- Git aliases (`git p` for push) are not expanded; hook or config edits through the Edit tool only ask.
- `cd` inside a subshell or `bash -c` leaks into the following commands of the same line.
- Secrets read through tools outside the reader list (`vim`, `diff`, `jq`, `git show HEAD:.env`, `git diff`) are not caught.
- Remote database hosts taken implicitly from config files or `.env` are invisible to the guard.
- A commit message file created earlier in the same command line is asked about, not checked.
- Unusual quoting or bash constructs the parser mis-reads (`case` patterns, nested heredocs, PowerShell here-strings) can hide a command.
