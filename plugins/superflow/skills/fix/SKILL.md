---
name: fix
description: Fixes a bug with a mandatory regression test. Reproduces the report, names the root cause, writes a failing test first, makes the minimal fix and proves the test goes from red to green, then continues through the build steps (gate, review, pull request). Stops and questions the design after three failed fixes. Use for any reported defect, instead of a plain `/superflow:build`.
argument-hint: <bug report: what happens, what should happen, how to reproduce>
---

# Fix a bug

Report: $ARGUMENTS

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Create one from `examples/workflow.example.json` in the Superflow repo
(schema: `plugins/superflow/schema/workflow.schema.json`), then run this again." Never continue with
guessed values. Keep `commands.test`, `commands.testFiles`, `tiers`, `riskPaths`, `models` and
`languages.chat` in mind and answer in the `languages.chat` language.

If the report is empty or says nothing about expected behaviour, ask for it and stop.

## 1. Reproduce and find the cause

- Read the docs in `docs.index` that matter, then spawn one or more `superflow:explorer` subagents in
  parallel (model from `models.explorer`, pass `${CLAUDE_PLUGIN_ROOT}`) to locate the code path, the
  existing tests around it and recent changes (`git log` on those files).
- Reproduce before touching code: a failing test, a script or exact steps. A report you cannot
  reproduce is not fixed by guessing. Ask the user for what is missing in one `AskUserQuestion`
  round, or stop with "not reproducible" and what you tried.
- Write the root cause in one or two sentences, with `file:line`. A symptom is not a cause: "the
  list is empty" is a symptom, "the filter reads the stored status instead of the draft" is a cause.

## 2. Tier and route

Classify with the triage rules (`riskPaths` hit: at least T2; `riskPaths.alwaysT3`: T3). A bug is
normally T1. If the fix needs a spec (schema change, new behaviour, several modules), stop and give
the `/superflow:specify` prompt. T0 changes are not bugs: `/superflow:tweak`.

## 3. Failing test first (not optional, every tier)

The order is the same in T1, T2 and T3: red regression test, red output in the PR, minimal fix,
green. The first commit on the task branch contains a regression test that fails for the reported
reason, as an assertion failure and not an error, and runs through `commands.testFiles` (or
`commands.test`). Its expected value is the behaviour the report asks for, written as a literal.
Record the failing output, since the PR shows it. The test follows the implementer's Test quality
rules.

When no seam reproduces the bug (no harness reaches the code path, a pure visual defect, timing you
cannot control), never write a test that cannot fail. Record the gap instead: why no seam reaches
it, the closest check you ran (a snapshot, a script, exact steps) with its output, and what a seam
would need. It goes into the PR and the report. Ask the user before going on without a test; the gap
note records their yes (their words), since the review needs it. In a night run, defer the task
with the gap as the reason.

## 4. Fix, gate, review, pull request

Follow `/superflow:build` from its step 2 (branch), with these changes:

- The implementer brief says "bug fix: failing test first, then the minimal fix, no refactoring and
  no new features", and carries the root cause and the red test output. With a gap the user
  approved (step 3) it says instead "bug fix without a regression test, gap approved by the user:
  the minimal fix, no refactoring and no new features", and carries the root cause and the gap note
  with the closest check and its output; there is no test commit to check, and the implementer
  runs the closest check again after the fix.
- Models: `models.implementer` and `models.reviewerT1` for T1; the T2 and T3 models for those tiers.
  A failed fix is one that leaves the regression test red, or a gate that stays red because of it,
  or, with an approved gap, a closest check that still shows the bug.
  After two failed fixes, switch the implementer to `models.implementerEscalation` for the third.
- After three failed fixes, stop fixing and question the design: what the three attempts assumed,
  why the structure may be wrong, and what change would make the bug impossible (often a spec:
  `/superflow:specify`). Notify `--priority high` and report it. In a night run, defer the task with
  that reason instead.
- The pull request body, under the "how it was checked" heading, shows the regression test red
  before the fix (output excerpt) and green after, or the approved gap with the closest check
  before and after the fix, and states the root cause in one line.
- Fix the cause. If the same defect can occur elsewhere, list the other places as follow-ups; do not
  widen the fix.

## 5. Report

```
Bug: <summary>   Tier: Tn   Branch: <branch>
Root cause: <one line, file:line>
Regression test: <file and name>   Red before: yes   Green after: yes   (or: Gap: <why no seam>)
PR: <url>   Merged: yes / waiting for approval / no (<why>)
Follow-ups: <similar places, open questions>
```

**Next step:** independent review of the fix before merge, or the next bug.
Prompt: `/superflow:review <PR number>`
Prompt: `/superflow:fix <next report>`
