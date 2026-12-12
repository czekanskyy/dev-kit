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
2. The commit to deploy is the tip of the environment's branch on the remote
   (`git fetch` then `git rev-parse <remote>/<branch>`), and its gate status on GitHub
   (`gate.statusContext` in `.claude/workflow.json`, `local-gate` by default) is success
   (`gh api repos/{owner}/{repo}/commits/<sha>/status`, where `gh` fills in `{owner}` and `{repo}`):
   read it, never run the gate again here.
3. Migrations in this release: list them (`git diff --name-only <deployed sha>..<sha>` under the
   migrations folder). A destructive one (drop, rename, type change, new required column on a table
   with rows) needs its expand step deployed first; otherwise stop and say so.
4. The current deployed commit is known (the last successful deployment's commit), so a rollback
   has a target.

## 2. Deploy and wait

1. `curl -fsS -X POST -H "Authorization: Bearer $COOLIFY_TOKEN" "$COOLIFY_URL/api/v1/deploy?uuid=$<UUID env var>"`
   and take `deployments[0].deployment_uuid` from the answer.
2. Poll `GET $COOLIFY_URL/api/v1/deployments/<deployment_uuid>` every 15 seconds, for at most
   the time the last deploy took plus 10 minutes. `queued` and `in_progress` go on; `finished`
   ends it; `failed`, `cancelled-by-user` and `skipped` are failures. Record each status change with
   its time.
3. Migrations run when the new container starts (the app's start command, or `prodMigrations` for
   Payload), so a failed migration shows as a failed deployment or a failing health check.

## 3. Prove it

1. Health check: the URL answers 200 within 2 minutes of `finished`.
2. Smoke test: the pages and API calls that matter most answer as expected (list them here); read
   only, no form sent, no data written in production.
3. The deployed commit is the one asked for (a version endpoint or the page footer, when the app
   shows one).

Record each check with its command and output in the report.

## 4. On failure: roll back

A failed deployment, health check or smoke test: roll back to the image Coolify kept from the last
good deployment. List them with `GET $COOLIFY_URL/api/v1/applications/<uuid>/rollback-images` and
ask Coolify to roll back with `POST $COOLIFY_URL/api/v1/applications/<uuid>/rollback` (the body as
the API reference of this Coolify version gives it; the token's `deploy` permission covers it). No
such endpoint, or no kept image: stop and ask the user to roll back in the Coolify UI or to merge a
revert and deploy its tip; never change the application's settings to pin an old commit. Then run
step 3 on the result. A rollback never reverts a migration, which is why migrations are expand and
contract, and the failed release is never retried in a loop.

## 5. Report

```
Environment: <name>   Commit: <short sha>   Deployment: <deployment uuid>
Status: finished | failed (<status>) | rolled back to <short sha>
Checks: health <ok|failed>, smoke <n ok / m>, commit <ok|not shown>
Migrations: <list, destructive marked>
```
