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
2. `git fetch`, then `{integration}` on the remote is ahead of the protected branch
   (`git log --oneline <remote>/<protected>..<remote>/{integration}` lists commits).
3. No pull request into `{integration}` from this stage is still open (`gh pr list --base
   {integration} --state open`): an open one is either finished first or left out by the user.
4. The gate status of the `{integration}` tip on GitHub (`gate.statusContext` in
   `.claude/workflow.json`, `local-gate` by default) is success
   (`gh api repos/{owner}/{repo}/commits/<sha>/status`, where `gh` fills in `{owner}` and `{repo}`).
   Read it; never run the gate again here, since the status is what the merge checks.
5. No release pull request for this range is open already (`gh pr list --base <protected> --head
   {integration}`): update that one instead of opening another.

## 2. What the release holds

- The merged pull requests of the range (`git log --merges --oneline <protected>..{integration}`),
  each with its tier and title.
- Migrations: every file under the migrations folders the range adds; a destructive one (drop,
  rename, type change, new required column on a table with rows) is marked and goes first in the
  body, with how it was made safe (expand and contract, a backfill).
- Risk-path changes (`riskPaths` in the config) and anything that needs a manual check after the
  merge (environment variables, a deploy order, a data fix).

## 3. The pull request

Write the body to a file in a temporary folder outside the repository (never in the tree, so it
cannot be committed), then `gh pr create --base <protected> --head {integration} --title
"Release <stage>" --body-file <file>` (or `gh pr edit <n> --body-file <file>` for the open one).
The body: destructive migrations first, then risk paths, the pull request table, the gate status
with its commit, and the manual checks. Delete the temporary file afterwards.

## 4. Report

```
Stage: <stage>   PR: <url>   Commits: <n>   Gate: success on <short sha>
Destructive migrations: <list, or none>   Manual checks: <n>
Next: the user reads and merges the pull request, then runs the deploy.
```
