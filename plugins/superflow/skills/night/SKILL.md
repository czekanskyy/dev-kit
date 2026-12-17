---
name: night
description: Works the planned night queue unattended in a time-boxed run on one night branch. Each task runs in its own worktree, what needs you is deferred, one final PR ends it. --until or --for arms it.
argument-hint: "[--until <HH:MM | ISO time> | --for <hours>] [--start <time>] [--resumable]"
---

# Night run (unattended, time-boxed)

Arguments: $ARGUMENTS

This session asks nothing. It never calls `AskUserQuestion`, never answers a prompt, and never works
around a refusal. Whatever would need the developer is deferred with a reason and the run moves on.

The run builds on one night branch, cut from the fresh target (`night.target`). Every task branches
from the current night head, its PR targets the night branch, and it merges there only through
`night-branch.mjs merge`. At the end, one final PR from the night branch into the target carries the
whole night; a human reads it and merges it. Nothing is ever merged into the target, the integration
branch or a protected branch. The queue file, the night state and the marker are never written by
hand: run state goes through `queue.mjs` and `night-branch.mjs` only.

Session id for every call below: `${CLAUDE_SESSION_ID}`. Plugin root: `${CLAUDE_PLUGIN_ROOT}`.
`<nb>` below is `node "${CLAUDE_PLUGIN_ROOT}/scripts/night-branch.mjs"`; `<q>` is
`node "${CLAUDE_PLUGIN_ROOT}/scripts/queue.mjs"`.

Write every command with literal values: paths, branch names, PR numbers and SHAs as text, never
shell variables or command substitutions (`$W`, `$(git rev-parse HEAD)`). The guard checks a command
before it runs, and at night it refuses a git or gh command whose branch or file it cannot resolve,
which defers the task. A message or body file (`--body-file`, `git commit -F`) is written with the
Write tool before the command that reads it, never by `printf` or `echo` in the same command. Give
it one absolute path in the system temp folder (`node -p "require('os').tmpdir()"` prints it),
written with forward slashes (`C:/Users/...`, as a backslash path loses its backslashes in the
shell) and the same in both tools, named for the task and its head
(`<task id>-<short head>-<what>.md`). Use the path that command prints: on Windows never a typed
`/tmp/...`, which the Write tool and the shell read as two different folders.

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`.
- It exits 1 naming a key that was removed in Superflow 1.0: show its message as it is (it names the
  `MIGRATION.md` section) and stop.
- It fails otherwise, or reports that `.claude/workflow.json` is missing: stop and say: "This
  project has no `.claude/workflow.json`. Run `/superflow:init` to set it up, then run this again."

Then run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs" night.target`. A non-zero exit means
neither `night.target` nor `branches.integration` is set: stop and say so, naming both keys.

Arm nothing, claim nothing and write nothing on any stop here. Never continue with guessed values.

## 1. Arm (only with --until or --for)

With `--until` or `--for`, arm the run first:
`node "${CLAUDE_PLUGIN_ROOT}/scripts/night-lock.mjs" acquire --until <time>` (or `--for <hours>`,
plus `--start <time>` and `--resumable` when given). It refuses a box longer than
`night.maxRunHours`, an end in the past and a second valid marker: print its message and stop.
Its JSON output holds the `runId`.

Without those arguments never arm anything. Read the run id from
`node "${CLAUDE_PLUGIN_ROOT}/scripts/night-lock.mjs" status`. `valid: false` means no armed run: say
"No armed night run. Arm one with /superflow:night --until <time> or --for <hours>." and stop,
having written nothing.

## 2. Claim (the first command of the run proper)

Run exactly `node "${CLAUDE_PLUGIN_ROOT}/scripts/night-lock.mjs" claim --run <runId>` as a plain
command of its own: the guard registers this session in the marker when it sees it, and only then
applies the night rules and turns every later `ask` into a `deny`. Do not chain it with other
commands. It fails with no valid marker, before the start time, after the end time or for another
run id: then write nothing, report the reason and stop. A resumable run still paused at its end time
is not finished by a resume call (it cannot claim): the next armed run on this queue finishes it
(step 3.4) and runs no task, so its remaining tasks are planned again; in a day session
`night-branch.mjs finish` and then `/superflow:report` do the same.

## 3. Preconditions

1. If `night.rules` is not set, stop and say: "This project's `.claude/workflow.json` has no
   `night.rules` (the path of the night rules doc). Add it, then run this again." Otherwise read the
   rules doc and obey it (it can only add restrictions). Keep `night` (`branch`, `target`,
   `finalPr`, `tiers`, `maxRunHours`), `limits`, `branches`, `review`, `models`, `worktree`,
   `riskPaths`, `paths`, `languages` and `commands` in mind.
2. If the session visibly runs in a bypass permission mode, stop: the guard must be able to refuse.
3. `<q> heartbeat --session ${CLAUDE_SESSION_ID}`: exit 1 means another session holds a fresh
   heartbeat. Write nothing, send nothing, and stop.
4. Read `<q> summary`. An earlier night ended before its final PR when `night.branch` is set,
   `night.finish.done` is not true and `runStatus` is `finished` or `stopped`, or `paused` while this
   call armed the run in step 1 (the arm succeeded, so that night's marker is gone). Then: if it is
   `paused`, `<q> run finished --session ${CLAUDE_SESSION_ID}` first; run `<nb> finish` (it completes
   that night; a marker of a later run stays until it expires), with the same retry as step 8.2,
   then the `superflow:report` skill, and stop. This night runs no task; the queue is planned again before
   another run. Otherwise run `<q> run running --session ${CLAUDE_SESSION_ID}`. A refusal (the run is stopped or finished) ends
   the session with that message. A paused run (armed `--resumable`) continues here.
5. The session folder is the main checkout. Never edit there: every task gets its own worktree.

Pass `--session ${CLAUDE_SESSION_ID}` on every `queue.mjs` `set`, `usage`, `next`, `warn`, `run` and
`heartbeat` call. Exit 1 with "holds the run" means another session owns it: stop at once, write
nothing more, do not retry.

## 4. Night branch

`<nb> start` prints `{ branch, target, head, resumed }`: the night branch, created from the fresh
`<remote>/<target>` and pushed (`-2`, `-3` when the name is taken), or, with `resumed: true`, the
branch this run recorded, which a resumed run continues on. Call it `<night>`.
- Refused because an earlier night "is not finished": run `<nb> finish` once (it completes that
  night and opens its final PR), then `<nb> start` again. If `finish` fails, or `start` refuses
  again, treat it as the refusal below.
- Any other refusal (for example tasks an earlier night merged are not in the target yet: merge its
  final PR first, or plan the queue again): start no task, run `<q> run stopped`, and go to step 8
  with the message as the reason. The marker then stays until it expires.

## 5. Loop: time, usage, next task

Repeat until step 8. Any non-zero exit from a `queue.mjs` call (other than the documented codes,
such as exit 3 of `usage`) means: start no more tasks, step 8. Never retry around it.

**Time.** Before each task run `<nb> window`. Exit 1 means too little time is left for a task plus
the full gate at the end (the last full gate time plus 15 minutes, 30 when unknown): start no task,
step 8. Then `night-lock.mjs status`: not `valid`, or `ended`, is step 8; `lockAlive: false` means
run `night-lock.mjs keepawake`.

**Usage.** Read it with the usage tool (`mcp__ccd_session_mgmt__get_usage`): 5 hour window percent
and weekly percent. Then `<q> usage --window <pct> --weekly <pct> --session ...` and act on the word:
- `continue`: run as configured. `lowerEffort`: drop subagent effort one level for the rest of the run.
- `onlyLow`: only T0 and T1 tasks start. Run `<q> warn --session ...`; only when it prints
  `{"already":false}` send one push:
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/notify.mjs" --priority high --title "<project>" --message "Weekly usage at the warn mark, only small tasks"`.
  When `next` returns a T2 or T3 task, take the first pending T0 or T1 task from `<q> summary` whose
  `dependsOn` are all merged; none left: step 8. Skipped tasks stay `pending`.
- `pause` (5 hour window): start no task. Write the handoff to `paths.handoff` (done, branches, PRs,
  next step, the exact resume prompt). Armed `--resumable`: `<q> run paused`, keep the marker, end
  the session without finish or report; a later call continues on `<night>`. Otherwise step 8.
- `stop` (weekly): write the handoff, send
  `notify.mjs --priority max --title "<project>" --message "Weekly usage limit, run stopped"`,
  `<q> run stopped`, then step 8.
- Exit 3 (`unreadable`): start no task; treat it like `pause`.

If usage reaches `pause` or `stop` while a task runs, let it reach a pushed checkpoint first.

**Next task.** `<q> next --session ...` prints `{ task, deferred, held, reason }`. It has already
deferred tasks whose night tier is outside `night.tiers` and tasks whose dependencies are not merged
into the night branch ("depends on <id>"), and turned a stale `running` task into `interrupted`.
- `held: true`: another live session holds the run. Exit now and write nothing more.
- `task: null`: no runnable task, step 8.

## 6. Run the task

1. `<q> set <id> running --session ...` (a refusal counts as a non-zero exit, step 5).
2. `<nb> task <id>` prints `{ branch, worktree, nightHead, reused }`: the task worktree under
   `worktree.root` on a task branch named from `branches.work`, cut from the current night head (an
   interrupted task gets its pushed branch back), with `.agent-scope` written. Run `worktree.setup`
   there if set, and run every command of the task from there. Refused: defer the task (category
   `blocked`) with the message.
3. Route: a brief that starts with `Bug:` follows `/superflow:fix`; any other T0 task follows
   `/superflow:tweak`; T1 to T3 follow `/superflow:build` with the spec path and task id, or the
   brief. Load the routed skill with the Skill tool, and every skill it or this skill sends you to
   (`build` from `fix`, `prove`, `review`), and follow their steps; never do their work without
   them: `build` hands the code to the implementer and runs `prove` for T2 and T3, and the PR, the
   review and the merge below rely on what they leave. The queue's `decisions` lines are settled; do
   not reopen them. Pass the plugin root and the run's effort level to every subagent.
4. Night overrides (they win over those skills):
   - Use the prepared branch and worktree; skip the skill's own branch step. A subagent without a
     worktree of its own (the quick-fixer, an explorer) gets the task worktree's path and works only
     there: every command as `cd "<worktree>" && ...`, every file by its absolute path under it.
   - The implementer always runs in a worktree of its own (its definition sets `isolation: worktree`).
     Claude Code cuts that from the repository's default branch, never from the night head, on a
     branch of its own, and refuses its git commands anywhere else. So its first brief says, before
     anything else: write `.agent-scope` there with the line `run: <runId>`, run
     `git reset --hard <branch>` (the task branch: the repository shares it, but it is checked out in
     the task worktree, so never switch to it), and run `worktree.setup` if set; then implement and
     commit there, and never push. When it returns, run the routed skill's return checks (commits,
     test first) on its own commits, `git log --oneline <remote>/<night>..<its last commit>`, before
     anything comes over: a send-back at that point skips the reset below, so it can rewrite its
     commits. Then bring them onto the task branch with
     `git -C "<worktree>" merge --ff-only <its last commit>` (the literal path and SHA); anything
     but a fast-forward: defer (category blocked). A later round sent to the same implementer
     (SendMessage: a red gate, review findings) starts with `git reset --hard <branch>` only, since
     the task branch may have moved (the docs step, a merge of the night branch); its `.agent-scope`
     stays, and the guard refuses a second write. A new implementer (the escalation model) does the
     whole start. Its commits come over the same way. Keep its worktree until the task ends: step 7
     removes it, and so does a deferral when its last commit is on the task branch (step 6.5).
   - Push the task branch with its destination spelled out, `git push -u <remote> <branch>:<branch>`
     (a push without one may be refused while a night is live). The PR base is `<night>`:
     `gh pr create --base <night>`. Never a PR into the target, the integration branch or a
     protected branch.
   - The base is the night branch: wherever those skills use `<remote>/<integration>` (the fetch,
     the risk check, the gate `--base`, the commit range, the review diff, the Codex `--base`), use
     `<remote>/<night>`, fetched first. Never rebase the task branch; to bring it up to date, merge
     `<remote>/<night>` into it (step 7).
   - Skip the skill's merge step and what follows it: never `gh pr merge`. Step 7 merges.
   - A T0 task gets a review too (`/superflow:review`, reviewer model `models.reviewerT1`).
   - Do the docs step before the last review round, so the reviewed head is the PR head. Once the PR
     is open, the review comment for its head (`/superflow:review` step 6, with its hidden line) is
     posted on it. Any later commit needs a new gate and a new review comment for the new head.
   - Run `<q> heartbeat --session ...` after the implement step, after each gate and after each
     review round. Exit 1: another session took over; stop at once, write nothing more.
   - Never `AskUserQuestion`. A question, an implementer `STATUS: BLOCKED` or a step that asks the
     user means defer. So does a review still at CHANGES after `review.maxRounds` rounds, a gate red
     twice (the escalation retry red too), three failed fixes, and a refusal with a `Night mode:`
     reason (do not retry it or route around it). A deferral sends no `high` push, whatever the
     routed skill says: the report carries it.
5. Defer. First, for each implementer worktree of the task, run
   `git merge-base --is-ancestor <its last commit> <branch>`: one that fails it holds the only copy
   of its work, so name its branch in the reason. Then
   `<q> set <id> deferred --category <guard|gate|review|blocked|question|dependency> --reason "<one line: the exact action the developer must take>" [--pr <url>] --session ...`.
   Its PR stays open and its branch stays; tasks that depend on it are deferred with it. Remove only
   those implementer worktrees whose last commit is on the task branch, as step 7 says; keep the
   others. The task worktree stays. Then the next task at once (step 5).

## 7. Merge into the night branch

With the PR open, `local-gate` green on its head and an APPROVE review comment for that head, run
`<nb> merge <pr> --proof "<one line: how the task is proven, for example unit tests/x.test.mjs red then green, or gate only>"`.
It merges with `--squash --match-head-commit` only when the PR base is `<night>`, `local-gate` is
success on the head, the latest review comment for the head says APPROVE (with Codex where
`review.codex` asks for it, or Codex unavailable), the head contains the current night head, and the
queue allows it (task running, tier in `night.tiers`, dependencies merged). It records `merged` with
risk paths and migrations. T3 and risk-path tasks merge on the same terms; the final PR marks them.

A refusal (exit 1) names what failed. Act once, then run `merge` again; refused again: defer.
- The gate: run it again with `--post-status` on the PR head.
- The review: post the review comment for the current head (`/superflow:review <pr>`).
- The night head: merge `<remote>/<night>` into the task branch (a merge commit, never a rebase;
  a conflict: abort and defer), push, gate, review the new head and, for T2 and T3, prove it again
  with the PR number.
- `gh pr merge returned, but ... not merged` (a merge queue or a rule): the task stays `running`.
  Check `gh pr view <pr> --json state` every few minutes and run `merge` again once it says MERGED
  (that records it); still not merged when `<nb> window` exits 1: defer with the PR link.
- The base, the task or the queue: defer with the message. Exit 2: defer with the error.

After a merge, delete the remote task branch (`git push <remote> --delete <branch>`; a failure here
is no error). Then, each as a command of its own, `cd "<main checkout>"` (the guard refuses a
removal from inside a task worktree) and `git worktree remove <path>` for the task worktree and for
each implementer worktree of the task; never move one. A refused removal is never a deferral (the
task is merged): leave that worktree for the developer; the report lists what is left. Then go on with the
next task. No push per task: the end of the run sends one.

## 8. End of the run

When no runnable task is left, the window or the end time says no, usage said `stop`, a
non-resumable `pause` or unreadable usage ended it, or `start` was refused (never when `next` said
`held`, or `heartbeat` exited 1, and not for a resumable pause):
1. `<q> run finished --session ...` (`stopped` when usage said `stop`, or as step 4 says). A task
   still `running` becomes `interrupted`.
2. `<nb> finish` (exit 1 "no night branch recorded" when none was ever made: nothing to finish). It merges a target that moved into the
   night branch (merge commit; on a conflict it aborts and resolves nothing), runs the full gate as
   for T3 on the night head with `--post-status`, creates or updates exactly one PR `<night>` into
   the target (a draft when `night.finalPr` is `draft`, the gate is red or the target merge
   conflicted; with nothing merged it opens none), and releases the marker and the sleep lock. It
   must end within the marker's 30 minutes of grace after the end time. A refusal that says to run
   it again: run it once more. If it fails or is cut off, the state records how far it got: the
   next armed night run on this queue completes it (step 3.4), and `night-branch.mjs finish` in a
   day session does too.
3. Run the `superflow:report` skill. It writes the report from the final PR body and sends the one
   closing push. Send no other notification at the end.

## 9. Report to the transcript

```
Run: <runId>   Night branch: <night> into <target>   Final PR: <url | none, nothing merged | not created: <reason>>
Tasks: merged <n>, deferred <n>, interrupted <n>, not started <n>
Usage at end: window <pct>, weekly <pct>   Ended by: <no task left | window | end time | stop | pause | unreadable | start refused>
Report: <path>
Left for the developer: <linked worktrees whose .agent-scope reads run: <runId> (git worktree list) | none>
```

**Next step:** prove the final pull request on the night head, read it, do its manual checks and
merge it yourself.
Prompt: `/superflow:prove <final PR number>`
Prompt: `/superflow:review <final PR number>`
