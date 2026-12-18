# Superflow

A Claude Code plugin for running software work as **one orchestrator, four task tiers and hard local
gates**. The main session triages each request, hands the work to a small set of focused agents,
runs a local quality gate, gets an independent review and merges into your integration branch only
when the gate is green. Guard hooks block the dangerous parts (pushing to protected branches,
editing generated files, reading secrets, attributing commits to tools) no matter what an agent
decides. Which branches are protected and which files are generated comes from your project's
config, so set it up first (`/superflow:init`).

It covers the way from idea to release: shaping a vague idea, the spec, building with a test rule
per tier, evidence for each acceptance criterion, review, an unattended night run that ends in one
pull request for you to read, and the checks before a release. Stack skills for Next.js, Payload,
Rust and Tauri hold the traps of each stack, and presets set a project up in one step.

Everything project-specific lives in your repo, in `.claude/workflow.json`. The plugin hardcodes no
branch names, commands, paths or languages.

The full user manual is in [WORKFLOW.md](plugins/superflow/WORKFLOW.md), with a diagram of the whole
flow.

## Install

```text
/plugin marketplace add czekanskyy/superflow
/plugin install superflow@superflow
```

Upgrading a project from 0.5: [MIGRATION.md](MIGRATION.md) lists the renamed skills, keys and
settings and the steps to take by hand. Changes per release are in [CHANGELOG.md](CHANGELOG.md).

## Project setup

1. **Run `/superflow:init`** in the project. It picks a preset from the stack (`nextjs-payload`,
   `rust` or `tauri`), lists every file it would write with a dry run, asks once which existing
   files to replace, and never overwrites one you did not pick. It writes `.claude/workflow.json`,
   the plugin pin in `.claude/settings.json`, an `AGENTS.md` and `CLAUDE.md` skeleton, the preset's
   project skills under `.claude/skills/` and the `.gitignore` lines for local state. Then adapt the
   commands, risk paths and project skills to your project and commit them.

   For a stack without a preset, write `.claude/workflow.json` by hand. Start from
   [examples/workflow.example.json](examples/workflow.example.json) and adjust branches, commands,
   gate steps, risk paths and languages. The contract is
   [plugins/superflow/schema/workflow.schema.json](plugins/superflow/schema/workflow.schema.json); your
   file is deep-merged over [plugins/superflow/defaults.json](plugins/superflow/defaults.json), so only
   `project`, `branches`, `commands` and `gate` are required. Check it with:

   ```text
   node "<plugin root>/scripts/config.mjs" --validate
   ```

2. **Enable the plugin for the project** in `.claude/settings.json`, so every teammate gets the same
   workflow (`init` writes this, pinned to the release tag):

   ```json
   {
     "extraKnownMarketplaces": {
       "superflow": {
         "source": { "source": "github", "repo": "czekanskyy/superflow", "ref": "v1.0.0" }
       }
     },
     "enabledPlugins": {
       "superflow@superflow": true
     }
   }
   ```

   Updating the plugin is then a normal pull request in your project that moves the `ref`. Once it is
   merged, each teammate repeats the first command of step 3 with the new ref and runs
   `claude plugin update superflow@superflow --scope project`. If your user settings name the
   marketplace too, move the `ref` there first.

3. **Each teammate installs it once,** in the project folder, with the ref of step 2:

   ```text
   claude plugin marketplace add czekanskyy/superflow#v1.0.0 --scope project
   claude plugin install superflow@superflow --scope project
   ```

   If you added the marketplace as in "Install" above, your user settings name it without a ref, and
   the first command fails. Set the `ref` of step 2 in the source of that entry in
   `~/.claude/settings.json` and run it again.

4. Optional: set `NTFY_TOPIC` (and `NTFY_TOKEN`) in your environment and `notify.ntfy.server` in the
   config to get push notifications when an agent waits for you.

Requirements: Claude Code 2.1.329 or later, Node 20 or newer, git, and the GitHub CLI (`gh`) logged
in for pull requests and commit statuses. A second opinion from Codex or Grok is optional: `review`
uses the Codex plugin for Claude Code when it is installed and says "single-family review" when it
is not.

## Skills

"You" means the skill starts only when you type it; Claude may start the others when a request fits.

Idea and spec:

| Skill | Starts | What it does |
|---|---|---|
| `/superflow:init [preset]` | you | Sets Superflow up from a preset: config, plugin pin, AGENTS.md and CLAUDE.md skeletons, project skills, ignore lines |
| `/superflow:grill <idea>` | you | Turns a vague idea into a brief, one question at a time, each with a recommended answer |
| `/superflow:research <question>` | you | Answers one question in a forked subagent with a sourced note and a recommendation |
| `/superflow:decide <decision>` | you | Records a decision as an ADR, or in the project's own decisions file |
| `/superflow:triage <request>` | you or Claude | Tier T0 to T3, risk paths, blocking questions in one round, route and acceptance criteria |
| `/superflow:specify <request>` | you | Writes the spec of a T2 or T3 feature with a proof per criterion, asks every open decision in one round |
| `/superflow:design <spec>` | you | Screens, states, visual direction and tokens, WCAG 2.2 AA, written into the spec |

Build and review:

| Skill | Starts | What it does |
|---|---|---|
| `/superflow:tweak <change>` | you or Claude | T0 path: branch, change, gate, PR, merge |
| `/superflow:build <brief or spec task>` | you or Claude | T1 or one spec task: implementer with the tier test rule, gate, review, docs, PR, merge per tier |
| `/superflow:fix <bug>` | you or Claude | Red first in every tier: reproduce, root cause, failing regression test, minimal fix, then the `build` steps |
| `/superflow:prove <spec task or PR>` | you or Claude | Fresh evidence per acceptance criterion, cheapest first, in a table for the PR (`build` runs it for T2 and T3) |
| `/superflow:review <PR or branch>` | you or Claude | Independent review, security pass on risk paths, a second opinion on risky work |
| `/superflow:delegate <diff, plan or decision>` | you or Claude | A read-only second opinion from Codex CLI or Grok CLI; fails when the other CLI changed a file |

Stack skills (Claude loads them when it works on matching files, and `build`, `fix` and `specify`
name them): `/superflow:nextjs`, `/superflow:payload`, `/superflow:rust`, `/superflow:tauri`.

Night mode:

| Skill | Starts | What it does |
|---|---|---|
| `/superflow:queue <requests>` | you | Queues triaged, fully specified tasks for an unattended run |
| `/superflow:night [--until <time> \| --for <hours>]` | you or Claude | Arms and works the queue on one night branch, defers instead of asking, ends with one PR into the target |
| `/superflow:report [--digest]` | you or Claude | The report that ends a run: the final PR and its task table, deferred tasks, usage; `--digest` for the morning digest |

Release and upkeep:

| Skill | Starts | What it does |
|---|---|---|
| `/superflow:audit [--deep]` | you | Lab Web Vitals, WCAG 2.2 AA, SEO, dependencies, a quick security pass and licences as a report; never fixes |
| `/superflow:launch [URL]` | you or Claude | The go-live list with read-only checks; reads the latest audit; never changes DNS or production |
| `/superflow:guide` | you or Claude | Read-only state summary and one proposed next skill |
| `/superflow:align [area]` | you | Compares docs and agent setup with the real code, then fixes what you pick |
| `/superflow:upgrade` | you | Inventory of outdated packages, researched per family, one dated report; installs nothing |
| `/superflow:handoff` | you | A dated note for the next session that links instead of copying and holds no secrets |
| `/superflow:learn <lesson>` | you | A lesson turned into drafted doc, skill or Superflow changes, each backed by an eval; drafts only |

Night mode needs the optional `night` config key (`branch`, `target`, `finalPr`, `tiers`, `rules`,
`maxRunHours`); see the [manual](plugins/superflow/WORKFLOW.md#night-mode). `report` writes the
report; `night-branch.mjs finish` opens the final pull request and releases the marker.

Agents (used by the skills, also callable as `superflow:<name>`): `explorer`, `quick-fixer`,
`implementer`, `planner`, `reviewer`, `dep-researcher`.

## Safety note

The hooks are a **local safety net, not a sandbox**. They inspect commands and file edits made through
Claude Code on your machine and refuse or ask about the risky ones, but they cannot see everything a
shell command might do, and they do nothing for pushes made outside Claude Code. Keep server-side
branch protection (required reviews or status checks on your protected branches) wherever your forge
plan allows it, and review what you approve.

## License

[MIT](LICENSE). The ideas Superflow adapts and the tools it recommends, with their links,
licences and pins, are in [NOTICE.md](NOTICE.md).
