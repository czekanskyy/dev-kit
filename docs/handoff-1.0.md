# Superflow 1.0 handoff

Updated 2026-12-11, end of the stage C step 1 session. Claims below were true at that time; re-check the
repository state before acting on them.

## Done

- Stage A (research, read-only): `docs/research/superflow-1.0.md`, commit e831039.
- Stage B (spec, checkpoint 1): `specs/superflow-1.0.md`, accepted by the user, commit d6699a9. The
  user's answers N1 to N4 are recorded in its Decisions table (N3: planning records stay on the naming
  test's allow-list; N4: old gate lock first, then `superflow-gate.lock`, for the whole 1.x line).
- `release/1.0` is pushed to `origin` (D29); task PRs target it.
- Stage C step 1, the rename (spec tasks 1.1 and 1.2), merged into `release/1.0`:
  - Task 1.1, PR #8 (merge c7bcb78): `plugins/superflow/`, plugin and marketplace `superflow` 1.0.0,
    skills renamed per D1 (eval folders too), every load-bearing name of research 4.2. The 0.5 suite
    passes with name edits only (assertion and test counts unchanged per file). New
    `tests/naming.test.mjs` (criteria 1, 2) and a schema `$id` and example `$schema` test (criterion 3).
  - Task 1.2, PR #9 (merge bd22cbc): `scripts/lib/legacy.mjs` with every old name and `envValue`;
    `night-lock.mjs acquire` and `claim` refuse while a 0.5 run in the old marker folder has not
    expired (the old folder is only read); old env vars ignored with one warning; the gate takes the
    old lock, then `superflow-gate.lock`; `engines["claude-code"]` `>=2.1.329`. Tests were red first
    (11 assertion failures, recorded in the PR); the 15 deliberate breaks listed in the PR body and
    the 2 in its review comment were all caught.
  - Both PRs had a fresh-context review and a Codex review (`codex-review.mjs`); findings, fixes and
    rejections are in the PR comments.
- Tests on `release/1.0` at bd22cbc: `node --test plugins/superflow/tests/` gives 970 tests, 965 pass,
  5 skipped (platform-only), 0 fail. `claude plugin validate --strict` exits 0 for the plugin and the
  marketplace with Claude Code 2.1.341.
- Local, untracked notes (excluded through `.git/info/exclude`, never commit them):
  - `.local/superflow-1.0-brief.md`: copy of the task document (stages A to F, decisions in section 5).
  - `.local/pilot-inventory.md`: pilot project inventory for stage F.

## Next: stage C step 2, test policy and invocation (spec tasks 2.1, 2.2 and 2.3)

New session. Read, in this order:

1. This file.
2. `specs/superflow-1.0.md`: tasks 2.1, 2.2 and 2.3, criteria 7 to 14 and 33, decisions D9 (and the
   D9 table), D11, D14, D23, D26 and D29.
3. `docs/research/superflow-1.0.md` sections 2.1, 2.4, 2.7, 4.3 and 6.3.

How the step runs (D29), as in step 1:

- One branch and PR per task, from `release/1.0`, in order 2.1, 2.2, 2.3; each PR merges into
  `release/1.0` before the next task starts.
- Tests first where the task has logic (`skills.test.mjs` in 2.3); the evals of criteria 7 to 14 run
  with `claude plugin eval --no-publish` (thresholds per D14). Check in 2.3 whether the eval harness
  expands a namespaced slash prompt and whether it filters by tag (spec Risks).
- Before each merge: a fresh-context review (diff, spec, relevant docs only) plus Codex through
  `codex-review.mjs` when available; verify each finding, reject with evidence, record both in the PR.
- `node --test plugins/superflow/tests/` green at every commit.
- Ask before: the GitHub repo rename, the merge to the default branch, a tag. Not part of step 2.

## Open questions

- For the user: the `claude` CLI on PATH (`~/.local/bin/claude.exe`) is 2.1.322. It is below the D13
  floor (2.1.329) and predates `engines`, so its `claude plugin validate --strict` fails on that field
  and it would not load the 1.0 plugin. The desktop app runs 2.1.341, which passes. Update the PATH
  CLI (`claude update`) before the step 2 evals, stage D and the stage E install, or run those with
  a CLI of 2.1.329 or later.

## Notes

- The repository is public: keep client-project details in `.local/`, not in committed files.
- Commit style here: one imperative English sentence, no prefix, no attribution trailer.
- Test files never carry the old plugin name: they build it from parts (`tests/helpers.mjs`
  `OLD_PLUGIN`); code takes old names from `scripts/lib/legacy.mjs` only. `legacy.mjs`
  `RENAMED_SKILLS` and `RENAMED_ENV` are there for the `MIGRATION.md` checks of task 6.2.
- `claim` refuses on a live 0.5 run as well as `acquire`, so the `night` skill stops on both its arm
  and its continue path (criterion 4). Known limit: a 0.5 `acquire` racing a 1.0 `acquire` in the same
  instant can both succeed; closing it would mean writing to the old folder.
- Gate test seams: `runGate` deps `lockDir` (both locks in a test folder) and `lockWaitMs`; `lockPath`
  still means a single lock. The gate CLI tests run with their own temp folder, so the suite never
  touches a real gate lock.
- Pre-existing, left for task 4.3: `scripts/config.mjs` points to a "setup skill" that does not exist.
