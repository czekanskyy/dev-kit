---
name: handoff
description: Writes a dated handoff note to paths.handoff (what is done, what is in progress, open questions, the next prompt) that links specs, PRs and commits instead of copying them and holds no secrets.
disable-model-invocation: true
argument-hint: "[what the next session should focus on]"
---

# Write a handoff note

Focus: $ARGUMENTS

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Run `/superflow:init` to set it up, then run this again." Never continue
with guessed values. Keep `paths.handoff`, `paths.specs`, `branches` and `languages.docs` in mind.

This skill writes one file, `paths.handoff`, and nothing else: it commits, pushes and changes no
code. A night run keeps its own state and report; this note is for a person or the next day session.

## 1. Collect the state, read-only

- Branch, head and tree: `git branch --show-current`, `git rev-parse --short HEAD`,
  `git status --short` (counts and paths only, never file contents).
- Work since the last handoff or the start of the session: `git log --oneline
  <remote>/<integration>..HEAD` and the PRs touched (`gh pr list --state all --author @me --limit 10
  --json number,title,state,url`; skip when `gh` fails).
- The spec and task in progress (`paths.specs`), the newest report in `paths.reports`, the night
  queue at `paths.queue` when it exists.
- From this conversation: what was decided, what was tried and failed (and why), what is blocked
  and on whom, the open questions.

## 2. Link, never copy

A spec, PR, commit, report or doc is named by its path, number or short SHA with one line on why it
matters. Copy no spec text, diff, log or test output; quote at most one line when the exact words
matter (an error message).

## 3. No secrets

Never write an environment value, token, password, key, cookie, connection string or a URL with
credentials, and never anything read from a secret file. Before writing, check the draft for
key-like strings (`sk-`, `sk_`, `ghp_`, `github_pat_`, `glpat-`, `xai-`, `xox`, `AKIA`, `eyJ`,
`-----BEGIN`, `://user:pass@`, long hex or base64 runs) and replace each with `<redacted: what it
was>`. A step that needs a secret says where the secret lives (the variable name, the vault entry),
never its value.

## 4. Write the note

Replace `paths.handoff` (create its folder if needed), in the `languages.docs` language:

```
# Handoff, <YYYY-MM-DD HH:MM>

Claims below were true at that time; check the repository before acting on them.
Branch: <branch> at <short sha>   Tree: clean | <n> files changed (<paths>)

## Done
- <what, with the PR, commit or spec that shows it>

## In progress
- <task, its spec and task id, where it stopped, the branch>

## Tried and dropped
- <approach, and why it did not work>

## Open questions
- <question, who answers it>

## Next
<the one thing to do first, and why>
Prompt: `<the exact prompt to start it>`
Also useful: `<one or two other prompts>`
```

Every section has content or "none". Keep the note short enough to read in two minutes; the links
carry the detail.

## 5. Reply

```
Handoff: <path>   Branch: <branch> at <short sha>   Tree: <clean | n changed>
Done: <n>   In progress: <n>   Open questions: <n>   Redacted: <n>
```

**Next step:** start the next session from the note.
Prompt: `Read <paths.handoff> and continue with its Next section`
Prompt: `/superflow:guide`
