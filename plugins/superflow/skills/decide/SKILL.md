---
name: decide
description: Records a decision as an ADR, or as an entry in the project's existing decisions file in that file's own format, with context, options, the choice and its consequences.
disable-model-invocation: true
argument-hint: "<the decision or the question it answers>"
---

# Record a decision

Decision: $ARGUMENTS

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Run `/superflow:init` to set it up, then run this again." Never continue
with guessed values. Keep `docs.index`, `paths.specs`, `languages.chat` and `languages.docs` in
mind.

This skill writes one decision record and nothing else: it changes no code or config, and in a spec
it only adds a row to its Decisions table. Empty argument: ask for the decision in one line and
stop.

## 1. Find where decisions live

Look, in this order, and take the first that exists:
1. A decisions file or folder the docs in `docs.index` name.
2. An ADR folder: `docs/adr/`, `docs/decisions/`, `docs/architecture/decisions/`, `adr/` (numbered
   files such as `0007-use-postgres.md`).
3. A single decisions file: `DECISIONS.md`, `docs/decisions.md`, or a "Decisions" table in a spec
   under `paths.specs` that the decision belongs to.

Found one: read its last two or three entries and copy their format exactly (headings, numbering,
status words, date format, table columns, language). Found none: a new ADR in `docs/adr/`, numbered
`0001`, in the format of step 4.

## 2. Gather the context

- What forced the decision now, from the argument, the spec or research note it names, and the
  code. A research note (`docs/research/`) the argument names gives the options and evidence: link
  it instead of copying it.
- The options really considered (two or three), each with its main cost and risk.
- Earlier decisions this one changes or depends on: link them by number.

## 3. Settle the choice

- The argument states the choice: record it as decided.
- The argument is a question: ask the user once with `AskUserQuestion`, the recommended option
  first, labelled "(Recommended)", with the reason; record the answer. The status is "Accepted"
  only for the user's own choice; a recommendation nobody confirmed is "Proposed". Without
  `AskUserQuestion`, ask it as text the same way and end the turn.
- A decision that replaces an earlier one: the new record says "Supersedes <number>"; add
  "Superseded by <number>" to the old one's status line and change nothing else in it.

## 4. Write it

In an existing file or folder, its own format: append the entry at the end of the file or table with
Edit, never rewrite the file, and never reword, reorder or renumber an existing entry (apart from
the Superseded by mark of step 3) or overwrite an existing ADR. A new ADR,
`docs/adr/<NNNN>-<slug>.md` (the next free number, four digits), in the `languages.docs` language:

```
# <NNNN>. <Decision as a short statement>

Status: Accepted | Proposed   Date: <YYYY-MM-DD>   Supersedes: <number or none>

## Context
<what forced the decision, the constraints, links to the spec or research note>

## Options
1. <option>: <main cost and risk>

## Decision
<the choice, and the reason in one or two sentences>

## Consequences
<what becomes easier, what becomes harder, what must now happen (each a follow-up)>
```

Keep it short: a record a newcomer reads in two minutes. Links, not copies.

## 5. Reply

```
Decision: <path and number>   Status: <Accepted | Proposed>   Format: <existing file | new ADR>
Choice: <one line>   Follow-ups: <n>
```

**Next step:** carry the decision into the plan, or size the follow-up work.
Prompt: `/superflow:triage <first follow-up of the decision>`
