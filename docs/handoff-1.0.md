# Superflow 1.0 handoff

Updated 2026-12-11, end of the stage A session. Claims below were true at that time; re-check the
repository state before acting on them.

## Done

- Stage A (research, read-only): `docs/research/superflow-1.0.md`, committed on the local branch
  `release/1.0` (created from `main` at the 0.5.0 tag). Nothing pushed.
- Local, untracked notes (excluded through `.git/info/exclude`, never commit them):
  - `.local/superflow-1.0-brief.md`: copy of the task document (stages A to F, decisions in section 5).
  - `.local/pilot-inventory.md`: pilot project inventory for stage F (files to change, budgets, gate
    wrapper coupling, night trial state).

## Next: stage B, the spec (checkpoint 1)

New session, in plan mode. Read, in this order:

1. This file.
2. `.local/superflow-1.0-brief.md`, sections 4 and 5 (all of section 5 is Decided).
3. `docs/research/superflow-1.0.md`, sections 2, 4, 6 and 7 (the rest on demand).
4. `plugins/dev-kit/templates/spec.md` and `plugins/dev-kit/agents/planner.md`.

Write `specs/superflow-1.0.md` from the template: acceptance criteria, tasks with tier, files, tests
and dependencies (stage C order: rename, test policy, night mode, process skills, knowledge skills
and templates, docs), decisions marked Decided, Assumed or Needs decision. Ask every Needs decision
in one round, then stop until the spec is accepted. Commit the spec on `release/1.0` and update this
file.

## Open questions (for the stage B round)

- N1: stage label for the pilot switch (E01 per the task document, or the pilot's current stage).
- N2: new exit criterion for the pilot's night trials (the old one only unlocks `night.merge`).
- N3: allow the old plugin name in planning records (`docs/research/`, the 1.0 spec, this file).
- N4: whether 1.0's gate also honours the 0.5 gate lock during migration.
- Proposed Assumed items and the preliminary `disable-model-invocation` table: research section 6.

## Notes

- The repository is public: keep client-project details in `.local/`, not in committed files.
- Commit style here: one imperative English sentence, no prefix, no attribution trailer.
