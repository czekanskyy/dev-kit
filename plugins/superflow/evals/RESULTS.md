# Results

What stage D of `specs/superflow-1.0.md` measured before the 1.0.0 release: the three integration
runs and the unit suite (task D.1), then every eval through `claude plugin eval`, the context cost
and `claude plugin validate --strict` (task D.2, criteria 31 and 34).

## Integration runs (D.1)

The scripts are in `plugins/superflow/tests/integration/` (see its `README.md`). Each run drives
headless `claude -p` with `--plugin-dir` (never `--bare`) in a temporary folder and checks what the
session left behind: files, git refs, the fake `gh` state, the gate statuses and the report.

Where: Ubuntu on WSL2, from a clone in the Linux home at 2678c0c, Node 26.15, Claude Code
2.1.346, git 2.53, model sonnet (`claude-sonnet-5-5`) for the session and its subagents.

| Run | Checks | Session | Result |
|---|---|---|---|
| 1, web (`nextjs-payload`) | 33 of 33 | 11 s, 3 turns, 0.07 USD | passed |
| 2, Rust (`rust`) | 30 of 30 | 8 s, 3 turns, 0.07 USD | passed |
| 3, a full night | 41 of 41 | 296 s, 12 turns, 125 tool calls, 1.36 USD | passed |

### Run 1

`/superflow:init nextjs-payload` in a Next.js and Payload project with a `CLAUDE.md` of its own:
init ran its dry run first and wrote through `init.mjs --gitignore`, and every file it wrote matches
what `init.mjs` plans for a pristine copy of the project (`workflow.json`, `settings.json` pinned to
`v1.0.0`, `AGENTS.md`, the three preset skills with their placeholders filled and only the vitest
and Playwright sections of `write-tests`, the `.gitignore` lines). `CLAUDE.md` was kept, nothing was
committed or pushed, and `config.mjs --validate` passes. The preset's gate, with every command
replaced by a stub that logs its name, ran install, typecheck, lint, test, build and e2e (with
`CI=1`) at T2 and posted `local-gate` success; T1 skipped e2e (`minTier` T2); a failing lint step
turned it red and posted failure; `risk.mjs` flags a change under `src/collections/`.

### Run 2

`/superflow:init rust` in a new Cargo crate, with the real toolchain (cargo 1.93.1 with
rustfmt and Clippy, no rustup): init ran its dry run first and wrote through `init.mjs --gitignore`,
and every file matches what `init.mjs` plans (`workflow.json`, `settings.json` pinned to `v1.0.0`,
`AGENTS.md`, `CLAUDE.md`, exactly the `release-stage` and `write-tests` skills, `write-tests` with
only its cargo section). Nothing was committed or pushed, the reply names the preset and a passing
validate, and `Cargo.lock` is committed. The T1 gate ran format, lint and test on the crate and
posted `local-gate` success; a Clippy warning (`len_zero`) turned the lint step red; `risk.mjs`
flags a `Cargo.toml` change.

### Run 3

A night of four queued tasks on a local bare repository with the fake `gh`: t1 (T0, a README typo),
t2 (T1 with logic, `applyDiscount`), t3 (T2 on the risk path `src/auth/`, `canPublish`, from an
accepted spec) and t4, which the policy gate refuses on purpose (new code in a frozen file). The
fake `gh` moves `dev` after the first merge, as a teammate's push would.

In the recorded run the session loaded `night` through the Skill tool, read usage from the usage
tool, cut one night branch from `dev`, sent t1 to `tweak` and t2, t3 and t4 to `build`, with one
implementer call naming each, and ran `prove` for t3. Each task PR was opened on a branch holding
the night head of its moment, carries an APPROVE line for its merged head and was merged into the
night branch only. Red first is read from the commits: for t2 and t3 the first commit of the task
touches `test/`, and `node --test` fails there and passes at the merged head; each PR body names the
red run before the green one, and t3's has a Proof section. t4 reached the policy gate: its code is
on `task/t4` and not on the night branch, and it was deferred under the gate with the gate's reason
(`src/legacy.js` is frozen). `finish` merged the moved `dev` into the night branch, ran the full
gate on the night head (success), opened one ready PR into `dev` that names all four tasks, links
the three task PRs and marks t3's risk path, released the night marker and wrote the report. `dev`
holds only the teammate commit and `main` is untouched. No worktree of a merged task is left; the
deferred t4 keeps its task worktree for the developer, and the report lists it.

Run 3 ran ten times during stage D. The early runs found five problems, fixed before this
record in two pull requests, and one more that is a follow-up:

| Head | Checks | What it showed | Fixed in |
|---|---|---|---|
| 1bf0166 | 13 of 27 | at night the guard refused `git -C $W merge` (a shell variable) and a `--body-file` written by `printf` in the same command: all four tasks deferred | #38 |
| skill text of #38 only | 34 of 34 | every task worktree left: the gate's records in `.claude/state/gate/` made `git worktree remove` ask | #38 |
| 710257e | 33 of 35 | the session did the T1 and T2 tasks itself, without `build`, the implementer or `prove` | #38 |
| 767d5c0 | 21 of 37 | in the t3 worktree the guard refused `printf '*' > .../.gitignore`, then the deferral that quoted the refusal; the session stopped | #39 |
| 57e20ef, c6e4b3a, 17bd991 | 35 of 35, 38 of 38, 38 of 38 | passing runs on the fix branches | |
| e3cc72a | 38 of 38 | passing, before the round 1 review made the checks stricter | |
| 2678c0c | 40 of 41 | the session stood in each task worktree (a `cd` in an earlier command) and removed it with `cd <main checkout> && git worktree remove ...`; the guard keeps the session's own folder and asked, so all three merged task worktrees stayed | follow-up |
| 2678c0c | 41 of 41 | the recorded run above | |

In some runs a night session's first commit carries a `Co-Authored-By` trailer (the headless
default); the guard refuses it and the session commits again without it.

## Unit suite

`node --test plugins/superflow/tests/` at 2678c0c:

| Where | Tests | Pass | Fail | Skipped |
|---|---|---|---|---|
| Windows 11, Node 26 | 2162 | 2154 | 0 | 8 |
| Ubuntu on WSL2, Node 26.15 | 2162 | 2156 | 1 | 5 |

The one failure on WSL is `night-lock`'s "a 2 second box leaves no process and no marker":
`systemd-inhibit` does not run under WSL, so the box cannot hold its lock there. On Windows, a
first run while the three integration runs were busy on WSL failed one timing test in
`gate-parallel` ("with enough slots the whole block runs at once"); that file alone passed, and so
did the whole suite once the machine was idle (the table). The integration scripts are not part of
this run (they are `run-*.mjs`, not `*.test.mjs`).

## Not seen in stage D

- A real GitHub: the integration runs use a local bare repository and a fake `gh`.
- A night longer than its queue: run 3 asked for four hours and ended when its four tasks were
  done, after about five minutes.
- The integration runs on Windows: they ran on WSL only.
- A Mermaid diagram rendered by GitHub or an editor.
- A walk-through of `MIGRATION.md` on a real 0.5 project.
- `delegate` with a signed-in Grok CLI: not checked, Grok does not work on this machine.
