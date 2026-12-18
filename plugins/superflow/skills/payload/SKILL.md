---
name: payload
description: Guides Payload CMS schema work (collections, fields, access, hooks, migrations, generated types) next to the official Payload skill. Load it before any change to a Payload config or collection.
paths:
  - "payload.config.*"
  - "src/collections/**"
  - "src/globals/**"
  - "src/blocks/**"
  - "src/access/**"
  - "src/migrations/**"
  - "src/payload-types.ts"
---

# Payload in this project

The official Payload skill holds the framework knowledge (config, fields, hooks, queries, adapters).
This one holds the workflow around a schema change that the vendor skill leaves out, for any work
on a Payload project, also inside `build`, `specify` or `fix`. The project's own skills and
`AGENTS.md` come first where they say more.

## 1. The version and the official skill

Read `version` in `node_modules/payload/package.json` (no such file: the dependencies are not
installed; say so and take the major version from `package.json`).

- Payload 4: the skill ships in the package, `node_modules/payload/skills/payload/SKILL.md`. Read it
  for API questions; `AGENTS.md` points to it in one line. Never copy it or import it into
  `CLAUDE.md` (about 8,000 tokens in every session).
- Payload 3: the package has no skill. Recommend the official plugin pinned to the `3.x` branch,
  since its default branch is Payload 4 content:
  `/plugin marketplace add payloadcms/payload#3.x`, then
  `/plugin install payload@payload-marketplace` (in `.claude/settings.json`:
  `"source": { "source": "github", "repo": "payloadcms/payload", "ref": "3.x" }` under
  `extraKnownMarketplaces["payload-marketplace"]`, and
  `"enabledPlugins": { "payload@payload-marketplace": true }` so each teammate gets it). Until it
  is installed, use https://payloadcms.com/docs. Never install it from here: the user reads its
  skill and hooks first.

## 2. A schema change, in this order

1. Change the collection, global, block or field config.
2. Regenerate the types (`payload generate:types`) and, when admin components changed, the import
   map (`payload generate:importmap`); commit both. Never edit these generated files by hand
   (`payload-types.ts`, the import map, a migration's `.json` snapshot): the next generation
   overwrites it, and a hand edit hides a schema that drifted. Cannot run them here (no
   dependencies, no database): leave the generated files as they are and say both commands are owed.
3. Create the migration: `payload migrate:create <name>`, which compares the config with the last
   migration's snapshot. Read it before committing. An unexpected `DROP` or rename means the
   config differs from that snapshot in a way you did not intend: a rename read as a drop and an
   add, or a migration file from another branch left untracked in the folder (remove it and create
   the migration again). Fix the config, or edit the migration's `.ts` file (yours once created;
   never its `.json` snapshot), and mark a data-losing step destructive. Drift from dev mode's
   schema push shows up at `payload migrate`, on any database a dev server pushed to.
4. Prove the migrations replay on an empty database (`payload migrate:fresh`) only against a local
   throwaway database whose URL you read first; never a shared, staging or production one.
5. A drop, rename, type change or new required field on a table with rows is expand and contract:
   add, backfill, switch the reads, remove later. Old and new code overlap during a deploy, and a
   rollback redeploys old code on the new schema. Mark it destructive in the PR.
6. A migrate command that asks a question (data loss, a renamed column): stop and show it to the
   user; never answer it for them.
7. Schema work is one session at a time: migrations created on two branches at once replay in the
   wrong order.

## 3. Access control and hooks

- Every collection sets `access` for read, create, update and delete: the default lets any
  logged-in user do all four. Field `access` returns a boolean, never a query.
- The Local API skips access control unless called with `overrideAccess: false` and the `user`:
  pass both whenever the call acts for a user.
- One test per access rule shows a user without the right is refused (Local API with
  `overrideAccess: false`, or the REST API), next to one that is allowed.
- Hooks pass `req` to every Payload call inside them, so the call joins the transaction; a hook that
  writes its own collection sets a `context` flag and checks it, or it runs again on its own write.

## 4. Scripts

- Use top-level `await`: an async `main()` that is never awaited exits early and looks like a
  successful no-op.
- Switches come from env vars and the script prints the active mode first. It reports by default
  and writes only behind an explicit switch; before a destructive run, print the database host and
  stop unless it is the one intended.

## 5. Deploy

Production runs the migrations before the new code serves: `prodMigrations` on the database adapter
(long-running servers only, never serverless) or `payload migrate` before start. The project's
`deploy` skill says which. A rollback redeploys an old image and never reverts a migration.
