---
name: guide
description: Shows where the work stands (stage, branch, open PRs, last report, night queue), proposes the next skill with a prompt and answers workflow questions. Read-only.
argument-hint: "[a question about the workflow, optional]"
model: haiku
---

# Workflow help (read-only)

Question: $ARGUMENTS

This skill never edits, commits, pushes, merges, installs or sends anything. If the answer would
need a change, name the skill that does it and give its prompt.

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Run `/superflow:init` to set it up, then run this again." Never continue with
guessed values. Keep `stage`, `branches`, `paths` and `languages.chat` in mind and answer in the
`languages.chat` language.

## 1. A question was asked

Read `${CLAUDE_PLUGIN_ROOT}/WORKFLOW.md` (setting up a project, from idea to release, tiers, branch
flow, gate, risk paths, models and limits, review policy, guard rules, notifications, skill catalog,
night mode, scenarios, FAQ) and answer from it in a few lines, naming the section. Where the project's config differs from the manual's defaults, say
what the config says. If the manual does not cover it, say so; do not guess.

## 2. Show the state

Collect, with read-only commands only, and skip a line when its source does not exist:

- stage: `stage.current` from the config;
- branch and tree: `git branch --show-current`, `git status --short` (count of changed files);
- open pull requests: `gh pr list --state open --json number,title,headRefName,baseRefName` (if `gh`
  fails, say it is unavailable);
- the newest file directly in `paths.reports` (not the `proof/` folder) and in `paths.specs`, by
  modified time;
- the night queue at `paths.queue` and the handoff at `paths.handoff`, when they exist.

Print it as a short block: stage, branch, tree clean or N files changed, PRs (number, title, base),
last report, queue length.

## 3. Propose one skill

Pick the single best next skill from the state, in this order:

| State | Propose |
|---|---|
| Dirty tree on an integration branch | stop and say what is uncommitted; no skill yet |
| An open final night PR (the night branch into `night.target`) | read it and do its manual checks; `/superflow:report` when the run has no report yet |
| Open PR without a review comment | `/superflow:review <number>` |
| Accepted spec with unbuilt tasks | `/superflow:build <spec> task <n>` |
| Spec waiting for acceptance | answer its `Needs decision` rows, then `/superflow:build` |
| Clean tree, no open work | `/superflow:triage <describe the task>` |
| A vague idea, no brief yet | `/superflow:grill <the idea>` |
| Work merged and a release coming | `/superflow:audit`, then `/superflow:launch` |
| Docs feel stale after big merges | `/superflow:align` |
| Periodic dependency review | `/superflow:upgrade` |

Give the reason in one line and the prompt in a code block.

When the question is which skill fits, pick from the whole set:

| Skill | Use it for |
|---|---|
| `/superflow:triage` | the start of any task: tier, risk paths, route |
| `/superflow:tweak` | a T0 change: copy, colour, spacing, typo, translation |
| `/superflow:build` | a T1 task, or one task of an accepted spec |
| `/superflow:fix` | a bug, in any tier: failing regression test first |
| `/superflow:review` | an independent review of a PR or branch |
| `/superflow:prove` | fresh evidence for each acceptance criterion, in a table for the PR (`build` runs it for T2 and T3) |
| `/superflow:delegate` | a read-only second opinion from Codex or Grok on a diff, a plan or a decision (`review` runs it for risky T2 and all T3) |
| `/superflow:grill` | a vague idea turned into a brief, one question at a time (starts only when you type it) |
| `/superflow:research` | one question answered in a sourced note with a recommendation (starts only when you type it) |
| `/superflow:decide` | a decision recorded as an ADR or in the project's decisions file (starts only when you type it) |
| `/superflow:specify` | the spec of a T2 or T3 feature (starts only when you type it) |
| `/superflow:design` | the screens, states, direction and tokens of a spec, written into it (starts only when you type it) |
| `/superflow:align` | docs and agent setup out of step with the code (starts only when you type it) |
| `/superflow:upgrade` | the periodic dependency review (starts only when you type it) |
| `/superflow:queue` | planning a night run (starts only when you type it) |
| `/superflow:init` | setting Superflow up in a project from a preset; lists every conflict and never overwrites without asking (starts only when you type it) |
| `/superflow:launch` | the go-live check before a release: read-only, reads the latest audit, never changes DNS or production |
| `/superflow:audit` | an app audit (lab Web Vitals, WCAG 2.2 AA, SEO, dependencies, security, licences) as a report; never fixes (starts only when you type it) |
| `/superflow:night` | the night run: typed by you with `--until` or `--for`, or started by Claude when you ask for it |
| `/superflow:report` | the report that ends a night run, or the morning digest |
| `/superflow:handoff` | a dated note for the next session: done, in progress, open questions, the next prompt; links, no secrets (starts only when you type it) |
| `/superflow:learn` | a lesson turned into drafted doc, skill or Superflow changes, each with an eval; drafts only, never posts (starts only when you type it) |
| `/superflow:nextjs` | Next.js work from the installed version's docs: rendering, metadata, caching, dev-server checks (Claude loads it when it works on Next.js files) |
| `/superflow:payload` | Payload schema work: migrations, generated types, access control, hooks, scripts, and the official Payload skill to pair it with (Claude loads it when it works on Payload files) |
| `/superflow:rust` | Rust work for the toolchain in use: errors, lints, tests, the cargo gate steps (Claude loads it when it works on Rust files) |
| `/superflow:tauri` | Tauri v2 apps: capabilities and permissions, commands and state, CSP, updater, signing, tests (Claude loads it when it works on Tauri files) |
| `/superflow:guide` | this guide: where the work stands and what to run next |

`/superflow:init` offers three presets, and copies the project skills each needs into
`.claude/skills/` of the project, where they start as `/<name>`:

| Preset | Project skills | Runner sections in `write-tests` |
|---|---|---|
| `nextjs-payload` | `deploy`, `release-stage`, `write-tests` | `vitest`, `playwright` |
| `rust` | `release-stage`, `write-tests` | `cargo` |
| `tauri` | `release`, `release-stage`, `write-tests` | `vitest`, `cargo` |

`deploy` ships to Coolify and rolls back on failure, `release` makes draft GitHub releases of a
Tauri app, `release-stage` opens the pull request from the integration branch to the protected one,
and `write-tests` writes tests for the project's runners.

A night run can also start on its own from a trigger in the desktop app. Its prompt is written in
plain words, because a scheduled fire runs only skills Claude may invoke itself:
`Run the superflow night skill with --until 06:00`.

## 4. Next step

**Next step:** the one proposed skill.
Prompt: `<the prompt from step 3>`
