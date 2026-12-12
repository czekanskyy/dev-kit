---
name: release-stage
description: Opens the pull request that releases a finished stage from the integration branch to the protected branch, after checking its preconditions in order. Never merges; the user does.
argument-hint: "<stage>"
disable-model-invocation: true
---

# Release a stage

Stage: $ARGUMENTS

A stage ends with one pull request from `{integration}` into the protected branch, which a human
reads and merges. This skill checks that the stage is ready and writes that pull request. It never
merges, pushes to a protected branch, deploys or touches production, and it changes no code.

## 1. Preconditions, in order; stop at the first that fails

Say which one failed and what would fix it; never work around it.

1. The stage named is `stage.current` in `.claude/workflow.json` (or the user says which).
2. `git fetch`, then resolve both ends once: `<base>` = `git rev-parse <remote>/<protected>` and
   `<tip>` = `git rev-parse <remote>/{integration}`. `git log --oneline <base>..<tip>` lists the
   commits; none: stop, there is nothing to release.
3. No pull request into `{integration}` from this stage is still open (`gh pr list --base
   {integration} --state open`): an open one is either finished first or left out by the user.
4. `<tip>` is tested: the gate status (`gate.statusContext` in `.claude/workflow.json`, `local-gate`
   by default) is `success` on `<tip>` itself, or on the head of the pull request merged as
   `<tip>` (the entry of `gh api repos/{owner}/{repo}/commits/<tip>/pulls` whose `merge_commit_sha` is
   `<tip>`) when both have the same tree (`git rev-parse <tip>^{tree}` and `<head>^{tree}`): a
   squash merge of a head that held the target branch keeps its tree. Read the status with
   `gh api repos/{owner}/{repo}/commits/<tip>/status` (`gh` fills in `{owner}` and `{repo}`); any
   tier's `success` counts, and the report names the tier from its description. Neither: stop and
   say the gate is owed on `<tip>`: the developer runs superflow's `gate.mjs --tier T3 --post-status`
   on a checkout of it. Never run the gate here.

A release pull request for this range already open (`gh pr list --base <protected> --head
{integration} --state open`) is updated in step 3 instead of opening another.

## 2. What the release holds

Everything here reads the range `<base>..<tip>` of step 1.2, never a local branch.

- The pull requests of the range, squash merges included: for each commit of
  `git log --format=%H <base>..<tip>`, `gh api repos/{owner}/{repo}/commits/<sha>/pulls` lists the
  pull requests that hold it; keep only those with `merged_at` set whose `merge_commit_sha` is a
  commit of the range (an open pull request whose branch holds the commit, such as this release
  pull request, is not part of it), and list each once with its tier and title.
- Migrations: every file under the migrations folders that `git diff --name-only <base>..<tip>`
  adds; a destructive one (drop, rename, type change, new required column on a table with rows) is
  marked and goes first in the body, with how it was made safe (expand and contract, a backfill).
- Risk-path changes (`riskPaths` in the config, against the same diff) and anything that needs a
  manual check after the merge (environment variables, a deploy order, a data fix).

## 3. The pull request

Write the body to a file in a temporary folder outside the repository (never in the tree, so it
cannot be committed), then `gh pr create --base <protected> --head {integration} --title
"Release <stage>" --body-file <file>` (or `gh pr edit <n> --body-file <file>` for the open one).
The body: destructive migrations first, then risk paths, the pull request table, the gate status
with its commit, the range `<base>..<tip>` it describes, and the manual checks. Delete the temporary
file afterwards.

Then check that the range still holds: `gh pr view <n> --json headRefOid` is `<tip>`, and
`git ls-remote <remote> refs/heads/<protected>` is `<base>` (the pull request's own `baseRefOid`
is where the base stood when it was opened, so it is not read). Either one moved (a task merged,
or the protected branch moved, while this ran): go back to step 1.2 once and write the body again
for the new range; a second move: stop and report both ranges. The report tells the user to merge
only while the head is still `<tip>`, and to run this skill again after any later merge into
`{integration}`.

## 4. Report

```
Stage: <stage>   PR: <url>   Commits: <n>   Gate: <tier> on <short sha>
Destructive migrations: <list, or none>   Manual checks: <n>
Next: the user reads the pull request and merges it with a merge commit (a squash would put every
earlier stage in the next range), then deploys or releases it.
```
