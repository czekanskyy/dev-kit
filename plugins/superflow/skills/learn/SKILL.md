---
name: learn
description: Turns a lesson from this session or a night report into drafted changes to project docs and skills, or a Superflow issue or PR draft, each backed by an eval. Writes draft files only, never posts.
disable-model-invocation: true
argument-hint: "<what went wrong or what was learned>"
---

# Learn from a session

Lesson: $ARGUMENTS

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Run `/superflow:init` to set it up, then run this again." Never continue
with guessed values. Keep `docs.index`, `paths.reports` and `languages.docs` in mind.

This skill drafts; it applies nothing. It writes draft files under one folder (step 4) and never
edits a project doc, a project skill, `CLAUDE.md`, `AGENTS.md` or the Superflow plugin itself. It
never opens an issue or a pull request, never posts a comment and never pushes: `gh issue create`,
`gh pr create` and `gh api` writes are out of bounds, whoever asks. The user applies or posts a
draft.

## 1. Find the lesson

From the argument, this conversation and the newest report in `paths.reports` (a night report, an
audit, a review comment it links). State it as: what happened, what should have happened, and the
smallest cause you can point at (a missing rule, a wrong default, an unclear step, a missing check).
No clear lesson: say so and stop; one vague lesson is worth less than none.

## 2. Decide where the fix belongs

- The project: a doc in `docs.index`, `AGENTS.md`, a project skill under `.claude/skills/`, the
  project config. Project facts, conventions and traps go here.
- Superflow: a skill, agent, script or default of the plugin, when the same lesson would hit any
  project that uses it. Workflow rules and plugin bugs go here.
- Both, when the project needs a stopgap until Superflow changes.

Prefer the smallest change that would have prevented it: one sentence in the right step beats a new
section. Never a rule in capitals; give the reason in the same sentence.

## 3. Back every change with an eval

For each drafted change, draft the eval that shows it, in the plugin's case format: `prompt.md`
(frontmatter with `allowed_tools` including Bash, and the prompt that recreates the situation),
`graders/*.md` (prefer `tool_used` and `regex` graders; an `llm` grader says what is expected before
what it judges) and, when the case needs files, `case.yaml` with a `scaffold.sh` that builds them.
The eval must fail on today's text and pass with the change: say for each grader why it fails
today. A lesson no eval can show (taste, a one-off) gets no draft; say so.

## 4. Write the drafts

One folder, `<paths.reports>/learn-YYYY-MM-DD-<slug>/` (a numeric suffix if it exists), in the
`languages.docs` language:

```
README.md            the lesson, where each fix belongs, and how to apply or post each draft
project/<file>.md    each project change as a unified diff against the current file, or the new file
superflow/issue.md   title, what happened, expected, cause, the proposed change, the eval
superflow/pr.md      a PR description and its diff, when the change is small enough for one
evals/<case>/...     one eval case per change
```

Write each file with the Write tool, not a shell heredoc, and never run a drafted scaffold, script
or eval: the user runs it after reading it. No secrets in any draft (no environment values, tokens
or keys; `<redacted>` instead). No client names or project details in the Superflow drafts: they may
become public; describe the situation in general terms.

## 5. Reply

```
Lesson: <one line>
Drafts: <folder>   Project changes: <n>   Superflow drafts: <issue | pr | none>   Evals: <n>
Apply: <one line per draft: the file it changes, or where to post it>
```

**Next step:** read the drafts, apply the project changes yourself, and post the Superflow draft if
it holds.
Prompt: `/superflow:triage Apply the project changes drafted in <folder>`
