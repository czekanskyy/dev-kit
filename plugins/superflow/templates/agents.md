# {project}

Instructions for coding agents working in this repository. Keep this file under 150 lines: it is
read at the start of every session, so every line costs context. Link to docs instead of copying
them.

## Map

| Path | What lives there |
|---|---|
| `<folder>` | <one line> |

Docs: <the docs index, and what each topic doc covers>.

## Budgets

- This file: at most 150 lines. `CLAUDE.md`: at most 30 lines, Claude-specific notes only.
- Each topic doc: at most <n> lines; the log: at most <n> entries, older ones archived.
- A doc over its budget is trimmed in the same change that grows it.

## Protocol

- Every task starts with a size: `Run the superflow triage skill for: <task>` (or
  `/superflow:triage <task>`), which names the tier and the next skill.
- Work happens on a branch from `{integration}` named `{work}`. An agent never pushes or merges
  {protected}.
- The local gate (`node "<plugin root>/scripts/gate.mjs"`, run by the skills) must be green before a
  merge; its status `local-gate` is pinned to one commit.
- Project config: `.claude/workflow.json` (schema in the Superflow plugin). Commit it, so every
  worktree and night task sees the same config.
- Never edit generated files or merged migrations; never read secrets (`.env` and keys).

## Principles

1. Think first. Say what you assume, name the readings a request allows, and ask when unsure
   instead of guessing (in a night run, where nobody answers, record the assumption and take the
   conservative path, or defer the task).
2. Keep it simple. Write the least code that does the job; no feature, option or abstraction
   nobody asked for.
3. Change only what the task needs. Match the surrounding style; every changed line traces back to
   the request.
4. Work towards a check. Turn each task into something you can run (a test, a command, a page) and
   finish when it passes.

These four follow Andrej Karpathy's notes on how coding agents go wrong
(https://x.com/karpathy/status/2015883857489522876), as collected in
https://github.com/forrestchang/andrej-karpathy-skills; the wording here is our own.
