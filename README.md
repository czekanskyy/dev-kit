# Superflow

A Claude Code plugin for running software work as **one orchestrator, four task tiers and hard local
gates**. The main session triages each request, hands the work to a small set of focused agents,
runs a local quality gate, gets an independent review and merges into your integration branch only
when the gate is green. Guard hooks block the dangerous parts (pushing to protected branches, editing
generated files, reading secrets, attributing commits to tools) no matter what an agent decides.

Everything project-specific lives in your repo, in `.claude/workflow.json`. The plugin hardcodes no
branch names, commands, paths or languages.

The full user manual is in [WORKFLOW.md](plugins/superflow/WORKFLOW.md).

## Install

```text
/plugin marketplace add czekanskyy/superflow
/plugin install superflow@superflow
```

## Project setup

1. **Create `.claude/workflow.json`.** Start from
   [examples/workflow.example.json](examples/workflow.example.json) and adjust branches, commands,
   gate steps, risk paths and languages. The contract is
   [plugins/superflow/schema/workflow.schema.json](plugins/superflow/schema/workflow.schema.json); your
   file is deep-merged over [plugins/superflow/defaults.json](plugins/superflow/defaults.json), so only
   `project`, `branches`, `commands` and `gate` are required. Check it with:

   ```text
   node "<plugin root>/scripts/config.mjs" --validate
   ```

2. **Enable the plugin for the project** in `.claude/settings.json`, so every teammate gets the same
   workflow:

   ```json
   {
     "extraKnownMarketplaces": {
       "superflow": {
         "source": { "source": "github", "repo": "czekanskyy/superflow" }
       }
     },
     "enabledPlugins": {
       "superflow@superflow": true
     }
   }
   ```

   To pin a release, add `"ref": "<tag>"` to the source; updating the plugin is then a normal pull
   request in your project.

3. **Each teammate installs it once:**

   ```text
   claude plugin install superflow@superflow --scope project
   ```

4. Optional: set `NTFY_TOPIC` (and `NTFY_TOKEN`) in your environment and `notify.ntfy.server` in the
   config to get push notifications when an agent waits for you.

Requirements: Node 20 or newer, git, and the GitHub CLI (`gh`) logged in for pull requests and
commit statuses. Codex review is optional and uses the Codex plugin when installed.

## Skills

| Skill | What it does |
|---|---|
| `/superflow:triage <request>` | Tier T0 to T3, risk paths, blocking questions in one round, route and acceptance criteria |
| `/superflow:tweak <change>` | T0 path: branch, change, gate, PR, merge |
| `/superflow:build <brief or spec task>` | T1 or one spec task: implementer, gate, review, docs, PR, merge per tier |
| `/superflow:review <PR or branch>` | Independent review, security pass on risk paths, optional Codex second opinion |
| `/superflow:align [area]` | Compares docs and agent setup with the real code, then fixes what you pick |
| `/superflow:specify <request>` | Triages a T2 or T3 request, writes the spec, asks every open decision in one round |
| `/superflow:fix <bug>` | Reproduce, root cause, failing test first, minimal fix, then the `build` steps |
| `/superflow:upgrade` | Inventory of outdated packages, researched per family, one dated report; installs nothing |
| `/superflow:guide` | Read-only state summary and one proposed next skill |
| `/superflow:queue <requests>` | Night mode: queues triaged, fully specified tasks for an unattended run |
| `/superflow:night [--until <time> \| --for <hours>]` | Night mode: arms and works the queue unattended, defers instead of asking |
| `/superflow:report [--digest]` | Night mode: run report, quiet push, release; `--digest` for the morning digest |

Night mode needs the optional `night` config key (`merge`, `rules`, `maxRunHours`); see the
[manual](plugins/superflow/WORKFLOW.md#night-mode).

Agents (used by the skills, also callable as `superflow:<name>`): `explorer`, `quick-fixer`,
`implementer`, `planner`, `reviewer`, `dep-researcher`.

## Safety note

The hooks are a **local safety net, not a sandbox**. They inspect commands and file edits made through
Claude Code on your machine and refuse or ask about the risky ones, but they cannot see everything a
shell command might do, and they do nothing for pushes made outside Claude Code. Keep server-side
branch protection (required reviews or status checks on your protected branches) wherever your forge
plan allows it, and review what you approve.

## License

[MIT](LICENSE)
