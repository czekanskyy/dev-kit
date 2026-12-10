# Changelog

## 0.5.0

Parallel gate steps.

- `gate.maxParallel` (default `1`): the most gate steps running at the same time. `--max-parallel <n>`
  overrides it for one run.
- `"parallel": true` on a gate step, also in a subproject `gate`: the step may run next to the
  neighbouring parallel steps. A step without it is a barrier that runs alone, after everything
  before it and before everything after it, so `install` then `build:packages` then a parallel block
  stays expressible. Skipped steps never split a block.
- `"locks": [...]` on a gate step: steps that share a lock never overlap and start in config order,
  for steps that compete for memory or an output directory, or that need another step's output.
- Fail-fast in parallel blocks: after the first failure nothing new starts and the running steps are
  stopped with their whole process tree (`taskkill /T /F` on Windows, the step's process group on
  macOS and Linux). They are reported as `STOP ... (another step failed)`, not as failures.
- Ctrl+C or `SIGTERM` during a parallel run passes the signal on to the steps, kills what still runs
  after 5 seconds and only then exits and releases the gate lock.
- Output stays buffered per step. With parallel steps the gate also prints a summary in config order
  and the wall-clock time; `--dry-run` shows the parallel blocks and locks.
- A config without the new keys runs exactly as before: in order, with the same output and status.
- The gate lock's exit handler is removed again on release.

## 0.4.1

- Guard: `npx`, `bunx`, `npm exec` and `bun x` no longer ask when the package is a bare name already
  installed in a `node_modules` on the way up from the working directory (for example
  `bunx vitest run`). A version (`vitest@3`), a path, `-p`/`--package` or `pnpx` still ask.

## 0.4.0

Night mode: a planned, time-boxed, unattended run that asks nothing and defers what gets stuck.

- `/dev-kit:plan-night`: triages each request, queues a T2 or T3 item only with an accepted spec
  without open decisions, asks every remaining question in one round, writes the queue file
  (`paths.queue`), validates it and offers to arm the run or create a trigger. Refuses while a run is
  busy. Writes no code.
- `/dev-kit:night-run [--until <time> | --for <hours>] [--start <time>] [--resumable]`: arms the run,
  claims it, checks usage before each task, builds each task through `quick-fix` or `build-task` in
  its own worktree, defers instead of asking, leaves T3 and risk-path PRs open as waiting for merge
  and merges only where `night.merge` allows. A `--resumable` run pauses at the 5-hour window and a
  separate hourly bare `/dev-kit:night-run` continues it.
- `/dev-kit:run-report [--digest]`: writes the run report (merged, waiting for merge, other open PRs,
  deferred and interrupted with the action to take, not started, usage, next steps), sends one quiet
  push with counts only and releases the run. `--digest` writes a morning digest of the runs since the
  previous digest.
- New optional config key `night`: `merge` (`none` or `lowRisk`, default `none`), `rules` (path of the
  project's night rules doc) and `maxRunHours` (default 12). The existing `limits.nightWindowPauseAt` applies
  to the 5-hour window.
- `scripts/queue.mjs`: `validate`, `next`, `route`, `set`, `usage`, `heartbeat`, `busy`, `warn`, `run`
  and `summary`. Claims the run per session, recovers stale runs, hashes the queue plan and keeps run
  state in `night-state.json` next to the queue file.
- `scripts/night-lock.mjs`: `acquire`, `claim`, `status`, `keepawake` and `release` for the run marker
  and the sleep lock.
- Notify hook: a `rate_limit` stop failure in a night session marks the running task interrupted and
  sends a `high` push.
- Guard: for sessions registered in the night marker every `ask` becomes a `deny` with a `Night mode:`
  reason. The queue file and the marker are protected from writes in night sessions, including
  long-path, device and UNC path forms, symlinks and short names.
- Guard: `git commit` in a linked worktree on an unprotected work branch of another repository no longer
  asks.
- No evals for the night skills: they set `disable-model-invocation`, so the eval harness cannot start them. Their behaviour is covered by the script tests and the trial runs.

## 0.3.0

Spec template.

- `templates/spec.md`: the structure of a T2 or T3 spec (Status line, Goal, Acceptance criteria with
  what stays as today, Data model, Tasks with a Parallelism line, Decisions with a source per
  `Decided` row, Risks with a `Caught by:` check). The `planner` agent follows it instead of an
  inline outline, and `plan-feature` checks the result against it.

## 0.2.0

Four new skills, one new script and two guard fixes that remove needless prompts.

- `/dev-kit:plan-feature`: triages a T2 or T3 request, runs the planner, asks every `Needs decision`
  row in one round and stops for acceptance. Writes only the spec.
- `/dev-kit:fix-bug`: reproduce, root cause, failing regression test first, minimal fix, then the
  `build-task` steps. Two failed attempts escalate to `models.implementerEscalation`.
- `/dev-kit:update-deps`: inventory by `scripts/deps.mjs`, one `dep-researcher` per family in
  parallel, one dated report. Installs nothing. New optional config key `deps.families`.
- `/dev-kit:workflow-help`: read-only state summary and one proposed next skill.
- Guard: git commands in a sibling worktree of the same repository (`git -C <worktree>`, `cd <worktree> && ...`)
  no longer ask for confirmation. The worktree shares the git dir, so its branch is checked as usual.
- Guard: a message file written by the same command (`cat > body.md <<EOF ... EOF` then `gh pr create
  --body-file body.md` or `git commit -F`) is checked from the heredoc text instead of asking.
- `WORKFLOW.md` moved into `plugins/dev-kit/` so skills can read it.

## 0.1.1

Fewer interruptions where the agent can fix the problem itself, plus fixes from real use.

- Guard: a recursive `grep` (`-r`, `-R`, `--recursive`, `--dereference-recursive`) or an `rg` that reads
  hidden or ignored files (`--hidden`, any `-u` or `-.` including combined flags such as `-uug`,
  `--no-ignore*`) over a directory holding a secret file is denied with an instruction: use
  `git grep <pattern>` or plain `rg <pattern>`, or narrow the path. Exclusion flags are not trusted.
- Guard: dumping the environment (`printenv`, `env`, `export -p`, `set`, `Get-ChildItem env:`) or
  printing a secret-looking variable is denied with an instruction instead of asking.
- Guard: `git worktree remove` and `rm -rf` of a finished agent worktree no longer ask: real path
  strictly under `worktree.root`, listed by `git worktree list`, not the main or current checkout
  nor an ancestor, with a `.agent-scope` file and a clean `git status --porcelain --ignored` (ignored
  entries only in `guard.removableDirs` folders or as root-level `.env*` files, never directories). Anything else still asks.
- Guard: `git worktree move` is denied (it breaks symlinked `node_modules` and slot bindings).
- Guard: `gh pr merge --delete-branch` is denied; merge without it and delete the remote branch with
  `git push <remote> --delete <branch>`. Skills `build-task`, `quick-fix` and `review-changes` follow.
- Guard: `--match-head-commit` accepts a unique prefix (at least 7 hex characters) of the PR head.
- Guard: shell variables in `gh pr merge` are refused with a plain explanation.
- Stop check: files with unresolved merge conflicts are left out of the checked list; all other
  changed files are still checked.
- Gate: step option `alwaysFromTier` (runs when `when` matches or the tier is high enough, also for
  subproject steps); a hint to
  gitignore `.claude/worktrees/` when `--post-status` refuses because of agent worktrees.
- Agents `implementer` and `quick-fixer`: scratch files in their own temp directory, never run
  foreign scripts, never move a worktree.

Known gaps, planned for 0.1.2: the guard inspects command text and cannot see every reader. Not covered
yet: `find ... | xargs grep` and `find -exec grep`, PowerShell `Get-ChildItem -Recurse | Select-String`,
`grep -d recurse` and abbreviated long options, `rg --unrestricted`, positive `-g`/`--glob` rules,
secrets in directories the scan skips or beyond its limits, and secret files that are neither hidden
nor git-ignored. The primary control is the Claude Code permission deny rules for reading secret files.

## 0.1.0

First release.
