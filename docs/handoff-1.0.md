# Superflow 1.0 handoff

Updated 2026-12-11, end of the stage B session. Claims below were true at that time; re-check the
repository state before acting on them.

## Done

- Stage A (research, read-only): `docs/research/superflow-1.0.md`, commit e831039 on the local
  branch `release/1.0` (created from `main` at the 0.5.0 tag).
- Stage B (spec, checkpoint 1): `specs/superflow-1.0.md`, accepted by the user, commit d6699a9.
  34 acceptance criteria, tasks 1.1 to 6.2 in stage C order plus D.1 and D.2 for stage D, no
  Needs decision left. The user's answers:
  - N1: the pilot switch uses the stage label the task document names.
  - N2: no tier gate for the pilot's night trials; defaults from the first night, trials check only
    the unattended mechanics (stage F rewrites the trial runbook).
  - N3: `docs/research/`, `specs/superflow-1.0.md` and this file stay on the naming test's
    allow-list.
  - N4: 1.0 takes the old gate lock first, then `superflow-gate.lock`, for the whole 1.x line.
- Nothing pushed yet.
- Local, untracked notes (excluded through `.git/info/exclude`, never commit them):
  - `.local/superflow-1.0-brief.md`: copy of the task document (stages A to F, decisions in section 5).
  - `.local/pilot-inventory.md`: pilot project inventory for stage F.

## Next: stage C step 1, the rename (spec tasks 1.1 and 1.2)

New session. Read, in this order:

1. This file.
2. `specs/superflow-1.0.md`: tasks 1.1 and 1.2, criteria 1 to 5 and 33, decisions D1, D7, D8, D13,
   D29 and N3, N4.
3. `docs/research/superflow-1.0.md` section 4.2 (load-bearing names) and 2.8 (rename effects).

How the step runs (D29):

- Push `release/1.0` first so task PRs can target it.
- Task 1.1 on its own branch from `release/1.0`: mechanical rename only, no behaviour change; the
  0.5 suite passes with name edits only and no relaxed assertion; new `naming.test.mjs`.
- Task 1.2 on its own branch after 1.1 is merged: `scripts/lib/legacy.mjs`, old-marker refusal,
  env var warnings, both gate locks, `engines` floor; tests red first.
- Before each merge into `release/1.0`: a fresh-context review (diff, spec, relevant docs only)
  plus Codex through `codex-review.mjs` when available; verify each finding, reject with evidence.
- Tests: `node --test plugins/superflow/tests/` green at every commit (925 tests, 5 skipped, on
  `plugins/dev-kit/tests/` at d6699a9).
- Ask before: the GitHub repo rename, the merge to the default branch, a tag. Not part of step 1.

## Open questions

None from stage B. Items to verify during stage C are in the spec's Risks section and research
section 7.

## Notes

- The repository is public: keep client-project details in `.local/`, not in committed files.
- Commit style here: one imperative English sentence, no prefix, no attribution trailer.
