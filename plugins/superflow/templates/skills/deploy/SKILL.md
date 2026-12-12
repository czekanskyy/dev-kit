---
name: deploy
description: Deploys this app to Coolify through its API and proves the deploy (status, health check, smoke test), with a rollback on failure. Use when a release is ready to ship to an environment.
argument-hint: "<environment> [<commit or tag>]"
disable-model-invocation: true
---

# Deploy to Coolify

Request: $ARGUMENTS

Coolify builds and runs the app; this skill only asks it to deploy and checks the result. It never
opens a shell on the server, never runs `docker` there, never changes Coolify settings, environment
variables or DNS, and never deploys a commit that is not on the environment's branch.

## 0. What this project deploys

Fill this in once, then keep it current (the values below are placeholders):

| Environment | Branch | Coolify resource UUID env var | URL |
|---|---|---|---|
| staging | `{integration}` | `COOLIFY_STAGING_UUID` | https://staging.example.com |
| production | `main` | `COOLIFY_PRODUCTION_UUID` | https://example.com |

- `COOLIFY_URL`: the Coolify instance, for example `https://coolify.example.com`.
- `COOLIFY_TOKEN`: an API token with the `deploy` permission only (add `read` for the status
  calls), scoped to these resources; never `read:sensitive` or `root`. It lives in the shell's
  environment or the CI secrets, never in a file of this repository, and is passed by reference
  (`"Authorization: Bearer $COOLIFY_TOKEN"`), never printed.
- Health check URL: `<URL>/api/health` (or the path the app serves), answering 200 only when the
  app and its database are up. The image needs `curl` or `wget` for Coolify's own health check.

## 1. Preconditions, in order; stop at the first that fails

1. The environment is named in the table; production needs the user's go in this session.
2. The commit to deploy, `<sha>`, is the tip of the environment's branch on the remote (`git fetch`,
   then `git rev-parse <remote>/<branch>`), and it is tested: the gate status
   (`gate.statusContext` in `.claude/workflow.json`, `local-gate` by default) is `success` on
   `<sha>` itself, or on the head of the pull request merged as `<sha>` (the entry of
   `gh api repos/{owner}/{repo}/commits/<sha>/pulls` whose `merge_commit_sha` is `<sha>`) when both
   have the same tree (`git rev-parse <sha>^{tree}` and `<head>^{tree}`): a squash merge of a head
   that held the target branch keeps its tree. Read the status with
   `gh api repos/{owner}/{repo}/commits/<sha>/status` (`gh` fills in `{owner}` and `{repo}`); any
   tier's `success` counts, and the report names the tier from its description. Neither: stop and
   say the gate is owed on `<sha>`: the developer runs superflow's `gate.mjs --tier T3 --post-status`
   on a checkout of it. A protected branch's tip usually needs this, since the head merged into it is
   itself a squash commit with no status of its own. Never run the gate here.
3. The deployed commit is known: the `commit` of the newest entry with `status` `finished` and
   `pull_request_id` 0 (previews of pull requests are left out) in
   `GET $COOLIFY_URL/api/v1/deployments/applications/<uuid>?take=50` (`read`; newest first, page
   with `skip`). It is the rollback target and the base of step 1.4. None (the first deploy of the
   application): say there is no rollback target, and step 1.4 lists every migration.
4. Migrations in this release: list them (`git diff --name-only <deployed>..<sha>` under the
   migrations folder). A destructive one (drop, rename, type change, new required column on a table
   with rows) needs its expand step deployed first; otherwise stop and say so. On a first deploy
   the database may be new: ask the user instead of stopping.

## 2. Deploy and wait

1. `curl -sS --fail-with-body -X POST -H "Authorization: Bearer $COOLIFY_TOKEN" "$COOLIFY_URL/api/v1/deploy?uuid=<uuid>"`
   and take `deployments[0].deployment_uuid` from the answer. No `deployment_uuid` (an answer with a
   `message` only, such as a refusal): stop and report the message.
2. Poll `GET $COOLIFY_URL/api/v1/deployments/<deployment_uuid>` every 15 seconds. As soon as its
   `commit` is a full SHA, compare it with `<sha>`: Coolify builds the branch tip it resolves
   itself, so a branch that moved since step 1 gives another commit. Another commit: cancel it
   (`POST $COOLIFY_URL/api/v1/deployments/<deployment_uuid>/cancel`, `deploy`), report both SHAs and
   stop; if it already finished, roll back (step 4). A commit that is still not a full SHA when
   the deployment ends counts as another commit; when the wait of step 2.3 ends first, step 2.3
   applies.
3. `queued` and `in_progress` go on; `finished` ends it; `failed`, `cancelled-by-user` and
   `skipped` are failures (step 4). Wait at most the time the last deploy took plus 10 minutes (30
   minutes with no earlier deploy); past that, stop and report the last status, with no cancel and
   no rollback. Record each status change with its time.
4. More than one server (`GET $COOLIFY_URL/api/v1/applications/<uuid>/destinations`, `read`, lists
   more than the primary): after the main deployment finishes, Coolify queues one deployment per
   additional server, each with `parent_deployment_uuid` set to the main one: expect one per
   destination with `is_primary` false. Find them in
   `GET $COOLIFY_URL/api/v1/deployments/applications/<uuid>` and wait for each as in step 2.3; the
   main one is `finished` before they are queued, so none found yet is not done. The deploy is done
   only when every expected one is `finished`; one that fails, or is still missing when the wait of
   step 2.3 ends, is a failure (step 4).
5. Migrations run when the new container starts (the app's start command, or `prodMigrations` for
   Payload), so a failed migration shows as a failed deployment or a failing health check.

## 3. Prove it

1. The deployment's `commit` is `<sha>`.
2. Health check: the URL answers 200 within 2 minutes of `finished` (of the last server's
   deployment, with more than one).
3. Smoke test: the pages and API calls that matter most answer as expected (list them here); read
   only, no form sent, no data written in production.

Record each check with its command and output in the report.

## 4. On failure: roll back

A failed deployment, commit check, health check or smoke test: roll back to the deployed commit of
step 1.3.
`GET $COOLIFY_URL/api/v1/applications/<uuid>/rollback-images` (`read`) lists what Coolify kept;
`POST $COOLIFY_URL/api/v1/applications/<uuid>/rollback` (`deploy`) with the body
`{"commit": "<a tag from that list, or the commit of a successful deployment>"}` queues it and
answers `deployment_uuid` at the top level (none, only a `message`: stop and report it). Poll that
deployment as in step 2, additional servers included, with the rollback commit in place of `<sha>`,
then run step 3 against it. A rollback that fails, or whose checks fail, is never rolled back
again: stop and report both deployments.
No kept image and no earlier successful deployment: stop and ask the user to roll back in the
Coolify UI or to merge a revert and deploy its tip; never change the application's settings to
pin an old commit. A rollback never reverts a migration, which is why migrations are expand and
contract, and a failed release is never retried in a loop.

## 5. Report

```
Environment: <name>   Commit: <short sha>   Gate: <tier> on <short sha>   Deployment: <deployment_uuid>
Status: finished | failed (<status>) | rolled back to <short sha>
Checks: health <ok|failed>, smoke <n ok / m>, commit <ok|differs>
Migrations: <list, destructive marked>
```
