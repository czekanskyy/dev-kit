---
name: grill
description: Grills a vague idea into a brief, one question at a time in dependency order, each with a recommended answer, until problem, user, goal, scope, non-goals and success measure are clear.
disable-model-invocation: true
argument-hint: "<the idea, in a sentence or two>"
---

# Grill an idea into a brief

Idea: $ARGUMENTS

## 0. Load the config first

Run `node "${CLAUDE_PLUGIN_ROOT}/scripts/config.mjs"`. If it fails or reports that
`.claude/workflow.json` is missing, stop and tell the user: "This project has no
`.claude/workflow.json`. Run `/superflow:init` to set it up, then run this again." Never continue
with guessed values. Keep `paths.specs`, `docs.index`, `languages.chat` and `languages.docs` in
mind; ask and reply in the `languages.chat` language.

No idea given: ask for it in one line and stop. This skill writes one brief and nothing else: no
spec, no code, no branch.

## 1. Look up what can be looked up

Before the first question, read the docs in `docs.index`, the specs and briefs in `paths.specs` that
touch the idea, and the code it would change (names and entry points, not every line). A fact the
repository answers (what exists, how it works today, what a page already shows) is looked up and
stated, never asked. Questions are only for decisions and for facts only the user knows.

## 2. The six things a brief needs

1. Problem: what goes wrong or is missing today, for whom, and how we know.
2. User: who has the problem and what they are doing when it hits them.
3. Goal: what is true once it is solved, in the user's words.
4. Scope: what this change includes.
5. Non-goals: what it leaves out on purpose, and what may come later.
6. Success measure: a number or an observable check that says it worked.

Order the open points as a tree: a point is asked only once every point it depends on is settled
(scope depends on goal, goal on problem and user, the measure on goal). Within one level, ask first
what would change the most other answers.

## 3. Ask, one question at a time

Each question is one `AskUserQuestion` call with one question:
- the question says what is being decided and why it matters now, in one or two sentences;
- the first option is the recommended answer, labelled "(Recommended)", worded so choosing it
  accepts it, with the reason in its description; one to three real alternatives follow;
- never two questions in one call, never a batch.

Without `AskUserQuestion` (a headless run), write that one question and its options as text, the
recommended one first and labelled the same way, with no second ask beside it, and end the turn: the
answer comes as the next message.

After each answer: restate it in one line, settle what it implies (record each implication as an
assumption the user can correct), and pick the next question from the tree. A vague answer ("fast",
"simple", "most users") gets one follow-up that turns it into something measurable, with a
recommended number.

Stop asking when all six points are settled, or when the next answers have become predictable from
the earlier ones: then state those as assumptions instead of asking. Past about ten questions, ask
whether to write the brief now with the rest as assumptions (recommended: yes).

## 4. Write the brief

`<paths.specs>/briefs/<slug>.md` (`<slug>`: short English kebab-case; a numeric suffix if it
exists), in the `languages.docs` language:

```
# <Title>

Status: brief, <YYYY-MM-DD>. Next: triage.

## Problem
## User
## Goal
## Scope
## Non-goals
## Success measure
## Boundaries
Always: <...>   Ask first: <...>   Never: <...>
## Assumptions
1. <assumption the user can correct>
## Deferred
- <idea that came up and waits; each line can become a queue task later>
## Open questions
- <none, or what still needs an answer and from whom>
```

Every section has content or the word "none" with a reason. No file paths or code in the body: they
go stale; name modules and screens in words.

## 5. Reply and stop

```
Brief: <path>   Questions asked: <n>   Assumptions: <n>
Problem: <one line>   Goal: <one line>   Success: <the measure>
```

End the turn here: the user reads the brief, corrects any assumption, and starts the next step.

**Next step:** size the brief and route it (T2 and T3 go on to a spec).
Prompt: `/superflow:triage <brief path>`
