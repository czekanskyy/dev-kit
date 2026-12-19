# Changelog

## Unreleased

Guard.

- A recursive `grep` (or `rg` with `--hidden`, `-u` or `--no-ignore`) that names only files is no longer
  refused because the current folder holds a secret file: `grep -rn x docs/map.md` and
  `grep -rn x docs/map/*.md` run next to a `.env`. The pattern is no longer read as a path, so
  `grep -rn apps docs/map.md` is not checked as a search of `apps`. A path with wildcards is checked by
  what it matches, so `grep -rn x apps/*/.env*` and a search of `*` next to a folder with a secret
  file are refused. A search without a path, or with one the guard cannot place, still counts as a search
  of the folders it names, or of the current folder when it names none.
- `cat`, `head`, `cp`, a plain `grep` and the other readers are checked for a secret file matched by a
  wildcard in the folder and in the file name at once: `cat apps/*/.env*` passed in 1.0.0.
- A word such as `[` or `[z-a]` (`grep "[" notes.md`) made the guard fail. By day a failing guard only
  asks about a push, a merge or a delete and lets the rest of the command through, so
  `grep "[" notes.md; cat .env` passed in 1.0.0. The word is read as plain text now.
- A commit message or pull request text may name `CLAUDE.md` and a command that manages the `claude` CLI
  (`claude plugin validate`, `claude --version`). A command that starts a session (`claude -p`,
  `claude agents`) may be named where the text says to run it, and in a fenced code block. Attribution is
  refused as before, also when such a command is named as the author.

## 1.0.0

dev-kit is now Superflow: plugin and marketplace `superflow`, installed as `superflow@superflow`.
`MIGRATION.md` lists every change a 0.5 project makes by hand. Third-party sources and the tools
Superflow recommends are in `NOTICE.md`.

Rename.

- Skills answer as `/superflow:<name>`, and every 0.5 skill has a new name: `triage`, `tweak`,
  `fix`, `specify`, `build`, `review`, `align`, `upgrade`, `guide`, `queue`, `night`, `report`.
  Agents keep their names as `superflow:<agent>`.
- The night marker moved to `<git-common-dir>/superflow/night.json`; a live 0.5 run in the old
  folder makes a 1.0 run refuse until it expires. The environment variables are `SUPERFLOW_DEBUG`,
  `SUPERFLOW_NIGHT_LOCK_STALE_MS` and `SUPERFLOW_NIGHT_LOCK_WAIT_MS`; an old name is ignored with
  one warning. With `gate.exclusive` the gate takes the 0.5 lock first, then `superflow-gate.lock`.
- The config stays `.claude/workflow.json` with a new `$schema` URL; the status context stays
  `local-gate`. Claude Code 2.1.329 or later.
- The manifest carries an icon and lists GitHub and the docs sites of the stack skills in
  `network.hosts`.

Test policy.

- Every acceptance criterion of a spec ends with its proof (unit, integration, e2e or `prove`), and
  the Tests column names the same proof.
- `build` and the implementer apply a test rule per tier: T1 tests with the code; T2 and T3 logic
  test first, with the red output in the PR; visual work by e2e or snapshots; Rust test first for
  library and app-core code. `fix` is red first in every tier and stops after three failed fixes.
- Implementer and reviewer share one set of test quality rules, every new logic test is checked by
  breaking the code on purpose, and the reviewer returns CHANGES for a logic task without
  red-to-green evidence. `build` and `review` take findings in a fixed order and record every
  rejection with its evidence.

Invocation.

- `disable-model-invocation` only on skills that nothing else invokes and that write something:
  12 flagged, 15 listed. No skill that runs at night declares `allowed-tools` or `hooks`.
  Descriptions are at most 200 characters, main use first.
- `triage` prints the `specify` command for T2 and T3 and sends bugs to `fix`. Trigger prompts are
  written in plain words.

Night mode.

- A run cuts its own night branch from `night.target`, runs each task in a worktree on a task
  branch from the night head, merges a task into the night branch only through
  `night-branch.mjs merge` (live night branch as base, green `local-gate`, an APPROVE review for the
  head, the head containing the night head), and ends with one pull request into the target:
  ready, or a draft when `night.finalPr` is `draft`, the gate is red or the target merge conflicted.
- New keys `night.branch`, `night.target`, `night.finalPr`, `night.tiers`. `night.merge` and the
  queue's `merge:` line are removed and fail with a migration message.
- The queue refuses a task outside `night.tiers` and a base other than the target; a
  deferred task defers its dependents, and a task whose dependency merged into the night branch
  runs.
- The guard at night allows merges into the night branch only through that command, and refuses
  merges and pushes into the target or a protected branch, a force push or deletion of the night
  branch, `night-lock.mjs release` and writes to the queue, the marker and the night state. An
  internal guard error denies at night. In a day session a push or merge into a live night branch is
  refused. The PreToolUse guards carry `onFailure: "block"`.
- `report` links the final pull request and repeats its table.

New skills.

- `prove` (evidence per criterion, run by `build` for T2 and T3; when no dev server runs it starts
  the one the new optional key `commands.dev` names), `audit`, `init`, `grill`,
  `research`, `decide`, `design`, `launch`, `handoff`, `learn`, and `delegate` with
  `delegate.mjs`, which replaces `codex-review.mjs` and fails when the other CLI changed a file.
- Stack skills `nextjs`, `payload`, `rust` and `tauri`, loaded on matching files and named by
  `build`, `fix` and `specify`.
- Presets `nextjs-payload`, `rust` and `tauri` for `init`, and the project skill templates
  `deploy`, `release`, `release-stage` and `write-tests` (runner sections `vitest`, `playwright`,
  `node-test`, `cargo`) that `init` fills in.

Fixed from 0.5.

- The `notify-hook` night state write takes the state lock; the attribution check covers
  `gh pr comment`, `gh pr review` and `gh issue comment` bodies; the Codex script runs only as the
  main module; `build` no longer has a doubled step number; the stage prefix of the linked-worktree
  exemption comes from `branches.work`; stop messages point to `/superflow:init`.
- In a night task worktree the guard no longer reads a wildcard that bash's `printf` or `echo`
  prints into a file as a name of `.agent-scope` (`printf '*' > <file>` was refused), and a
  script of the plugin, run by its path, may carry that name as text: a deferral whose reason quoted
  the refusal was refused in turn, and the session stopped without deferring the task or finishing
  the run.
- The guard lets a finished agent worktree go when its root `.claude/state/` holds only the gate's
  result records (`gate/<sha>.json`), so a night run removes its task worktrees again instead of
  leaving each one. `night`, `review`, `build`, `tweak` and `prove` write a PR body or comment with
  the Write tool, at an absolute path in the system temp folder, before the `gh` command that reads
  it, and `night` writes commands with literal paths and SHAs: at night the guard refuses a body
  file it cannot read yet and a merge whose branch it cannot resolve, which deferred every task of
  the night integration run. A link on that `.claude/state/` or on a folder above a gate record
  still asks. `night` loads the routed skill, and every skill that one or `night` sends it to, with
  the Skill tool: in one integration run it did a T1 and a T2 task itself, without `build`, the
  implementer or `prove`.
- `README.md`, `WORKFLOW.md` (from idea to release, with a diagram of every skill) and `guide`
  describe the whole set, and a docs test checks their names, keys, defaults and commands against
  the code.

Known issue, to be fixed in 1.0.x.

- With the session working inside a linked worktree (after a `cd` into a task worktree), the guard
  resolves `worktree.root` against that worktree instead of the main checkout, so every
  `git worktree remove` asks, and a night run leaves the worktrees of its merged tasks. Remove them
  with `git worktree remove <path>` from a terminal or a new session started in the main checkout.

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

Known gaps: the guard inspects command text and cannot see every reader. Not covered:
`find ... | xargs grep` and `find -exec grep`, PowerShell `Get-ChildItem -Recurse | Select-String`,
`grep -d recurse` and abbreviated long options, `rg --unrestricted`, positive `-g`/`--glob` rules,
secrets in directories the scan skips or beyond its limits, and secret files that are neither hidden
nor git-ignored. The primary control is the Claude Code permission deny rules for reading secret files.
The plugin README keeps the current list of known limitations.

## 0.1.0

First release.
