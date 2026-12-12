---
name: queue
description: Plans an unattended night run. Triages each request, asks every open question in one round, writes and validates the queue file and offers to arm the run or set up a trigger. No code.
argument-hint: <one or more requests, each in your own words>
disable-model-invocation: true
---

# Plan a night run

Requests: $ARGUMENTS

Every decision, a T3 spec's included, is settled here, while the developer is present. A run asks
nothing. What is not settled now is not queued. This skill writes exactly one file, `paths.queue`,
and no code.

A night run works the queue on one night branch cut from `night.target`: every task merges into it
once its gate is green and its review approves, and the developer reviews and merges one final pull
request into the target in the morning. There is no per-task merge consent.

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`.
- It exits 1 naming a key that was removed in Superflow 1.0 (such as `night.merge`): show its
  message as it is (it names the `MIGRATION.md` section) and stop.
- It fails otherwise, or reports that `.claude/workflow.json` is missing: stop and tell the user:
  "This project has no `.claude/workflow.json`. Create one from `examples/workflow.example.json` in
  the Superflow repo (schema: `plugins/superflow/schema/workflow.schema.json`), then run this
  again." Never continue with guessed values.

The defaults always supply a `night` object, so a missing key shows up as a missing
`night.rules`. If `night.rules` is absent, stop and tell the user: "This project config has no
`night` block with `night.rules`. Add `night` (`rules`, `maxRunHours`, and optionally `branch`,
`target`, `finalPr`, `tiers`) to `.claude/workflow.json`, then run this again." Then run
`node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs" night.target`: a non-zero exit means neither
`night.target` nor `branches.integration` is set, so a run has no target: stop and say so. Do not
queue anything after a stop.

Keep `tiers`, `riskPaths`, `branches`, `paths.specs`, `paths.queue`, `limits`, `night` (its
`target` and `tiers` above all), `docs.index` and `languages.chat` in mind and answer in the
`languages.chat` language.

If the requests are empty, ask the user what to plan and stop.

## 1. Read the rules and check the preconditions

Read the file named by `night.rules`. If it does not exist, stop and say so. It lists what must be
true before a run (for example services that must be up) and what a run must not touch. Check each
precondition you can check with a read-only command, and ask the user to confirm the rest in the
question round of step 4. A request the rules forbid (a dependency or config change that would only
be deferred) is dropped now, with the rule quoted.

## 2. Triage each request

Split the arguments into separate requests. For each one apply the triage rules
(`/superflow:triage`): predict the files and risk paths, a risk path hit is at least T2, a hit in
`riskPaths.alwaysT3` is T3, doubt means the higher tier. Spawn `superflow:explorer` subagents in
parallel (model from `models.explorer`, pass `${CLAUDE_PLUGIN_ROOT}`) for anything beyond a few
greps.

| Tier | May be queued when |
|---|---|
| T0, T1 | it has a brief: goal, files, acceptance criteria, in the task's own words, or it is a task of an accepted spec (then it carries the spec reference, not a brief) |
| T2, T3 | it has a spec in `paths.specs` with `Status: accepted` (or `in progress`) whose Decisions table has no `Needs decision` row; the queue entry names the task id in that spec |

A T2 or T3 request without such a spec is not queued. Say which of the three is missing (no spec,
not accepted, open `Needs decision` rows) and give the next step: `/superflow:specify <request>`
for a missing spec, or answering the open rows. Never write or edit a spec here, never invent an
acceptance, and never queue a task from a spec you have not read.

Also not queued, each with its reason:
- a task whose tier (the stricter of its own and its spec's) is outside `night.tiers`: name the
  tiers the project allows;
- a hotfix, and a task that needs a base other than `night.target`: a night only builds on the
  night branch cut from the target.

A bug (something that does not work as it should) runs through `fix` at night. Its brief starts with
`Bug:` and states what happens, what should happen instead and how to reproduce it. A bug whose
expected behaviour is unclear is settled in step 4 or not queued.

## 3. Usage at planning time

Read the weekly usage. In a desktop session call the usage tool (`mcp__ccd_session_mgmt__get_usage`);
elsewhere ask the user for the weekly percent. Record the figure in the queue header.

- Weekly below `limits.lowerEffortAt`: no cut.
- At or above it: keep only T0 and T1 tasks and name every dropped task in the reply, with its tier.
- Unreadable and not given: treat it as at or above the limit (cut to T0 and T1) and say why.

Warn, without cutting, when the queue clearly exceeds the time-box the run will get (the planned
task count against `night.maxRunHours`).

## 4. One round of questions

Ask everything still open in one `AskUserQuestion` round, recommendation first:
- the content of each `Needs decision` row of a spec the developer wants queued, with its options.
  The answer belongs in the spec, which this skill does not edit: the item stays out of the queue
  until the spec is updated (`/superflow:specify` on its slug) and this skill runs again;
- `dependsOn`: for each pair of tasks where one builds on the other, ask which queue task it depends
  on. A task runs only when every task it depends on is merged into the night branch; a dependency
  deferred during the run defers its dependents, and independent tasks go on;
- the expected behaviour of a bug whose report does not say it;
- precondition items from step 1 you could not check;
- the end of the run (step 7), when the user wants to arm it now.

Never guess an answer. A question left unanswered means the task is not queued. A T3 or risk-path
task needs no extra consent: it merges into the night branch on the same terms as any other and is
marked in the final pull request, which only the developer merges.

## 5. Write the queue

Before writing, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/queue.mjs" busy` and
`node "${CLAUDE_PLUGIN_ROOT}/scripts/night-lock.mjs" status`. `busy` prints `{busy, reason}` and exits
1 while a run is live, paused or crashed and not ended, or while an earlier night has no final pull
request yet. Any non-zero exit stops planning: refuse to overwrite the queue and write nothing.
Exit 1 (busy): say why (the `reason` from its output) and what to do: wait for the run to end; for a
night that is not finished, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/night-branch.mjs" finish` and
then `/superflow:report` in this session (arming the next run on this queue also completes it, but
that run does no task and keeps its marker until it expires, so no other run can be armed before);
then plan again. Exit 2 (unreadable
or corrupt state): show the error, tell the developer the state file needs a look, and stop. A
`night-lock.mjs status` that is not valid JSON or reports an error is also a stop: show it. A plain
`valid: false` (no armed run) is fine here.

Order the tasks the way they should run, dependencies first. Write `paths.queue` (overwrite the
previous queue only after telling the user it is replaced) in this format: a header line with the
planning date and the weekly usage, then one block per task.

```
Planned: <YYYY-MM-DD>   Weekly usage: <pct>%

## <id>: <title>
- tier: T1
- brief: <goal, files and acceptance criteria in one or two lines>
- decisions: none
- dependsOn: none

## <id>: <title>
- tier: T1
- brief: Bug: <what happens>; expected: <what should happen>; reproduce: <steps>
- decisions: none
- dependsOn: none

## <id>: <title>
- tier: T2
- spec: <paths.specs>/<slug>.md#<task id>
- specTier: T2
- decisions: <row ids the task relies on, or none>
- dependsOn: <earlier queue ids, comma separated, or none>
```

Ids are short and unique (`n1`, `n2`, ...). Any task taken from a spec, whatever its tier (a T1 task
inside a T3 spec too), carries `spec` and `specTier` (the tier in the spec header). `brief` is only for
a request that has no spec (T0, T1). Never write `merge`, `base` or `hotfix` lines, a status, or a
branch name: run state lives in `night-state.json`, which only the run writes.

## 6. Validate

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/queue.mjs" validate`. Exit 0 prints `queue ok: <n> tasks`.
On exit 1 every line names a task and a rule (among them a tier outside `night.tiers`, a hotfix, a
base other than the target and a `merge` line): fix the queue file (or drop the task and tell the
user why) and run it again. Planning does not finish while validate fails. If it cannot be made to
pass in two attempts, stop and show the exact output.

When validate passes, run `node "${CLAUDE_PLUGIN_ROOT}/scripts/queue.mjs" plan`. It archives any
stored run state and starts a fresh plan identity, so a re-plan with identical tasks never inherits
the old run. It exits 1 while a stored run is live or an earlier night is not finished: stop and
show the message.

## 7. Offer to arm

Show the queue in short form: id, title, tier, dependsOn, the dropped tasks and the warnings. Then
offer one of:

- Arm now: ask for the bound as `--until <HH:MM | ISO time>` or `--for <hours>`, optionally
  `--start <time>` and `--resumable`, then run
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/night-lock.mjs" acquire <bounds>`. It refuses a box longer
  than `night.maxRunHours`, an end in the past and a second marker: show the refusal and ask for
  another bound. Never arm without the user's explicit bound.
- Trigger: a trigger passes no arguments, only its stored prompt, and a scheduled fire runs only
  skills Claude may invoke itself, so the prompt is written in plain words, never as a slash
  command. The developer creates it in the desktop app; its prompt is
  `Run the superflow night skill with --until <time>` or
  `Run the superflow night skill with --for <hours>` (add "and --resumable" when wanted). Give the
  exact prompt to copy. The default permission mode must stay on, not bypass. For a `--resumable`
  run give a second, separate trigger for the resume, with the prompt
  `Run the superflow night skill`, repeated hourly (with no bound it only continues an armed run).
  Explain that the arming prompt must fire only once; a repeating arming trigger would try to arm a
  second run.
- Neither: the queue is saved and nothing runs.

## 8. Report and next step

```
Queue: <paths.queue>   Tasks: <n>   Validate: ok   Weekly usage: <pct>%   Target: <night.target>
Queued: <id tier title dependsOn>
Not queued: <request, tier, which of: no spec / not accepted / Needs decision / night.tiers / hotfix or base / rules / usage cut>
Armed: <run id, start, end> or not armed
Warnings: <queue longer than the box, unchecked preconditions>
```

End your reply with exactly one Next step paragraph, filled in:

**Next step:** start the run, or settle what is not queued yet.
Prompt: `/superflow:night --until <HH:MM>` (or `--for <hours>`; skip it when the run is already armed or set to arm on its own)
Prompt: `/superflow:specify <request that has no accepted spec>` (only when something was not queued)
