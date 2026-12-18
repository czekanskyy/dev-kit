# Superflow workflow manual

How work flows through a project that uses Superflow: who does what, which checks are hard gates, and
what you type to get things done. Every name in angle brackets (`<integration>`, `<protected>`) is a
value from your project's `.claude/workflow.json`.

## The idea

- **One orchestrator.** The main Claude Code session plans, delegates and integrates. It does not
  write bulk code. Subagents do focused jobs and report back in a fixed format.
- **Four tiers.** The depth of planning, testing and review depends on the tier, not on habit. A typo
  does not get a spec; a payment flow does not skip review.
- **Hard gates over agent count.** Quality comes from a local gate that must be green, a commit status
  pinned to the tested SHA, risk paths detected by a script on the diff, and hooks that refuse unsafe
  actions. More agents checking each other is not a substitute.
- **The developer is the author.** No tool or AI attribution in branches, commits, PR titles or
  bodies, code or docs.
- **Ask early, then deliver.** All blocking questions come in one round at the start. During the work
  the agent asks only at critical decisions, with a push notification.

## Setting up a project

`/superflow:init` sets Superflow up from a preset. It reads the stack from the files, runs a dry run
that lists every file with its action (`create`, `same`, `conflict`, `merge`, `append`, `link`),
asks once which existing files to replace, and never overwrites one you did not pick. It writes:

- `.claude/workflow.json` from the preset, validated against the schema;
- the plugin pin in `.claude/settings.json` (the marketplace and `superflow@superflow` at this
  version's tag), added next to the keys already there;
- an `AGENTS.md` and a `CLAUDE.md` skeleton: the map, budgets, the protocol and four working
  principles;
- the preset's project skills under `.claude/skills/`, filled in with the project name and branches;
- the `.gitignore` lines for local state (gate results, agent worktrees, the night state and its
  archives next to the queue).

The presets, and the project skills and test runner sections each one gets:

| Preset | Stack | Project skills | Runner sections in `write-tests` |
|---|---|---|---|
| `nextjs-payload` | Next.js with Payload CMS 3 on pnpm, deployed with Coolify | `deploy`, `release-stage`, `write-tests` | `vitest`, `playwright` |
| `rust` | a Cargo crate or workspace with a committed `Cargo.lock` | `release-stage`, `write-tests` | `cargo` |
| `tauri` | a Tauri 2 desktop app: a web frontend on npm and a Rust core in `src-tauri/` | `release`, `release-stage`, `write-tests` | `vitest`, `cargo` |

The project skill templates:
- `deploy`: deploys to Coolify through its API, bound to the commit the gate tested, checks status,
  health and a smoke test, and rolls back on failure.
- `release`: releases a Tauri app: version bump, notes, a tag that starts the release workflow
  (`tauri-action` pinned by commit SHA), a draft GitHub release per OS that you publish.
- `release-stage`: opens the pull request that releases a finished stage from the integration
  branch to the protected branch, after checking its preconditions. It never merges.
- `write-tests`: writes and fixes tests the way the project's runners expect, one section per
  runner (`vitest`, `playwright`, `node-test`, `cargo`; a preset of your own picks from these).

They live in your project, not in the plugin: they know your environments, so you adapt them after
`init`, and they start as `/deploy`, `/release`, `/release-stage` and `/write-tests`. For a stack
without a preset, start from [the example config](../../examples/workflow.example.json) and check
it with `node "<plugin root>/scripts/config.mjs" --validate`.

## From idea to release

```mermaid
flowchart TD
  init["init: config, plugin pin, project skills"] --> triage
  subgraph shape [Shape a vague idea]
    grill
    research --> decide
  end
  grill --> triage
  decide --> triage
  triage -->|T0| tweak
  triage -->|T1| build
  triage -->|bug| fix
  triage -->|T2 or T3| specify
  specify --> design
  specify --> build
  design --> build
  subgraph deliver [Build and review]
    build --> prove
    build --> review
    fix --> review
    tweak --> merged
    review --> delegate
    review --> merged["merged into the integration branch"]
  end
  subgraph stack [Stack skills]
    nextjs
    payload
    rust
    tauri
  end
  stack -.->|read by| build
  stack -.->|read by| fix
  stack -.->|read by| specify
  subgraph overnight [Night]
    queue --> night
    night --> finalpr["one final PR into the target"]
    night --> report
  end
  queue -.->|triage rules| triage
  night -.->|each task| tweak
  night -.->|each task| build
  night -.->|each task| fix
  finalpr --> merged
  subgraph ship [Release]
    merged --> audit
    audit --> launch
    launch --> projectskills["project skills: release, deploy, release-stage"]
  end
  subgraph anytime [Any time]
    guide
    align
    upgrade
    handoff
    learn
  end
```

1. **Set up once.** `/superflow:init` (see Setting up a project).
2. **Shape the idea**, when it is still vague: `/superflow:grill` asks one question at a time until
   the brief is clear, `/superflow:research` answers one open question in a sourced note, and
   `/superflow:decide` records the choice as an ADR.
3. **Size it.** `/superflow:triage` gives the tier, the risk paths and the route.
4. **Specify** T2 and T3 work: `/superflow:specify` writes the spec and stops for your acceptance;
   `/superflow:design` adds screens, states and tokens to it when it has a UI.
5. **Build.** `/superflow:tweak` for T0, `/superflow:build` for T1 and each spec task,
   `/superflow:fix` for a bug. `build` runs `/superflow:prove` for T2 and T3 and
   `/superflow:review`, which asks `/superflow:delegate` for a second opinion on risky work. The
   stack skills `nextjs`, `payload`, `rust` and `tauri` hold the stack's traps; `build`, `fix` and
   `specify` name them when the files match.
6. **Or overnight.** `/superflow:queue` plans the tasks by the `triage` rules, `/superflow:night`
   works them on one night branch (each task through `tweak`, `build` or `fix` by its brief and
   tier, then `review`) and opens one pull request into the target, and `/superflow:report` writes
   the report.
7. **Release.** `/superflow:audit` reports on the app, `/superflow:launch` walks the go-live list
   with that report, and the project skills `release`, `deploy` and `release-stage` ship it.
8. **Any time.** `/superflow:guide` says where the work stands and what to run next,
   `/superflow:align` brings docs in step with the code, `/superflow:upgrade` plans dependency
   updates, `/superflow:handoff` leaves a note for the next session, and `/superflow:learn` turns a
   lesson into drafted changes.

## Tiers

| Tier | Typical work | Plan | Tests | Review | Merge into `<integration>` |
|---|---|---|---|---|---|
| T0 | copy, colour, spacing, typo, translation | none | gate only | none separate | orchestrator |
| T1 | bug fix, small component, form field without schema change | 3 to 5 points in the PR | tests with the code for every testable criterion (a bug: red regression test first), gate | `reviewer` on `reviewerT1` (fresh context) | orchestrator |
| T2 | new section, schema or collection change with migration, integration | spec in `paths.specs` | logic: test first, red output in the PR, then green; visual: e2e or snapshots per config; gate | `reviewer` on `reviewer` vs spec; Codex on risk paths | orchestrator; with risk paths after your yes |
| T3 | architecture, page-builder-scale feature, checkout or payments, destructive migration | spec split into T1/T2 tasks, **you accept it** | each task by its own tier, plus the whole | `reviewer` plus Codex adversarial review | after your yes |

Tests in every tier:
- **Bugs** go through `/superflow:fix`: a red regression test first, its red output in the PR, the
  minimal fix, green. After three failed fixes the work stops and the design is questioned.
- **T2 and T3 logic** (calculations, money, permissions, state transitions, parsing and
  validation, data migrations) is test first: the task's first commit holds tests that fail for the
  expected reason (an assertion failure, not an error). Tests of what stays as today need no red
  run. Other T2 and T3 work that is not visual-only gets tests with the code, as T1.
- **Rust:** test first by default for library and app-core code; `cargo test` in the gate.
- **Test quality** (implementer and reviewer): a test name states the guarantee; expected values are
  literals worked out by hand; no test repeats the implementation; every new logic test is checked
  by breaking the code on purpose, and the PR names the break it catches; "Tests added: none" only
  with a reason.

Rules that move a task up:
- touching any **risk path** makes it at least T2;
- anything in `riskPaths.alwaysT3` (for example a migration that drops a field or changes a type)
  makes it T3;
- in doubt between two tiers, take the higher one.

Specs mark every decision **Decided**, **Assumed** or **Needs decision**. Work stops only on
`Needs decision` (asked up front); assumptions go into the PR body. Per-tier overrides live in
`tiers` (`merge`: `orchestrator`, `ask` or `human`; `e2e`; `examples`).

## Branch flow

```text
task branch  -->  <integration>  -->  <protected...>
(branches.work)    gate + PR          PR only, merged by a human
```

- Task branches follow `branches.work` (for example `{stage}/{slug}`), cut from a fresh
  `<remote>/<integration>`.
- The orchestrator merges into `<integration>` through a PR, after a green gate. Into protected
  branches it only opens PRs; it never pushes, merges, rebases or deletes them.
- Hotfixes use `branches.hotfix` and target `branches.hotfixBase`; the base is then merged back into
  the integration branch.
- Subagents commit on their own task branch, usually in their own worktree. Only the orchestrator
  pushes and opens PRs.

## Local gate and commit status

`gate.mjs` runs `gate.steps` in order (plus `subprojects` gates when their path is touched). Steps can
be limited with `when` (globs) and `minTier`; `alwaysFromTier: "T3"` next to `when` makes a step run
whenever the diff matches or the tier is at least that tier (also for subproject steps, where it
overrides the "diff does not touch the subproject" skip). Only one gate runs at a time on a machine
(`gate.exclusive`), so two builds never compete.

### Parallel steps

By default the steps run one after another. To run independent steps at the same time:

- `gate.maxParallel` (default `1`): the most steps running at once. `--max-parallel <n>` overrides it
  for one run (`--max-parallel 1` runs the gate in order again).
- `"parallel": true` on a step (in `gate.steps` or a subproject `gate`): the step may run next to the
  neighbouring parallel steps. Consecutive parallel steps form a block. A step without it is a
  barrier: it starts only after every earlier step finished, and nothing after it starts until it
  finished. So `install`, then `build:packages`, then a parallel block is written as two plain steps
  followed by parallel ones. Skipped steps (`when`, `minTier`, untouched subproject, `--only`) take no
  part and never split a block. Subproject steps come after `gate.steps`, so they join the block when
  the last steps of `gate.steps` are parallel.
- `"locks": ["name", ...]` on a parallel step: steps that share a lock never overlap and start in
  config order. Use it for steps that compete for one resource (two jobs with a 4 GB heap, a build
  and a type check that both read its output directory) and to order steps inside a block (the build
  before the visual tests that serve it). Other steps fill the free slots meanwhile.

Each step's output stays buffered, so nothing interleaves. `PASS`/`FAIL` lines are printed as steps
finish; at the end the gate repeats every step in config order with its real duration, and prints
the wall-clock time next to the sum of the step times. The result file and the commit status list
the steps in config order. `--dry-run` marks each step `[alone]` or `[parallel block N]`, with its
locks.

Fail-fast: after the first failure no new step starts and the running ones are stopped with their
whole process tree (`taskkill /T /F` on Windows, a `SIGTERM` to the step's process group on macOS
and Linux, `SIGKILL` 5 seconds later). Stopped steps show as `STOP ... (another step failed)`; they
are not failures, and the status names the step that failed. A stopped step gets no chance to clean
up on Windows, so leftovers such as scratch databases must be swept by the next run.

Ctrl+C (or `SIGTERM`) during a parallel run: nothing new starts, the signal is passed on to the
running steps (on Windows the console already delivers Ctrl+C to them), steps still running 5 seconds
later are killed, and only then does the gate exit and release its lock. A second Ctrl+C kills them
at once, and the gate still waits for them to end. No result file is written.

Known limit on Windows: the tree is found from the step's shell. A process that outlives that shell
is not stopped: a background server started by a step whose shell already exited (the gate stops
waiting for its output after 8 seconds), or a worker that ignores Ctrl+C after its shell ended, as in
a sequential run. On macOS and Linux such processes stay in the step's process group and are stopped
with it.

Trade-off: parallel steps share CPU, memory and disk, so each one runs slower than alone. Pick
`maxParallel` so the critical path (the longest chain of barriers plus the longest step or lock
chain in each block) shrinks without running out of memory; 2 to 4 suits most machines.

On success it posts a commit status (`gate.statusContext`, default `local-gate`) on the tested SHA.
The merge hook requires that status to be green **on the PR head** and the branch to contain the
current `<integration>`. So what lands on the integration branch is exactly what was tested, and
no CI minutes are spent for task PRs. Keep full CI for PRs into protected branches.

## Risk paths

`riskPaths` in the config lists:
- `globs`: files whose change needs extra care (access control, schema, migrations, API routes,
  auth, money, package manifests and lockfiles, CI, Docker, env examples);
- `contentPatterns`: regexes matched against added lines (for example `process.env`);
- `alwaysT3`: plain-language triggers used at triage.

`risk.mjs` evaluates the diff, not the agent's claim. A risk hit means at least T2, a security pass in
review, Codex review when configured, and your approval before merge.

## Models and limits

Default role mapping (override any of it in `models`):

| Role | Default |
|---|---|
| orchestrator (main session) | sonnet, medium |
| `explorer` | haiku |
| `quick-fixer` (T0) | haiku, low |
| `implementer` T1/T2, T3 | sonnet medium, sonnet high |
| `implementerEscalation` (after two red gates) | opus, high |
| `planner` T2, T3 | sonnet high, opus high |
| `reviewer` T1, T2/T3 | sonnet high, opus high (read-only) |
| `dep-researcher` | haiku (read-only) |
| writer (PR bodies, docs, log) | haiku |

Usage thresholds (`limits`, percent of your weekly limit):
- **75 (`lowerEffortAt`):** subagent effort drops one level; models stay.
- **90 (`warnAt`):** push warning, finish only small tasks already started, write a handoff prompt to
  `paths.handoff`.
- **95 (`stopAt`):** stop.

## Review policy

- T0: none beyond the gate.
- T1: `reviewer` on the T1 model, fresh context, against the plan in the PR.
- T2: `reviewer` on the T2/T3 model against the spec; on risk paths also a security pass and a Codex
  review (`review.codex.T2risk`).
- T3: `reviewer` plus Codex adversarial review (`review.codex.T3`).
- Codex only reviews, never writes code. If it is missing or out of limits, review continues with
  Claude and the PR says "single-family review".
- At most `review.maxRounds` fix rounds (default 2), then the orchestrator asks you.
- Findings carry a concrete failure scenario and a severity (blocker, major, minor). No style nits.
- A bug fix, or a T2 or T3 logic task, without red-to-green evidence in its PR gets CHANGES, unless
  it is a bug fix whose recorded gap the user approved.
- Findings are taken in order: clarify the unclear ones, check each against the code before changing
  anything, fix one at a time with its test, record every rejection with its evidence.

## Guard rules

Hooks run on every tool call in the project. Summary:

**Deny** (refused with a reason):
- push, merge, rebase, reset, delete or force-push on protected branches; force-push, hard reset or
  delete on the integration branch;
- `--no-verify`, `-c core.hooksPath`, changing `git config user.*`;
- tool or AI attribution or an em-dash in commit messages and PR text, plus `commit.forbid` patterns;
- editing `guard.generated` files; editing `guard.immutableOnceMerged` files once they exist on the
  integration or a protected branch;
- reading `guard.secrets` (with `guard.allowRead` exceptions such as `.env.example`), including a
  recursive `grep -r` or an `rg --hidden`/`-u`/`-.`/`--no-ignore` (a single `-u` is `--no-ignore`) over a directory that holds one. The
  refusal says to use `git grep <pattern>` (tracked files only) or plain `rg <pattern>` (skips
  ignored files such as `.env`), or to narrow the path. Exclusion flags (`--exclude`, `-g '!x'`) are
  never trusted, because the guard cannot parse grep and rg option grammar reliably. Naming the secret as a path is refused too;
- printing the whole environment (`printenv`, `env`, `export -p`, `set`, `Get-ChildItem env:`) or a
  secret-looking variable (`printenv X_TOKEN`, `echo $API_KEY`): print only the variable you need;
- `git worktree move` (it breaks symlinked `node_modules` and slot bindings) and
  `gh pr merge --delete-branch` (gh switches the local checkout to the base branch; merge without it
  and run `git push <remote> --delete <branch>` afterwards);
- `gh pr merge` with shell variables as PR number or SHA: the guard cannot resolve them;
- destructive commands: volume and database wipes, `rm -rf` outside `guard.removableDirs` and
  worktrees, `curl | sh`, `git clean -x`, plus `guard.denyCommands`;
- any command carrying a `guard.databaseUrlEnv` connection string to a host outside
  `guard.localHosts`.

**Ask** (you get a prompt and a push notification):
- installing, upgrading or removing packages;
- removing worktrees that are not finished agent slots (see Allow), and `git worktree prune`;
- editing `.claude/settings*.json`, `.claude/workflow.json` or hooks;
- `gh pr merge` into the integration branch when risk paths are touched, and every T3 merge;
- pushing to a remote other than `branches.remote`; `guard.askCommands`.

**Allow** without asking:
- reading, editing in your worktree, running configured `commands`;
- git on your own task branch (`--force-with-lease` only there);
- `gh pr create` into any branch; `gh pr merge` into the integration branch with a green gate, a
  current base and no risk paths; `--match-head-commit` may be a unique prefix of at least 7 hex
  characters of the PR head;
- `git worktree remove` (also with `--force`) and `rm -rf` of a worktree that is under
  `worktree.root` (real paths compared, so symlinks cannot escape), is listed by
  `git worktree list`, is not the main worktree, the current checkout or an ancestor of either, holds
  a `.agent-scope` file (made by the project's `worktree.setup`) and has a clean
  `git status --porcelain --ignored`. Ignored entries are accepted only inside a
  `guard.removableDirs` folder, as `.agent-scope`, as a root-level `.env*` file (derived, recreated
  by setup) or as the gate's result records, `.claude/state/gate/<sha>.json` (nothing else under the
  root `.claude/state/`). Any other ignored file (local databases, uploads, media) makes the guard
  ask;
- `git push <remote> --delete <task-branch>` for non-protected branches.

A stop check runs `stopCheck.commands` when an agent tries to finish with uncommitted code changes
matching `stopCheck.codeGlobs`. Files with unresolved merge conflicts (`git diff --diff-filter=U`) are
left out of the checked list so a half-finished merge does not block; every other changed file is
still checked.

## Notifications

`notify.mjs` sends to ntfy (`notify.ntfy.server`, topic and token from the env names in the config).
Messages carry only a title and a link.

| Priority | When |
|---|---|
| max | everything is blocked and nothing can continue |
| high | a question waits for you, usage at 90 or 95 percent, a task was set aside after two red gates |
| low | PR ready, merged into the integration branch, report written |

## Skill catalog

"You" in the Starts column means the skill starts only when you type it
(`disable-model-invocation`): it writes something of its own and no other skill calls it. Claude may
start the others when a request fits, and a trigger starts `night` from a prompt in plain words.

| Skill | Starts | Example |
|---|---|---|
| `/superflow:init` | you | `/superflow:init nextjs-payload` |
| `/superflow:grill` | you | `/superflow:grill A members area for the client's customers` |
| `/superflow:research` | you | `/superflow:research Which search engine fits a Payload site with 50k pages?` |
| `/superflow:decide` | you | `/superflow:decide Postgres full-text search instead of a search service` |
| `/superflow:triage` | you or Claude | `/superflow:triage The contact form accepts an empty phone number` |
| `/superflow:specify` | you | `/superflow:specify Newsletter signup with double opt-in` |
| `/superflow:design` | you | `/superflow:design specs/newsletter-signup.md` |
| `/superflow:tweak` | you or Claude | `/superflow:tweak Footer: change "Contact us" to "Get in touch"` |
| `/superflow:build` | you or Claude | `/superflow:build specs/newsletter-signup.md task 2` |
| `/superflow:fix` | you or Claude | `/superflow:fix Saving a draft loses the selected category` |
| `/superflow:prove` | you or Claude | `/superflow:prove specs/newsletter-signup.md task 2` |
| `/superflow:review` | you or Claude | `/superflow:review 142` |
| `/superflow:delegate` | you or Claude | `/superflow:delegate plan --cli grok --file specs/newsletter-signup.md` |
| `/superflow:nextjs` | you or Claude | Claude loads it when it works on Next.js files |
| `/superflow:payload` | you or Claude | Claude loads it when it works on a Payload config or collection |
| `/superflow:rust` | you or Claude | Claude loads it when it works on `.rs` files or `Cargo.toml` |
| `/superflow:tauri` | you or Claude | Claude loads it when it works on `src-tauri/` files or `tauri.conf.json` |
| `/superflow:queue` | you | `/superflow:queue Fix the footer link; build task 2 of specs/newsletter-signup.md` |
| `/superflow:night` | you or Claude | `/superflow:night --until 06:00` |
| `/superflow:report` | you or Claude | `/superflow:report --digest` |
| `/superflow:audit` | you | `/superflow:audit --deep http://localhost:3000` |
| `/superflow:launch` | you or Claude | `/superflow:launch https://example.com` |
| `/superflow:guide` | you or Claude | `/superflow:guide` |
| `/superflow:align` | you | `/superflow:align docs/` |
| `/superflow:upgrade` | you | `/superflow:upgrade` |
| `/superflow:handoff` | you | `/superflow:handoff Finish task 3 of the newsletter spec` |
| `/superflow:learn` | you | `/superflow:learn The night run deferred every task because the rules doc was missing` |

The release skills are project skills that `init` writes from templates (see Setting up a project),
because they know your stages and environments.

## Night mode

A planned, time-boxed run that works a queue unattended. It asks nothing: whatever would need you is
deferred with a reason and the run moves on. It builds on one night branch and ends with one pull
request into the target, which you read and merge in the morning. Nothing is ever merged into the
target, the integration branch or a protected branch by a run.

It needs the `night` config key, with these keys:
- `branch`: the night branch pattern, default `night/{date}` (the local date at run start; `-2`,
  `-3` when the name is taken);
- `target`: where the final pull request goes, default `branches.integration`; with neither set,
  `night` stops at its first step;
- `finalPr`: `ready` (default) or `draft`;
- `tiers`: the tiers a run takes, default `["T0", "T1", "T2", "T3"]`;
- `rules`: the path of the project's night rules doc, listing what must be true before a run and
  what a run must not touch; without it `night` stops before it arms;
- `maxRunHours`: the longest run a night may arm, default 12.

`night.merge` and the queue's `merge:` lines are gone:
[MIGRATION.md](../../MIGRATION.md#removed-keys-and-queue-fields) says what to delete.

1. **Plan (evening).** `/superflow:queue <requests>` triages each request, asks every open
   question in one round and writes the queue file (`paths.queue`). T2 and T3 items are queued only
   with an accepted spec that has no `Needs decision` row; T0 and T1 need a brief or a spec task. It
   refuses a task outside `night.tiers`, a hotfix and a base other than the target, records the
   order and `dependsOn`, and writes nothing else. It refuses while another run is busy or an
   earlier night has no final pull request yet.
2. **Arm and run.** `/superflow:night --until 06:00` (or `--for 8`, optionally `--start <time>`)
   arms the run (a marker plus a sleep lock; the box may not exceed `night.maxRunHours`), claims it
   and works the queue. Start it from a trigger or by hand. A trigger's prompt is written in plain
   words, because a scheduled fire runs only skills Claude may invoke itself:
   `Run the superflow night skill with --until 06:00`.
3. **The night branch.** The run fetches the target, cuts the night branch from it and pushes it.
   Each task gets a worktree and a task branch (named from `branches.work`) from the current night
   head, runs through `tweak` (T0), `build` (T1 to T3) or `fix` (a bug), and opens a PR into the night
   branch. Tasks run one at a time, so migrations are created in order.
4. **Merging into the night branch.** `night-branch.mjs merge <pr>` merges a task PR (squash, pinned
   to its head) only when the PR base is the live night branch, `local-gate` is green on its head,
   the latest review comment for that head says APPROVE (with Codex where `review.codex` asks for
   it, or "single-family review" when Codex is unavailable), and the head contains the current night
   head. T3 and risk-path tasks merge on the same terms and are marked in the final pull request.
5. **Deferred tasks.** A task whose gate is red twice, whose review still has blocking findings after
   `review.maxRounds`, or that needs you, is deferred with a reason; its PR stays open. Tasks that
   depend on it are deferred with "depends on <id>"; independent tasks go on. A task whose
   dependency was merged into the night branch runs.
6. **End of the run.** When the queue is empty, the window is too short or usage pauses the run, no
   new task starts. A task starts only while the last full gate time plus 15 minutes (30 when
   unknown) is left. `night-branch.mjs finish` then merges a target that moved into the night branch
   (a merge commit, never a rebase; on a conflict it aborts and resolves nothing), runs the full gate
   as for T3 on the night head, and creates or updates exactly one pull request from the night branch
   into the target: ready, or a draft when `night.finalPr` is `draft`, the gate is red or the target
   merge conflicted. Its body holds the task table (tier, PR, risk paths, migrations with the
   destructive ones marked, review verdict, proof), the deferred tasks with their reasons, the gate
   result and a manual check list. Where GitHub has no draft pull requests, it stays ready with the
   title `Do not merge: Night run <branch>`. It then releases the marker and the sleep lock. A finish
   that did not complete is recorded: `node scripts/night-branch.mjs finish` and then
   `/superflow:report` in a day session complete it. The next armed night run on this queue (one
   armed with `--start` once it claims at its start) completes it too and keeps its own marker until
   it expires. Plan the queue again afterwards.
7. **Resumable runs.** With `--resumable` a run that hits the 5-hour window pauses, writes a handoff
   to `paths.handoff` and keeps the marker. A second, separate trigger with the prompt
   `Run the superflow night skill` (no bound) fires every hour; it only continues an armed run on
   its recorded night branch and does nothing otherwise. A run still paused at its end time gets no
   final PR from a resume call (it can no longer claim). It is finished as in item 6: its remaining
   tasks do not run on that night branch and are planned again.
8. **Usage thresholds.** Before each task the run reads usage and `queue.mjs usage` answers from
   `limits`: 75 lowers subagent effort; 90 weekly leaves only T0 and T1 tasks and sends one `high`
   push; 90 of the 5-hour window (`nightWindowPauseAt`) pauses; 95 weekly stops the run. Reading
   usage needs the desktop app's usage tool; elsewhere the run treats it as unreadable.
9. **Files.** The queue is `paths.queue`, written by you or the `queue` skill only. Run state is
   `night-state.json` next to it, written through `queue.mjs` and `night-branch.mjs`. The marker
   lives in `<git-common-dir>/superflow/night.json`. Reports are `paths.reports/YYYY-MM-DD-HHMM.md`.
10. **What the guard does at night.** For a session registered in the marker every `ask` becomes a
    `deny` with a `Night mode:` reason (package installs, `.claude/` and hook edits), and the run
    defers the task instead of working around it. Merges into the night branch go only through
    `night-branch.mjs merge`; merges and pushes into the target, the integration branch or a
    protected branch are refused, and so are a force push, a deletion or a `:` refspec of the night
    branch, `git branch -D` of it, `night-lock.mjs release`, and writes to the queue, the night
    state, the marker and git config files, whatever the shell form or path form. An internal guard
    error denies at night. In a day session a push, a merge or `gh pr merge` into the live night
    branch is refused.
11. **Known limits.** The guard sees only sessions of this clone: another developer's clone, or a
    script outside Claude Code, can still push to a live night branch. A GitHub branch rule on
    `night/*` is your choice. While a night is live, a push that names a branch without a
    destination is refused when a remote has a push refspec or a mirror set (as a Gerrit setup does,
    `remote.origin.push = refs/heads/*:refs/for/*`) or when `push.default` is `upstream` and the
    branch tracks another branch: push with `git push <remote> <branch>:<branch>`. The run pushes
    its task branches that way, so its own pushes are not affected.
12. **Morning.** `/superflow:report` ends every run (the run calls it): it writes the report (the
    final pull request and its table, deferred and interrupted tasks with the action to take, not
    started, usage, next steps) and sends one counts-only push. It does not release the marker:
    `finish` does. `/superflow:report --digest` writes one digest of the runs since the previous
    digest. Read the final pull request, do its manual checks and merge it yourself.
13. **Recovery after a crash.** `node scripts/queue.mjs busy` prints whether a run is live, not
    reported, or an earlier night has no final pull request (exit 1 while it is). A stale `running`
    task of a dead session becomes `interrupted` on the next `queue.mjs next`, and a resumed run
    continues it from its pushed branch. A night without its final pull request is completed as in
    item 6, with the queue file that night ran on. To drop such a
    night instead, move `night-state.json` aside by hand.

## Typical scenarios

**Small text fix.** `/superflow:tweak Pricing page: "per month" should read "monthly"`. The
orchestrator branches from the integration branch, edits, runs the T0 gate, opens a PR and merges it.
You get a quiet notification with the link.

**Bug.** `/superflow:triage Saving a draft loses the selected category`. Triage says T1 with
criteria. `/superflow:fix ...` then has the implementer commit a failing regression test, fix it,
pass the gate; a fresh reviewer checks the red-to-green evidence; the PR merges.

**New feature (T2).** Triage says T2 because it adds a collection field and a migration (risk path)
and prints a `/superflow:specify` prompt; you run it (`specify` starts only when you type it), and
the planner writes `specs/<slug>.md` in the shape of `templates/spec.md`; you answer the `Needs decision` rows once. Each task goes
through `/superflow:build`, with a security pass and a Codex review. The merge command asks for
your yes because risk paths are touched.

**Big change (T3).** Triage prints the `/superflow:specify` prompt; you run it, and the planner
splits the work into T1/T2 tasks. Nothing is built until you accept the
spec. Every task follows its own path; the final review is adversarial; every merge waits for your
yes.

**Dependency update.** `/superflow:upgrade` inventories outdated packages, researches each family
in parallel with `dep-researcher` (web content treated as untrusted data) and writes a report with
risk, tier and affected code. It installs nothing. Your selection is the go-ahead; security fixes
first, then patches in one T1 PR, families separately as T2, majors one by one with a spec.

## FAQ

**Do I need GitHub Actions?** Not for task PRs: the local gate and its commit status replace CI there.
Keep CI on PRs into protected branches.

**What if the gate is red twice?** The implementer gets one escalation attempt on the stronger model.
Still red: the task stops, you get a notification and a report.

**Can an agent merge into my protected branch?** No. The bash guard refuses it. Server-side branch
protection is still recommended, because hooks only see what runs through Claude Code.

**Is the hook a sandbox?** No. It is a local safety net that inspects commands and edits. Review what
you approve.

**Codex is not installed. Does review still work?** Yes. Review runs with Claude only and the PR says
"single-family review".

**Where do branch names, commit language and PR sections come from?** From `.claude/workflow.json`:
`branches`, `commit.format`, `languages`, `pullRequest`.

**A skill says the config is missing.** Run `/superflow:init`: it writes `.claude/workflow.json` from
a preset and validates it.

**Several teammates?** The config, settings and plugin pin live in the repo, so everyone runs the same
rules. Each person installs the plugin once, with the two commands of the repository README (project
setup, step 3), and sets their own ntfy topic.
