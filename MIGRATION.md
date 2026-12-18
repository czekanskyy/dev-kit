# Migrating from dev-kit 0.5 to Superflow 1.0

Superflow 1.0 is dev-kit 0.5.0 under a new name, with a test rule per tier, a night run on its own
branch that ends in one pull request, and new skills before and after build. This guide lists
everything a project on dev-kit 0.5 changes by hand. Your project config stays at
`.claude/workflow.json`, and the commit status context stays `local-gate`.

**If your docs have a budget** (a line, word or token limit on `AGENTS.md`, `CLAUDE.md` or another
file, checked by a script or by review): the renamed commands, skills and keys below change the
length of every line that names them. Run your docs check after you rename them, and trim where it
fails.

## Before you start

- Update Claude Code to 2.1.329 or later.
- Let a 0.5 night run that is still armed end first (see "The night model").
- Give a project on your machine that stays on 0.5 for now its own install, pinned to the 0.5 tag:
  without a ref the marketplace follows the default branch, which holds only Superflow from 1.0.0
  on. Do not run `claude plugin marketplace update` (with or without a name) or
  `claude plugin update` while you still need 0.5 from an entry without a ref: the installed copy
  then no longer loads, and its guards stop. If your user settings name the marketplace
  (`extraKnownMarketplaces["dev-kit"]`), first add `"ref": "v0.5.0"` to the source of that entry.
  Then run in the folder of that project (both commands write its `.claude/settings.json`):

  ```text
  claude plugin marketplace add czekanskyy/dev-kit#v0.5.0 --scope project
  claude plugin install dev-kit@dev-kit --scope project
  ```

Do the steps in this order: settings first (so the new plugin loads), then the config, the queue
and the triggers, then your docs.

## Marketplace and settings keys

Claude Code moves a renamed plugin only inside one marketplace, and the marketplace was renamed too,
so `dev-kit@dev-kit` does not become `superflow@superflow` by itself. Steps 1 and 2 are for every
settings file that names it (`.claude/settings.json`, `.claude/settings.local.json`, your user
settings; managed settings are your administrator's). While one of your projects or branches stays
on 0.5, leave your user settings as they are, apart from the ref above.

1. Replace the marketplace key `extraKnownMarketplaces["dev-kit"]` with
   `extraKnownMarketplaces["superflow"]`, and its source with the new repository:

   ```json
   "extraKnownMarketplaces": {
     "superflow": {
       "source": { "source": "github", "repo": "czekanskyy/superflow", "ref": "v1.0.0" }
     }
   }
   ```

2. Replace the plugin key `enabledPlugins["dev-kit@dev-kit"]` with
   `enabledPlugins["superflow@superflow"]`, and a `pluginConfigs["dev-kit@dev-kit"]` entry, if you
   have one, with `pluginConfigs["superflow@superflow"]`.
3. Each teammate removes the old plugin and marketplace once, in the project folder:

   ```text
   claude plugin uninstall dev-kit@dev-kit --scope project
   claude plugin marketplace remove dev-kit
   ```

   The second command works on the whole machine: it also uninstalls `dev-kit` in your other
   projects, and their guards stop. While one of them, or a branch you still use, needs 0.5, skip
   that command. If they all move, do this step once: in the next project it fails, because 0.5 is
   already gone, and you go on with step 4. If you switch on a branch, do step 4 first (see below).

4. Each teammate adds the new marketplace and installs the new plugin once, in the project folder:

   ```text
   claude plugin marketplace add czekanskyy/superflow#v1.0.0 --scope project
   claude plugin install superflow@superflow --scope project
   ```

   The first command is needed: `claude plugin install` does not add the marketplace the settings
   file names, and fails with `Plugin "superflow" not found in marketplace "superflow"`. If the
   first command says that the source does not match your user settings, you added `superflow` there
   without a ref: set `"ref": "v1.0.0"` in that entry and run it again.

Switching on a branch, while other branches or worktrees still have the old settings: change and
commit the settings first and do step 4 right after it: until then a new session on your branch has
no guards. Leave step 3 for later. Each branch then loads the plugin its own settings name. If your
user settings enable 0.5, also set `"dev-kit@dev-kit": false` in `enabledPlugins` on your branch, or
it loads both. Do step 3 when every branch, worktree and project you still use has the new settings,
and run it on such a branch: where the settings still name 0.5, the uninstall changes the settings
file.

If you installed 0.5 for yourself (your user settings enable it), step 3 takes `--scope user`. If no
other branch needs the old settings, choose one:

- Every project moves: do steps 1 and 2 in your user settings as well, and use `--scope user` in
  place of `--scope project` in steps 3 and 4.
- One project stays on 0.5: leave your user settings out of steps 1 and 2. In step 3 run only
  `claude plugin uninstall dev-kit@dev-kit --scope user`. Do steps 1, 2 and 4 for each project that
  moves, in its own settings file and folder.

`/superflow:init` is for a project without a config. A dev-kit project already has one, so make
these changes by hand.

## Renamed skills

Every 0.5 skill has a new name under the new prefix. Agents keep their names
(`dev-kit:reviewer` is now `superflow:reviewer`).

| 0.5 | 1.0 |
|---|---|
| `/dev-kit:triage-task` | `/superflow:triage` |
| `/dev-kit:quick-fix` | `/superflow:tweak` |
| `/dev-kit:fix-bug` | `/superflow:fix` |
| `/dev-kit:plan-feature` | `/superflow:specify` |
| `/dev-kit:build-task` | `/superflow:build` |
| `/dev-kit:review-changes` | `/superflow:review` |
| `/dev-kit:audit-docs` | `/superflow:align` |
| `/dev-kit:update-deps` | `/superflow:upgrade` |
| `/dev-kit:workflow-help` | `/superflow:guide` |
| `/dev-kit:plan-night` | `/superflow:queue` |
| `/dev-kit:night-run` | `/superflow:night` |
| `/dev-kit:run-report` | `/superflow:report` |

Search your docs, scripts and saved prompts for `dev-kit:` and replace each name.

`specify`, `align` and `upgrade` now start only when you type them; Claude could start their 0.5
versions itself. A scheduled prompt, or a line in `AGENTS.md`, that has Claude run one of them stops
working even with the new name: type the command yourself instead.

New in 1.0, with no 0.5 name: `init`, `grill`, `research`, `decide`, `design`, `prove`, `delegate`,
`audit`, `launch`, `handoff`, `learn`, and the stack skills `nextjs`, `payload`, `rust` and `tauri`.

`scripts/codex-review.mjs` is gone: the Codex pass of `review` runs through
`delegate.mjs diff --cli codex`. Call that instead if a script of yours ran the old one.

## Removed keys and queue fields

A removed key makes every skill stop at its first step: `config.mjs` exits 1 with a message that
names the key and this section, with or without `--validate`. A queue that still holds a removed
line fails `queue.mjs validate` the same way. Delete them:

- `night.merge` in `.claude/workflow.json`. A night run no longer merges into your integration
  branch: it merges each finished task into its own night branch and opens one pull request into
  `night.target`, which you read and merge. There is no merge policy left to set.
- The `merge:` line of a task in the queue file (`paths.queue`). Each task merges into the night
  branch once its gate is green and its review approves, and you review the one final pull request,
  so there is no per-task consent. A `base:` line is now checked against `night.target`.

## Environment variables

| 0.5 | 1.0 |
|---|---|
| `DEV_KIT_DEBUG` | `SUPERFLOW_DEBUG` |
| `DEVKIT_NIGHT_LOCK_STALE_MS` | `SUPERFLOW_NIGHT_LOCK_STALE_MS` |
| `DEVKIT_NIGHT_LOCK_WAIT_MS` | `SUPERFLOW_NIGHT_LOCK_WAIT_MS` |

An old name that is still set is ignored, with one warning on stderr that names the new one.

## Trigger prompts

A desktop trigger that stored the 0.5 slash command of the night run stops working: the skill has
a new name, and a scheduled fire runs only skills Claude may invoke itself. Store the prompt in
plain words instead. To arm a run: `Run the superflow night skill with --until 06:00` (or `--for
8`). For the hourly trigger that continues a `--resumable` run: `Run the superflow night skill`.

## The night model

A 1.0 night run works on its own branch:

- It cuts a night branch (`night.branch`, default `night/{date}`) from `night.target` (default
  `branches.integration`), runs each task in its own worktree on a task branch from the night head,
  merges each finished task into the night branch, and ends with one pull request from the night
  branch into `night.target`. Nothing reaches the target until you merge that pull request.
- New config keys, all optional: `night.branch`, `night.target`, `night.finalPr` (`ready` or
  `draft`) and `night.tiers` (default all four). `night.rules` and `night.maxRunHours` are as in
  0.5.
- The queue rules are as in 0.5, plus: a task outside `night.tiers` and a `base:` other than the
  target are refused.
- The marker moved from `<git-common-dir>/dev-kit/night.json` to
  `<git-common-dir>/superflow/night.json`. While a 0.5 run in the old folder has not expired,
  Superflow refuses to arm a run and names that run's end time: let the 0.5 run end first.
- With `gate.exclusive` on, the gate takes the old machine-wide lock `dev-kit-gate.lock` first, then
  `superflow-gate.lock`, so a 0.5 gate and a 1.0 gate never run at the same time.
- `report` writes the report; `night-branch.mjs finish` opens the final pull request and releases
  the marker.

`WORKFLOW.md` (Night mode) has the whole flow.

## Ignore lines

The night state and its archives stay next to the queue file. Add these lines to `.gitignore` (the
paths of the default `paths.queue`, `queue/night.md`; with another queue folder, use that folder):

```text
/.claude/state/
/.claude/worktrees/
/queue/night-state*.json
/queue/night-state.lock
```

With `worktree.root` set to a folder inside the repository, ignore that folder too.
`/superflow:init` adds the lines for your own paths.

## Other changes to check

- The `$schema` of `.claude/workflow.json` becomes
  `https://raw.githubusercontent.com/czekanskyy/superflow/main/plugins/superflow/schema/workflow.schema.json`.
  Then run `node "<plugin root>/scripts/config.mjs" --validate`.
- Claude Code 2.1.329 or later is required.
- New optional key `commands.dev`: the command that starts your dev server. `prove` runs it for
  browser checks when no dev server from this checkout is running.
- The three PreToolUse guard hooks now block when they fail (`onFailure: "block"`), so a guard that
  cannot start or finish in a day session blocks the tool call instead of letting it through. An
  error the guard catches itself still lets most calls through by day, as in 0.5, and refuses them
  at night. If a block stops your work, switch the plugin off for yourself with
  `claude plugin disable superflow@superflow --scope local`, and report it.
