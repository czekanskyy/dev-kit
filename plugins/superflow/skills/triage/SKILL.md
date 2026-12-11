---
name: triage
description: Classifies a request into tier T0 to T3, predicts the risk paths, asks blocking questions in one round and gives the route (tweak, build, fix, or a spec first). Use at the start of any task.
argument-hint: <task description>
---

# Triage a task

Request: $ARGUMENTS

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Create one from `examples/workflow.example.json` in the Superflow repo
(schema: `plugins/superflow/schema/workflow.schema.json`), then run this again." Never continue with
guessed values. Keep the merged config in mind: `tiers`, `riskPaths`, `models`, `paths.specs`,
`languages.chat`. Answer in the `languages.chat` language.

If the request is empty, ask the user what the task is and stop.

## 1. Understand the request

- Read the docs in `docs.index` that matter for this request (map first, if any).
- Find the files the task will touch. For anything beyond a couple of greps, spawn one or more
  `superflow:explorer` subagents in parallel (model from `models.explorer`), passing the plugin root
  `${CLAUDE_PLUGIN_ROOT}` in the brief.

## 2. Check risk

- If the work already exists on a branch or PR, run
  `node "${CLAUDE_PLUGIN_ROOT}/scripts/risk.mjs" --json` (with `--base <integration>` or `--pr <n>`).
- Otherwise predict: match the files the task will touch against `riskPaths.globs`, and the kind of
  code it will add against `riskPaths.contentPatterns` (for example reading environment variables).
- Any risk path hit means at least T2. Anything matching `riskPaths.alwaysT3` means T3.

## 3. Classify

| Tier | Typical work | Route |
|---|---|---|
| T0 | copy, colour, spacing, typo, translation string | `/superflow:tweak` |
| T1 | bug fix, small component, form field without schema change | a bug: `/superflow:fix`; anything else: `/superflow:build` with a 3 to 5 point plan in the PR |
| T2 | new section, schema or collection change with migration, integration | `/superflow:specify` first, then `/superflow:build` per task |
| T3 | architecture, page-builder-scale feature, checkout or payments, destructive migration | `/superflow:specify` first, the user accepts the spec, then tasks one by one |

Also use the project's `tiers.<Tn>.examples` when present. When in doubt between two tiers, pick
the higher one. A migration that drops a field or collection or changes a field type is always T3.
A bug (something that should work and does not) goes to `/superflow:fix` in every tier: it writes
the failing regression test first, and it stops with a `/superflow:specify` prompt when the fix
needs a spec.

## 4. Ask everything at once

Collect every question that blocks the work (unclear scope, a product choice, conflicting docs,
missing content). Ask them in a single `AskUserQuestion` round, each with concrete options and your
recommendation first. Do not ask what you can find in the repo, and do not ask about details you can
mark as an assumption. No blocking questions: skip this step.

## 5. Report

```
Tier: Tn
Why: <one or two lines, naming the rule that decided it>
Risk paths expected: <globs or patterns hit, or "none">
Models: implementer <model/effort>, reviewer <model/effort>, planner <model/effort or "none">
Route: tweak | build | fix | specify first
Acceptance criteria:
1. <observable, testable statement>
Assumptions: <list or "none">
```

Models come from the merged `models` config: `quickFixer` for T0; `implementer` and `reviewerT1`
for T1; `implementer`, `plannerT2` and `reviewer` for T2; `implementerT3`, `plannerT3` and `reviewer`
for T3.

## 6. Next step

End your reply with exactly one Next step paragraph, filled in for the tier you picked (one prompt,
or two when a realistic alternative exists):

- T0: **Next step:** apply the quick fix.
  Prompt: `/superflow:tweak <exact change: file or page, old text, new text>`
- T1: **Next step:** build the task.
  Prompt: `/superflow:build <task summary> | criteria: <numbered acceptance criteria>`
- A bug, in any tier: **Next step:** fix it red first.
  Prompt: `/superflow:fix <what happens, what should happen, how to reproduce>`
- T2 or T3: **Next step:** write the spec before any code. `specify` starts only when you type it.
  Prompt: `/superflow:specify <request in your own words, with the answers from step 4>, tier Tn, risk paths: <expected risk paths or none>, slug <slug>`

**Next step:** once the routed task is merged, triage the next request the same way.
Prompt: `/superflow:triage <the next request in your own words>`
