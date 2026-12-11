<!--
Spec template for T2 and T3 tasks. The planner agent copies this structure into
<paths.specs>/<slug>.md and deletes every comment. Keep the headings and their order.
-->
# <Title: what changes, in one line>

Tier: T2 | T3. Status: draft | accepted | in progress (<what is merged, what is open>).

## Goal
<Three lines at most: what changes for the user and why, and what must land before or after it.>

## Acceptance criteria
<!-- Numbered, observable, testable. Name the actor, the input and the exact result (status code,
error code, visible text). Add what stays as it is today: the criteria that must NOT change are as
important as the new ones. Every criterion ends with its proof, one of four kinds: `unit`,
`integration` or `e2e` with the test file or case, or `prove` with the evidence the `prove` step
records (a command, an API call, a log, a screenshot; a check only a person can make is `prove`,
marked manual). Pick the cheapest kind that really checks it. Use `e2e` only where the gate runs
an e2e step at the task's tier (`gate.steps`, `minTier`); otherwise `prove`. -->
1. <Actor does X and gets Y.> Proof: unit `<test file>`.
2. <Still works as today: ...> Proof: integration `<test file>`.
3. <The user sees Z after X.> Proof: e2e `<test file>`, or prove `<command or check>`.

## Data model
<!-- Collections, fields, types, relations, migrations. If nothing changes, say so and list what
stays untouched (generated files, migrations): "No change. No migration, no generated file." -->

## Tasks
<!-- Tests: the proof of each criterion the task delivers, the same kind and file or check as in
the criteria, with their numbers; every criterion is in the Tests column of at least one task. In a
T2 or T3 task with logic (calculations, money, permissions, state transitions, parsing and
validation, data migrations) write `red first:` before the tests of new behaviour: the task's first
commit holds them, failing for the expected reason (an assertion failure, not an error). Tests of
what stays as today pass before the change, so they come before `red first:`. -->
| # | Task | Tier | Files | Tests | Depends on |
|---|---|---|---|---|---|
| 1 | <One deliverable with logic, specific enough to implement without asking.> | T2 | `path/rules.ts` | integration `<test file>` (criterion 2); red first: unit `<test file>` (criterion 1) | none |
| 2 | <One deliverable without logic, such as a visual change.> | T2 | `path/page.tsx` | e2e `<test file>` (criterion 3) | 1 |

<!-- One line after the table: which tasks may run in parallel (they must touch disjoint files) and
which are sequential. A destructive migration is its own T3 task. A task on a risk path is T2 or
higher. A T3 spec is split into T1 and T2 tasks. -->
Parallelism: <tasks X and Y touch disjoint files and may run in parallel after Z.>

## Decisions
<!-- Every decision is one row. Decided: say where the answer comes from (triage, the user, the
source file you read). Assumed: a default you picked without confirmation; it goes into the PR
description. Needs decision: a product or business question, or a new library, service or
infrastructure change; give the options and a recommendation. Work stops only on Needs decision. -->
| # | Question | Status | Choice or options | Recommendation |
|---|---|---|---|---|
| D1 | <Question.> | Decided (<source>) | <Choice and the reason.> | n/a |
| D2 | <Question.> | Assumed | <Default picked.> | Keep. |
| D3 | <Question.> | Needs decision | A: ... B: ... | <Option and why.> |

## Risks
<!-- What could silently break, and the check that catches it, in the form "Caught by: <test or
gate step>". A risk without a check is a finding for the user. End with what is out of scope. -->
- <Risk. Caught by: <test or gate step>.>
- Out of scope, not changed: <list.>
